// Every Dockerfile base image carries an @sha256 digest and builds linux/arm64 (MH-1).
import { dockerfileProblems } from './lib/docker-pins.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const DIGEST = 'python:3.12.16-slim@sha256:' + 'a'.repeat(64);

test('a base image without a digest is refused', () => {
  expect(dockerfileProblems('Dockerfile', 'FROM --platform=linux/arm64 python:3.12-slim\n')).toEqual([
    'Dockerfile:1: base image python:3.12-slim has no @sha256 digest',
  ]);
});

test('a base image without the arm64 platform is refused', () => {
  expect(dockerfileProblems('Dockerfile', `FROM ${DIGEST}\n`)).toEqual(['Dockerfile:1: FROM does not build --platform=linux/arm64']);
});

test('a later stage may start from an earlier stage by name', () => {
  const text = `FROM --platform=linux/arm64 ${DIGEST} AS build\nFROM build\n`;
  expect(dockerfileProblems('Dockerfile', text)).toEqual([]);
});

test('every Dockerfile in the repository is pinned by digest', () => {
  const dockerfiles = repoFiles().filter((f) => /(^|\/)Dockerfile(\.[^/]+)?$/.test(f));
  expect(dockerfiles.length).toBeGreaterThan(0);
  expect(dockerfiles.flatMap((f) => dockerfileProblems(f, readRepoFile(f)))).toEqual([]);
});
