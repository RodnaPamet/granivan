// A source scan's population comes from git (repoFiles() or repo_files()), never from
// a directory walk of the repository root. A walk sees what git does not track: a
// worktree under .claude/worktrees/ holds a full copy of the repository, and node_modules,
// .venv and build output hold thousands of files. A scan that walks the root reads them
// all and reports on files nobody wrote. Walks of a subdirectory or a temporary
// directory are fine, and stay green.
import { isTestSource, rootWalkProblems } from './lib/root-walks.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

/** The problems in one planted file; `modules` are the other files it may import. */
function plant(rel: string, src: string, modules: Record<string, string> = {}): string[] {
  const files = new Map<string, string>([[rel, src], ...Object.entries(modules)]);
  return rootWalkProblems(rel, src, (r) => files.get(r));
}

const TS_HELPER = {
  'tests/helpers/repo-files.ts': ["import { resolve } from 'node:path';", "export const REPO_ROOT = resolve(__dirname, '..', '..');", ''].join('\n'),
};
const PY_HELPER = {
  'tests/py/repo_files.py': ['from pathlib import Path', '', 'REPO_ROOT = Path(__file__).resolve().parents[2]', ''].join('\n'),
};

describe('a TypeScript or JavaScript test that walks the root fails', () => {
  test.each([
    ['readdirSync on REPO_ROOT', "import { readdirSync } from 'node:fs';\nimport { REPO_ROOT } from '../helpers/repo-files.ts';\nreaddirSync(REPO_ROOT);\n"],
    ['fs.readdirSync on process.cwd()', "import * as fs from 'node:fs';\nfs.readdirSync(process.cwd());\n"],
    ['readdirSync on cwd() of an imported process', "import process from 'node:process';\nimport { readdirSync } from 'node:fs';\nreaddirSync(process.cwd());\n"],
    ['readdir from fs/promises on "."', "import { readdir } from 'node:fs/promises';\nawait readdir('.');\n"],
    ['opendirSync on __dirname climbed to the root', "import { opendirSync } from 'node:fs';\nimport { resolve } from 'node:path';\nopendirSync(resolve(__dirname, '..', '..'));\n"],
    ['a const that aliases the root', "import { readdirSync } from 'node:fs';\nimport { join } from 'node:path';\nconst here = __dirname;\nconst top = join(here, '..', '..');\nreaddirSync(top);\n"],
    ['a template literal of the root', "import { readdirSync } from 'node:fs';\nimport { REPO_ROOT } from '../helpers/repo-files.ts';\nreaddirSync(`${REPO_ROOT}`);\n"],
    ['require and path.resolve(".")', "const fs = require('fs');\nconst path = require('path');\nfs.readdirSync(path.resolve('.'));\n"],
    ['a local walk function handed the root', "import { readdirSync } from 'node:fs';\nimport { REPO_ROOT } from '../helpers/repo-files.ts';\nfunction walk(dir: string): string[] {\n  return readdirSync(dir);\n}\nwalk(REPO_ROOT);\n"],
    ['a parameter whose default is the root', "import { readdirSync } from 'node:fs';\nconst list = (dir = process.cwd()) => readdirSync(dir);\nlist();\n"],
    ['globSync with cwd set to the root', "import { globSync } from 'glob';\nimport { REPO_ROOT } from '../helpers/repo-files.ts';\nglobSync('**/*.ts', { cwd: REPO_ROOT });\n"],
    ['a glob with no cwd and no static prefix', "import { glob } from 'node:fs/promises';\nglob('**/*.md');\n"],
    ['a package walker named walk', "import walk from 'klaw';\nwalk(process.cwd());\n"],
  ])('%s', (_name, src) => {
    expect(plant('tests/guards/planted.test.ts', src, TS_HELPER)).toHaveLength(1);
  });

  test('a walker imported from another module, handed the root', () => {
    const lib = "import { readdirSync } from 'node:fs';\nexport function markdownFiles(dir) {\n  return readdirSync(dir).filter((f) => f.endsWith('.md'));\n}\n";
    const src = "import { fileURLToPath } from 'node:url';\nimport { markdownFiles } from '../lib.mjs';\nconst REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));\nmarkdownFiles(REPO_ROOT);\n";
    expect(plant('scripts/roadmap/test/planted.test.mjs', src, { 'scripts/roadmap/lib.mjs': lib })).toEqual([
      'scripts/roadmap/test/planted.test.mjs:4: markdownFiles reads the repository root. List files with repoFiles() from tests/helpers/repo-files.ts.',
    ]);
  });
});

