// node scripts/db/migration-safety.ts --base <sha> --host <h> --port <p>
//     --superuser <name> --superuser-password-file <path> --secrets-dir <dir> --work <dir>
//
// The migration-safety CI job (Step 0c2; OD-94): runs the plan of lib/safety-plan.ts on a
// throwaway cluster the job marked and bootstrapped. Every migrate is the real migrate
// command (the same runner as production, never a second one); live is migrated with its
// explicit flag. The base tree is a copy of this work tree whose prisma/migrations is the
// base commit's, so the base build runs this tree's runner over the base's files. Prints
// a report and exits 1 when any step failed or did not run. Never migrates on start.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { migratorRole, tradingDatabase, type Binding } from '../../packages/db/src/roles.ts';
import { ArgsError, parseArgs, port, required } from './lib/args.ts';
import { REPO_ROOT } from './lib/paths.ts';
import { planRuns, runPlan, type Step, type StepResult } from './lib/safety-plan.ts';
import { createOwnedDatabase, newRunId, scratchName, superuserConnection, type PrivilegedDb } from './lib/test-databases.ts';
import { quoteIdent } from './lib/sql.ts';

const CODE = 'MIGRATION_CHECK_TARGET_INVALID';

interface Context {
  readonly base: string;
  readonly host: string;
  readonly port: number;
  readonly superuser: string;
  readonly superuserFile: string;
  readonly secretsDir: string;
  readonly baseTree: string;
  readonly freshRun: string;
}

function node(tree: string, script: string, args: readonly string[]): StepResult {
  const r = spawnSync(process.execPath, [join(tree, 'scripts', 'db', script), ...args], {
    cwd: tree,
    encoding: 'utf8',
    timeout: 300_000,
    env: {
      PATH: process.env['PATH'] ?? '',
      HOME: process.env['HOME'] ?? '',
      PRISMA_SCHEMA_ENGINE_BINARY: process.env['PRISMA_SCHEMA_ENGINE_BINARY'] ?? '',
      CHECKPOINT_DISABLE: '1',
      PRISMA_HIDE_UPDATE_MESSAGE: '1',
    },
  });
  return { exit: r.status ?? 2, output: `${r.stdout}${r.stderr}`.trim() };
}

function databaseOf(ctx: Context, build: 'upgraded' | 'fresh', b: Binding): string {
  return build === 'upgraded' ? tradingDatabase(b) : scratchName(ctx.freshRun, b);
}

/** Builds the base tree: this tree's code and node_modules, the base commit's migrations. */
function buildBaseTree(ctx: Context): StepResult {
  rmSync(ctx.baseTree, { recursive: true, force: true });
  mkdirSync(ctx.baseTree, { recursive: true });
  for (const entry of ['package.json', 'scripts', 'packages']) {
    cpSync(join(REPO_ROOT, entry), join(ctx.baseTree, entry), { recursive: true, dereference: false, filter: (src) => !src.includes(`${'/'}node_modules`) });
  }
  symlinkSync(join(REPO_ROOT, 'node_modules'), join(ctx.baseTree, 'node_modules'));
  mkdirSync(join(ctx.baseTree, 'prisma'), { recursive: true });
  const archive = execFileSync('git', ['archive', ctx.base, 'prisma/migrations'], { cwd: REPO_ROOT, maxBuffer: 256 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', ctx.baseTree], { input: archive });
  const ok = existsSync(join(ctx.baseTree, 'prisma', 'migrations'));
  return { exit: ok ? 0 : 2, output: ok ? `base tree ${ctx.baseTree} with the migrations of ${ctx.base}` : 'MIGRATION_BASE_HAS_NO_MIGRATIONS' };
}

async function withSuperuser<T>(ctx: Context, fn: (p: PrivilegedDb) => Promise<T>): Promise<T> {
  return fn({ host: ctx.host, port: ctx.port, superuser: ctx.superuser, superuserPasswordFile: ctx.superuserFile, secretsDir: ctx.secretsDir });
}

export function stepRunner(ctx: Context): (step: Step) => Promise<StepResult> {
  const target = (b: Binding, database: string): string[] => [
    '--binding', b, '--host', ctx.host, '--port', String(ctx.port), '--database', database,
    '--superuser', ctx.superuser, '--superuser-password-file', ctx.superuserFile,
  ];
  return async (step) => {
    switch (step.kind) {
      case 'unedited':
        return node(REPO_ROOT, 'check-migrations-unedited.ts', ['--base', ctx.base, '--head', 'HEAD']);
      case 'base-tree':
        return buildBaseTree(ctx);
      case 'client-fresh':
        return node(REPO_ROOT, 'check-prisma-client-fresh.ts', []);
      case 'migrate':
        return node(step.tree === 'base' ? ctx.baseTree : REPO_ROOT, 'migrate.ts', [
          '--binding', step.binding, ...(step.liveFlag ? ['--i-am-applying-a-promoted-manifest'] : []),
          '--host', ctx.host, '--port', String(ctx.port), '--secrets-dir', ctx.secretsDir,
          '--database', databaseOf(ctx, step.build, step.binding),
        ]);
      case 'history':
        return node(step.tree === 'base' ? ctx.baseTree : REPO_ROOT, 'check-migration-history.ts', target(step.binding, databaseOf(ctx, step.build, step.binding)));
      case 'schema-drift':
        return node(REPO_ROOT, 'check-schema-drift.ts', target(step.binding, databaseOf(ctx, step.build, step.binding)));
      case 'create-fresh':
        return withSuperuser(ctx, async (p) => {
          const su = await superuserConnection(p);
          try {
            const name = scratchName(ctx.freshRun, step.binding);
            await createOwnedDatabase(su, name, step.binding, ctx.freshRun, 'scratch');
            return { exit: 0, output: `created ${name} owned by ${migratorRole(step.binding)}` };
          } finally {
            await su.end();
          }
        });
      case 'drop-fresh':
        return withSuperuser(ctx, async (p) => {
          const su = await superuserConnection(p);
          try {
            const name = scratchName(ctx.freshRun, step.binding);
            await su.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
            return { exit: 0, output: `dropped ${name}` };
          } finally {
            await su.end();
          }
        });
    }
  };
}

async function main(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs(argv, { values: ['base', 'host', 'port', 'superuser', 'superuser-password-file', 'secrets-dir', 'work'], flags: [] }, CODE);
  const ctx: Context = {
    base: required(values, 'base', CODE),
    host: required(values, 'host', CODE),
    port: port(required(values, 'port', CODE), CODE),
    superuser: required(values, 'superuser', CODE),
    superuserFile: required(values, 'superuser-password-file', CODE),
    secretsDir: required(values, 'secrets-dir', CODE),
    baseTree: join(required(values, 'work', CODE), 'base-tree'),
    freshRun: newRunId(),
  };
  const plan = planRuns();
  const report = await runPlan(plan, stepRunner(ctx));
  for (const row of report.rows) {
    process.stdout.write(`\n=== ${row.verdict.toUpperCase().padEnd(7)} ${row.id}\n`);
    if (row.output !== '') process.stdout.write(`${row.output.split('\n').map((l) => `    ${l}`).join('\n')}\n`);
  }
  const count = (v: string) => report.rows.filter((r) => r.verdict === v).length;
  process.stdout.write(`\nmigration-safety: ${count('pass')} passed, ${count('fail')} failed, ${count('not run')} not run, of ${report.rows.length}\n`);
  return report.ok ? 0 : 1;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stdout.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = err instanceof ArgsError ? 2 : 2;
  },
);
