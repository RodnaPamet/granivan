// Step 0c, item 8: two Jest workers run in parallel, each on its own clone. A child Jest
// runs the full harness (its own setup and teardown) over two fixtures that pass only
// when they run at once. It is a tamper test because the child needs the privileged
// values the parent's setup removed from every worker; it gets them from t.dbCli().env.
//
// --workerIdleMemoryLimit makes Jest 30 use workers even when its cached timings say the
// tests are fast (it would otherwise run them in band and the fixtures would wait for
// each other forever); the child runs twice on one cache directory to prove it.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { runRecord } from '../helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(240_000);

test('two workers, two clones of the child\'s own run, dropped by its teardown; twice on one cache', async () => {
  await withSuperuserForTamperTest(async (t) => {
    const cache = mkdtempSync(join(tmpdir(), 'granivan-jest-child-cache-'));
    for (let round = 1; round <= 2; round++) {
      const out = mkdtempSync(join(tmpdir(), 'granivan-parallel-'));
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (v !== undefined && !k.startsWith('JEST_') && k !== 'GRANIVAN_TEST_RUN_FILE' && k !== 'GRANIVAN_DB_HARNESS') env[k] = v;
      }
      const r = spawnSync(
        process.execPath,
        [
          join(REPO_ROOT, 'node_modules/jest/bin/jest.js'),
          '--ci', '--json', '--maxWorkers=2', '--workerIdleMemoryLimit=1GB', '--cacheDirectory', cache,
          '--testMatch', '**/tests/fixtures/db-parallel/*.fixture.ts',
        ],
        { cwd: REPO_ROOT, encoding: 'utf8', env: { ...env, ...t.dbCli().env, GRANIVAN_PARALLEL_OUT: out }, timeout: 180_000 },
      );
      const report = JSON.parse(r.stdout) as { numPassedTests: number; numFailedTests: number };
      expect([round, report.numPassedTests, report.numFailedTests]).toEqual([round, 2, 0]);
      const a = JSON.parse(readFileSync(join(out, 'a.arrived'), 'utf8')) as { worker: string; database: string };
      const b = JSON.parse(readFileSync(join(out, 'b.arrived'), 'utf8')) as { worker: string; database: string };
      expect(a.worker).not.toBe(b.worker);
      expect(a.database).not.toBe(b.database);
      const parentRun = runRecord().runId;
      for (const d of [a.database, b.database]) {
        expect(d).toMatch(/^granivan_test_c_[0-9a-f]{12}_paper_w[12]$/);
        expect(d).not.toContain(parentRun);
      }
      const left = await t.superuser.query('SELECT datname FROM pg_database WHERE datname = ANY($1)', [[a.database, b.database]]);
      expect(left).toEqual([]);
    }
  });
});
