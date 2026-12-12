BEGIN;

ALTER TABLE accounts
  ADD CONSTRAINT accounts_balance_nonnegative
    CHECK (balance >= 0),
  ADD CONSTRAINT accounts_reserved_nonnegative
    CHECK (reserved >= 0),
  ADD CONSTRAINT accounts_reserved_within_balance
    CHECK (reserved <= balance);

ALTER TABLE transactions
  ADD CONSTRAINT transactions_amount_positive
    CHECK (amount > 0),
  ADD CONSTRAINT transactions_has_account
    CHECK (
      account_from IS NOT NULL
      OR account_to IS NOT NULL
    ),
  ADD CONSTRAINT transactions_different_accounts
    CHECK (
      account_from IS NULL
      OR account_to IS NULL
      OR account_from <> account_to
    );

COMMIT;