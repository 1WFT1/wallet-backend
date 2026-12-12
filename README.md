# Wallet

GraphQL wallet API built with NestJS, Prisma and PostgreSQL.

The application supports balance queries, transaction history, monthly
statistics, deposits, withdrawals and transfers. Docker Compose runs
two application replicas behind nginx.

## Requirements

- Docker Engine or Docker Desktop with Linux containers.
- Docker Compose 2.24.4 or newer.
- Ports 3000 and 5432 available on the host.
- Node.js 24.15 or newer within the 24.x release line for local development.
- GNU Make is optional.

Application dependencies are installed inside Docker during the image
build. A host Node.js installation is not required to start the API
through Docker Compose.

## Start

From the repository root:

```bash
docker compose up --build -d
```

Alternatively, with GNU Make:

```bash
make up
```

Compose starts PostgreSQL, applies migrations and starts two application
replicas. nginx starts after both replicas pass their healthchecks.

GraphQL endpoint:

```text
http://localhost:3000/graphql
```

Check container status:

```bash
docker compose ps -a
```

The migration container should show `Exited (0)`. This is expected:
it completes its work before the application replicas start.

View logs:

```bash
docker compose logs -f
```

Stop the application:

```bash
docker compose down
```

Database data is preserved by ordinary shutdown and startup commands.
The Compose configuration contains local demonstration credentials.

## Tests

With Docker running, execute:

```bash
npm test
```

The command builds the application and creates an isolated Compose
project with a fresh PostgreSQL database and two application replicas.
Test users and accounts are created independently of the initial dataset.

The suite covers:

- amount validation;
- sequential and concurrent idempotent requests;
- concurrent withdrawals and prevention of overdrafts;
- outgoing reserves;
- opposite transfers;
- rollback after an injected database failure;
- user queries and transaction history;
- UTC monthly statistics and separate currencies;
- independent transaction limits through GraphQL aliases.

After completion, the test project and its database volume are removed.
Existing application projects and their database volumes are preserved.

Additional local checks:

```bash
npm ci
npm run lint
npm run build
npm audit
```

The lint command may apply automatic fixes.

## Query behavior

User names are matched exactly and case-sensitively. An unknown name
returns `null`. An ambiguous name produces an error.

Money values are stored as PostgreSQL `NUMERIC(18, 2)` and returned as
decimal strings.

- `balance` is the posted account balance.
- `available` equals `balance - reserved`.
- Incoming holds are not spendable.
- Failed transactions do not change the posted balance.

For the initial dataset, a completed or failed child closes the entire
parent hold. Partial completion releases the unused remainder.
This is an explicit interpretation of the supplied transaction data.

Transaction history includes all statuses. Amounts are the original
positive transaction amounts, rather than signed account movements.
History must therefore not be summed directly to calculate a balance.

History is ordered by creation time descending, then ID descending.
The default limit is 50; accepted limits range from 1 to 100:

```graphql
query {
  user(name: "Alice") {
    name
    accounts {
      currency
      balance
      available
      transactions(limit: 10) {
        amount
        createdAt
      }
    }
  }
}
```

The current history API returns the newest records up to the requested
limit; it does not expose cursor pagination. History limits do not
restrict balance calculations or monthly statistics.

## Monthly statistics

Statistics include only completed movements and are grouped by UTC
month and currency.

- Own-account transfers are excluded.
- Refunds are income in their posting month.
- Chargebacks are expenses in their posting month.
- `count` is the number of included transaction records.
- Months without included movements are omitted.
- Different currencies are never added together.

The additional `currency` field identifies each statistics group.
Clients should request it when a user has accounts in multiple currencies.

## Mutations

Amounts must be positive decimal strings with at most two decimal places.
Examples below change database contents. The saved query results later
in this README were captured before mutation tests.

### Deposit

Account 104 is Alice's GBP account in the initial dataset.

```graphql
mutation {
  deposit(input: {
    accountId: 104
    amount: "10.25"
    idempotencyKey: "readme-deposit-104-001"
  }) {
    transactionId
    accountId
    amount
    createdAt
  }
}
```

### Withdrawal

Run after the deposit example when using the initial dataset.

```graphql
mutation {
  withdraw(input: {
    accountId: 104
    amount: "4.00"
    idempotencyKey: "readme-withdrawal-104-001"
  }) {
    transactionId
    accountId
    amount
    createdAt
  }
}
```

Withdrawals check available funds, including existing outgoing reserves.

### Transfer

Accounts 101 and 201 are USD accounts belonging to Alice and Bob.

