// Lints planted text and real files with the repository's eslint.config.mjs, exactly as
// `npx eslint .` would, for the config tests beside each rule in eslint-rules/rules/.
//
// ESLint runs in a child process because it loads eslint.config.mjs with a native
// dynamic import, which Jest's module system does not provide. Only the rules named in
// `keep` run, so a planted file is judged by the rule under test and a canary.
//
// Typed linting (local/no-float-money) covers TypeScript files under packages/,
// services/ and apps/worker/src. A planted path there exists in no tsconfig, so the
// project service refuses it ("was not found by the project service") unless it is
// named in allowDefaultProject. This passes exactly the planted TypeScript paths that
// the typed block covers, as exact paths: `**` and a bare `*` are refused, and at most
// 8 files may go through the default project in one process.
import { execFileSync } from 'node:child_process';
import { REPO_ROOT } from './repo-files.ts';

/** The files of the typed block in eslint.config.mjs; no-float-money.config.test.ts holds them. */
export const TYPED_LINT_FILES: readonly string[] = [
  'packages/**/*.{ts,tsx,mts,cts}',
  'services/**/*.{ts,tsx,mts,cts}',
  'apps/worker/src/**/*.{ts,tsx,mts,cts}',
];

const TYPED_PATH = /^(?:packages\/.+|services\/.+|apps\/worker\/src\/.+)\.(?:ts|tsx|mts|cts)$/;

/** The planted paths that need the default project: TypeScript under the typed block. */
export const typedPlantedPaths = (paths: readonly string[]): string[] => paths.filter((p) => TYPED_PATH.test(p));

export type LintMessage = { ruleId: string | null; messageId: string | null; fatal: boolean; message: string; line: number };
export type LintResult = { filePath: string; messages: LintMessage[] };

/** Lints `text` as each of `plantedPaths`, then the files `onDisk`, keeping only the rules in `keep`. */
export function lintWithRepoConfig(text: string, plantedPaths: readonly string[], onDisk: readonly string[], keep: readonly string[]): LintResult[] {
  const typed = typedPlantedPaths(plantedPaths);
  if (typed.length > 8) throw new Error(`at most 8 planted TypeScript files per process; got ${typed.length}`);
  const program = `
    const { ESLint } = require('eslint');
    const path = require('node:path');
    const [text, planted, disk, keep, typedFiles, typed] = JSON.parse(process.argv[1]);
    const overrideConfig = typed.length === 0 ? [] : [{
      files: typedFiles,
      languageOptions: { parserOptions: { projectService: { allowDefaultProject: typed } } },
    }];
    const eslint = new ESLint({ cwd: process.cwd(), overrideConfig, ruleFilter: ({ ruleId }) => keep.includes(ruleId) });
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
          line: m.line ?? 0,
        })),
      }))));
    })().catch((e) => { process.stderr.write(String((e && e.stack) || e)); process.exit(1); });
  `;
  const out = execFileSync(process.execPath, ['-e', program, JSON.stringify([text, plantedPaths, onDisk, keep, TYPED_LINT_FILES, typed])], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out) as LintResult[];
}

/** The result for one planted path; throws when the run did not lint it. */
export function resultFor(results: readonly LintResult[], filePath: string): LintResult {
  const found = results.find((r) => r.filePath === filePath);
  if (found === undefined) throw new Error(`no lint result for ${filePath}`);
  return found;
}
