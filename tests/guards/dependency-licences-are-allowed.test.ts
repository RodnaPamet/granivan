// G33: every installed npm and Python dependency carries a licence on
// deploy/licence-allowlist.yaml, or an exception names its exact version. An unlisted,
// unknown or missing licence fails. scripts/ci/check-licences.ts runs the same check in
// the audit job; this file proves it refuses planted dependencies and passes the real tree.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { REPO_ROOT, readRepoFile } from '../helpers/repo-files.ts';
import { checkLicences, readPythonMetadata } from '../../scripts/ci/lib/licence-inputs.ts';
import {
  type DependencyPackage,
  type LicenceAllowlist,
  type LockedPython,
  type PythonMetadata,
  SpdxSyntaxError,
  licenceProblems,
  npmInstalledProblems,
  npmPackagesFromLock,
  parseLicenceAllowlist,
  parseSpdx,
  pythonLockedPackages,
  pythonPackages,
  pythonReading,
  renderSpdx,
  spdxAllowed,
} from '../../scripts/ci/lib/licences.ts';

const HELPER = join(REPO_ROOT, 'scripts/ci/python-licence-metadata.py');
const VENV_PYTHON = join(REPO_ROOT, '.venv/bin/python');
const ALLOWED = new Set(['mit', 'apache-2.0', 'bsd-2-clause', 'bsd-3-clause', 'isc', '0bsd', 'psf-2.0', 'mpl-2.0']);

const ALLOWLIST_YAML = (exceptions = 'npm: []\n  python: []'): string => `allowed:
  - { id: MIT, use: any }
  - { id: Apache-2.0, use: any }
  - { id: BSD-2-Clause, use: any }
  - { id: BSD-3-Clause, use: any }
  - { id: ISC, use: any }
  - { id: 0BSD, use: any }
  - { id: PSF-2.0, use: any }
  - { id: MPL-2.0, use: dependency-only }
exceptions:
  ${exceptions}
`;
const allowlist = (exceptions?: string): LicenceAllowlist => parseLicenceAllowlist(ALLOWLIST_YAML(exceptions));

const npm = (name: string, version: string, licence: string | undefined): DependencyPackage =>
  npmPackagesFromLock({ packages: { [`node_modules/${name}`]: { version, ...(licence === undefined ? {} : { license: licence }) } } })
    .packages[0] as DependencyPackage;

const meta = (name: string, version: string, fields: Partial<Omit<PythonMetadata, 'name' | 'version'>> = {}): PythonMetadata => ({
  name,
  version,
  licenseExpression: null,
  license: null,
  classifiers: [],
  ...fields,
});

const python = (fields: Partial<Omit<PythonMetadata, 'name' | 'version'>>): DependencyPackage => ({
  ecosystem: 'python',
  name: 'p',
  version: '1.0',
  where: 'uv.lock',
  reading: pythonReading(meta('p', '1.0', fields)),
});

/** One passing package per ecosystem, so a planted case is never the whole population. */
const baseline: DependencyPackage[] = [npm('left-pad', '1.3.0', 'MIT'), { ...python({ licenseExpression: 'MIT' }), name: 'clean' }];