```graphql
mutation {
  transfer(input: {
    fromAccountId: 101
    toAccountId: 201
    amount: "25.00"
    idempotencyKey: "readme-transfer-101-201-001"
  }) {
    transactionId
    fromAccountId
    toAccountId
    amount
    createdAt
  }
}
```

Transfers require different accounts with the same currency.
Currency conversion is not supported.

## Idempotency and concurrency

Every monetary mutation requires an `idempotencyKey`.

Keys contain 1–128 ASCII letters, digits, underscores or hyphens.
They are globally unique across monetary operations.

- Use a new key for a new operation.
- Retry an operation using its original key.
- The same key and equivalent parameters return the original result.
- Reusing a successful key with different parameters produces `CONFLICT`.
- Amounts such as `"100"` and `"100.00"` are normalized equivalently.
- A failed operation does not reserve the key as a successful result.

Coordination is performed in PostgreSQL and works across both replicas.
Account balance changes, transaction records and idempotency records
are committed atomically.

## Scope and limitations

This repository implements a technical assessment wallet API.
Authentication, account ownership authorization and external payment
confirmation are not implemented. Monetary mutations assume a trusted caller.

The API should not be exposed as a real-money service without adding
those controls and the required deployment security and operational
processes.

Dedicated public mutations for creating, settling or cancelling holds
are not implemented. Existing holds from the supplied dataset are
included in available-balance calculations.

See [DECISIONS.md](DECISIONS.md) for implementation choices and assumptions.


## Query.user results

Results from the initial dataset, before mutation tests.
Monthly statistics are grouped by UTC month and currency.
Money amounts are returned as decimal strings.

```graphql
query Wallet($name: String!) {
  user(name: $name) {
    name
    accounts {
      currency
      balance
      available
      transactions {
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
```

### Alice

