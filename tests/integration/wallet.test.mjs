import assert from 'node:assert/strict';
import test from 'node:test';
import { call, failure, graphql, newKey, success, withFixture } from './wallet-test.helpers.mjs';

test('deposit validates amounts and replays its result', async () => {
  await withFixture(async (fixture) => {
    for (const amount of ['0', '-1', '1.234', '1e3']) {
      failure(
        await call(0, 'deposit', {
          accountId: fixture.a,
          amount,
          idempotencyKey: newKey(),
        }),
        'BAD_USER_INPUT',
      );
    }

    assert.equal(
      (await fixture.account(fixture.a)).balance,
      '0.00',
    );

    const key = newKey();

    const first = success(
      await call(0, 'deposit', {
        accountId: fixture.a,
        amount: '100',
        idempotencyKey: key,
      }),
      'deposit',
    );

    const repeated = success(
      await call(1, 'deposit', {
        accountId: fixture.a,
        amount: '100.00',
        idempotencyKey: key,
      }),
      'deposit',
    );

    assert.deepEqual(repeated, first);

    failure(
      await call(1, 'deposit', {
        accountId: fixture.a,
        amount: '101.00',
        idempotencyKey: key,
      }),
      'CONFLICT',
    );

    assert.equal(
      (await fixture.account(fixture.a)).balance,
      '100.00',
    );
  });
});

test('concurrent deposits with one key credit only once', async () => {
  await withFixture(async (fixture) => {
    const input = {
      accountId: fixture.a,
      amount: '10.00',
      idempotencyKey: newKey(),
    };

    const responses = await Promise.all([
      call(0, 'deposit', input),
      call(1, 'deposit', input),
    ]);

    const first = success(responses[0], 'deposit');
    const second = success(responses[1], 'deposit');

    assert.deepEqual(first, second);

    assert.equal(
      (await fixture.account(fixture.a)).balance,
      '10.00',
    );
  });
});

test('concurrent withdrawals cannot overdraw an account', async () => {
  await withFixture(async (fixture) => {
    await fixture.fund(fixture.a, '100.00');

    const responses = await Promise.all(
      [0, 1].map((replica) =>
        call(replica, 'withdraw', {
          accountId: fixture.a,
          amount: '80.00',
          idempotencyKey: newKey(),
        }),
      ),
    );

    const accepted = responses.filter(
      (body) => body.data?.withdraw,
    );

    const rejected = responses.filter(
      (body) => body.errors?.length,
    );

    assert.equal(accepted.length, 1);
    assert.equal(rejected.length, 1);

    success(accepted[0], 'withdraw');

    failure(
      rejected[0],
      'CONFLICT',
      'Insufficient available funds',
    );

    assert.equal(
      (await fixture.account(fixture.a)).balance,
      '20.00',
    );
  });
});

test('concurrent withdrawal replay returns the original result', async () => {
  await withFixture(async (fixture) => {
    await fixture.fund(fixture.a, '100.00');

    const input = {
      accountId: fixture.a,
      amount: '80.00',
      idempotencyKey: newKey(),
    };

    const responses = await Promise.all([
      call(0, 'withdraw', input),
      call(1, 'withdraw', input),
    ]);

    assert.deepEqual(
      success(responses[0], 'withdraw'),
      success(responses[1], 'withdraw'),
    );

    assert.equal(
      (await fixture.account(fixture.a)).balance,
      '20.00',
    );
  });
});

test('withdrawal respects active holds', async () => {
  await withFixture(async (fixture) => {
    await fixture.fund(fixture.a, '100.00');

    // Prepare a hold because the public API has no hold mutation.
    await fixture.database.query('BEGIN');

    await fixture.database.query(
      `INSERT INTO transactions
         (account_from, amount, status)
       VALUES ($1, 30.00, 'HELD')`,
      [fixture.a],
    );

    await fixture.database.query(
      'UPDATE accounts SET reserved = 30.00 WHERE id = $1',
      [fixture.a],
    );

    await fixture.database.query('COMMIT');

    failure(
      await call(1, 'withdraw', {
        accountId: fixture.a,
        amount: '80.00',
        idempotencyKey: newKey(),
      }),
      'CONFLICT',
      'Insufficient available funds',
    );

    success(
      await call(0, 'withdraw', {
        accountId: fixture.a,
        amount: '70.00',
        idempotencyKey: newKey(),
      }),
      'withdraw',
    );

    const account = await fixture.account(fixture.a);

    assert.equal(account.balance, '30.00');
    assert.equal(account.reserved, '30.00');
  });
});

