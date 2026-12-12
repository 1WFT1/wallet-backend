import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const endpoints = [
  'http://app1:3000/graphql',
  'http://app2:3000/graphql',
];

async function request(endpoint, query, variables = {}) {
  const response = await fetch(endpoint, {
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

async function readAccount(endpoint) {
  const body = await request(
    endpoint,
    `query {
      user(name: "Alice") {
        accounts {
          currency
          balance
          available
        }
      }
    }`,
  );

  assert.ok(!body.errors?.length, JSON.stringify(body.errors));

  const accounts = body.data.user.accounts.filter(
    (account) => account.currency === 'GBP',
  );

  assert.equal(accounts.length, 1);

  return accounts[0];
}

function toMinorUnits(value) {
  assert.match(value, /^\d+\.\d{2}$/);
  return BigInt(value.replace('.', ''));
}

const before = await readAccount(endpoints[0]);

assert.ok(
  toMinorUnits(before.available) > 0n,
  'The test requires a positive available balance',
);

const mutation = `
  mutation Withdraw($input: WithdrawalInput!) {
    withdraw(input: $input) {
      transactionId
      accountId
      amount
    }
  }
`;

const results = await Promise.all(
  endpoints.map((endpoint) =>
    request(endpoint, mutation, {
      input: {
        accountId: 104,
        amount: before.available,
        idempotencyKey: `concurrent-withdrawal-${randomUUID()}`,
      },
    }),
  ),
);

const successful = results.filter(
  (body) => body.data?.withdraw,
);

const rejected = results.filter(
  (body) => body.errors?.length,
);

assert.equal(successful.length, 1);
assert.equal(rejected.length, 1);

assert.ok(!successful[0].errors?.length);

assert.equal(
  successful[0].data.withdraw.amount,
  before.available,
);

assert.equal(
  rejected[0].errors[0].extensions.code,
  'CONFLICT',
);

assert.equal(
  rejected[0].errors[0].message,
  'Insufficient available funds',
);

const after = await Promise.all(
  endpoints.map(readAccount),
);

const expectedBalance =
  toMinorUnits(before.balance) -
  toMinorUnits(before.available);

for (const account of after) {
  assert.equal(
    toMinorUnits(account.balance),
    expectedBalance,
  );

  assert.equal(toMinorUnits(account.available), 0n);
}

console.log(
  JSON.stringify(
    {
      result: 'PASS',
      balanceBefore: before.balance,
      withdrawalAmount: before.available,
      successfulOperations: successful.length,
      rejectedOperations: rejected.length,
      balancesAfter: after.map((account) => account.balance),
    },
    null,
    2,
  ),
);