```json
{
    "data":  {
                 "user":  {
                              "name":  "Alice",
                              "accounts":  [
                                               {
                                                   "currency":  "USD",
                                                   "balance":  "5723.68",
                                                   "available":  "5423.68",
                                                   "transactions":  [
                                                                        {
                                                                            "amount":  "9.97",
                                                                            "createdAt":  "2026-12-01T08:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "200.00",
                                                                            "createdAt":  "2026-04-01T12:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "500.00",
                                                                            "createdAt":  "2026-03-20T12:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "2500.10",
                                                                            "createdAt":  "2026-03-12T09:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "1000.00",
                                                                            "createdAt":  "2026-03-10T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "25.00",
                                                                            "createdAt":  "2026-03-09T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "25.00",
                                                                            "createdAt":  "2026-03-08T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "64.50",
                                                                            "createdAt":  "2026-03-07T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "80.00",
                                                                            "createdAt":  "2026-03-06T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "300.00",
                                                                            "createdAt":  "2026-03-05T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "100.00",
                                                                            "createdAt":  "2026-02-28T22:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "1100.00",
                                                                            "createdAt":  "2026-02-20T12:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "75.25",
                                                                            "createdAt":  "2026-02-15T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "150.00",
                                                                            "createdAt":  "2026-02-14T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "33.33",
                                                                            "createdAt":  "2026-02-12T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "33.33",
                                                                            "createdAt":  "2026-02-11T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "33.33",
                                                                            "createdAt":  "2026-02-10T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "49.99",
                                                                            "createdAt":  "2026-02-03T11:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "12.34",
                                                                            "createdAt":  "2026-02-01T04:30:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.30",
                                                                            "createdAt":  "2026-02-01T00:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "20.00",
                                                                            "createdAt":  "2026-01-31T23:59:59.999Z"
                                                                        },
                                                                        {
                                                                            "amount":  "50.00",
                                                                            "createdAt":  "2026-01-25T11:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "199.99",
                                                                            "createdAt":  "2026-01-20T14:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "2500.10",
                                                                            "createdAt":  "2026-01-15T09:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "1000.00",
                                                                            "createdAt":  "2026-01-10T12:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "45.67",
                                                                            "createdAt":  "2026-01-06T03:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "45.67",
                                                                            "createdAt":  "2026-01-05T18:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.20",
                                                                            "createdAt":  "2026-01-02T10:05:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.10",
                                                                            "createdAt":  "2026-01-02T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "2500.10",
                                                                            "createdAt":  "2025-12-15T09:00:00.000Z"
                                                                        }
                                                                    ]
                                               },
                                               {
                                                   "currency":  "USD",
                                                   "balance":  "501.23",
                                                   "available":  "301.23",
                                                   "transactions":  [
                                                                        {
                                                                            "amount":  "200.00",
                                                                            "createdAt":  "2026-04-01T12:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "500.00",
                                                                            "createdAt":  "2026-03-20T12:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "1.23",
                                                                            "createdAt":  "2026-02-01T00:00:01.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "1000.00",
                                                                            "createdAt":  "2026-01-10T12:00:00.000Z"
                                                                        }
                                                                    ]
                                               },
                                               {
                                                   "currency":  "EUR",
                                                   "balance":  "972.62",
                                                   "available":  "972.62",
                                                   "transactions":  [
                                                                        {
                                                                            "amount":  "500.00",
                                                                            "createdAt":  "2026-04-02T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.10",
                                                                            "createdAt":  "2026-03-26T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.70",
                                                                            "createdAt":  "2026-03-25T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "19.99",
                                                                            "createdAt":  "2026-03-03T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "19.99",
                                                                            "createdAt":  "2026-02-24T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "19.99",
                                                                            "createdAt":  "2026-02-23T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "19.99",
                                                                            "createdAt":  "2026-02-22T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "1012.00",
                                                                            "createdAt":  "2026-02-20T12:00:00.000Z"
                                                                        }
                                                                    ]
                                               },
                                               {
                                                   "currency":  "GBP",
                                                   "balance":  "0.00",
                                                   "available":  "0.00",
                                                   "transactions":  [

                                                                    ]
                                               }
                                           ],
                              "monthlyStats":  [
                                                   {
                                                       "month":  "2025-12",
                                                       "currency":  "USD",
                                                       "income":  "2500.10",
                                                       "expense":  "0.00",
                                                       "count":  1
                                                   },
                                                   {
                                                       "month":  "2026-01",
                                                       "currency":  "USD",
                                                       "income":  "2550.40",
                                                       "expense":  "265.66",
                                                       "count":  7
                                                   },
                                                   {
                                                       "month":  "2026-02",
                                                       "currency":  "EUR",
                                                       "income":  "1012.00",
                                                       "expense":  "59.97",
                                                       "count":  4
                                                   },
                                                   {
                                                       "month":  "2026-02",
                                                       "currency":  "USD",
                                                       "income":  "226.77",
                                                       "expense":  "1212.33",
                                                       "count":  10
                                                   },
                                                   {
                                                       "month":  "2026-03",
                                                       "currency":  "EUR",
                                                       "income":  "20.69",
                                                       "expense":  "0.10",
                                                       "count":  3
                                                   },
                                                   {
                                                       "month":  "2026-03",
                                                       "currency":  "USD",
                                                       "income":  "2500.10",
                                                       "expense":  "64.50",
                                                       "count":  2
                                                   },
                                                   {
                                                       "month":  "2026-12",
                                                       "currency":  "USD",
                                                       "income":  "0.00",
                                                       "expense":  "9.97",
                                                       "count":  1
                                                   }
                                               ]
                          }
             }
}
```

### Bob

