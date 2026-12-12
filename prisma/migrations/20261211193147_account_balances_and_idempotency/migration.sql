BEGIN;

-- CreateEnum
CREATE TYPE "wallet_operation_type" AS ENUM ('DEPOSIT', 'WITHDRAWAL', 'TRANSFER');

-- DropForeignKey
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_account_from_fkey";

-- DropForeignKey
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_account_to_fkey";

-- DropForeignKey
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_parent_id_fkey";

-- AlterTable
ALTER TABLE "accounts" ADD COLUMN     "balance" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "reserved" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "wallet_operations" (
    "idempotency_key" VARCHAR(128) NOT NULL,
    "type" "wallet_operation_type" NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "transaction_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_operations_pkey" PRIMARY KEY ("idempotency_key")
);

-- CreateIndex
CREATE UNIQUE INDEX "wallet_operations_transaction_id_key" ON "wallet_operations"("transaction_id");

-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE INDEX "transactions_account_from_created_at_id_idx" ON "transactions"("account_from", "created_at", "id");

-- CreateIndex
CREATE INDEX "transactions_account_to_created_at_id_idx" ON "transactions"("account_to", "created_at", "id");

-- CreateIndex
CREATE INDEX "transactions_parent_id_idx" ON "transactions"("parent_id");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_from_fkey" FOREIGN KEY ("account_from") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_to_fkey" FOREIGN KEY ("account_to") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_operations" ADD CONSTRAINT "wallet_operations_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Restore posted balances from completed transactions.
UPDATE "accounts" AS a
SET "balance" =
  COALESCE(
    (
      SELECT SUM(t."amount")
      FROM "transactions" AS t
      WHERE t."account_to" = a."id"
        AND t."status" = 'COMPLETED'
    ),
    0
  )
  -
  COALESCE(
    (
      SELECT SUM(t."amount")
      FROM "transactions" AS t
      WHERE t."account_from" = a."id"
        AND t."status" = 'COMPLETED'
    ),
    0
  );

-- Restore active outgoing holds.
-- A completed or failed child closes the entire hold.
UPDATE "accounts" AS a
SET "reserved" = COALESCE(
  (
    SELECT SUM(h."amount")
    FROM "transactions" AS h
    WHERE h."account_from" = a."id"
      AND h."status" = 'HELD'
      AND NOT EXISTS (
        SELECT 1
        FROM "transactions" AS child
        WHERE child."parent_id" = h."id"
          AND child."status" IN ('COMPLETED', 'FAILED')
      )
  ),
  0
);

COMMIT;