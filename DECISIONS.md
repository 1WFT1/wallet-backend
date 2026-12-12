# Decisions

Why this project is built the way it is, in the owner's own words. Each
`<!-- OWNER: ... -->` block is for you to replace with your answer.


## Money type

Chosen: Money values use Prisma `Decimal` / PostgreSQL
`NUMERIC(18, 2)` and are returned as decimal strings
(`prisma/schema.prisma`, `src/wallet/types/`).

Decimal arithmetic avoids the binary floating-point rounding errors that
are unsuitable for monetary calculations. NUMERIC(18, 2) provides exact
storage with two decimal places. Input amounts are validated before they
are converted to Decimal; excessive decimal places are rejected rather
than silently rounded.

The API returns amounts as strings to preserve decimal precision and
formatting. For example, the README contains "0.30" rather than the JSON
number 0.3. Returning numbers would require clients to handle the
limitations of their numeric types.


## Primary keys and seed data

Chosen: `SERIAL` IDs with sequence synchronization after seed data
(`prisma/migrations/20261211190100_sync_id_sequences/migration.sql`,
`prisma/migrations/20261211210100_sync_id_sequences/migration.sql`).

The seed migrations insert explicit IDs, which do not advance PostgreSQL
SERIAL sequences. Without synchronization, a later insert could receive
an ID that is already occupied.

A separate migration sets each sequence to the maximum existing ID.
The next generated IDs after the initial dataset are 11 for users,
1002 for accounts and 71 for transactions. Two identical synchronization
migrations remain in the history because both were already applied;
removing either would break migration history consistency.


## Balance and available

Chosen: Stored account balances and outgoing reserves;
`available = balance - reserved`. A completed or failed child closes
the entire parent hold
(`prisma/schema.prisma`,
`prisma/migrations/20261211193147_account_balances_and_idempotency/migration.sql`,
`src/wallet/services/`).

Completed incoming transactions increase the balance, and completed
outgoing transactions decrease it. FAILED transactions do not change
the balance. Incoming HELD transactions are not spendable.

Available funds equal the stored balance minus active outgoing reserves.
For the initial dataset, a COMPLETED or FAILED child closes the entire
parent hold. This is an explicit assumption because the assignment does
not fully define hold settlement rules.

For example, hold 23 reserves 80.00 and transaction 24 completes 64.50.
The completed amount reduces the balance, while the remaining 15.50 is
released. Hold 22 remains active and reserves 300.00. Transaction 26
closes hold 25 without a completed debit.

Balances and reserves are initialized from transaction history.
Public deposit, withdrawal and transfer mutations update balances and
write transaction records atomically. Dedicated hold lifecycle mutations
are not exposed by this API.


## Monthly stats

Chosen: PostgreSQL aggregation of completed external movements,
grouped by UTC month and currency. Own-account transfers are excluded;
refunds are income and chargebacks are expenses in their posting month
(`src/wallet/services/monthly-stats.service.ts`).

Months are determined in UTC and formatted as YYYY-MM. Only COMPLETED
transactions are included. Transfers between accounts belonging to the
same user are excluded from income, expense and count.

Refunds are incoming movements in the month they are posted.
Chargebacks are outgoing movements in their posting month. Earlier
months are not rewritten. A parent_id does not by itself exclude an
operation from the statistics.

Statistics are grouped by both month and currency. No exchange rate is
assumed, and amounts in different currencies are never added together.
The additional currency field identifies each group. Count is the
number of included transaction records in that group. Months without
included movements are omitted.


## Mutations and concurrency

Chosen: Atomic PostgreSQL transactions, account row locks,
ascending account-ID lock order for transfers, and database-backed
idempotency with transaction-scoped advisory locks
(`src/wallet/services/idempotency.service.ts`,
`src/wallet/services/deposit.service.ts`,
`src/wallet/services/withdrawal.service.ts`,
`src/wallet/services/transfer.service.ts`).

Each monetary mutation runs in a PostgreSQL transaction. Account rows
are locked before balances are checked or changed. Transfers lock both
accounts in ascending ID order to avoid opposite transfers acquiring
the same locks in conflicting orders.

Withdrawals and transfers check balance minus reserved, not balance
alone. Balance updates, the transaction record and the idempotency
record are committed together or rolled back together.