test('opposite transfers preserve balances and support replay', async () => {
  await withFixture(async (fixture) => {
    await fixture.fund(fixture.a, '100.00');
    await fixture.fund(fixture.b, '100.00');

    const forwardInput = {
      fromAccountId: fixture.a,
      toAccountId: fixture.b,
      amount: '10.00',
      idempotencyKey: newKey(),
    };

    const reverseInput = {
      fromAccountId: fixture.b,
      toAccountId: fixture.a,
      amount: '4.00',
      idempotencyKey: newKey(),
    };

    const responses = await Promise.all([
      call(0, 'transfer', forwardInput),
      call(1, 'transfer', reverseInput),
    ]);

    const forward = success(responses[0], 'transfer');
    const reverse = success(responses[1], 'transfer');

    assert.notEqual(
      forward.transactionId,
      reverse.transactionId,
    );

    const replay = success(
      await call(1, 'transfer', forwardInput),
      'transfer',
    );

    assert.deepEqual(replay, forward);

    failure(
      await call(0, 'transfer', {
        ...forwardInput,
        amount: '11.00',
      }),
      'CONFLICT',
    );

    failure(
      await call(0, 'transfer', {
        fromAccountId: fixture.a,
        toAccountId: fixture.a,
        amount: '1.00',
        idempotencyKey: newKey(),
      }),
      'BAD_USER_INPUT',
    );

    failure(
      await call(1, 'transfer', {
        fromAccountId: fixture.a,
        toAccountId: fixture.eur,
        amount: '1.00',
        idempotencyKey: newKey(),
      }),
      'BAD_USER_INPUT',
    );

    failure(
      await call(0, 'transfer', {
        fromAccountId: fixture.a,
        toAccountId: fixture.b,
        amount: '200.00',
        idempotencyKey: newKey(),
      }),
      'CONFLICT',
      'Insufficient available funds',
    );

    const a = await fixture.account(fixture.a);
    const b = await fixture.account(fixture.b);

    assert.equal(a.balance, '94.00');
    assert.equal(b.balance, '106.00');
    assert.equal(a.reserved, '0.00');
    assert.equal(b.reserved, '0.00');
  });
});

test('failed transfer rolls back balances and allows retry', async () => {
  await withFixture(async (fixture) => {
    await fixture.fund(fixture.a, '100.00');
    await fixture.fund(fixture.b, '50.00');

    const input = {
      fromAccountId: fixture.a,
      toAccountId: fixture.b,
      amount: '25.00',
      idempotencyKey: newKey(),
    };

    const constraint =
      `test_transfer_${newKey().replaceAll('-', '')}`;

    assert.ok(Number.isSafeInteger(fixture.a));
    assert.ok(Number.isSafeInteger(fixture.b));

    // Reject only the transfer between this test's accounts.
    await fixture.database.query(`
      ALTER TABLE transactions
      ADD CONSTRAINT "${constraint}"
      CHECK (
        account_from IS DISTINCT FROM ${fixture.a}
        OR account_to IS DISTINCT FROM ${fixture.b}
      )
      NOT VALID
    `);

    try {
      const response = await call(0, 'transfer', input);

      failure(response, 'INTERNAL_SERVER_ERROR');

      assert.equal(
        response.errors[0].message,
        'Internal server error',
      );

      assert.equal(
        response.errors[0].extensions.stacktrace,
        undefined,
      );

      const source = await fixture.account(fixture.a);
      const destination = await fixture.account(fixture.b);

      assert.equal(source.balance, '100.00');
      assert.equal(destination.balance, '50.00');
      assert.equal(source.reserved, '0.00');
      assert.equal(destination.reserved, '0.00');

      const operations = await fixture.database.query(
        `SELECT COUNT(*)::integer AS count
         FROM wallet_operations
         WHERE idempotency_key = $1`,
        [input.idempotencyKey],
      );

      assert.equal(operations.rows[0].count, 0);

      const transactions = await fixture.database.query(
        `SELECT COUNT(*)::integer AS count
         FROM transactions
         WHERE account_from = ANY($1::int[])
            OR account_to = ANY($1::int[])`,
        [[fixture.a, fixture.b]],
      );

      // Only the two initial deposits must remain.
      assert.equal(transactions.rows[0].count, 2);
    } finally {
      await fixture.database.query(`
        ALTER TABLE transactions
        DROP CONSTRAINT "${constraint}"
      `);
    }

    // Retry the same request after removing the failure.
    const result = success(
      await call(1, 'transfer', input),
      'transfer',
    );

    assert.equal(result.fromAccountId, fixture.a);
    assert.equal(result.toAccountId, fixture.b);
    assert.equal(result.amount, '25.00');

    const source = await fixture.account(fixture.a);
    const destination = await fixture.account(fixture.b);

    assert.equal(source.balance, '75.00');
    assert.equal(destination.balance, '75.00');

    const operations = await fixture.database.query(
      `SELECT COUNT(*)::integer AS count
       FROM wallet_operations
       WHERE idempotency_key = $1`,
      [input.idempotencyKey],
    );

    assert.equal(operations.rows[0].count, 1);
  });
});

