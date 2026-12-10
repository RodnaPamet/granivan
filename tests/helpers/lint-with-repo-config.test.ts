// The helper hands the project service exactly the planted TypeScript paths the typed
// block covers, and the typed block it names is the one eslint.config.mjs declares.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './repo-files.ts';
import { TYPED_LINT_FILES, lintWithRepoConfig, typedPlantedPaths } from './lint-with-repo-config.ts';

test('only TypeScript paths under the typed block go to the default project', () => {
  expect(
    typedPlantedPaths([
      'packages/core/src/a.ts',
      'packages/core/scripts/b.cts',
      'services/executor/src/c.mts',
      'services/executor/src/d.js',
      'apps/worker/src/e.ts',
      'apps/desk/src/f.ts',
      'scripts/ci/g.ts',
    ]),
  ).toEqual(['packages/core/src/a.ts', 'packages/core/scripts/b.cts', 'services/executor/src/c.mts', 'apps/worker/src/e.ts']);
});

test('eslint.config.mjs declares the same typed files', () => {
  const config = readFileSync(join(REPO_ROOT, 'eslint.config.mjs'), 'utf8');
  for (const glob of TYPED_LINT_FILES) expect(config).toContain(`'${glob}'`);
});

test('a planted TypeScript file under the typed block parses, and so does one outside it', () => {
  const results = lintWithRepoConfig('export const x = 1;\n', ['packages/core/src/planted-helper.ts', 'apps/desk/src/planted-helper.ts'], [], ['no-debugger']);
  expect(results.flatMap((r) => r.messages.filter((m) => m.fatal))).toEqual([]);
  expect(results.map((r) => r.filePath)).toEqual(['packages/core/src/planted-helper.ts', 'apps/desk/src/planted-helper.ts']);
}, 120_000);
