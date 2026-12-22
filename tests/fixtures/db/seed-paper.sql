-- Eight PAPER accounts for the paper template, with fake broker numbers, and six more the
-- Executor's tests hold triggers on (Step 1e), so no other test reads their trading state.
-- No LIVE row is seeded anywhere (OD-89). account_id is drawn by the account_guard trigger.
INSERT INTO account (alias, broker_account_number, binding) VALUES
  ('fixture-1', 'TESTPAPER01', 'PAPER'),
  ('fixture-2', 'TESTPAPER02', 'PAPER'),
  ('fixture-3', 'TESTPAPER03', 'PAPER'),
  ('fixture-4', 'TESTPAPER04', 'PAPER'),
  ('fixture-5', 'TESTPAPER05', 'PAPER'),
  ('fixture-6', 'TESTPAPER06', 'PAPER'),
  ('fixture-7', 'TESTPAPER07', 'PAPER'),
  ('fixture-8', 'TESTPAPER08', 'PAPER'),
  ('sender-1', 'TESTPAPER09', 'PAPER'),
  ('sender-2', 'TESTPAPER10', 'PAPER'),
  ('sender-3', 'TESTPAPER11', 'PAPER'),
  ('sender-4', 'TESTPAPER12', 'PAPER'),
  ('sender-5', 'TESTPAPER13', 'PAPER'),
  ('sender-6', 'TESTPAPER14', 'PAPER');