describe('SPDX expressions', () => {
  test.each([
    ['MIT', true],
    ['mit', true],
    ['GPL-3.0-only', false],
    ['MIT OR GPL-3.0-only', true],
    ['GPL-3.0-only OR MIT', true],
    ['MIT AND GPL-3.0-only', false],
    ['Apache-2.0 AND MIT', true],
    ['(MIT OR CC0-1.0)', true],
    ['MIT AND (GPL-3.0-only OR ISC)', true],
    ['MIT AND (GPL-3.0-only OR CC0-1.0)', false],
    // AND binds tighter than OR: MIT OR (GPL-3.0-only AND CC0-1.0).
    ['MIT OR GPL-3.0-only AND CC0-1.0', true],
    ['(MIT OR GPL-3.0-only) AND CC0-1.0', false],
    ['Apache-2.0 WITH LLVM-exception', true],
    ['MIT WITH llvm-exception', true],
    // An exception that takes permissions away fails, though the licence before it is allowed.
    ['Apache-2.0 WITH Commons-Clause', false],
    ['MIT WITH LicenseRef-NonCommercial', false],
    ['BSD-3-Clause WITH DocumentRef-x:LicenseRef-no-sale', false],
    ['MIT OR Apache-2.0 WITH Commons-Clause', true],
    ['MIT AND Apache-2.0 WITH Commons-Clause', false],
    ['GPL-2.0-only WITH Classpath-exception-2.0', false],
    ['MPL-2.0+', true],
    ['GPL-2.0+', false],
    ['LicenseRef-Proprietary', false],
    ['UNLICENSED', false],
  ])('%s allowed: %s', (text, expected) => {
    expect(spdxAllowed(parseSpdx(text), ALLOWED)).toBe(expected);
  });

  test.each(['', 'MIT OR', '(MIT', 'MIT)', 'MIT ISC', 'MIT or ISC', 'SEE LICENSE IN LICENSE.md', 'MIT WITH', '(MIT) WITH LLVM-exception', 'MIT/X11', 'AND MIT', '+'])(
    '"%s" is not an expression',
    (text) => {
      expect(() => parseSpdx(text)).toThrow(SpdxSyntaxError);
    },
  );

  test('a LicenseRef- or DocumentRef- id or exception reads as unknown, so only an exception at its version covers it', () => {
    for (const text of ['LicenseRef-Proprietary', 'DocumentRef-spdx:LicenseRef-MIT', 'MIT WITH LicenseRef-NonCommercial', 'MIT OR LicenseRef-x']) {
      const pkg = npm('planted', '1.0.0', text);
      expect([text, pkg.reading.kind]).toEqual([text, 'unknown']);
      const own = licenceProblems([pkg], allowlist()).filter((p) => p.startsWith('npm planted@'));
      expect(own).toEqual([expect.stringContaining('names text outside the SPDX list')]);
    }
  });

  test('one spelling per expression, so an exception compares to a lockfile entry', () => {
    expect(renderSpdx(parseSpdx('(MIT OR CC0-1.0)'))).toBe('MIT OR CC0-1.0');
    expect(renderSpdx(parseSpdx('(MIT AND ISC) AND 0BSD'))).toBe('MIT AND ISC AND 0BSD');
    expect(renderSpdx(parseSpdx('MIT AND (ISC OR 0BSD)'))).toBe('MIT AND (ISC OR 0BSD)');
    expect(renderSpdx(parseSpdx('GPL-2.0+ WITH Classpath-exception-2.0'))).toBe('GPL-2.0+ WITH Classpath-exception-2.0');
  });
});

describe('the allowlist file', () => {
  // The owner ruling (2026-12-09): the ids the Step 0a2 prompt lists, never wider.
  const EXPECTED = [
    'MIT any',
    'Apache-2.0 any',
    'BSD-2-Clause any',
    'BSD-3-Clause any',
    'ISC any',
    '0BSD any',
    'PSF-2.0 any',
    'MPL-2.0 dependency-only',
  ];
  const listed = (list: LicenceAllowlist): string[] => list.allowed.map((a) => `${a.id} ${a.use}`);

  test('holds exactly the eight ids the step lists, with MPL-2.0 as a dependency only', () => {
    expect(listed(parseLicenceAllowlist(readRepoFile('deploy/licence-allowlist.yaml')))).toEqual(EXPECTED);
  });

  test('a widened allowlist, or MPL-2.0 made copyable, differs from the list', () => {
    const widened = ALLOWLIST_YAML().replace('  - { id: MIT, use: any }', '  - { id: MIT, use: any }\n  - { id: GPL-3.0-only, use: any }');
    expect(listed(parseLicenceAllowlist(widened))).not.toEqual(EXPECTED);
    const copyable = ALLOWLIST_YAML().replace('MPL-2.0, use: dependency-only', 'MPL-2.0, use: any');
    expect(listed(parseLicenceAllowlist(copyable))).not.toEqual(EXPECTED);
  });

  test('says it is not the licence register of section 10', () => {
    expect(readRepoFile('deploy/licence-allowlist.yaml')).toMatch(/This is not deploy\/licences\.yaml/);
  });

  const exception = (fields: string): string => `npm:\n    - { ${fields} }\n  python: []`;
  test.each([
    ['an unknown key', ALLOWLIST_YAML().replace('exceptions:', 'extra: 1\nexceptions:'), /unknown key "extra"/],
    ['a missing reason', ALLOWLIST_YAML(exception('package: a, version: "1.0.0", licence: CC-BY-4.0')), /missing the required key "reason"/],
    ['a number for a version', ALLOWLIST_YAML(exception('package: a, version: 5.0, licence: CC-BY-4.0, reason: data')), /version must be a non-empty string \(quote it\)/],
    ['a reason that reads N/A', ALLOWLIST_YAML(exception('package: a, version: "1.0.0", licence: CC-BY-4.0, reason: N/A')), /must give a reason/],
    ['a licence that is not an expression', ALLOWLIST_YAML(exception('package: a, version: "1.0.0", licence: see file, reason: data')), /is not an SPDX expression/],
    ['an expression where an id belongs', ALLOWLIST_YAML().replace('id: ISC,', 'id: ISC OR MIT,'), /must be one SPDX licence id/],
    ['a use that is neither any nor dependency-only', ALLOWLIST_YAML().replace('id: ISC, use: any', 'id: ISC, use: some'), /use must be one of/],
    ['an id listed twice', ALLOWLIST_YAML().replace('id: ISC,', 'id: mit,'), /listed twice/],
    [
      'a second exception for one package version',
      ALLOWLIST_YAML(
        'npm:\n    - { package: a, version: "1.0.0", licence: CC-BY-4.0, reason: data }\n    - { package: a, version: "1.0.0", licence: CC-BY-4.0, reason: data }\n  python: []',
      ),
      /second exception/,
    ],
  ])('%s refuses to load', (_, text, message) => {
    expect(() => parseLicenceAllowlist(text)).toThrow(message);
  });
});

