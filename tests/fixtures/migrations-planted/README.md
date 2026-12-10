# Planted migrations

Each `.sql` file here is a migration that `tests/tamper/authority-grant-planted.test.ts`
applies after the real ones, on a scratch clone, to prove that the authority-grant guard
(`tests/guards/lib/authority-grants.ts`) passes or fails it as OD-88 and §3.4 require.
They never reach a real database.
