// Dependabot watches the directory of every Dockerfile, and offers only patch releases
// of the python base image (requires-python pins one minor; see python-minor-agrees).
import { parseDependabot, pythonMinorIgnoreProblems, unwatchedDockerfileProblems } from './lib/dependabot.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const docker = (extra: string): string =>
  `version: 2\nupdates:\n  - package-ecosystem: docker\n    directories:\n      - "/py/a"\n    schedule:\n      interval: weekly\n${extra}`;
const IGNORE =
  '    ignore:\n      - dependency-name: python\n        update-types:\n          - version-update:semver-major\n          - version-update:semver-minor\n';

test('a Dockerfile in a directory Dependabot does not watch is refused', () => {
  const updates = parseDependabot(docker(IGNORE));
  expect(unwatchedDockerfileProblems(['py/a/Dockerfile', 'py/b/Dockerfile', 'Dockerfile'], updates)).toEqual([
    "py/b/Dockerfile: Dependabot's docker entries do not watch /py/b",
    "Dockerfile: Dependabot's docker entries do not watch /",
  ]);
});

test('a docker entry that would offer a new python minor is refused', () => {
  expect(pythonMinorIgnoreProblems(parseDependabot(docker('')))).toEqual([
    'dependabot.yml docker entry 0: python is not ignored for version-update:semver-major and version-update:semver-minor',
  ]);
  const onlyMajor = '    ignore:\n      - dependency-name: python\n        update-types: ["version-update:semver-major"]\n';
  expect(pythonMinorIgnoreProblems(parseDependabot(docker(onlyMajor)))).toEqual([
    'dependabot.yml docker entry 0: python is not ignored for version-update:semver-minor',
  ]);
});

test('a file with no docker entry is refused, and a complete entry passes', () => {
  expect(pythonMinorIgnoreProblems(parseDependabot('version: 2\nupdates: []\n'))).toEqual(['dependabot.yml: no docker entry']);
  expect(pythonMinorIgnoreProblems(parseDependabot(docker(IGNORE)))).toEqual([]);
});

test('the repository: every Dockerfile is watched, and python stays on its minor', () => {
  const updates = parseDependabot(readRepoFile('.github/dependabot.yml'));
  const dockerfiles = repoFiles().filter((f) => /(^|\/)Dockerfile(\.[^/]+)?$/.test(f));
  expect(dockerfiles.length).toBeGreaterThan(0);
  expect(unwatchedDockerfileProblems(dockerfiles, updates)).toEqual([]);
  expect(pythonMinorIgnoreProblems(updates)).toEqual([]);
});