describe('npm', () => {
  const lock = {
    lockfileVersion: 3,
    packages: {
      '': { name: 'root', license: 'UNLICENSED', workspaces: ['packages/*'] },
      'packages/app': { name: '@x/app', version: '0.0.0', license: 'UNLICENSED' },
      'node_modules/@x/app': { resolved: 'packages/app', link: true },
      'node_modules/left-pad': { version: '1.3.0', license: 'MIT', dev: true },
      'node_modules/copyleft': { version: '2.0.0', license: 'GPL-3.0' },
      'node_modules/a/node_modules/copyleft': { version: '1.0.0', license: 'GPL-3.0-or-later' },
      'node_modules/mystery': { version: '1.0.0', license: 'SEE LICENSE IN LICENSE.md' },
      'node_modules/silent': { version: '1.0.0' },
      'node_modules/closed': { version: '1.0.0', license: 'UNLICENSED' },
      'node_modules/swc-darwin': { version: '1.0.0', license: 'Apache-2.0 AND MIT', os: ['darwin'], optional: true },
    },
  };

  test('a planted GPL-3.0 dependency fails, and so do unknown and missing licences; workspaces are skipped', () => {
    const read = npmPackagesFromLock(lock);
    expect(read.problems).toEqual([]);
    expect(licenceProblems([...read.packages, baseline[1] as DependencyPackage], allowlist())).toEqual([
      'npm copyleft@2.0.0 (node_modules/copyleft): licence "GPL-3.0" is not on the allowlist',
      'npm copyleft@1.0.0 (node_modules/a/node_modules/copyleft): licence "GPL-3.0-or-later" is not on the allowlist',
      'npm mystery@1.0.0 (node_modules/mystery): an unknown licence ("SEE LICENSE IN LICENSE.md" is not an SPDX expression: "LICENSE" follows a complete expression)',
      'npm silent@1.0.0 (node_modules/silent): no licence',
      'npm closed@1.0.0 (node_modules/closed): licence "UNLICENSED" is not on the allowlist',
    ]);
  });

  test('a package for another platform is read from the lockfile too', () => {
    const names = npmPackagesFromLock(lock).packages.map((p) => p.name);
    expect(names).toContain('swc-darwin');
    expect(names).not.toContain('@x/app');
  });

  test('an exception covers one version and one licence', () => {
    const exceptions = (version: string, licence: string): string =>
      `npm:\n    - { package: caniuse-lite, version: "${version}", licence: ${licence}, reason: browser data }\n  python: []`;
    const data = npm('caniuse-lite', '1.0.2', 'CC-BY-4.0');
    expect(licenceProblems([data, ...baseline], allowlist(exceptions('1.0.2', 'CC-BY-4.0')))).toEqual([]);
    expect(licenceProblems([data, ...baseline], allowlist(exceptions('1.0.1', 'CC-BY-4.0')))).toEqual([
      'npm caniuse-lite@1.0.2 (node_modules/caniuse-lite): licence "CC-BY-4.0" is not on the allowlist',
      'exception npm caniuse-lite@1.0.1 matches no installed package; remove it, or move it to the version now locked after a new review',
    ]);
    expect(licenceProblems([data, ...baseline], allowlist(exceptions('1.0.2', 'CC-BY-3.0')))).toEqual([
      'npm caniuse-lite@1.0.2 (node_modules/caniuse-lite): the exception was granted for "CC-BY-3.0", but the package reads "CC-BY-4.0"',
    ]);
  });

  test('an exception for a package whose licence is allowed is not needed, and fails', () => {
    const text = 'npm:\n    - { package: left-pad, version: "1.3.0", licence: MIT, reason: kept by mistake }\n  python: []';
    expect(licenceProblems(baseline, allowlist(text))).toEqual([
      'npm left-pad@1.3.0 (node_modules/left-pad): has an exception it does not need; its licence "MIT" is on the allowlist',
    ]);
  });

  test('only the declared workspaces are first-party; a linked or vendored folder elsewhere is checked', () => {
    const read = npmPackagesFromLock({
      packages: {
        '': { name: 'root', workspaces: ['./packages/*'] },
        'packages/app': { version: '0.0.0', license: 'UNLICENSED' },
        'packages/app/node_modules/copyleft': { version: '1.0.0', license: 'GPL-3.0-only' },
        'vendor/thing': { name: 'thing', version: '1.0.0', license: 'GPL-3.0-only' },
        'node_modules/elsewhere': { link: true, resolved: '../elsewhere' },
        '../elsewhere': { name: 'elsewhere', version: '2.0.0', license: 'AGPL-3.0-only' },
        'node_modules/dangling': { link: true, resolved: '../gone' },
      },
    });
    expect(read.problems).toEqual(['package-lock.json: node_modules/dangling links to ../gone, which has no entry of its own']);
    expect(read.packages.map((p) => `${p.name}@${p.version} ${p.where}`)).toEqual([
      'copyleft@1.0.0 packages/app/node_modules/copyleft',
      'thing@1.0.0 vendor/thing',
      'elsewhere@2.0.0 ../elsewhere',
    ]);
  });

  test('a lockfile licence that differs from the installed package.json fails', () => {
    const pkg = npm('left-pad', '1.3.0', 'MIT');
    expect(npmInstalledProblems([pkg], () => ({ version: '1.3.0', license: 'MIT', licenses: undefined }))).toEqual([]);
    expect(npmInstalledProblems([pkg], () => undefined)).toEqual([]);
    expect(npmInstalledProblems([pkg], () => ({ version: '1.3.0', license: 'GPL-3.0', licenses: undefined }))).toEqual([
      'npm left-pad@1.3.0 (node_modules/left-pad): package-lock.json says "MIT", the installed package.json says "GPL-3.0"',
    ]);
    expect(npmInstalledProblems([pkg], () => ({ version: '1.4.0', license: 'MIT', licenses: undefined }))).toEqual([
      'npm left-pad@1.3.0 (node_modules/left-pad): installed version 1.4.0 differs from package-lock.json',
    ]);
  });

  test('an empty population fails rather than passing on nothing', () => {
    expect(licenceProblems([baseline[1] as DependencyPackage], allowlist())).toEqual(['npm: no third-party package was read; the population is empty']);
  });
});

