// G33: a licence the allowlist marks `use: dependency-only` (MPL-2.0, copyleft for each
// file it covers) may be installed as a dependency, never copied into this repository.
// scripts/ci/lib/licences.ts recognises a copy by the notice such a file carries; this
// guard proves it finds a planted copy, refuses a dependency-only licence it cannot
// recognise, and passes the real repository.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { ALLOWLIST_FILE } from '../../scripts/ci/lib/licence-inputs.ts';
import { COPY_MARKERS, copiedLicenceProblems, parseLicenceAllowlist } from '../../scripts/ci/lib/licences.ts';

const REAL = parseLicenceAllowlist(readRepoFile(ALLOWLIST_FILE));

// The notices, built from parts so this file does not carry them.
const MPL = ['Mozilla', 'Public', 'License'].join(' ');
const NOTICES = {
  'block comment': `/* This Source Code Form is subject to the terms of the ${MPL.replace(' License', '')}\n * License, v. 2.0. If a copy of the MPL was not distributed with this\n * file, You can obtain one at https://mozilla.org/${'MPL'}/2.0/. */\nexport const x = 1;\n`,
  'hash comment': `# This Source Code Form is subject to the terms of the\n# ${MPL}, v. 2.0.\nx = 1\n`,
  'SPDX tag': `// ${['SPDX', 'License', 'Identifier'].join('-')}: ${'MPL'}-2.0\nexport const x = 1;\n`,
  'URL alone': `// see http://mozilla.org/${'MPL'}/2.0/\n`,
};

test('every dependency-only licence in the allowlist has a way to recognise a copy', () => {
  const ids = REAL.allowed.filter((a) => a.use === 'dependency-only').map((a) => a.id.toLowerCase());
  expect(ids.length).toBeGreaterThan(0);
  for (const id of ids) expect([id, (COPY_MARKERS[id] ?? []).length > 0]).toEqual([id, true]);
});

test.each(Object.entries(NOTICES))('a planted file carrying the MPL-2.0 notice (%s) fails', (_, text) => {
  expect(copiedLicenceProblems(REAL, [{ path: 'packages/x/vendored.ts', text }])).toEqual([
    'packages/x/vendored.ts: carries the MPL-2.0 notice; code under a dependency-only licence is installed as a dependency, never copied in',
  ]);
});

test('a file that only names the licence in prose passes', () => {
  expect(copiedLicenceProblems(REAL, [{ path: 'docs/a.md', text: 'MPL-2.0 is allowed as a dependency only.\n' }])).toEqual([]);
});

test('a licence the allowlist makes copyable is not scanned for', () => {
  const copyable = parseLicenceAllowlist(readRepoFile(ALLOWLIST_FILE).replace('{ id: MPL-2.0, use: dependency-only }', '{ id: MPL-2.0, use: any }'));
  expect(copiedLicenceProblems(copyable, [{ path: 'a.ts', text: NOTICES['SPDX tag'] }])).toEqual([]);
});

test('a dependency-only licence with no marker fails, so a new one cannot be added unchecked', () => {
  const widened = parseLicenceAllowlist(
    readRepoFile(ALLOWLIST_FILE).replace('  - { id: MPL-2.0, use: dependency-only }', '  - { id: MPL-2.0, use: dependency-only }\n  - { id: EPL-2.0, use: dependency-only }'),
  );
  expect(copiedLicenceProblems(widened, [])).toEqual([
    'EPL-2.0 is dependency-only, but COPY_MARKERS in scripts/ci/lib/licences.ts cannot recognise a copy of it; add its notice there',
  ]);
});

test('no file in the repository carries the notice of a dependency-only licence', () => {
  const files = repoFiles().map((path) => ({ path, text: readFileSync(join(REPO_ROOT, path), 'latin1') }));
  expect(files.length).toBeGreaterThan(100);
  expect(copiedLicenceProblems(REAL, files)).toEqual([]);
});