test('user query returns accounts, balances and history', async () => {
  await withFixture(async (fixture) => {
    await fixture.fund(fixture.a, '12.34');

    success(
      await call(0, 'transfer', {
        fromAccountId: fixture.a,
        toAccountId: fixture.b,
        amount: '2.34',
        idempotencyKey: newKey(),
      }),
      'transfer',
    );

    const query = `
      query Wallet($name: String!) {
        user(name: $name) {
          name
          accounts {
            currency
            balance
            available
            transactions(limit: 2) {
              amount
              createdAt
            }
          }
        }
      }
    `;

    const responses = await Promise.all([
      graphql(0, query, { name: fixture.name }),
      graphql(1, query, { name: fixture.name }),
    ]);

    const first = success(responses[0], 'user');
    const second = success(responses[1], 'user');

    assert.deepEqual(first, second);
    assert.equal(first.name, fixture.name);

    assert.deepEqual(
      first.accounts.map((account) => ({
        currency: account.currency,
        balance: account.balance,
        available: account.available,
        amounts: account.transactions.map(
          (transaction) => transaction.amount,
        ),
      })),
      [
        {
          currency: 'USD',
          balance: '10.00',
          available: '10.00',
          amounts: ['2.34', '12.34'],
        },
        {
          currency: 'USD',
          balance: '2.34',
          available: '2.34',
          amounts: ['2.34'],
        },
        {
          currency: 'EUR',
          balance: '0.00',
          available: '0.00',
          amounts: [],
        },
      ],
    );

    for (const account of first.accounts) {
      for (const transaction of account.transactions) {
        assert.equal(
          new Date(transaction.createdAt).toISOString(),
          transaction.createdAt,
        );
      }
    }

    const names = [
      `missing-${newKey()}`,
      fixture.name.toUpperCase(),
    ];

    for (const name of names) {
      const response = await graphql(0, query, { name });

      assert.ok(
        !response.errors?.length,
        JSON.stringify(response.errors),
      );

      assert.equal(response.data.user, null);
    }

    const limited = success(
      await graphql(
        0,
        `query Wallet($name: String!) {
          user(name: $name) {
            accounts {
              balance
              transactions(limit: 1) {
                amount
              }
            }
          }
        }`,
        { name: fixture.name },
      ),
      'user',
    );

    assert.equal(limited.accounts[0].balance, '10.00');
    assert.deepEqual(
      limited.accounts[0].transactions,
      [{ amount: '2.34' }],
    );
  });
});