describe('Python metadata', () => {
  const read = (fields: Partial<Omit<PythonMetadata, 'name' | 'version'>>): string => {
    const r = pythonReading(meta('p', '1.0', fields));
    return r.kind === 'spdx' ? renderSpdx(r.expression) : r.kind;
  };

  test('License-Expression decides alone when present', () => {
    expect(read({ licenseExpression: 'MIT', classifiers: ['License :: OSI Approved :: GNU General Public License v3 (GPLv3)'] })).toBe('MIT');
    expect(read({ licenseExpression: 'Apache-2.0 OR BSD-2-Clause' })).toBe('Apache-2.0 OR BSD-2-Clause');
    expect(read({ licenseExpression: 'not an expression' })).toBe('unknown');
  });

  test('the License field and the classifiers map through the one table', () => {
    expect(read({ license: 'MPL-2.0' })).toBe('MPL-2.0');
    expect(read({ license: 'Apache 2.0', classifiers: ['License :: OSI Approved :: Apache Software License'] })).toBe('Apache-2.0');
    expect(read({ classifiers: ['License :: OSI Approved :: MIT License'] })).toBe('MIT');
    expect(read({ classifiers: ['License :: OSI Approved :: Mozilla Public License 2.0 (MPL 2.0)'] })).toBe('MPL-2.0');
    expect(read({ classifiers: ['License :: OSI Approved :: GNU General Public License v3 (GPLv3)'] })).toBe('GPL-3.0-only');
    expect(read({ license: 'MIT', classifiers: ['License :: OSI Approved :: MIT License'] })).toBe('MIT');
    // Two different licences named: both must pass.
    expect(read({ license: 'Apache-2.0', classifiers: ['License :: OSI Approved :: MIT License'] })).toBe('Apache-2.0 AND MIT');
  });

  test('a licence text pasted into the License field is read by its heading', () => {
    expect(read({ license: 'Apache License\n      Version 2.0, January 2004\n   http://www.apache.org/licenses/\n\nTERMS AND CONDITIONS' })).toBe('Apache-2.0');
    expect(read({ license: 'MIT License\n\nCopyright (c) a holder\n\nPermission is hereby granted' })).toBe('MIT');
    expect(read({ license: 'Some licence of our own\n\nYou may not' })).toBe('unknown');
  });

  test.each([
    'MIT License\n\nPermission is hereby granted, free of charge.\n\n"Commons Clause" License Condition v1.0\nThe Software is provided to you by the Licensor.',
    'MIT License\n\nPermission is hereby granted, for non-commercial purposes only.',
    'Apache License\n  Version 2.0, January 2004\n\nCommercial use is prohibited without a separate agreement.',
    'MIT License\n\nPermission is hereby granted. You may not sell the Software.',
  ])('a pasted licence text that adds a restriction is unknown, whatever its heading: %#', (license) => {
    expect(read({ license })).toBe('unknown');
  });

  test('a family alone is unknown; a family met by a named licence is that licence', () => {
    expect(pythonReading(meta('jinja2', '3.1.6', { classifiers: ['License :: OSI Approved :: BSD License'] }))).toEqual({
      kind: 'unknown',
      detail: 'the metadata names only the BSD family, not one licence: classifier "License :: OSI Approved :: BSD License"',
      families: ['BSD'],
    });
    expect(read({ license: 'PSFL', classifiers: ['License :: OSI Approved :: Python Software Foundation License'] })).toBe('unknown');
    expect(read({ license: 'BSD-3-Clause', classifiers: ['License :: OSI Approved :: BSD License'] })).toBe('BSD-3-Clause');
    expect(read({ license: 'MIT', classifiers: ['License :: OSI Approved :: BSD License'] })).toBe('unknown');
  });

  test('a name or classifier outside the table is unknown, and no licence at all is missing', () => {
    expect(read({ classifiers: ['License :: Other/Proprietary License'] })).toBe('unknown');
    expect(read({ license: 'Proprietary licence, see file' })).toBe('unknown');
    expect(read({ license: 'UNKNOWN' })).toBe('missing');
    expect(read({ classifiers: ['License :: OSI Approved'] })).toBe('missing');
    expect(read({})).toBe('missing');
  });

  test('an exception for a family-only package must name a licence of that family', () => {
    const jinja = { ...python({ classifiers: ['License :: OSI Approved :: BSD License'] }), name: 'jinja2', version: '3.1.6' };
    const ok = 'npm: []\n  python:\n    - { package: Jinja2, version: "3.1.6", licence: BSD-3-Clause, reason: three-clause text }';
    const wrong = 'npm: []\n  python:\n    - { package: jinja2, version: "3.1.6", licence: Apache-2.0, reason: misread }';
    expect(licenceProblems([jinja, ...baseline], allowlist(ok))).toEqual([]);
    expect(licenceProblems([jinja, ...baseline], allowlist(wrong))).toEqual([
      'python jinja2@3.1.6: the exception names "Apache-2.0", outside the BSD family the metadata names',
    ]);
  });
});

