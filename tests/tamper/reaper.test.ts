// Step 0c, item 8: the reaper drops a test database whose run marker is older than two
// hours by the server's clock, keeps a fresh one, one without a marker and one whose
// comment does not parse, and never touches granivan_paper, whatever its comment says.
import { randomBytes } from 'node:crypto';
import { quoteIdent, quoteLiteral } from '../../scripts/db/lib/sql.ts';
import { runMarkerText } from '../../scripts/db/lib/run-marker.ts';
import { lastJsonLine, runDbCli } from '../helpers/db/cli.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(120_000);

test('a stale database is dropped; fresh, unmarked, unparsable and real ones stay', async () => {
  const run = randomBytes(6).toString('hex');
  const names = {
    stale: `granivan_test_c_${run}_paper_w1`,
    fresh: `granivan_test_c_${run}_paper_w2`,
    nomarker: `granivan_test_nomarker_${run}`,
    garbage: `granivan_test_garbage_${run}`,
    baddate: `granivan_test_baddate_${run}`,
  };
  await withSuperuserForTamperTest(async (t) => {
    const su = t.superuser;
    const at = async (offset: string) =>
      (await su.query<{ t: string }>(
        `SELECT to_char((clock_timestamp() - $1::interval) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS t`,
        [offset],
      ))[0]?.t ?? '';
    try {
      for (const n of Object.values(names)) await su.query(`CREATE DATABASE ${quoteIdent(n)}`);
      const comment = (n: string, text: string) => su.query(`COMMENT ON DATABASE ${quoteIdent(n)} IS ${quoteLiteral(text)}`);
      await comment(names.stale, runMarkerText(run, 'clone', await at('3 hours')));
      await comment(names.fresh, runMarkerText(run, 'clone', await at('0 seconds')));
      await comment(names.garbage, 'not json at all');
      await comment(names.baddate, JSON.stringify({ format: 'granivan.test-db/1', runId: run, kind: 'clone', createdAt: 'yesterday' }));
      await comment('granivan_paper', runMarkerText(run, 'clone', await at('3 hours')));

      const r = runDbCli('reap-test-databases.ts', t.dbCli().args);
      expect([r.status, r.stderr]).toEqual([0, '']);
      expect(lastJsonLine<{ dropped: string[] }>(r.stdout).dropped).toEqual([names.stale]);
      const left = await su.query<{ datname: string }>('SELECT datname FROM pg_database WHERE datname = ANY($1) ORDER BY 1', [
        [...Object.values(names), 'granivan_paper'],
      ]);
      expect(left.map((x) => x.datname)).toEqual([names.baddate, names.fresh, names.garbage, names.nomarker, 'granivan_paper'].sort());
    } finally {
      await su.query(`COMMENT ON DATABASE granivan_paper IS NULL`);
      for (const n of Object.values(names)) await su.query(`DROP DATABASE IF EXISTS ${quoteIdent(n)} WITH (FORCE)`);
    }
  });
});
