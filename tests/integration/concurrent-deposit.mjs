import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const endpoints = [
  'http://app1:3000/graphql',
  'http://app2:3000/graphql',
];

async function graphql(endpoint, query, variables = {}) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20000),
  });

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.ok(
    !body.errors?.length,
    JSON.stringify(body.errors),
  );

  assert.ok(body.data);

  return body.data;
}

async function readBalance(endpoint) {
  const data = await graphql(
    endpoint,
    `query {
      user(name: "Alice") {
        accounts {
          currency
          balance
        }
      }
    }`,
  );

  const accounts = data.user.accounts.filter(
    (account) => account.currency === 'GBP',
  );

  assert.equal(accounts.length, 1);

  return accounts[0].balance;
}

function toMinorUnits(value) {
  assert.match(value, /^\d+\.\d{2}$/);

  return BigInt(value.replace('.', ''));
}

const before = await readBalance(endpoints[0]);
const key = `concurrent-deposit-${randomUUID()}`;

const mutation = `
  mutation Deposit($input: DepositInput!) {
    deposit(input: $input) {
      transactionId
      accountId
      amount
      createdAt
    }
  }
`;

const variables = {
  input: {
    accountId: 104,
    amount: '1.00',
    idempotencyKey: key,
  },
};

const results = await Promise.all(
  endpoints.map((endpoint) =>
    graphql(endpoint, mutation, variables),
  ),
);

assert.deepEqual(
  results[0].deposit,
  results[1].deposit,
);

const balances = await Promise.all(
  endpoints.map(readBalance),
);

const expected = toMinorUnits(before) + 100n;

for (const balance of balances) {
  assert.equal(toMinorUnits(balance), expected);
}

console.log(
  JSON.stringify(
    {
      result: 'PASS',
      idempotencyKey: key,
      transactionId: results[0].deposit.transactionId,
      balanceBefore: before,
      balancesAfter: balances,
    },
    null,
    2,
  ),
);