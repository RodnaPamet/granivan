// T22 (Step 0f): the repository's ESLint config applies local/no-raw-prompt-logging under
// apps/worker/src/model-slots/**, services/validator-review/** and packages/model-client/**,
// and nowhere else. no-raw-prompt-logging.test.ts proves the RULE; this proves the CONFIG,
// with the no-debugger canary so a planted path the config ignores cannot pass the "not
// fired" case by never being linted. Then the real files git lists in scope must be clean.
import { lintWithRepoConfig, resultFor, type LintResult } from '../../tests/helpers/lint-with-repo-config.ts';
import { repoFiles } from '../../tests/helpers/repo-files.ts';

const RULE_ID = 'local/no-raw-prompt-logging';
const CANARY = 'no-debugger';
const PLANTED = ['export function f(log: { info(e: string, f: object): void }, prompt: string, promptDigest: string) {', '  debugger;', "  log.info('model.called', { prompt });", "  log.info('model.called', { promptDigest });", '}', ''].join('\n');

const IN_SCOPE = ['apps/worker/src/model-slots/planted.ts', 'apps/worker/src/model-slots/review/planted.ts', 'services/validator-review/src/planted.ts', 'packages/model-client/src/planted.ts'];
const OUT_OF_SCOPE = ['apps/worker/src/queue/planted.ts', 'services/validator/src/planted.ts', 'packages/core/src/planted.ts', 'scripts/ci/planted.ts'];

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const inScope = (f: string) => SOURCE.test(f) && /^(apps\/worker\/src\/model-slots\/|services\/validator-review\/|packages\/model-client\/)/.test(f);
const real = repoFiles().filter(inScope);

let results: LintResult[] = [];
const fired = (r: LintResult) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${m.line}:${m.messageId ?? ''}`);

beforeAll(() => {
  results = lintWithRepoConfig(PLANTED, [...IN_SCOPE, ...OUT_OF_SCOPE], real, [RULE_ID, CANARY]);
}, 120_000);

test('every file parsed', () => {
  expect(results.flatMap((r) => r.messages.filter((m) => m.fatal).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});

test.each(IN_SCOPE)('refuses { prompt } and passes { promptDigest } at %s', (p) => {
  const r = resultFor(results, p);
  expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(r)).toEqual(['3:rawContent']);
});

test.each(OUT_OF_SCOPE)('lints %s and does not apply the rule there', (p) => {
  const r = resultFor(results, p);
  expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(r)).toEqual([]);
});

test('the real files in scope are linted and clean of the rule', () => {
  const onDisk = results.filter((r) => real.includes(r.filePath));
  expect(onDisk.map((r) => r.filePath).sort()).toEqual([...real].sort());
  expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});