describe('Python population', () => {
  const locked: LockedPython[] = [
    { name: 'granivan-core', version: '0.0.0', firstParty: true },
    { name: 'pyyaml', version: '6.0.4', firstParty: false },
    { name: 'colorama', version: '0.4.6', firstParty: false },
  ];
  const installed = [
    meta('granivan-core', '0.0.0'),
    meta('PyYAML', '6.0.4', { license: 'MIT', classifiers: ['License :: OSI Approved :: MIT License'] }),
  ];

  test('uv.lock gives the population; workspace members are first-party', () => {
    const lock = pythonLockedPackages(readRepoFile('uv.lock'));
    expect(lock.filter((l) => l.firstParty).map((l) => l.name)).toEqual(expect.arrayContaining(['granivan-core', 'granivan-quant']));
    expect(lock.find((l) => l.name === 'colorama')).toEqual({ name: 'colorama', version: '0.4.6', firstParty: false });
  });

  test('first-party is a member named in [manifest] and locked from a workspace source, nothing else', () => {
    const lock = [
      'version = 1',
      '[manifest]',
      'members = ["granivan-core", "Granivan_Root"]',
      '[[package]]',
      'name = "granivan-core"',
      'version = "0.0.0"',
      'source = { editable = "py/core" }',
      '[[package]]',
      'name = "granivan-root"',
      'version = "0.0.0"',
      'source = { virtual = "." }',
      // A third-party package installed from a local directory is not a member.
      '[[package]]',
      'name = "vendored-lib"',
      'version = "1.0.0"',
      'source = { editable = "../vendored-lib" }',
      '[[package]]',
      'name = "local-wheel"',
      'version = "1.0.0"',
      'source = { virtual = "../local-wheel" }',
      // A registry package that shares a member\'s name is not the member.
      '[[package]]',
      'name = "granivan-core"',
      'version = "9.9.9"',
      'source = { registry = "https://pypi.org/simple" }',
      '',
    ].join('\n');
    expect(pythonLockedPackages(lock).map((l) => `${l.name}@${l.version} ${l.firstParty}`)).toEqual([
      'granivan-core@0.0.0 true',
      'granivan-root@0.0.0 true',
      'vendored-lib@1.0.0 false',
      'local-wheel@1.0.0 false',
      'granivan-core@9.9.9 false',
    ]);
    expect(pythonLockedPackages(lock.replace(/\[manifest\]\nmembers = .*\n/, '')).filter((l) => l.firstParty)).toEqual([]);
  });

  test('a locked package that is not installed here is unread, and only an exception covers it', () => {
    const read = pythonPackages(locked, installed);
    expect(read.problems).toEqual([]);
    expect(read.packages.map((p) => `${p.name} ${p.reading.kind}`)).toEqual(['pyyaml spdx', 'colorama unread']);
    const withNpm = [...read.packages, baseline[0] as DependencyPackage];
    expect(licenceProblems(withNpm, allowlist())).toEqual([
      'python colorama@0.4.6: nothing (locked in uv.lock but not installed here, so its metadata cannot be read)',
    ]);
    const excepted = 'npm: []\n  python:\n    - { package: colorama, version: "0.4.6", licence: BSD-3-Clause, reason: Windows only }';
    expect(licenceProblems(withNpm, allowlist(excepted))).toEqual([]);
  });

  test('a package installed but not locked, or installed at another version, fails', () => {
    expect(pythonPackages(locked, [...installed, meta('requests', '2.0.0', { license: 'Apache-2.0' })]).problems).toEqual([
      'python requests@2.0.0: installed but not in uv.lock',
    ]);
    expect(pythonPackages(locked, [meta('pyyaml', '6.0.3', { license: 'MIT' })]).problems).toEqual([
      'python pyyaml@6.0.4: installed at 6.0.3, not a version uv.lock holds',
    ]);
  });

  test('a package uv.lock holds at two versions, one for another platform, reads the installed one', () => {
    const forked: LockedPython[] = [
      { name: 'numpy', version: '2.0.0', firstParty: false },
      { name: 'numpy', version: '1.26.4', firstParty: false },
    ];
    const read = pythonPackages(forked, [meta('numpy', '2.0.0', { licenseExpression: 'BSD-3-Clause' })]);
    expect(read.problems).toEqual([]);
    expect(read.packages.map((p) => `${p.name}@${p.version} ${p.reading.kind}`)).toEqual(['numpy@2.0.0 spdx', 'numpy@1.26.4 unread']);
  });
});

