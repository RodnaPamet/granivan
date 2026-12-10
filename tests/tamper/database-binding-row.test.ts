// T-DB-2 (Step 0e, spec 2.2.3; hardening H13): a paper process on a database whose
// database_binding row reads LIVE refuses DATABASE_BINDING_MISMATCH whatever the database
// is called, at start and in readiness. The row is rewritten as the superuser (the table
// is append-only, so its triggers are disabled for the rewrite) on a scratch clone of the
// paper template, dropped afterwards; the shared per-worker clone is never touched.
import { dbClientAs } from '../helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';
import { checkDatabaseBinding, databaseBindingCheck } from '../../packages/runtime/src/database-binding.ts';

jest.setTimeout(60_000);

test('a PAPER database rewritten to LIVE refuses a paper client at start and in readyz', async () => {
  await withSuperuserForTamperTest(async (t) => {
    await t.scratchDatabase('paper', async (db) => {
      const worker = dbClientAs('worker', 'paper', db, { poolSize: 1 });
      try {
        await checkDatabaseBinding(worker, { binding: 'paper', database: db.name });
        const su = await t.superuserOn(db);
        await su.query('ALTER TABLE public.database_binding DISABLE TRIGGER USER');
        await su.query(`UPDATE public.database_binding SET binding = 'LIVE'`);
        await su.query('ALTER TABLE public.database_binding ENABLE TRIGGER USER');

        await expect(checkDatabaseBinding(worker, { binding: 'paper', database: db.name })).rejects.toMatchObject({ code: 'DATABASE_BINDING_MISMATCH' });
        const check = databaseBindingCheck(worker, { binding: 'paper', database: db.name }, 2000);
        await expect(check.run(new AbortController().signal)).rejects.toMatchObject({ code: 'DATABASE_BINDING_MISMATCH' });
      } finally {
        await worker.close();
      }
    });
  });
});
