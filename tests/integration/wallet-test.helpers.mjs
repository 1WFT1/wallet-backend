import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

export const newKey = () => randomUUID();

const endpoints = [
    'http://app1:3000/graphql',
    'http://app2:3000/graphql',
];

const operations = {
    deposit: {
        inputType: 'DepositInput',
        fields: 'transactionId accountId amount createdAt',
    },
    withdraw: {
        inputType: 'WithdrawalInput',
        fields: 'transactionId accountId amount createdAt',
    },
    transfer: {
        inputType: 'TransferInput',
        fields:
            'transactionId fromAccountId toAccountId amount createdAt',
    },
};

export async function graphql(
    replica,
    query,
    variables = {},
) {
    const response = await fetch(endpoints[replica], {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(20000),
    });

    assert.equal(response.status, 200);

    return response.json();
}

export async function call(replica, operation, input) {
    const definition = operations[operation];

    assert.ok(definition, 'Unknown operation');

    return graphql(
        replica,
        `
      mutation Execute($input: ${definition.inputType}!) {
        ${operation}(input: $input) {
          ${definition.fields}
        }
      }
    `,
        { input },
    );
}

export function success(body, operation) {
    assert.ok(
        !body.errors?.length,
        JSON.stringify(body.errors),
    );

    assert.ok(body.data?.[operation]);

    return body.data[operation];
}

export function failure(body, code, message) {
    assert.ok(body.errors?.length);
    assert.equal(body.errors[0].extensions.code, code);

    if (message) {
        assert.equal(body.errors[0].message, message);
    }
}

export async function withFixture(run) {
    assert.equal(
        process.env.WALLET_INTEGRATION_TESTS,
        '1',
        'Run this suite using npm test',
    );

    const database = new pg.Client({
        connectionString: process.env.DATABASE_URL,
    });

    await database.connect();

    let userId;

    try {
        const name = `integration-${randomUUID()}`;

        const user = await database.query(
            'INSERT INTO users (name) VALUES ($1) RETURNING id',
            [name],
        );

        userId = user.rows[0].id;

        const accounts = await database.query(
            `INSERT INTO accounts (user_id, currency)
       VALUES ($1, 'USD'), ($1, 'USD'), ($1, 'EUR')
       RETURNING id, currency`,
            [userId],
        );

        const usd = accounts.rows
            .filter((account) => account.currency === 'USD')
            .sort((left, right) => left.id - right.id);

        const eur = accounts.rows.find(
            (account) => account.currency === 'EUR',
        );

        const fixture = {
            name,
            database,
            a: usd[0].id,
            b: usd[1].id,
            eur: eur.id,

            // Existing account and fund methods.
            async account(id) {
                const result = await database.query(
                    `SELECT id, balance, reserved
           FROM accounts
           WHERE id = $1`,
                    [id],
                );

                assert.equal(result.rows.length, 1);

                return result.rows[0];
            },

            async fund(accountId, amount) {
                return success(
                    await call(0, 'deposit', {
                        accountId,
                        amount,
                        idempotencyKey: newKey(),
                    }),
                    'deposit',
                );
            },
        };

        await run(fixture);

        // Check stored balances against completed transaction history.
        const differences = await database.query(
            `WITH movements AS (
         SELECT account_to AS account_id, amount AS delta
         FROM transactions
         WHERE status = 'COMPLETED'
           AND account_to IS NOT NULL

         UNION ALL

         SELECT account_from AS account_id, -amount AS delta
         FROM transactions
         WHERE status = 'COMPLETED'
           AND account_from IS NOT NULL
       ),
       calculated AS (
         SELECT account_id, SUM(delta) AS balance
         FROM movements
         GROUP BY account_id
       )
       SELECT a.id
       FROM accounts AS a
       LEFT JOIN calculated AS c ON c.account_id = a.id
       WHERE a.user_id = $1
         AND a.balance <> COALESCE(c.balance, 0)`,
            [userId],
        );

        assert.deepEqual(
            differences.rows,
            [],
            'Stored balances must match transaction history',
        );
    } finally {
        try {
            if (userId !== undefined) {
                const accounts = await database.query(
                    'SELECT id FROM accounts WHERE user_id = $1',
                    [userId],
                );

                const ids = accounts.rows.map((account) => account.id);

                await database.query('BEGIN');

                await database.query(
                    `DELETE FROM wallet_operations
           WHERE transaction_id IN (
             SELECT id FROM transactions
             WHERE account_from = ANY($1::int[])
                OR account_to = ANY($1::int[])
           )`,
                    [ids],
                );

                await database.query(
                    `DELETE FROM transactions
           WHERE account_from = ANY($1::int[])
              OR account_to = ANY($1::int[])`,
                    [ids],
                );

                await database.query(
                    'DELETE FROM accounts WHERE user_id = $1',
                    [userId],
                );

                await database.query(
                    'DELETE FROM users WHERE id = $1',
                    [userId],
                );

                await database.query('COMMIT');
            }
        } finally {
            await database.end();
        }
    }
}