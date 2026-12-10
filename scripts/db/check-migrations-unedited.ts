// node scripts/db/check-migrations-unedited.ts --base <sha> --head <sha>
//
// A migration merged into main is never edited, renamed or removed, migration_lock.toml
// never changes, and a new migration sorts after every merged one (Step 0c2, item 1).
// Reads git only; no database. Exit 0 clean, 1 a finding, 2 cannot check (no base).
import { ArgsError, parseArgs, required } from './lib/args.ts';
import { BaseError, classifyMigrationChanges, readMigrationChanges } from './lib/migration-changes.ts';
import { REPO_ROOT } from './lib/paths.ts';

const CODE = 'MIGRATION_CHECK_TARGET_INVALID';

function run(argv: readonly string[]): number {
  const { values } = parseArgs(argv, { values: ['base', 'head', 'repo'], flags: [] }, CODE);
  const base = required(values, 'base', CODE);
  const head = required(values, 'head', CODE);
  const { changes, baseDirs } = readMigrationChanges(values.get('repo') ?? REPO_ROOT, base, head);
  process.stdout.write(`compare base=${base} head=${head} base_migrations=${baseDirs.length} changed_paths=${changes.length}\n`);
  const findings = classifyMigrationChanges(changes, baseDirs);
  for (const f of findings) process.stdout.write(`${f.code}: ${f.detail}\n`);
  return findings.length === 0 ? 0 : 1;
}

try {
  process.exitCode = run(process.argv.slice(2));
} catch (err) {
  process.stdout.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = err instanceof BaseError || err instanceof ArgsError ? 2 : 2;
}