const planted: string[] = [];
afterAll(() => {
  for (const root of planted) rmSync(root, { recursive: true, force: true });
});

/** A small tree with one planted GPL-3.0 dependency in each ecosystem, or none. */
function plantTree(withGpl: boolean): { root: string; site: string } {
  const root = mkdtempSync(join(tmpdir(), 'licences-'));
  planted.push(root);
  const write = (rel: string, content: string): void => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  };
  const npmPackages: Record<string, unknown> = {
    '': { name: 'planted', license: 'UNLICENSED' },
    'node_modules/left-pad': { version: '1.3.0', license: 'MIT' },
  };
  if (withGpl) npmPackages['node_modules/copyleft'] = { version: '2.0.0', license: 'GPL-3.0' };
  write('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: npmPackages }));
  const lockRow = (name: string, version: string): string =>
    `[[package]]\nname = "${name}"\nversion = "${version}"\nsource = { registry = "https://pypi.org/simple" }\n`;
  write('uv.lock', `version = 1\n${lockRow('clean', '1.0')}${withGpl ? lockRow('gpl-thing', '1.0') + lockRow('classic-gpl', '2.0') : ''}`);
  write('deploy/licence-allowlist.yaml', ALLOWLIST_YAML());
  const dist = (name: string, version: string, lines: string): void =>
    write(`site/${name.replace(/-/g, '_')}-${version}.dist-info/METADATA`, `Metadata-Version: 2.4\nName: ${name}\nVersion: ${version}\n${lines}`);
  dist('clean', '1.0', 'License-Expression: MIT\n');
  if (withGpl) {
    dist('gpl-thing', '1.0', 'License-Expression: GPL-3.0-only\n');
    dist('classic-gpl', '2.0', 'Classifier: License :: OSI Approved :: GNU General Public License v3 (GPLv3)\n');
  }
  return { root, site: join(root, 'site') };
}

