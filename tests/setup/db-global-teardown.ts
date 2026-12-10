// Jest globalTeardown: drops this run's clones and templates and removes its run
// directory. The names carry the run id, so nothing else is touched.
import { rmSync } from 'node:fs';
import { dropTestDatabases } from '../../scripts/db/lib/test-databases.ts';
import { readPrivileged } from '../helpers/db/privileged.ts';
import { readRunRecord, RUN_FILE_VARIABLE } from '../helpers/db/run-file.ts';

export default async function dbGlobalTeardown(): Promise<void> {
  if (process.env['GRANIVAN_DB_HARNESS'] === 'off' || process.env[RUN_FILE_VARIABLE] === undefined) return;
  const run = readRunRecord();
  await dropTestDatabases(readPrivileged(), run.runId);
  rmSync(run.runDir, { recursive: true, force: true });
}
