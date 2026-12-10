// Checks over how the Prisma CLI, its engine and the database drivers are used (Step 0c).
// Pure: each takes text or a parsed document, so a planted input runs through the same
// function as the repository.
import ts from 'typescript';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The commit of @prisma/engines-version in a package-lock.json document. */
export function lockedEnginesCommit(lock: Obj): string | null {
  const pkgs = isObj(lock['packages']) ? lock['packages'] : {};
  const v = pkgs['node_modules/@prisma/engines-version'];
  const version = isObj(v) && typeof v['version'] === 'string' ? v['version'] : '';
  return /\.([0-9a-f]{40})$/.exec(version)?.[1] ?? null;
}

export const ENGINE_REDIRECT_VARIABLES = [
  'PRISMA_BINARIES_MIRROR',
  'PRISMA_ENGINES_MIRROR',
  'PRISMA_MIGRATION_ENGINE_BINARY',
  'BINARY_DOWNLOAD_VERSION',
  'PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING',
];

function compositeSteps(action: Obj): Obj[] {
  const runs = isObj(action['runs']) ? action['runs'] : {};
  return Array.isArray(runs['steps']) ? runs['steps'].filter(isObj) : [];
}
const runOf = (s: Obj): string => (typeof s['run'] === 'string' ? s['run'] : '');

/**
 * The setup action fetches the engine, checks both hashes and exports
 * PRISMA_SCHEMA_ENGINE_BINARY before npm ci, refuses the redirecting variables, and
 * never sets the checksum-ignore switch.
 */
export function engineFetchProblems(action: Obj): string[] {
  const steps = compositeSteps(action);
  const npmCi = steps.findIndex((s) => /\bnpm ci\b/.test(runOf(s)));
  const fetch = steps.findIndex((s) => /binaries\.prisma\.sh/.test(runOf(s)));
  const problems: string[] = [];
  if (npmCi < 0) problems.push('setup action: no npm ci step');
  if (fetch < 0) return [...problems, 'setup action: no step fetches the schema engine'];
  if (npmCi >= 0 && fetch > npmCi) problems.push('setup action: the schema engine is fetched after npm ci, which would download its own');
  const run = runOf(steps[fetch] as Obj);
  if ((run.match(/sha256sum -c/g) ?? []).length < 2) problems.push('setup action: the engine fetch does not check both the .gz and the binary');
  if (!/PRISMA_SCHEMA_ENGINE_BINARY=.*>>\s*"\$GITHUB_ENV"|PRISMA_SCHEMA_ENGINE_BINARY=[\s\S]*\$GITHUB_ENV/.test(run)) {
    problems.push('setup action: PRISMA_SCHEMA_ENGINE_BINARY is not exported');
  }
  for (const v of ENGINE_REDIRECT_VARIABLES) if (!run.includes(v)) problems.push(`setup action: ${v} is not refused`);
  if (/PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=/.test(JSON.stringify(action))) problems.push('setup action: sets PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING');
  return problems;
}

/** Every `prisma generate` carries --no-hints (the generate-time survey ignores CHECKPOINT_DISABLE). */
export function generateWithoutNoHints(where: string, text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/prisma\s+generate\b[^\n"'&;|]*/g)) {
    if (!/--no-hints\b/.test(m[0])) out.push(`${where}: "${m[0].trim()}" without --no-hints`);
  }
  return out;
}

/** The setup action turns the CLI's checkpoint and update message off before any Prisma command. */
export function telemetryEnvProblems(action: Obj): string[] {
  const steps = compositeSteps(action);
  const firstPrisma = steps.findIndex((s) => /\bprisma\b|db:generate|\bnpm ci\b/.test(runOf(s)) && !/binaries\.prisma\.sh/.test(runOf(s)));
  const setter = steps.findIndex((s) => /CHECKPOINT_DISABLE=1/.test(runOf(s)) && /PRISMA_HIDE_UPDATE_MESSAGE=1/.test(runOf(s)));
  if (setter < 0) return ['setup action: CHECKPOINT_DISABLE and PRISMA_HIDE_UPDATE_MESSAGE are not set'];
  if (firstPrisma >= 0 && setter > firstPrisma) return ['setup action: the telemetry switches are set after a Prisma command runs'];
  return [];
}

/** prisma.config.ts is the only Prisma config candidate (a prisma7.* one would take precedence). */
export function configCandidateProblems(files: readonly string[]): string[] {
  return files
    .filter((f) => /^(prisma7?\.config(\/|\.)|\.config\/prisma)/.test(f) || /^prisma7\./.test(f))
    .filter((f) => f !== 'prisma.config.ts')
    .map((f) => `${f}: a Prisma config candidate besides prisma.config.ts`);
}

/** No script or workflow applies a migration with Prisma (OD-94). */
export function prismaMigrateProblems(where: string, text: string): string[] {
  return [...text.matchAll(/prisma\s+(migrate\s+(deploy|dev|reset|resolve)|db\s+(push|execute))\b/g)].map(
    (m) => `${where}: runs "${m[0]}"; migrations are applied by scripts/db/migrate.ts only (OD-94)`,
  );
}

