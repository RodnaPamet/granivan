// The repository's ESLint config applies local/no-retrying-http (G7) to the order
// path, and nowhere else.
//
// no-retrying-http.test.ts proves the RULE. This proves the CONFIG: a planted
// retrying helper is linted with eslint.config.mjs, exactly as `npx eslint .` would
// lint it, at paths inside services/executor, services/validator and packages/core
// (in every source extension), and at paths outside them: apps/desk, and
// services/validator-review, whose name starts like services/validator but which is
// not the order path (it makes the Validator's model calls). Then the real files git
// lists under the three directories are linted, and must be clean of the rule.
//
// ESLint runs in a child process because it loads eslint.config.mjs with a native
// dynamic import, which Jest's module system does not provide. It runs this rule and
// one canary, no-debugger, which the config turns on for every file. The planted text
// holds a `debugger` statement, so a planted path that the config ignores, or that
// matches no config, cannot pass the "not fired" case by never being linted. A fatal
// message (a file that did not parse) fails the run for the same reason.
//
// Ported in approach from inflect-compliance
// eslint-rules/__tests__/anthropic-client-single-seam.config.test.ts.
import { execFileSync } from 'node:child_process';
import { REPO_ROOT, repoFiles } from '../../tests/helpers/repo-files.ts';

const RULE_ID = 'local/no-retrying-http';
const CANARY = 'no-debugger';

/** A retrying helper as somebody in a hurry would write it: an import and a definition. */
const PLANTED = [
  "import pRetry from 'p-retry';",
  'export async function fetchWithRetry(url) {',
  '  debugger;',
  '  return pRetry(() => fetch(url), { retries: 3 });',
  '}',
  '',
].join('\n');

const ORDER_PATH = ['services/executor', 'services/validator', 'packages/core'];

const IN_SCOPE = [
  'services/executor/src/planted-retry.ts',
  'services/executor/src/planted-retry.js',
  'services/executor/src/nested/planted-retry.mts',
  'services/executor/src/planted-retry.cjs',
  'services/validator/src/planted-retry.ts',
  'services/validator/src/planted-retry.mjs',
  'packages/core/src/planted-retry.ts',
  'packages/core/scripts/planted-retry.cts',
];

const OUT_OF_SCOPE = ['apps/desk/src/planted-retry.ts', 'services/validator-review/src/planted-retry.ts'];

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

type Message = { ruleId: string | null; messageId: string | null; fatal: boolean; message: string };
type LintResult = { filePath: string; messages: Message[] };

/** Lints `text` as each of `plantedPaths`, then the files `onDisk`, with the repository config. */
function lint(text: string, plantedPaths: readonly string[], onDisk: readonly string[]): LintResult[] {
  const program = `
    const { ESLint } = require('eslint');
    const path = require('node:path');
    const [text, planted, disk, keep] = JSON.parse(process.argv[1]);
    const eslint = new ESLint({ cwd: process.cwd(), ruleFilter: ({ ruleId }) => keep.includes(ruleId) });
    (async () => {
      const results = [];
      for (const filePath of planted) results.push(...(await eslint.lintText(text, { filePath })));
      if (disk.length > 0) results.push(...(await eslint.lintFiles(disk)));
      process.stdout.write(JSON.stringify(results.map((r) => ({
        filePath: path.relative(process.cwd(), r.filePath),
        messages: r.messages.map((m) => ({
          ruleId: m.ruleId ?? null,
          messageId: m.messageId ?? null,
          fatal: m.fatal === true,
          message: m.message,
        })),
      }))));
    })().catch((e) => { process.stderr.write(String((e && e.stack) || e)); process.exit(1); });
  `;
  const out = execFileSync(process.execPath, ['-e', program, JSON.stringify([text, plantedPaths, onDisk, [RULE_ID, CANARY]])], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out) as LintResult[];
}

const orderPathFiles = repoFiles().filter((f) => SOURCE.test(f) && ORDER_PATH.some((dir) => f.startsWith(`${dir}/`)));

let results: LintResult[] = [];
const planted = (filePath: string): LintResult => {
  const found = results.find((r) => r.filePath === filePath);
  if (found === undefined) throw new Error(`no lint result for ${filePath}`);
  return found;
};
const fired = (result: LintResult): (string | null)[] =>
  result.messages.filter((m) => m.ruleId === RULE_ID).map((m) => m.messageId);

beforeAll(() => {
  results = lint(PLANTED, [...IN_SCOPE, ...OUT_OF_SCOPE], orderPathFiles);
}, 120_000);

test('every file parsed, so no verdict below is vacuous', () => {
  const fatal = results.flatMap((r) => r.messages.filter((m) => m.fatal).map((m) => `${r.filePath}: ${m.message}`));
  expect(fatal).toEqual([]);
});

test.each(IN_SCOPE)('refuses the planted retrying helper at %s', (filePath) => {
  const result = planted(filePath);
  expect(result.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(result)).toEqual(['load', 'define']);
});

test.each(OUT_OF_SCOPE)('lints %s, and does not apply the rule there', (filePath) => {
  const result = planted(filePath);
  // The canary shows the file was linted with the repository config.
  expect(result.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(result)).toEqual([]);
});

// Every way an inline comment could switch the rule off. On the order path the config
// sets noInlineConfig, so none of them is read.
const DISABLED: Record<string, string> = {
  'eslint-disable block': `/* eslint-disable ${RULE_ID} */\n${PLANTED}`,
  'eslint-disable for every rule': `/* eslint-disable */\n${PLANTED}`,
  'eslint-disable-next-line': PLANTED.split('\n')
    .map((line) => (line === '' ? line : `// eslint-disable-next-line ${RULE_ID}\n${line}`))
    .join('\n'),
  'eslint-disable-line': PLANTED.split('\n')
    .map((line) => (line === '' ? line : `${line} // eslint-disable-line ${RULE_ID}`))
    .join('\n'),
  'rule turned off in a comment': `/* eslint ${RULE_ID}: off */\n${PLANTED}`,
};

test.each(Object.keys(DISABLED))('an inline comment cannot switch the rule off on the order path: %s', (how) => {
  const filePath = 'services/executor/src/planted-disabled.ts';
  const [result] = lint(DISABLED[how] as string, [filePath], []);
  expect(result?.messages.filter((m) => m.fatal)).toEqual([]);
  expect(fired(result as LintResult)).toEqual(['load', 'define']);
}, 120_000);

test('the real order-path files git lists are linted and clean of the rule', () => {
  // Zero files would make "clean" say nothing.
  expect(orderPathFiles.length).toBeGreaterThan(0);
  for (const dir of ORDER_PATH) expect(orderPathFiles.some((f) => f.startsWith(`${dir}/`))).toBe(true);
  const onDisk = results.filter((r) => orderPathFiles.includes(r.filePath));
  expect(onDisk.map((r) => r.filePath).sort()).toEqual([...orderPathFiles].sort());
  expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});
