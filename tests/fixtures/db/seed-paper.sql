-- Eight PAPER accounts for the paper template, with fake broker numbers, six more the
-- Executor's tests hold triggers on (Step 1e), so no other test reads their trading state,
-- and fourteen the Reconciler's tests use one each (Step 1e2): a run compares an account's
-- whole journal with the broker, so no two of its tests share one.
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
  ('sender-6', 'TESTPAPER14', 'PAPER'),
  ('recon-01', 'TESTPAPER15', 'PAPER'),
  ('recon-02', 'TESTPAPER16', 'PAPER'),
  ('recon-03', 'TESTPAPER17', 'PAPER'),
  ('recon-04', 'TESTPAPER18', 'PAPER'),
  ('recon-05', 'TESTPAPER19', 'PAPER'),
  ('recon-06', 'TESTPAPER20', 'PAPER'),
  ('recon-07', 'TESTPAPER21', 'PAPER'),
  ('recon-08', 'TESTPAPER22', 'PAPER'),
  ('recon-09', 'TESTPAPER23', 'PAPER'),
  ('recon-10', 'TESTPAPER24', 'PAPER'),
  ('recon-11', 'TESTPAPER25', 'PAPER'),
  ('recon-12', 'TESTPAPER26', 'PAPER'),
  ('recon-13', 'TESTPAPER27', 'PAPER'),
  ('recon-14', 'TESTPAPER40', 'PAPER');