describe('a Python test that walks the root fails', () => {
  test.each([
    ['os.listdir with no argument', 'import os\n\nos.listdir()\n'],
    ['os.walk on "."', 'import os\n\nfor _ in os.walk("."):\n    pass\n'],
    ['os.walk on parents[2] of a file in tests/py', 'import os\nfrom pathlib import Path\n\nROOT = Path(__file__).resolve().parents[2]\nfor _ in os.walk(ROOT):\n    pass\n'],
    ['rglob on the root', 'from pathlib import Path\n\nfiles = list(Path(__file__).resolve().parents[2].rglob("*.py"))\n'],
    ['Path.cwd().iterdir()', 'from pathlib import Path\n\nnames = [p.name for p in Path.cwd().iterdir()]\n'],
    ['glob.glob with root_dir set to the root', 'import glob\nfrom repo_files import REPO_ROOT\n\nglob.glob("**", root_dir=REPO_ROOT, recursive=True)\n'],
    ['glob.glob with no root_dir and no static prefix', 'from glob import glob\n\nglob("*")\n'],
    ['os.listdir on REPO_ROOT imported from repo_files', 'import os\n\nfrom repo_files import REPO_ROOT\n\nos.listdir(REPO_ROOT)\n'],
    ['a local function handed the root', 'import os\n\nfrom repo_files import REPO_ROOT\n\n\ndef entries(top):\n    return list(os.scandir(top))\n\n\nentries(REPO_ROOT)\n'],
    ['a parameter whose default is the working directory', 'import os\n\n\ndef entries(top=os.getcwd()):\n    return os.listdir(top)\n\n\nentries()\n'],
    ['a test that walks the root inside its body', 'import os\n\nfrom repo_files import REPO_ROOT\n\n\ndef test_x() -> None:\n    assert os.listdir(REPO_ROOT)\n'],
  ])('%s', (_name, src) => {
    expect(plant('tests/py/test_planted.py', src, PY_HELPER)).toHaveLength(1);
  });

  test('os.path.dirname chains climbed to the root, in a conftest.py at the root', () => {
    const src = 'import os\n\nHERE = os.path.dirname(os.path.abspath(__file__))\nNAMES = os.listdir(HERE)\n';
    expect(plant('conftest.py', src)).toEqual([
      'conftest.py:4: os.listdir reads the repository root. List files with repo_files() from tests/py/repo_files.py.',
    ]);
  });
});

