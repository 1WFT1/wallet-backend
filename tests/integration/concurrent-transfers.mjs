import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const database = new pg.Client({
  connectionString: process.env.DATABASE_URL,
});

function toMinorUnits(value) {
  assert.match(value, /^-?\d+\.\d{2}$/);
  return BigInt(value.replace('.', ''));
}

async function readAccounts() {
  const result = await database.query(
    `SELECT id, currency, balance, reserved
     FROM accounts
     WHERE id IN (101, 201)
     ORDER BY id`,
  );

  assert.equal(result.rows.length, 2);

  return new Map(
    result.rows.map((account) => [account.id, account]),
  );
}

async function transfer(endpoint, input) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      query: `
        mutation Transfer($input: TransferInput!) {
          transfer(input: $input) {
            transactionId
            fromAccountId
            toAccountId
            amount
            createdAt
          }
        }
      `,
      variables: { input },
    }),
    signal: AbortSignal.timeout(20000),
  });

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.ok(
    !body.errors?.length,
    JSON.stringify(body.errors),
  );

  assert.ok(body.data?.transfer);

  return body.data.transfer;
}

await database.connect();

try {
  const before = await readAccounts();

  const source = before.get(101);
  const destination = before.get(201);

  assert.equal(source.currency, 'USD');
  assert.equal(destination.currency, 'USD');

  assert.ok(
    toMinorUnits(source.balance) -
      toMinorUnits(source.reserved) >= 1000n,
    'Account 101 requires at least 10.00 available',
  );

  assert.ok(
    toMinorUnits(destination.balance) -
      toMinorUnits(destination.reserved) >= 400n,
    'Account 201 requires at least 4.00 available',
  );

  const runId = randomUUID();

  const forwardInput = {
    fromAccountId: 101,
    toAccountId: 201,
    amount: '10.00',
    idempotencyKey: `opposite-forward-${runId}`,
  };

  const reverseInput = {
    fromAccountId: 201,
    toAccountId: 101,
    amount: '4.00',
    idempotencyKey: `opposite-reverse-${runId}`,
  };

  const [forward, reverse] = await Promise.all([
    transfer(
      'http://app1:3000/graphql',
      forwardInput,
    ),
    transfer(
      'http://app2:3000/graphql',
      reverseInput,
    ),
  ]);

  assert.equal(forward.fromAccountId, 101);
  assert.equal(forward.toAccountId, 201);
  assert.equal(forward.amount, '10.00');

  assert.equal(reverse.fromAccountId, 201);
  assert.equal(reverse.toAccountId, 101);
  assert.equal(reverse.amount, '4.00');

  assert.notEqual(
    forward.transactionId,
    reverse.transactionId,
  );

  const after = await readAccounts();

  const sourceAfter = after.get(101);
  const destinationAfter = after.get(201);

  assert.equal(
    toMinorUnits(sourceAfter.balance),
    toMinorUnits(source.balance) - 1000n + 400n,
  );

  assert.equal(
    toMinorUnits(destinationAfter.balance),
    toMinorUnits(destination.balance) + 1000n - 400n,
  );

  assert.equal(sourceAfter.reserved, source.reserved);
  assert.equal(
    destinationAfter.reserved,
    destination.reserved,
  );

  const totalBefore =
    toMinorUnits(source.balance) +
    toMinorUnits(destination.balance);

  const totalAfter =
    toMinorUnits(sourceAfter.balance) +
    toMinorUnits(destinationAfter.balance);

  assert.equal(totalAfter, totalBefore);

  const recorded = await database.query(
    `SELECT idempotency_key, transaction_id
     FROM wallet_operations
     WHERE idempotency_key IN ($1, $2)`,
    [
      forwardInput.idempotencyKey,
      reverseInput.idempotencyKey,
    ],
  );

  assert.equal(recorded.rows.length, 2);

  const recordedTransactions = new Map(
    recorded.rows.map((operation) => [
      operation.idempotency_key,
      operation.transaction_id,
    ]),
  );

  assert.equal(
    recordedTransactions.get(forwardInput.idempotencyKey),
    forward.transactionId,
  );

  assert.equal(
    recordedTransactions.get(reverseInput.idempotencyKey),
    reverse.transactionId,
  );

  console.log(
    JSON.stringify(
      {
        result: 'PASS',
        forwardTransactionId: forward.transactionId,
        reverseTransactionId: reverse.transactionId,
        balancesBefore: {
          101: source.balance,
          201: destination.balance,
        },
        balancesAfter: {
          101: sourceAfter.balance,
          201: destinationAfter.balance,
        },
        totalPreserved: true,
        reservesPreserved: true,
      },
      null,
      2,
    ),
  );
} finally {
  await database.end();
}