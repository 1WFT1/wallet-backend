SELECT setval(
  pg_get_serial_sequence('users', 'id'),
  COALESCE((SELECT MAX(id) FROM users), 1),
  EXISTS (SELECT 1 FROM users)
);

SELECT setval(
  pg_get_serial_sequence('accounts', 'id'),
  COALESCE((SELECT MAX(id) FROM accounts), 1),
  EXISTS (SELECT 1 FROM accounts)
);

SELECT setval(
  pg_get_serial_sequence('transactions', 'id'),
  COALESCE((SELECT MAX(id) FROM transactions), 1),
  EXISTS (SELECT 1 FROM transactions)
);