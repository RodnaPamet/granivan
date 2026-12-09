// One Python minor everywhere: .python-version, every requires-python, every python
// base image. A Dependabot bump of a base image to another minor fails here.
import { dockerPythonImages, pythonMinorProblems, requiresPythonMinor } from './lib/python-minor.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const DIGEST = '@sha256:' + 'a'.repeat(64);
const version = { file: '.python-version', text: '3.12\n' };
const pyproject = (req: string): string => `[project]\nname = "x"\nrequires-python = "${req}"\n`;
const docker = (tag: string): string => `FROM --platform=linux/arm64 python:${tag}${DIGEST}\n`;

test('a base image on another minor is refused', () => {
  expect(pythonMinorProblems(version, [], [{ file: 'py/a/Dockerfile', text: docker('3.15.0-slim') }])).toEqual([
    `py/a/Dockerfile:1: python base image python:3.15.0-slim${DIGEST} is 3.15, .python-version names 3.12`,
  ]);
});

test('a requires-python on another minor, or not pinned to one minor, is refused', () => {
  expect(
    pythonMinorProblems(version, [
      { file: 'py/a/pyproject.toml', text: pyproject('==3.13.*') },
      { file: 'py/b/pyproject.toml', text: pyproject('>=3.12') },
      { file: 'py/c/pyproject.toml', text: '[project]\nname = "c"\n' },
    ], []),
  ).toEqual([
    'py/a/pyproject.toml: requires-python names 3.13, .python-version names 3.12',
    'py/b/pyproject.toml: requires-python is not of the form "==X.Y.*"',
    'py/c/pyproject.toml: [project] has no requires-python',
  ]);
});

test('a python image with no version in its tag is refused', () => {
  expect(pythonMinorProblems(version, [], [{ file: 'Dockerfile', text: docker('slim') }])).toEqual([
    `Dockerfile:1: python base image python:slim${DIGEST} has no X.Y version in its tag`,
  ]);
});

test('the same minor everywhere passes; a non-python image and a workspace root are ignored', () => {
  const files = [{ file: 'py/a/Dockerfile', text: `${docker('3.12.16-slim')}FROM --platform=linux/arm64 debian:13${DIGEST}\n` }];
  expect(pythonMinorProblems(version, [{ file: 'pyproject.toml', text: '[tool.uv.workspace]\n' }, { file: 'py/a/pyproject.toml', text: pyproject('==3.12.*') }], files)).toEqual([]);
});

test('the readers recognise the official image under each of its names', () => {
  expect(dockerPythonImages(`FROM docker.io/library/python:3.12.16-slim${DIGEST}\nFROM library/python:3.12\nFROM pythonista:3.15\n`).map((i) => i.minor)).toEqual(['3.12', '3.12']);
  expect(requiresPythonMinor(pyproject('==3.12.*'))).toEqual({ found: true, minor: '3.12' });
});

test('the repository names one Python minor', () => {
  const files = repoFiles();
  const pyprojects = files.filter((f) => /(^|\/)pyproject\.toml$/.test(f));
  const dockerfiles = files.filter((f) => /(^|\/)Dockerfile(\.[^/]+)?$/.test(f));
  expect(pyprojects.length).toBeGreaterThan(1);
  expect(dockerfiles.length).toBeGreaterThan(0);
  expect(
    pythonMinorProblems(
      { file: '.python-version', text: readRepoFile('.python-version') },
      pyprojects.map((file) => ({ file, text: readRepoFile(file) })),
      dockerfiles.map((file) => ({ file, text: readRepoFile(file) })),
    ),
  ).toEqual([]);
});