describe('a walk of anything but the root passes', () => {
  test.each([
    ['a subdirectory of the root', "import { readdirSync } from 'node:fs';\nimport { join } from 'node:path';\nimport { REPO_ROOT } from '../helpers/repo-files.ts';\nreaddirSync(join(REPO_ROOT, 'docs/facts'));\n"],
    ['a temporary directory', "import { mkdtempSync, readdirSync } from 'node:fs';\nimport { tmpdir } from 'node:os';\nimport { join } from 'node:path';\nconst dir = mkdtempSync(join(tmpdir(), 'x-'));\nreaddirSync(dir);\n"],
    ['a glob whose pattern names a subdirectory', "import { glob } from 'node:fs/promises';\nglob('docs/**/*.md');\n"],
    ['git run at the root, which is not a walk', "import { execFileSync } from 'node:child_process';\nimport { REPO_ROOT } from '../helpers/repo-files.ts';\nexecFileSync('git', ['ls-files'], { cwd: REPO_ROOT });\n"],
    ['a walk named only in a comment or a string', "// readdirSync(REPO_ROOT) would read node_modules too.\nconst hint = 'readdirSync(process.cwd())';\nexport { hint };\n"],
    ['a local walk function handed a subdirectory', "import { readdirSync } from 'node:fs';\nimport { join } from 'node:path';\nimport { REPO_ROOT } from '../helpers/repo-files.ts';\nfunction walk(dir: string): string[] {\n  return readdirSync(dir);\n}\nwalk(join(REPO_ROOT, 'docs'));\n"],
  ])('%s', (_name, src) => {
    expect(plant('tests/guards/planted.test.ts', src, TS_HELPER)).toEqual([]);
  });

  test('a function handed the root that walks only subdirectories of it', () => {
    const lib = "import { readdirSync } from 'node:fs';\nimport { join } from 'node:path';\nexport function checkTree(root) {\n  return ['docs/roadmap', 'docs/facts'].flatMap((d) => readdirSync(join(root, d)));\n}\n";
    const src = "import { checkTree } from '../check-ids.mjs';\nimport { REPO_ROOT } from '../lib.mjs';\ncheckTree(REPO_ROOT);\n";
    const root = "import { fileURLToPath } from 'node:url';\nexport const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));\n";
    expect(plant('scripts/roadmap/test/planted.test.mjs', src, { 'scripts/roadmap/check-ids.mjs': lib, 'scripts/roadmap/lib.mjs': root })).toEqual([]);
  });

  test('repoFiles(REPO_ROOT) lists the root from git', () => {
    const helper = { 'tests/helpers/repo-files.ts': readRepoFile('tests/helpers/repo-files.ts') };
    const src = "import { REPO_ROOT, repoFiles } from '../helpers/repo-files.ts';\nrepoFiles(REPO_ROOT);\n";
    expect(plant('tests/guards/planted.test.ts', src, helper)).toEqual([]);
  });

  test.each([
    ['a subdirectory of the root', 'import os\n\nfrom repo_files import REPO_ROOT\n\nos.listdir(REPO_ROOT / "tests")\n'],
    ['a glob whose pattern names a subdirectory', 'from repo_files import REPO_ROOT\n\nfiles = list(REPO_ROOT.glob("py/*/tests/test_*.py"))\n'],
    ['a walk named only in a comment or a string', '# os.listdir(REPO_ROOT) would read .venv too.\nHINT = "os.walk(REPO_ROOT)"\n'],
    ['a pytest temporary directory', 'def test_x(tmp_path) -> None:\n    assert not list(tmp_path.iterdir())\n'],
    ['repo_files() from git', 'from repo_files import repo_files\n\nFILES = repo_files()\n'],
  ])('Python: %s', (_name, src) => {
    expect(plant('tests/py/test_planted.py', src, PY_HELPER)).toEqual([]);
  });
});

describe('the population', () => {
  test.each([
    ['tests/guards/deferrals.test.ts', true],
    ['tests/helpers/repo-files.ts', true],
    ['scripts/roadmap/test/check-ids.test.mjs', true],
    ['scripts/roadmap/test/helpers.mjs', true],
    ['tests/py/test_network_guard.py', true],
    ['tests/py/netguard.py', true],
    ['py/core/tests/test_content_id.py', true],
    ['packages/core/src/content-id.test.ts', true],
    ['apps/desk/src/view.spec.tsx', true],
    ['conftest.py', true],
    ['py/core/src/granivan_core/content_id_test.py', true],
    ['packages/core/src/content-id.ts', false],
    ['scripts/roadmap/lib.mjs', false],
    ['tests/quarantine.json', false],
    ['docs/testing.md', false],
  ])('%s is scanned: %s', (rel, scanned) => {
    expect(isTestSource(rel)).toBe(scanned);
  });
});

test('no test file in the repository walks the root', () => {
  const all = repoFiles();
  const listed = new Set(all);
  const read = (rel: string): string | undefined => (listed.has(rel) ? readRepoFile(rel) : undefined);
  const population = all.filter(isTestSource);
  // Zero is never complete: the scan must cover the runners' files it is about.
  for (const kind of [/^scripts\/.+\/test\/.+\.test\.mjs$/, /^tests\/py\/test_.+\.py$/, /^tests\/guards\/.+\.test\.ts$/, /^py\/.+\/tests\/test_.+\.py$/]) {
    expect(population.filter((f) => kind.test(f)).length).toBeGreaterThan(0);
  }
  expect(population.flatMap((f) => rootWalkProblems(f, readRepoFile(f), read))).toEqual([]);
});