test('monthly stats respect UTC, currencies and transaction rules', async () => {
  await withFixture(async (fixture) => {
    const firstDeposit = await fixture.fund(
      fixture.a,
      '100.00',
    );

    const secondDeposit = await fixture.fund(
      fixture.a,
      '20.00',
    );

    const internalTransfer = success(
      await call(0, 'transfer', {
        fromAccountId: fixture.a,
        toAccountId: fixture.b,
        amount: '10.00',
        idempotencyKey: newKey(),
      }),
      'transfer',
    );

    const spending = success(
      await call(0, 'withdraw', {
        accountId: fixture.a,
        amount: '7.00',
        idempotencyKey: newKey(),
      }),
      'withdraw',
    );

    const refund = await fixture.fund(fixture.a, '3.00');

    const chargeback = success(
      await call(0, 'withdraw', {
        accountId: fixture.a,
        amount: '3.00',
        idempotencyKey: newKey(),
      }),
      'withdraw',
    );

    const euroDeposit = await fixture.fund(
      fixture.eur,
      '50.00',
    );

    const dates = [
      [
        firstDeposit.transactionId,
        '2026-01-31T23:30:00-05:00',
        null,
      ],
      [
        secondDeposit.transactionId,
        '2026-02-01T01:00:00+03:00',
        null,
      ],
      [
        internalTransfer.transactionId,
        '2026-02-02T10:00:00Z',
        null,
      ],
      [
        spending.transactionId,
        '2026-02-03T10:00:00Z',
        null,
      ],
      [
        refund.transactionId,
        '2026-02-04T10:00:00Z',
        spending.transactionId,
      ],
      [
        chargeback.transactionId,
        '2026-02-05T10:00:00Z',
        refund.transactionId,
      ],
      [
        euroDeposit.transactionId,
        '2026-02-06T10:00:00Z',
        null,
      ],
    ];

    await fixture.database.query('BEGIN');

    try {
      for (const [id, createdAt, parentId] of dates) {
        await fixture.database.query(
          `UPDATE transactions
           SET created_at = $2::timestamptz,
               parent_id = $3
           WHERE id = $1`,
          [id, createdAt, parentId],
        );
      }

      await fixture.database.query(
        `INSERT INTO transactions
           (account_from, amount, status, created_at)
         VALUES
           ($1, 999.00, 'FAILED', '2026-02-07T10:00:00Z'),
           ($1, 5.00, 'HELD', '2026-02-08T10:00:00Z')`,
        [fixture.a],
      );

      await fixture.database.query(
        'UPDATE accounts SET reserved = 5.00 WHERE id = $1',
        [fixture.a],
      );

      await fixture.database.query('COMMIT');
    } catch (error) {
      await fixture.database.query('ROLLBACK');
      throw error;
    }

    const query = `
      query Wallet($name: String!) {
        user(name: $name) {
          name
          accounts {
            currency
            balance
            available
            transactions(limit: 2) {
              amount
              createdAt
            }
          }
          monthlyStats {
            month
            currency
            income
            expense
            count
          }
        }
      }
    `;

    for (const replica of [0, 1]) {
      const user = success(
        await graphql(
          replica,
          query,
          { name: fixture.name },
        ),
        'user',
      );

      assert.deepEqual(user.monthlyStats, [
        {
          month: '2026-01',
          currency: 'USD',
          income: '20.00',
          expense: '0.00',
          count: 1,
        },
        {
          month: '2026-02',
          currency: 'EUR',
          income: '50.00',
          expense: '0.00',
          count: 1,
        },
        {
          month: '2026-02',
          currency: 'USD',
          income: '103.00',
          expense: '10.00',
          count: 4,
        },
      ]);

      assert.equal(user.accounts[0].balance, '103.00');
      assert.equal(user.accounts[0].available, '98.00');

      assert.deepEqual(
        user.accounts[0].transactions.map(
          (transaction) => transaction.amount,
        ),
        ['5.00', '999.00'],
      );
    }
  });
});


test('transaction aliases respect independent limits', async () => {
  await withFixture(async (fixture) => {
    await fixture.fund(fixture.a, '1.00');
    await fixture.fund(fixture.a, '2.00');

    const query = `
      query Wallet($name: String!) {
        user(name: $name) {
          accounts {
            latest: transactions(limit: 1) {
              amount
            }
            recent: transactions(limit: 2) {
              amount
            }
          }
        }
      }
    `;

    for (const replica of [0, 1]) {
      const user = success(
        await graphql(
          replica,
          query,
          { name: fixture.name },
        ),
        'user',
      );

      assert.deepEqual(
        user.accounts[0].latest,
        [{ amount: '2.00' }],
      );

      assert.deepEqual(
        user.accounts[0].recent,
        [
          { amount: '2.00' },
          { amount: '1.00' },
        ],
      );

      assert.deepEqual(user.accounts[1].latest, []);
      assert.deepEqual(user.accounts[1].recent, []);
      assert.deepEqual(user.accounts[2].latest, []);
      assert.deepEqual(user.accounts[2].recent, []);
    }
  });
});