Requests with the same idempotency key acquire the same
transaction-scoped advisory lock. After acquiring it, the service checks
for an existing result. Matching parameters return the original result;
different parameters produce a conflict. The fingerprint includes the
operation type, account IDs and normalized amount.

This coordination happens in PostgreSQL and works across application
replicas. Integration tests exercise concurrent deposits, withdrawals,
opposite transfers and rollback after an injected database failure.


## Nested data in GraphQL

Chosen: Field resolvers with request-scoped DataLoader batching
for transaction history; balances are read from accounts and monthly
statistics are aggregated in SQL
(`src/wallet/resolvers/`,
`src/wallet/loaders/account-transactions.loader.ts`,
`src/wallet/services/wallet-query.service.ts`,
`src/wallet/services/monthly-stats.service.ts`).

Field resolvers load nested data only when requested. A user lookup
does not automatically load accounts, transaction history or statistics.

For a single README wallet query without transactions, the application
performs three database queries: one user lookup, one account lookup
and one monthly-statistics aggregation.

Transaction history uses a request-scoped DataLoader. Account IDs and
limits are collected into batches, with one SQL query per batch.
The cache key includes both account ID and limit so aliases requesting
different limits cannot share an incorrect result. Batches contain at
most 100 keys.

History is ordered by created_at descending and then ID descending.
The default limit is 50 and the maximum is 100. Limiting history does not
limit the balance or monthly statistics. The loader cache is discarded
after the GraphQL request and is not shared between replicas.


## Database initialization

Chosen: A separate Compose migration service runs `prisma migrate deploy`
before either application replica starts
(`docker-compose.yml`, `Dockerfile`).

Docker Compose starts PostgreSQL and waits for its healthcheck.
A separate migration service then runs prisma migrate deploy.
Both application replicas wait for that service to complete successfully.

Application replicas do not run migrations independently.
Prisma records applied migrations in the database, so subsequent
migration runs skip completed migrations.

For another deployment environment, the same ordering should be
implemented with a controlled migration job before application rollout.
A single Compose migration service is deployment coordination, not a
general guarantee of exactly-once execution across independent deployments.


## Dockerfile

Chosen: Multi-stage Node.js 24 Alpine images, with separate migration
and runtime targets. The runtime contains compiled code and production
dependencies and runs as the non-root `node` user
(`Dockerfile`).

The image is built in multiple stages. The build stage installs locked
dependencies, generates Prisma Client inside Linux and compiles the
application. The migration target retains Prisma CLI and migration files.

The runtime target contains compiled application code, package metadata
and production dependencies. Development dependencies and source files
are not copied into the runtime target. The application runs as the
non-root node user.

Docker build context exclusions prevent local node_modules, build
output and environment secrets from being copied into the build.

The local runtime image size is 168,123,041 bytes (160.3 MiB).
A measured startup with a fresh database took 13.8 seconds on the
development machine using Docker Desktop with WSL 2.

This measurement includes database initialization, migrations and both
application replicas becoming healthy. It excludes image builds,
image downloads and nginx startup. Healthcheck intervals contribute
to the measured time.


## Template conventions

Chosen: Strict TypeScript and English code/documentation.
The implementation uses a modular monolith, Decimal money,
database locking, request-scoped history loading, a separate migration
service, and Node.js integration tests
(`tsconfig.json`, `src/wallet/`, `Dockerfile`,
`docker-compose.yml`, `tests/`).

Strict TypeScript and English code and documentation are retained.
The implementation deliberately changes several template conventions.

A modular monolith keeps the wallet within one deployment unit instead
of introducing TCP microservices and CQRS for this assignment.
Decimal replaces floating-point money. PostgreSQL locks replace
in-process account locks, which cannot coordinate separate replicas.
Balance caching across requests is avoided.

Transaction history uses field resolvers and request-scoped batching
instead of loading the complete aggregate for every query.
Migrations run in a separate service, and the runtime image is separated
from the migration toolchain.

Tests use the built-in Node.js test runner rather than Jest.
They exercise real PostgreSQL and two application replicas in an
isolated Compose project with their own fixtures.


## What I delegated

Chosen: _not decided yet_

<!-- OWNER: what you wrote or decided yourself, what you delegated to a
tool, and how you checked the result -->