```json
{
    "data":  {
                 "user":  {
                              "name":  "Bob",
                              "accounts":  [
                                               {
                                                   "currency":  "USD",
                                                   "balance":  "620.57",
                                                   "available":  "560.57",
                                                   "transactions":  [
                                                                        {
                                                                            "amount":  "400.00",
                                                                            "createdAt":  "2026-04-20T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "400.00",
                                                                            "createdAt":  "2026-04-05T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "10.00",
                                                                            "createdAt":  "2026-03-19T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "60.00",
                                                                            "createdAt":  "2026-03-18T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.10",
                                                                            "createdAt":  "2026-03-17T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.10",
                                                                            "createdAt":  "2026-03-16T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.10",
                                                                            "createdAt":  "2026-03-15T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "400.00",
                                                                            "createdAt":  "2026-03-10T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "88.88",
                                                                            "createdAt":  "2026-03-01T07:59:59.999Z"
                                                                        },
                                                                        {
                                                                            "amount":  "500.00",
                                                                            "createdAt":  "2026-02-18T12:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "75.25",
                                                                            "createdAt":  "2026-02-15T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "150.00",
                                                                            "createdAt":  "2026-02-14T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "125.00",
                                                                            "createdAt":  "2026-02-02T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "250.00",
                                                                            "createdAt":  "2026-01-20T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "1800.00",
                                                                            "createdAt":  "2026-01-15T09:00:00.000Z"
                                                                        }
                                                                    ]
                                               },
                                               {
                                                   "currency":  "EUR",
                                                   "balance":  "309.40",
                                                   "available":  "309.40",
                                                   "transactions":  [
                                                                        {
                                                                            "amount":  "0.10",
                                                                            "createdAt":  "2026-03-26T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "0.70",
                                                                            "createdAt":  "2026-03-25T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "50.00",
                                                                            "createdAt":  "2026-03-01T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "200.00",
                                                                            "createdAt":  "2026-02-19T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "460.00",
                                                                            "createdAt":  "2026-02-18T12:00:00.000Z"
                                                                        }
                                                                    ]
                                               },
                                               {
                                                   "currency":  "EUR",
                                                   "balance":  "150.00",
                                                   "available":  "116.67",
                                                   "transactions":  [
                                                                        {
                                                                            "amount":  "100.00",
                                                                            "createdAt":  "2026-03-04T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "33.33",
                                                                            "createdAt":  "2026-03-02T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "50.00",
                                                                            "createdAt":  "2026-03-01T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "200.00",
                                                                            "createdAt":  "2026-02-19T10:00:00.000Z"
                                                                        }
                                                                    ]
                                               }
                                           ],
                              "monthlyStats":  [
                                                   {
                                                       "month":  "2026-01",
                                                       "currency":  "USD",
                                                       "income":  "1800.00",
                                                       "expense":  "250.00",
                                                       "count":  2
                                                   },
                                                   {
                                                       "month":  "2026-02",
                                                       "currency":  "EUR",
                                                       "income":  "460.00",
                                                       "expense":  "0.00",
                                                       "count":  1
                                                   },
                                                   {
                                                       "month":  "2026-02",
                                                       "currency":  "USD",
                                                       "income":  "125.00",
                                                       "expense":  "575.25",
                                                       "count":  3
                                                   },
                                                   {
                                                       "month":  "2026-03",
                                                       "currency":  "EUR",
                                                       "income":  "0.10",
                                                       "expense":  "0.70",
                                                       "count":  2
                                                   },
                                                   {
                                                       "month":  "2026-03",
                                                       "currency":  "USD",
                                                       "income":  "10.00",
                                                       "expense":  "489.18",
                                                       "count":  6
                                                   },
                                                   {
                                                       "month":  "2026-04",
                                                       "currency":  "USD",
                                                       "income":  "400.00",
                                                       "expense":  "400.00",
                                                       "count":  2
                                                   }
                                               ]
                          }
             }
}
```

### Charlie

```json
{
    "data":  {
                 "user":  {
                              "name":  "Charlie",
                              "accounts":  [
                                               {
                                                   "currency":  "USD",
                                                   "balance":  "1047.23",
                                                   "available":  "1047.23",
                                                   "transactions":  [
                                                                        {
                                                                            "amount":  "5000.00",
                                                                            "createdAt":  "2026-03-03T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "120.00",
                                                                            "createdAt":  "2026-03-02T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "120.00",
                                                                            "createdAt":  "2026-02-06T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "120.00",
                                                                            "createdAt":  "2026-02-05T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "125.00",
                                                                            "createdAt":  "2026-02-02T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "77.77",
                                                                            "createdAt":  "2026-01-22T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "250.00",
                                                                            "createdAt":  "2026-01-20T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "1000.00",
                                                                            "createdAt":  "2026-01-01T01:00:00.000Z"
                                                                        }
                                                                    ]
                                               },
                                               {
                                                   "currency":  "GBP",
                                                   "balance":  "0.00",
                                                   "available":  "0.00",
                                                   "transactions":  [
                                                                        {
                                                                            "amount":  "300.00",
                                                                            "createdAt":  "2026-03-05T10:00:00.000Z"
                                                                        },
                                                                        {
                                                                            "amount":  "300.00",
                                                                            "createdAt":  "2026-03-04T10:00:00.000Z"
                                                                        }
                                                                    ]
                                               }
                                           ],
                              "monthlyStats":  [
                                                   {
                                                       "month":  "2026-01",
                                                       "currency":  "USD",
                                                       "income":  "1250.00",
                                                       "expense":  "77.77",
                                                       "count":  3
                                                   },
                                                   {
                                                       "month":  "2026-02",
                                                       "currency":  "USD",
                                                       "income":  "0.00",
                                                       "expense":  "245.00",
                                                       "count":  2
                                                   },
                                                   {
                                                       "month":  "2026-03",
                                                       "currency":  "USD",
                                                       "income":  "120.00",
                                                       "expense":  "0.00",
                                                       "count":  1
                                                   }
                                               ]
                          }
             }
}
```
