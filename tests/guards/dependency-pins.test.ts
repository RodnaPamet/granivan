// G33: every dependency is pinned exactly, npm and Python alike.
import { npmPinProblems } from './lib/npm-pins.ts';
import { lockedVersions, pythonPinProblems } from './lib/python-pins.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const files = repoFiles();

describe('npm', () => {
  test('a caret, tilde, star or tag range is refused', () => {
    const problems = npmPinProblems('package.json', {
      dependencies: { a: '^1.2.3', b: '~1.2.3', c: '*', d: 'latest', e: '1.2.3' },
      overrides: { f: '>=2.0.0' },
    });
    expect(problems).toEqual([
      'package.json: dependencies.a is "^1.2.3", not one exact version',
      'package.json: dependencies.b is "~1.2.3", not one exact version',
      'package.json: dependencies.c is "*", not one exact version',
      'package.json: dependencies.d is "latest", not one exact version',
      'package.json: overrides.f is ">=2.0.0", not one exact version',
    ]);
  });

  test('every package.json in the repository pins exactly', () => {
    const manifests = files.filter((f) => f === 'package.json' || f.endsWith('/package.json'));
    expect(manifests.length).toBeGreaterThan(1);
    const problems = manifests.flatMap((f) => npmPinProblems(f, JSON.parse(readRepoFile(f)) as Record<string, unknown>));
    expect(problems).toEqual([]);
  });
});

describe('Python', () => {
  const lock = `version = 1\n[[package]]\nname = "pytest"\nversion = "9.2.0"\nsource = { registry = "https://pypi.org/simple" }\n[[package]]\nname = "granivan-core"\nversion = "0.0.0"\nsource = { editable = "py/core" }\n`;
  const project = (deps: string, build = '"uv_build==0.13.13"'): string =>
    `[project]\nname = "x"\nversion = "0"\ndependencies = [${deps}]\n[build-system]\nrequires = [${build}]\n`;

  test('a range, a missing pin and a pin that differs from uv.lock are refused', () => {
    const versions = lockedVersions(lock);
    expect(pythonPinProblems('a/pyproject.toml', project('"pytest>=9"'), versions)).toEqual(['a/pyproject.toml: "pytest>=9" is not pinned with ==']);
    expect(pythonPinProblems('a/pyproject.toml', project('"pytest==9.1.0"'), versions)).toEqual([
      'a/pyproject.toml: pytest==9.1.0 but uv.lock holds 9.2.0',
    ]);
    expect(pythonPinProblems('a/pyproject.toml', project('"requests==2.0.0"'), versions)).toEqual([
      'a/pyproject.toml: requests==2.0.0 is not in uv.lock',
    ]);
    expect(pythonPinProblems('a/pyproject.toml', project('', '"uv_build>=0.13"'), versions)).toEqual([
      'a/pyproject.toml: build requirement "uv_build>=0.13" is not pinned with ==',
    ]);
  });

  test('a pin equal to uv.lock and a workspace member pass', () => {
    expect(pythonPinProblems('a/pyproject.toml', project('"pytest==9.2.0", "granivan-core"'), lockedVersions(lock))).toEqual([]);
  });

  test('every pyproject.toml pins each direct dependency to the version in uv.lock', () => {
    const versions = lockedVersions(readRepoFile('uv.lock'));
    const projects = files.filter((f) => f === 'pyproject.toml' || f.endsWith('/pyproject.toml'));
    expect(projects.length).toBeGreaterThan(1);
    expect(projects.flatMap((f) => pythonPinProblems(f, readRepoFile(f), versions))).toEqual([]);
  });
});
