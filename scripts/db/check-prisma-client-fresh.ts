// node scripts/db/check-prisma-client-fresh.ts [--schema <dir>] [--client <dir>]
//
// The generated client (packages/db/src/generated/prisma, gitignored) is byte for byte
// what prisma/schema generates (Step 0c2). The schema is generated twice into temporary
// directories with the hash-checked engine and no telemetry; two runs that differ give
// PRISMA_CLIENT_NONDETERMINISTIC (exit 2), a missing client PRISMA_CLIENT_MISSING (exit
// 2), and any missing, extra or different file PRISMA_CLIENT_STALE (exit 1).
// --schema and --client are for planted tests only.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from './lib/args.ts';
import { treeDifferences, treeHashes } from './lib/client-fresh.ts';
import { GENERATED_CLIENT_DIR, PRISMA_CLI, SCHEMA_DIR } from './lib/paths.ts';

/** The generator's output, relative to the schema directory (prisma/schema/base.prisma). */
const OUTPUT_FROM_ROOT = join('packages', 'db', 'src', 'generated', 'prisma');

function generate(schemaDir: string): { dir: string; error: string | null } {
  const root = mkdtempSync(join(tmpdir(), 'granivan-client-'));
  mkdirSync(join(root, 'prisma'), { recursive: true });
  cpSync(schemaDir, join(root, 'prisma', 'schema'), { recursive: true });
  const r = spawnSync(process.execPath, [PRISMA_CLI, 'generate', '--no-hints', '--schema', join(root, 'prisma', 'schema')], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      PATH: process.env['PATH'] ?? '',
      HOME: root,
      PRISMA_SCHEMA_ENGINE_BINARY: process.env['PRISMA_SCHEMA_ENGINE_BINARY'] ?? '',
      CHECKPOINT_DISABLE: '1',
      PRISMA_HIDE_UPDATE_MESSAGE: '1',
    },
  });
  return { dir: join(root, OUTPUT_FROM_ROOT), error: r.status === 0 ? null : `${r.stderr}${r.stdout}`.trim().split('\n').slice(-3).join(' | ') };
}

function run(argv: readonly string[]): number {
  const { values } = parseArgs(argv, { values: ['schema', 'client'], flags: [] }, 'MIGRATION_CHECK_TARGET_INVALID');
  const schemaDir = resolve(values.get('schema') ?? SCHEMA_DIR);
  const clientDir = resolve(values.get('client') ?? GENERATED_CLIENT_DIR);
  const say = (s: string) => process.stdout.write(`${s}\n`);
  if (!existsSync(clientDir)) {
    say(`PRISMA_CLIENT_MISSING: ${clientDir} (run npm run db:generate)`);
    return 2;
  }
  const a = generate(schemaDir);
  const b = generate(schemaDir);
  try {
    for (const g of [a, b]) {
      if (g.error !== null) {
        say(`PRISMA_CLIENT_MISSING: prisma generate failed: ${g.error}`);
        return 2;
      }
    }
    const first = treeHashes(a.dir);
    if (first.size === 0 || treeDifferences(first, treeHashes(b.dir)).length > 0) {
      say('PRISMA_CLIENT_NONDETERMINISTIC: two generate runs of one schema differ; a byte comparison cannot be trusted');
      return 2;
    }
    const diffs = treeDifferences(first, treeHashes(clientDir));
    say(`client files=${first.size} schema=${schemaDir}`);
    for (const d of diffs) say(`PRISMA_CLIENT_STALE: ${d}`);
    return diffs.length === 0 ? 0 : 1;
  } finally {
    for (const g of [a, b]) rmSync(join(g.dir, '..', '..', '..', '..', '..'), { recursive: true, force: true });
  }
}

try {
  process.exitCode = run(process.argv.slice(2));
} catch (err) {
  process.stdout.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 2;
}
