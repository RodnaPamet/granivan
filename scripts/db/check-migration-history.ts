// node scripts/db/check-migration-history.ts --binding paper|live --host <h> --port <p>
//     [--database <name>] --superuser <name> --superuser-password-file <path>
//     [--migrations-dir <dir>]
//
// The history of one database against the migration files (Step 0c2, item 1; OD-94):
// a row whose file is gone or whose bytes changed, a row not written by the migrator, a
// file with no row, or an empty history. --migrations-dir is for the orchestrator's base
// tree and for planted tests; the default is this work tree's prisma/migrations.
import { listMigrations } from '../../packages/db/src/migrate/files.ts';
import { EXIT } from './lib/check-target.ts';
import { classifyHistory, type HistoryRow } from './lib/history.ts';
import { MIGRATIONS_DIR } from './lib/paths.ts';
import { main, runDatabaseCheck } from './lib/run-check.ts';

const RUNBOOK = 'docs/runbooks/failed-migration-recovery.md';

main((argv) =>
  runDatabaseCheck(
    argv,
    ['migrations-dir'],
    (v) => `migrations_dir=${v.get('migrations-dir') ?? MIGRATIONS_DIR}`,
    async ({ target, values, conn, say }) => {
      const files = listMigrations(values.get('migrations-dir') ?? MIGRATIONS_DIR);
      const rows = (
        await conn.query<{ name: string; sha256: string; applied_by: string }>(
          'SELECT name, sha256, applied_by FROM public.granivan_migration ORDER BY name COLLATE "C"',
        )
      ).rows.map((r): HistoryRow => ({ name: r.name, sha256: r.sha256, appliedBy: r.applied_by }));
      say(`history rows=${rows.length} files=${files.length}`);
      const findings = classifyHistory(rows, files, target.binding);
      for (const f of findings) say(`${f.code}: ${f.detail} (see ${RUNBOOK})`);
      if (findings.some((f) => f.code === 'MIGRATION_HISTORY_EMPTY')) return EXIT.UNAVAILABLE;
      return findings.length === 0 ? EXIT.CLEAN : EXIT.FINDING;
    },
  ),
);