/** Every module a file loads: import, export … from, import() and require() with a literal. */
export function importSpecifiers(text: string): string[] {
  const out: string[] = [];
  const sf = ts.createSourceFile('x.ts', text, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push(node.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      out.push(node.moduleReference.expression.text);
    } else if (ts.isCallExpression(node) && node.arguments[0] !== undefined && ts.isStringLiteralLike(node.arguments[0])) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
        out.push(node.arguments[0].text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function resolveRelative(file: string, spec: string): string {
  const parts = file.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/** Who may load each database driver, by path prefix. */
/** An allowed importer: an exact path, a directory prefix ending in '/', or a pattern. */
type Allowed = string | RegExp;
const allows = (a: Allowed, file: string): boolean =>
  typeof a !== 'string' ? a.test(file) : a.endsWith('/') ? file.startsWith(a) : file === a;

export const DRIVER_SEAMS: readonly { readonly module: (spec: string, target: string) => boolean; readonly name: string; readonly allowed: readonly Allowed[] }[] = [
  { name: '@prisma/client', module: (s) => s === '@prisma/client' || s.startsWith('@prisma/client/'), allowed: [] },
  { name: '@prisma/adapter-pg', module: (s) => s === '@prisma/adapter-pg', allowed: ['packages/db/src/client.ts'] },
  { name: 'the generated Prisma client', module: (_s, t) => t.startsWith('packages/db/src/generated/'), allowed: ['packages/db/src/client.ts'] },
  { name: 'pg', module: (s) => s === 'pg' || s.startsWith('pg/'), allowed: ['scripts/db/', 'tests/helpers/db/'] },
  // OD-94: the runner is reached only by the migrate command, the harness and tamper tests.
  { name: 'the migration runner', module: (_s, t) => t === 'packages/db/src/migrate/runner.ts', allowed: ['packages/db/src/migrate/', 'scripts/db/', /^(tests|packages\/[^/]+\/tests)\/tamper\//] },
];

export function driverSeamProblems(file: string, text: string): string[] {
  const out: string[] = [];
  for (const spec of importSpecifiers(text)) {
    const target = spec.startsWith('.') ? resolveRelative(file, spec) : spec;
    for (const seam of DRIVER_SEAMS) {
      if (!seam.module(spec, target)) continue;
      if (!seam.allowed.some((a) => allows(a, file))) {
        out.push(`${file}: loads ${seam.name} ("${spec}"), allowed only in ${seam.allowed.map(String).join(', ') || 'no file'}`);
      }
    }
  }
  return out;
}

/**
 * Outside the repositories, application code never calls Prisma's model or raw API. One
 * other seam (Step 0d): packages/ledger/src/ is the ledger's one write seam (its tables are
 * written only through ledger_append and ledger_status_write, and
 * tests/guards/ledger-writes-only-through-the-ledger-package.test.ts holds every other file
 * to that), so it may call the tagged-template $queryRaw and $executeRaw on a Tx; never the
 * Unsafe forms, $transaction, or a model delegate.
 */
export function prismaOutsideRepositoryProblems(file: string, text: string): string[] {
  if (!/^(apps|services|packages)\//.test(file) || file.endsWith('.test.ts')) return [];
  if (file.startsWith('packages/db/src/repositories/') || file.startsWith('packages/db/src/generated/')) return [];
  const out: string[] = [];
  const allowedTransaction = file === 'packages/db/src/client.ts';
  const ledgerSeam = file.startsWith('packages/ledger/src/');
  for (const m of text.matchAll(/\.\$(executeRaw|queryRaw|executeRawUnsafe|queryRawUnsafe|transaction)\b|\.(account|ownerCommand|databaseBinding|granivanMigration)\.(find\w*|create\w*|update\w*|delete\w*|upsert|count|aggregate|groupBy)\b/g)) {
    if (allowedTransaction && m[1] === 'transaction') continue;
    if (ledgerSeam && (m[1] === 'queryRaw' || m[1] === 'executeRaw')) continue;
    out.push(`${file}: calls Prisma (${m[0]}) outside packages/db/src/repositories/`);
  }
  return out;
}

/** Repositories never delete, and every query on an account-scoped model filters by account_id. */
export function repositoryProblems(file: string, text: string, accountScopedDelegates: readonly string[], accountScopedTables: readonly string[]): string[] {
  const out: string[] = [];
  if (/\.(delete|deleteMany)\s*\(/.test(text)) out.push(`${file}: a delete path; trading records are never deleted`);
  for (const m of text.matchAll(/\$(?:executeRaw|queryRaw)(?:Unsafe)?\s*(?:`([^`]*)`|\(([^)]*)\))/g)) {
    const sql = m[1] ?? m[2] ?? '';
    if (/\b(DELETE|TRUNCATE)\b/i.test(sql)) {
      out.push(`${file}: raw SQL that deletes (${sql.trim().split(/\s+/).slice(0, 3).join(' ')})`);
      continue;
    }
    for (const t of accountScopedTables) {
      if (new RegExp(`\\b(FROM|JOIN|UPDATE)\\s+${t}\\b`, 'i').test(sql) && !/\baccount_id\b/.test(sql)) {
        out.push(`${file}: raw SQL reads ${t} without account_id`);
      }
    }
  }
  for (const d of accountScopedDelegates) {
    for (const m of text.matchAll(new RegExp(`\\.${d}\\.(findMany|findFirst|findUnique|count|aggregate|update|updateMany)\\s*\\(([^)]*)\\)`, 'g'))) {
      if (!/where\s*:\s*\{[^}]*\baccountId\b/.test(m[2] ?? '')) out.push(`${file}: ${d}.${m[1]} without where.accountId`);
    }
  }
  return out;
}

/** GRANIVAN_DB_HARNESS is never set by a workflow, an action or a package script. */
export function harnessSwitchProblems(where: string, text: string): string[] {
  return /GRANIVAN_DB_HARNESS/.test(text) ? [`${where}: names GRANIVAN_DB_HARNESS; the database harness is never switched off in CI`] : [];
}
