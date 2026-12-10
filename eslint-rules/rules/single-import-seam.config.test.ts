// The repository's ESLint config lets only packages/core/src/decimal.ts load decimal.js
// (local/single-import-seam, G1), and only the worker's adapter, its test clock and the
// migration generator load pg-boss (Step 0f, G48), in every file ESLint lints. A planted import fires at
// paths across the repository; the real wrapper, which does import it, does not; every
// real source file git lists is clean.
import { lintWithRepoConfig, resultFor, type LintResult } from '../../tests/helpers/lint-with-repo-config.ts';
import { readRepoFile, repoFiles } from '../../tests/helpers/repo-files.ts';

const RULE_ID = 'local/single-import-seam';
const CANARY = 'no-debugger';
const PLANTED = "import Decimal from 'decimal.js';\nimport { PgBoss } from 'pg-boss';\ndebugger;\nexport const one = new Decimal(1);\nexport const boss = PgBoss;\n";
const PGBOSS_ALLOWED = ['apps/worker/src/queue/pgboss-adapter.ts', 'apps/worker/src/queue/test-clock.ts', 'scripts/queue/write-pgboss-migration.ts', 'scripts/queue/lib/pgboss-migration.test.ts'];
const WRAPPER = 'packages/core/src/decimal.ts';

const IN_SCOPE = [
  'packages/core/src/planted-seam.ts',
  'apps/worker/src/queue/planted-seam.ts',
  'apps/worker/src/planted-seam.ts',
  'services/validator/src/planted-seam.ts',
  'packages/ledger/src/planted-seam.ts',
  'services/executor/src/planted-seam.ts',
  'apps/desk/src/planted-seam.ts',
  'scripts/ci/planted-seam.ts',
  'packages/core/src/planted-seam.mjs',
];

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const sourceFiles = repoFiles().filter((f) => SOURCE.test(f));

let results: LintResult[] = [];
beforeAll(() => {
  results = lintWithRepoConfig(PLANTED, IN_SCOPE, sourceFiles, [RULE_ID, CANARY]);
}, 300_000);

const fired = (r: LintResult): (string | null)[] => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => m.messageId);

test('every file parsed', () => {
  expect(results.flatMap((r) => r.messages.filter((m) => m.fatal).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});

test.each(IN_SCOPE)('refuses decimal.js and pg-boss loaded at %s', (filePath) => {
  const result = resultFor(results, filePath);
  expect(result.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(result)).toEqual(['seam', 'seam']);
});

test.each(PGBOSS_ALLOWED)('%s loads pg-boss and is not reported', (filePath) => {
  expect(readRepoFile(filePath)).toMatch(/from 'pg-boss'/);
  expect(fired(resultFor(results, filePath))).toEqual([]);
});

test('the wrapper loads decimal.js and is not reported', () => {
  expect(readRepoFile(WRAPPER)).toContain("from 'decimal.js'");
  expect(fired(resultFor(results, WRAPPER))).toEqual([]);
});

test('the real source files git lists are clean of the rule', () => {
  const onDisk = results.filter((r) => sourceFiles.includes(r.filePath));
  expect(onDisk).toHaveLength(sourceFiles.length);
  expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});