describe('end to end', () => {
  test('the metadata helper reads License-Expression, License and the licence classifiers', () => {
    const { root, site } = plantTree(true);
    const read = readPythonMetadata({ root, helper: HELPER, python: VENV_PYTHON, sitePaths: [site] });
    expect(read).toEqual([
      meta('classic-gpl', '2.0', { classifiers: ['License :: OSI Approved :: GNU General Public License v3 (GPLv3)'] }),
      meta('clean', '1.0', { licenseExpression: 'MIT' }),
      meta('gpl-thing', '1.0', { licenseExpression: 'GPL-3.0-only' }),
    ]);
  });

  test('a planted GPL-3.0 dependency in each ecosystem fails the check script; the same tree without it passes', () => {
    const run = (withGpl: boolean) => {
      const { root, site } = plantTree(withGpl);
      return spawnSync(process.execPath, ['scripts/ci/check-licences.ts', '--root', root, '--python', VENV_PYTHON, '--path', site], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      });
    };
    const bad = run(true);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('npm copyleft@2.0.0 (node_modules/copyleft): licence "GPL-3.0" is not on the allowlist');
    expect(bad.stderr).toContain('python gpl-thing@1.0: licence "GPL-3.0-only" is not on the allowlist');
    expect(bad.stderr).toContain('python classic-gpl@2.0: licence "GPL-3.0-only" is not on the allowlist');
    const good = run(false);
    expect(good.stderr).toBe('');
    expect(good.status).toBe(0);
    expect(good.stdout).toMatch(/^licences: 1 npm and 1 Python packages/);
  });

  test('the real tree passes: every installed dependency is allowed or excepted at its exact version', () => {
    const { packages, problems } = checkLicences({ root: REPO_ROOT, helper: HELPER });
    expect(problems).toEqual([]);
    expect(packages.filter((p) => p.ecosystem === 'npm').length).toBeGreaterThan(100);
    expect(packages.filter((p) => p.ecosystem === 'python').length).toBeGreaterThan(20);
  });
});

describe('wiring', () => {
  const auditRunsCheck = (ciYaml: string): boolean => {
    const doc = parseYaml(ciYaml) as { jobs?: Record<string, { steps?: { run?: unknown }[] }> };
    return (doc.jobs?.['audit']?.steps ?? []).some((s) => typeof s.run === 'string' && /^node scripts\/ci\/check-licences\.ts\b/m.test(s.run));
  };

  test('the audit job of ci.yml runs the licence check', () => {
    const ci = readRepoFile('.github/workflows/ci.yml');
    expect(auditRunsCheck(ci)).toBe(true);
    expect(auditRunsCheck(ci.replace(/node scripts\/ci\/check-licences\.ts/g, 'true'))).toBe(false);
  });
});
