-- Eight PAPER accounts for the paper template, with fake broker numbers. No LIVE row is
-- seeded anywhere (OD-89). account_id is drawn by the account_guard trigger.
INSERT INTO account (alias, broker_account_number, binding) VALUES
  ('fixture-1', 'TESTPAPER01', 'PAPER'),
  ('fixture-2', 'TESTPAPER02', 'PAPER'),
  ('fixture-3', 'TESTPAPER03', 'PAPER'),
  ('fixture-4', 'TESTPAPER04', 'PAPER'),
  ('fixture-5', 'TESTPAPER05', 'PAPER'),
  ('fixture-6', 'TESTPAPER06', 'PAPER'),
  ('fixture-7', 'TESTPAPER07', 'PAPER'),
  ('fixture-8', 'TESTPAPER08', 'PAPER');
