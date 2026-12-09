// The population and the verdict of tests/guards/source-scan-population-from-git.test.ts:
// no test file hands the repository root to a directory walk.
import { jsRootWalks, type ReadModule } from './root-walks-js.ts';
import { pyRootWalks } from './root-walks-py.ts';

const JS_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const PY_SOURCE = /\.py$/;

/**
 * A file a test runner loads, or a helper beside one: under a `test` or `tests`
 * directory anywhere, or named as a test (`*.test.*`, `*.spec.*`, `test_*.py`,
 * `*_test.py`, `conftest.py`).
 */
export function isTestSource(rel: string): boolean {
  if (!JS_SOURCE.test(rel) && !PY_SOURCE.test(rel)) return false;
  if (/(^|\/)tests?\//.test(rel)) return true;
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  return /\.(test|spec)\.[^.]+$/.test(name) || /^(test_.*|.*_test|conftest)\.py$/.test(name);
}

/** One message per walk in the file that is handed the repository root. */
export function rootWalkProblems(rel: string, text: string, read: ReadModule): string[] {
  if (PY_SOURCE.test(rel)) {
    return pyRootWalks(rel, text, read).map(
      (w) => `${rel}:${w.line}: ${w.what} reads the repository root. List files with repo_files() from tests/py/repo_files.py.`,
    );
  }
  return jsRootWalks(rel, text, read).map(
    (w) => `${rel}:${w.line}: ${w.what} reads the repository root. List files with repoFiles() from tests/helpers/repo-files.ts.`,
  );
}
