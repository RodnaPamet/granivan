// G33: every installed npm and Python dependency carries a licence on the allowlist in
// deploy/licence-allowlist.yaml, or an exception pinned to its exact version.
// scripts/ci/check-licences.ts runs this in the audit job of .github/workflows/ci.yml.
//
// Pure: no file system, process or network access. scripts/ci/lib/licence-inputs.ts
// reads the lockfiles, the installed npm manifests and the Python metadata.
//
// - npm: the population is package-lock.json. It lists every package npm may install,
//   on every platform, so a darwin-only or win32-only package is checked here too.
// - Python: the population is uv.lock, and the licence is read from the metadata of
//   the package installed in .venv. A locked package that is not installed here (one
//   that installs on another platform only) has no metadata to read, so only an
//   exception can cover it.
// - First-party packages (the npm workspaces, the uv workspace members) are skipped.
//
// A licence is an SPDX expression. OR passes when one branch passes, AND only when
// every term does, and `X+` passes when X does. `X WITH exception` passes only when X
// does and the exception is one that adds permissions (ADDITIVE_EXCEPTIONS): an
// exception is free text the expression cannot judge, and "Apache-2.0 WITH
// Commons-Clause" takes the right to sell away. A LicenseRef- or DocumentRef- id or
// exception names text outside the SPDX list, so its reading is unknown. Ids compare
// without regard to case. An expression that does not parse, or Python metadata the one table
// below cannot map, is unknown; unknown and missing both fail.
import { parse as parseToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';

export type Ecosystem = 'npm' | 'python';

// ── SPDX expressions ───────────────────────────────────────────────────────────────────

export type Spdx =
  | { readonly kind: 'licence'; readonly id: string; readonly orLater: boolean; readonly exception: string | null }
  | { readonly kind: 'and' | 'or'; readonly terms: readonly Spdx[] };

export class SpdxSyntaxError extends Error {
  constructor(text: string, why: string) {
    super(`"${text}" is not an SPDX expression: ${why}`);
    this.name = 'SpdxSyntaxError';
  }
}

// An SPDX id: letters, digits, "." and "-", optionally LicenseRef-/DocumentRef-...:, and "+".
const IDSTRING = /^(?:DocumentRef-[A-Za-z0-9.-]+:)?[A-Za-z0-9.-]+$/;
const OPERATORS = new Set(['AND', 'OR', 'WITH']);

/** Parses an SPDX licence expression. Operators are upper case, as SPDX writes them. */
export function parseSpdx(text: string): Spdx {
  const tokens = text.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const peek = (): string | undefined => tokens[at];
  const fail = (why: string): never => {
    throw new SpdxSyntaxError(text, why);
  };

  const licence = (): Spdx => {
    const token = peek();
    if (token === undefined) return fail('it ends where a licence id was expected');
    if (token === '(') {
      at += 1;
      const inner = orExpression();
      if (peek() !== ')') fail('a "(" is not closed');
      at += 1;
      return inner;
    }
    if (token === ')' || OPERATORS.has(token)) return fail(`"${token}" stands where a licence id was expected`);
    at += 1;
    const orLater = token.endsWith('+');
    const id = orLater ? token.slice(0, -1) : token;
    if (!IDSTRING.test(id)) fail(`"${token}" is not an SPDX id`);
    let exception: string | null = null;
    if (peek() === 'WITH') {
      at += 1;
      const name = peek();
      if (name === undefined || !IDSTRING.test(name) || OPERATORS.has(name)) fail('WITH is not followed by an exception id');
      exception = name ?? null;
      at += 1;
    }
    return { kind: 'licence', id, orLater, exception };
  };

  const andExpression = (): Spdx => {
    const terms = [licence()];
    while (peek() === 'AND') {
      at += 1;
      terms.push(licence());
    }
    return terms.length === 1 ? (terms[0] as Spdx) : { kind: 'and', terms };
  };

  const orExpression = (): Spdx => {
    const terms = [andExpression()];
    while (peek() === 'OR') {
      at += 1;
      terms.push(andExpression());
    }
    return terms.length === 1 ? (terms[0] as Spdx) : { kind: 'or', terms };
  };

  if (tokens.length === 0) fail('it is empty');
  const expression = orExpression();
  const rest = peek();
  if (rest !== undefined) fail(`"${rest}" follows a complete expression`);
  return expression;
}

/** The licence ids an expression names. */
export function spdxIds(expression: Spdx): string[] {
  if (expression.kind === 'licence') return [expression.id];
  return expression.terms.flatMap(spdxIds);
}

/**
 * The SPDX exceptions that only add permissions to the licence they follow, so an
 * allowed licence stays allowed with one. Every other exception fails the check, and
 * a package carrying one needs an exception of its own in the allowlist.
 */
export const ADDITIVE_EXCEPTIONS: ReadonlySet<string> = new Set(['llvm-exception']);

/** True when the expression can be met using allowed licences only. */
export function spdxAllowed(expression: Spdx, allowed: ReadonlySet<string>): boolean {
  if (expression.kind === 'licence') {
    return allowed.has(expression.id.toLowerCase()) && (expression.exception === null || ADDITIVE_EXCEPTIONS.has(expression.exception.toLowerCase()));
  }
  if (expression.kind === 'and') return expression.terms.every((t) => spdxAllowed(t, allowed));
  return expression.terms.some((t) => spdxAllowed(t, allowed));
}

/** One spelling per expression: nested AND/OR flattened, OR inside AND in parentheses. */
export function renderSpdx(expression: Spdx): string {
  if (expression.kind === 'licence') {
    const id = `${expression.id}${expression.orLater ? '+' : ''}`;
    return expression.exception === null ? id : `${id} WITH ${expression.exception}`;
  }
  const flat = expression.terms.flatMap((t) => (t.kind === expression.kind ? (t as { terms: readonly Spdx[] }).terms : [t]));
  if (expression.kind === 'or') return flat.map(renderSpdx).join(' OR ');
  return flat.map((t) => (t.kind === 'or' ? `(${renderSpdx(t)})` : renderSpdx(t))).join(' AND ');
}

const sameExpression = (a: Spdx, b: Spdx): boolean => renderSpdx(a).toLowerCase() === renderSpdx(b).toLowerCase();

// ── What a package's metadata says ──────────────────────────────────────────────────────

/**
 * - spdx: the metadata names one SPDX expression.
 * - unknown: it says something that is not an expression or not in the table, or only
 *   names a family of licences ("BSD License"), which may be several licences.
 * - missing: it says nothing about a licence.
 * - unread: the package is locked but not installed here, so nothing could be read.
 */
export type Reading =
  | { readonly kind: 'spdx'; readonly expression: Spdx }
  | { readonly kind: 'unknown'; readonly detail: string; readonly families: readonly Family[] }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unread'; readonly detail: string };

export interface DependencyPackage {
  readonly ecosystem: Ecosystem;
  readonly name: string;
  readonly version: string;
  /** Where it was found: the package-lock.json key, or "uv.lock". */
  readonly where: string;
  readonly reading: Reading;
}

/** A LicenseRef- or DocumentRef- id names text outside the SPDX list. */
const REFERENCE = /^(?:LicenseRef-|DocumentRef-)/i;

function referencesOf(expression: Spdx): string[] {
  if (expression.kind !== 'licence') return expression.terms.flatMap(referencesOf);
  return [expression.id, expression.exception ?? ''].filter((id) => REFERENCE.test(id));
}

function readSpdx(text: string): Reading {
  try {
    const expression = parseSpdx(text);
    const references = referencesOf(expression);
    if (references.length > 0) {
      return { kind: 'unknown', detail: `"${text}" names text outside the SPDX list (${references.join(', ')})`, families: [] };
    }
    return { kind: 'spdx', expression };
  } catch (err) {
    if (err instanceof SpdxSyntaxError) return { kind: 'unknown', detail: err.message, families: [] };
    throw err;
  }
}

// ── npm ──────────────────────────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const NODE_MODULES = 'node_modules/';

/**
 * What a package.json `license` field (or the deprecated `licenses` array) says. The
 * lockfile copies the field from the package's own package.json.
 */
export function npmReading(license: unknown, licenses?: unknown): Reading {
  if (typeof license === 'string') return license.trim() === '' ? { kind: 'missing' } : readSpdx(license.trim());
  if (isObject(license) && typeof license['type'] === 'string') return npmReading(license['type']);
  const list = license ?? licenses;
  if (Array.isArray(list) && list.length > 0) {
    // The old form: a package offered under any of several licences, so OR.
    const types = list.map((l) => (isObject(l) && typeof l['type'] === 'string' ? l['type'].trim() : ''));
    if (types.some((t) => t === '')) return { kind: 'unknown', detail: 'a licences array with an entry that names no type', families: [] };
    return readSpdx(types.length === 1 ? (types[0] as string) : types.map((t) => `(${t})`).join(' OR '));
  }
  if (license === undefined || license === null) return { kind: 'missing' };
  return { kind: 'unknown', detail: `a license field of type ${typeof license}`, families: [] };
}

export interface NpmLockRead {
  readonly packages: DependencyPackage[];
  readonly problems: string[];
}

/** A workspaces pattern of the root package.json as a regex: * is one path segment, ** any. */
function workspacePattern(glob: string): RegExp {
  const body = glob
    .replace(/^\.\//, '')
    .replace(/\/+$/, '')
    .split('/')
    .map((part) => (part === '**' ? '.*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')))
    .join('/');
  return new RegExp(`^${body}$`);
}

/**
 * Every third-party package in package-lock.json (lockfile version 2 or 3). The root and
 * the folders its `workspaces` patterns name are first-party and skipped. A link entry
 * is skipped too, because the folder it points at has an entry of its own: a workspace,
 * or a folder elsewhere that is checked like any package.
 */
export function npmPackagesFromLock(lock: unknown): NpmLockRead {
  const problems: string[] = [];
  const packages: DependencyPackage[] = [];
  const entries = isObject(lock) && isObject(lock['packages']) ? lock['packages'] : null;
  if (entries === null) {
    return { packages, problems: ['package-lock.json: no "packages" map (lockfile version 2 or later is needed)'] };
  }
  const root = entries[''];
  const globs = isObject(root) && Array.isArray(root['workspaces']) ? root['workspaces'].filter((w) => typeof w === 'string') : [];
  const workspaces = globs.map(workspacePattern);
  for (const [key, entry] of Object.entries(entries)) {
    if (!isObject(entry)) {
      problems.push(`package-lock.json: ${key || '<root>'} is not an object`);
      continue;
    }
    if (key === '' || (!key.includes(NODE_MODULES) && workspaces.some((w) => w.test(key)))) continue; // first-party
    if (entry['link'] === true) {
      const target = entry['resolved'];
      if (typeof target !== 'string' || !isObject(entries[target])) {
        problems.push(`package-lock.json: ${key} links to ${String(target)}, which has no entry of its own`);
      }
      continue;
    }
    const fromKey = key.includes(NODE_MODULES) ? key.slice(key.lastIndexOf(NODE_MODULES) + NODE_MODULES.length) : key;
    const name = typeof entry['name'] === 'string' ? entry['name'] : fromKey;
    const version = entry['version'];
    if (typeof version !== 'string' || version === '') {
      problems.push(`package-lock.json: ${key} has no version`);
      continue;
    }
    packages.push({ ecosystem: 'npm', name, version, where: key, reading: npmReading(entry['license'], entry['licenses']) });
  }
  return { packages, problems };
}

/** What an installed node_modules/<name>/package.json holds, for one lockfile key. */
export interface NpmInstalledManifest {
  readonly version: unknown;
  readonly license: unknown;
  readonly licenses: unknown;
}

/**
 * The lockfile's licence is a copy. For every package installed here, it must match what
 * the installed package.json says, or the check would read a lockfile edited by hand.
 * `installed` returns undefined for a package that is not installed (another platform).
 */
export function npmInstalledProblems(
  packages: readonly DependencyPackage[],
  installed: (lockKey: string) => NpmInstalledManifest | undefined,
): string[] {
  const problems: string[] = [];
  for (const pkg of packages) {
    if (pkg.ecosystem !== 'npm') continue;
    const manifest = installed(pkg.where);
    if (manifest === undefined) continue;
    const label = `npm ${pkg.name}@${pkg.version} (${pkg.where})`;
    if (manifest.version !== pkg.version) {
      problems.push(`${label}: installed version ${String(manifest.version)} differs from package-lock.json`);
      continue;
    }
    const here = npmReading(manifest.license, manifest.licenses);
    if (describeReading(here) !== describeReading(pkg.reading)) {
      problems.push(`${label}: package-lock.json says ${describeReading(pkg.reading)}, the installed package.json says ${describeReading(here)}`);
    }
  }
  return problems;
}

// ── Python ───────────────────────────────────────────────────────────────────────────────

/** The licence metadata of one installed distribution (core metadata fields). */
export interface PythonMetadata {
  readonly name: string;
  readonly version: string;
  readonly licenseExpression: string | null;
  readonly license: string | null;
  readonly classifiers: readonly string[];
}

export interface LockedPython {
  readonly name: string;
  readonly version: string;
  /**
   * A member of this uv workspace: named in uv.lock's `[manifest] members` (the root
   * project too, when it is one) and locked from a workspace source (editable or
   * virtual). An editable or path source alone does not make a package first-party:
   * a third-party package installed from a local directory still has its licence read.
   */
  readonly firstParty: boolean;
}

/** PEP 503 name normalisation: case and runs of "-", "_", "." do not matter. */
export const normalisePythonName = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

export function pythonLockedPackages(uvLockText: string): LockedPython[] {
  const lock = parseToml(uvLockText) as Json;
  const manifest = lock['manifest'];
  const memberList = isObject(manifest) && Array.isArray(manifest['members']) ? manifest['members'] : [];
  const members = new Set(memberList.filter((m): m is string => typeof m === 'string').map(normalisePythonName));
  const out: LockedPython[] = [];
  for (const pkg of (lock['package'] as unknown[] | undefined) ?? []) {
    if (!isObject(pkg) || typeof pkg['name'] !== 'string') continue;
    const source = pkg['source'];
    const workspaceSource = isObject(source) && ('editable' in source || 'virtual' in source);
    const firstParty = workspaceSource && members.has(normalisePythonName(pkg['name']));
    out.push({ name: normalisePythonName(pkg['name']), version: String(pkg['version'] ?? ''), firstParty });
  }
  return out;
}

/**
 * A family is what a licence name means when it names no version: "BSD License" may be
 * BSD-2-Clause, BSD-3-Clause or BSD-4-Clause, which carries an advertising clause.
 */
export type Family = 'Apache' | 'BSD' | 'PSF' | 'GPL' | 'LGPL' | 'AGPL';

const FAMILY_MEMBER: Record<Family, RegExp> = {
  Apache: /^Apache-/i,
  BSD: /^(?:0BSD$|BSD-)/i,
  PSF: /^(?:PSF-|Python-)/i,
  GPL: /^GPL-/i,
  LGPL: /^LGPL-/i,
  AGPL: /^AGPL-/i,
};

type TableRow =
  | { readonly name: string; readonly licence: string }
  | { readonly name: string; readonly family: Family }
  | { readonly heading: string; readonly licence: string }
  | { readonly heading: string; readonly family: Family };

/**
 * The one table for Python licence metadata that is not an SPDX expression: the
 * License field, the licence classifiers (without "License ::" and "OSI Approved ::"),
 * and the heading of a licence text pasted whole into the License field. A row maps
 * to an SPDX expression, or to a family when the words name no version. A name or
 * classifier that is not here is unknown, and fails.
 */
export const PYTHON_LICENCE_TABLE: readonly TableRow[] = [
  { name: 'MIT License', licence: 'MIT' },
  { name: 'Apache 2.0', licence: 'Apache-2.0' },
  { name: 'Apache License 2.0', licence: 'Apache-2.0' },
  { name: 'Apache License, Version 2.0', licence: 'Apache-2.0' },
  { name: 'Apache Software License 2.0', licence: 'Apache-2.0' },
  { name: 'ISC License (ISCL)', licence: 'ISC' },
  { name: 'Zero-Clause BSD (0BSD)', licence: '0BSD' },
  { name: 'Mozilla Public License 2.0 (MPL 2.0)', licence: 'MPL-2.0' },
  { name: 'GNU General Public License v2 (GPLv2)', licence: 'GPL-2.0-only' },
  { name: 'GNU General Public License v2 or later (GPLv2+)', licence: 'GPL-2.0-or-later' },
  { name: 'GNU General Public License v3 (GPLv3)', licence: 'GPL-3.0-only' },
  { name: 'GNU General Public License v3 or later (GPLv3+)', licence: 'GPL-3.0-or-later' },
  { name: 'GNU Lesser General Public License v2 (LGPLv2)', licence: 'LGPL-2.0-only' },
  { name: 'GNU Lesser General Public License v2 or later (LGPLv2+)', licence: 'LGPL-2.0-or-later' },
  { name: 'GNU Lesser General Public License v3 (LGPLv3)', licence: 'LGPL-3.0-only' },
  { name: 'GNU Lesser General Public License v3 or later (LGPLv3+)', licence: 'LGPL-3.0-or-later' },
  { name: 'GNU Affero General Public License v3', licence: 'AGPL-3.0-only' },
  { name: 'GNU Affero General Public License v3 or later (AGPLv3+)', licence: 'AGPL-3.0-or-later' },
  { name: 'Apache', family: 'Apache' },
  { name: 'Apache Software License', family: 'Apache' },
  { name: 'BSD', family: 'BSD' },
  { name: 'BSD License', family: 'BSD' },
  { name: 'PSF', family: 'PSF' },
  { name: 'PSFL', family: 'PSF' },
  { name: 'Python Software Foundation License', family: 'PSF' },
  { name: 'GPL', family: 'GPL' },
  { name: 'GNU General Public License (GPL)', family: 'GPL' },
  { name: 'LGPL', family: 'LGPL' },
  { name: 'GNU Library or Lesser General Public License (LGPL)', family: 'LGPL' },
  { name: 'AGPL', family: 'AGPL' },
  { heading: 'Apache License Version 2.0, January 2004', licence: 'Apache-2.0' },
  { heading: 'MIT License', licence: 'MIT' },
  { heading: 'GNU General Public License', family: 'GPL' },
  { heading: 'GNU Lesser General Public License', family: 'LGPL' },
  { heading: 'GNU Affero General Public License', family: 'AGPL' },
];

const fold = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

type Mapped = { readonly expression: Spdx } | { readonly family: Family } | null;

function mapRow(row: TableRow): Mapped {
  return 'licence' in row ? { expression: parseSpdx(row.licence) } : { family: row.family };
}

function byName(text: string): Mapped {
  const row = PYTHON_LICENCE_TABLE.find((r) => 'name' in r && fold(r.name) === fold(text));
  return row === undefined ? null : mapRow(row);
}

/**
 * Words that put a condition on a licence text pasted whole: a Commons Clause, a
 * non-commercial or no-sale term. A text carrying one is not the licence its heading
 * names, whatever its first line says, so it maps to nothing and reads as unknown.
 */
const RESTRICTION = /commons clause|non-?commercial|non commercial|not for commercial|may not sell|shall not sell|commercial use is (?:not permitted|prohibited|forbidden)|personal use only/;

function byHeading(text: string): Mapped {
  const folded = fold(text);
  if (RESTRICTION.test(folded)) return null;
  const row = PYTHON_LICENCE_TABLE.find((r) => 'heading' in r && folded.startsWith(fold(r.heading)));
  return row === undefined ? null : mapRow(row);
}

// What setuptools and others write when a project declared no licence.
const PLACEHOLDERS = new Set(['', 'unknown', 'none']);
const CLASSIFIER_PREFIX = /^License\s*::\s*/;
const OSI_PREFIX = /^OSI Approved\s*::\s*/;

/**
 * What one installed Python distribution's metadata says. License-Expression (PEP 639)
 * decides alone when present. Otherwise every reading of the License field and of each
 * licence classifier must map through the table; the licence is the AND of what they
 * name, and a family must be met by one of those ids. A family alone is unknown.
 */
export function pythonReading(meta: PythonMetadata): Reading {
  if (meta.licenseExpression !== null && meta.licenseExpression.trim() !== '') return readSpdx(meta.licenseExpression.trim());
  const specific: { from: string; expression: Spdx }[] = [];
  const families: { from: string; family: Family }[] = [];
  const unmapped: string[] = [];
  const take = (from: string, mapped: Mapped): void => {
    if (mapped === null) unmapped.push(from);
    else if ('family' in mapped) families.push({ from, family: mapped.family });
    else specific.push({ from, expression: mapped.expression });
  };

  const field = meta.license ?? '';
  if (!PLACEHOLDERS.has(fold(field))) {
    if (field.trim().includes('\n')) {
      take('a licence text in the License field', byHeading(field));
    } else {
      const named = byName(field);
      if (named !== null) take(`License "${field.trim()}"`, named);
      else {
        const read = readSpdx(field.trim());
        if (read.kind === 'spdx') take(`License "${field.trim()}"`, { expression: read.expression });
        else unmapped.push(`License "${field.trim()}"`);
      }
    }
  }
  for (const classifier of meta.classifiers) {
    if (!CLASSIFIER_PREFIX.test(classifier)) continue;
    const tail = classifier.replace(CLASSIFIER_PREFIX, '').replace(OSI_PREFIX, '').trim();
    if (fold(tail) === 'osi approved') continue; // the category heading: names no licence
    take(`classifier "${classifier}"`, byName(tail));
  }

  if (unmapped.length > 0) return { kind: 'unknown', detail: `not in the licence table: ${unmapped.join('; ')}`, families: [] };
  if (specific.length === 0 && families.length === 0) return { kind: 'missing' };
  const distinct: Spdx[] = [];
  for (const s of specific) if (!distinct.some((d) => sameExpression(d, s.expression))) distinct.push(s.expression);
  if (distinct.length === 0) {
    const named = [...new Set(families.map((f) => f.family))];
    return {
      kind: 'unknown',
      detail: `the metadata names only the ${named.join(' and ')} famil${named.length === 1 ? 'y' : 'ies'}, not one licence: ${families.map((f) => f.from).join('; ')}`,
      families: named,
    };
  }
  const expression: Spdx = distinct.length === 1 ? (distinct[0] as Spdx) : { kind: 'and', terms: distinct };
  const ids = spdxIds(expression);
  const unmet = families.filter((f) => !ids.some((id) => FAMILY_MEMBER[f.family].test(id)));
  if (unmet.length > 0) {
    return {
      kind: 'unknown',
      detail: `the metadata disagrees: it names ${renderSpdx(expression)} and also the ${unmet.map((f) => f.family).join(' and ')} family: ${unmet.map((f) => f.from).join('; ')}`,
      families: [],
    };
  }
  return { kind: 'spdx', expression };
}

export interface PythonRead {
  readonly packages: DependencyPackage[];
  readonly problems: string[];
}

/**
 * Joins uv.lock with what is installed. Every locked third-party package is checked;
 * one that is installed is read from its metadata, one that is not is unread. A
 * third-party distribution installed but not locked is a problem: the check would
 * otherwise read an environment other than the one the lock describes.
 */
export function pythonPackages(locked: readonly LockedPython[], installed: readonly PythonMetadata[]): PythonRead {
  const problems: string[] = [];
  const packages: DependencyPackage[] = [];
  const installedByName = new Map<string, PythonMetadata[]>();
  for (const meta of installed) {
    const key = normalisePythonName(meta.name);
    installedByName.set(key, [...(installedByName.get(key) ?? []), meta]);
  }
  const lockedNames = new Set(locked.map((l) => l.name));
  for (const [name, metas] of installedByName) {
    if (!lockedNames.has(name)) problems.push(`python ${name}@${metas.map((m) => m.version).join(', ')}: installed but not in uv.lock`);
    else if (new Set(metas.map((m) => m.version)).size > 1) {
      problems.push(`python ${name}: installed at more than one version (${metas.map((m) => m.version).join(', ')})`);
    }
  }
  const lockedVersions = (name: string): string[] => locked.filter((l) => l.name === name).map((l) => l.version);
  for (const lock of locked) {
    if (lock.firstParty) continue;
    const metas = installedByName.get(lock.name) ?? [];
    const meta = metas.find((m) => m.version === lock.version);
    if (meta !== undefined) {
      packages.push({ ecosystem: 'python', name: lock.name, version: lock.version, where: 'uv.lock', reading: pythonReading(meta) });
      continue;
    }
    // Installed at a version uv.lock does not hold at all: the environment is not the lock's.
    // (uv.lock may hold one package at two versions, one for another platform.)
    const stray = metas.filter((m) => !lockedVersions(lock.name).includes(m.version));
    if (stray.length > 0) {
      problems.push(`python ${lock.name}@${lock.version}: installed at ${stray.map((m) => m.version).join(', ')}, not a version uv.lock holds`);
      continue;
    }
    packages.push({
      ecosystem: 'python',
      name: lock.name,
      version: lock.version,
      where: 'uv.lock',
      reading: { kind: 'unread', detail: 'locked in uv.lock but not installed here, so its metadata cannot be read' },
    });
  }
  return { packages, problems };
}

// ── The allowlist ────────────────────────────────────────────────────────────────────────

export type LicenceUse = 'any' | 'dependency-only';

export interface AllowedLicence {
  readonly id: string;
  /** any: code under it may also be copied into this repository; dependency-only: never copied. */
  readonly use: LicenceUse;
}

export interface LicenceException {
  readonly ecosystem: Ecosystem;
  readonly package: string;
  readonly version: string;
  readonly licence: string;
  readonly reason: string;
}

export interface LicenceAllowlist {
  readonly allowed: readonly AllowedLicence[];
  readonly exceptions: readonly LicenceException[];
}

export class LicenceAllowlistError extends Error {
  constructor(message: string) {
    super(`deploy/licence-allowlist.yaml: ${message}`);
    this.name = 'LicenceAllowlistError';
  }
}

const ECOSYSTEMS: readonly Ecosystem[] = ['npm', 'python'];
const USES: readonly LicenceUse[] = ['any', 'dependency-only'];
const EXCEPTION_KEYS = ['package', 'version', 'licence', 'reason'];

function onlyKeys(node: Json, keys: readonly string[], where: string): void {
  for (const key of Object.keys(node)) {
    if (!keys.includes(key)) throw new LicenceAllowlistError(`${where} has an unknown key "${key}" (known: ${keys.join(', ')})`);
  }
  for (const key of keys) if (!(key in node)) throw new LicenceAllowlistError(`${where} is missing the required key "${key}"`);
}

function text(node: Json, key: string, where: string): string {
  const value = node[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new LicenceAllowlistError(`${where}.${key} must be a non-empty string${typeof value === 'number' ? ' (quote it)' : ''}`);
  }
  return value.trim();
}

const exceptionKey = (ecosystem: Ecosystem, name: string, version: string): string =>
  `${ecosystem} ${ecosystem === 'python' ? normalisePythonName(name) : name}@${version}`;

/** Parses deploy/licence-allowlist.yaml. Every key is required; a malformed file refuses to load. */
export function parseLicenceAllowlist(yamlText: string): LicenceAllowlist {
  const doc: unknown = parseYaml(yamlText);
  if (!isObject(doc)) throw new LicenceAllowlistError('the file is not a mapping');
  onlyKeys(doc, ['allowed', 'exceptions'], 'the file');

  if (!Array.isArray(doc['allowed']) || doc['allowed'].length === 0) throw new LicenceAllowlistError('allowed must be a non-empty list');
  const allowed: AllowedLicence[] = [];
  doc['allowed'].forEach((item: unknown, i: number) => {
    const where = `allowed[${i}]`;
    if (!isObject(item)) throw new LicenceAllowlistError(`${where} must be a mapping with id and use`);
    onlyKeys(item, ['id', 'use'], where);
    const id = text(item, 'id', where);
    const parsed = readSpdx(id);
    if (parsed.kind !== 'spdx' || parsed.expression.kind !== 'licence' || parsed.expression.orLater || parsed.expression.exception !== null) {
      throw new LicenceAllowlistError(`${where}.id "${id}" must be one SPDX licence id, not an expression`);
    }
    const use = item['use'];
    if (!USES.includes(use as LicenceUse)) throw new LicenceAllowlistError(`${where}.use must be one of ${USES.join(', ')}`);
    if (allowed.some((a) => a.id.toLowerCase() === id.toLowerCase())) throw new LicenceAllowlistError(`${where}.id "${id}" is listed twice`);
    allowed.push({ id, use: use as LicenceUse });
  });

  const groups = doc['exceptions'];
  if (!isObject(groups)) throw new LicenceAllowlistError('exceptions must be a mapping with npm and python lists');
  onlyKeys(groups, ECOSYSTEMS, 'exceptions');
  const exceptions: LicenceException[] = [];
  const seen = new Set<string>();
  for (const ecosystem of ECOSYSTEMS) {
    const list = groups[ecosystem];
    if (!Array.isArray(list)) throw new LicenceAllowlistError(`exceptions.${ecosystem} must be a list (write [] for none)`);
    list.forEach((item: unknown, i: number) => {
      const where = `exceptions.${ecosystem}[${i}]`;
      if (!isObject(item)) throw new LicenceAllowlistError(`${where} must be a mapping`);
      onlyKeys(item, EXCEPTION_KEYS, where);
      const entry: LicenceException = {
        ecosystem,
        package: text(item, 'package', where),
        version: text(item, 'version', where),
        licence: text(item, 'licence', where),
        reason: text(item, 'reason', where),
      };
      if (/^n\/?a\.?$/i.test(entry.reason)) throw new LicenceAllowlistError(`${where}.reason must give a reason, not "${entry.reason}"`);
      const read = readSpdx(entry.licence);
      if (read.kind !== 'spdx') throw new LicenceAllowlistError(`${where}.licence: ${read.kind === 'unknown' ? read.detail : 'missing'}`);
      const key = exceptionKey(ecosystem, entry.package, entry.version);
      if (seen.has(key)) throw new LicenceAllowlistError(`${where}: ${key} has a second exception`);
      seen.add(key);
      exceptions.push(entry);
    });
  }
  return { allowed, exceptions };
}

// ── The check ────────────────────────────────────────────────────────────────────────────

export function describeReading(reading: Reading): string {
  switch (reading.kind) {
    case 'spdx':
      return `"${renderSpdx(reading.expression)}"`;
    case 'unknown':
      return `an unknown licence (${reading.detail})`;
    case 'missing':
      return 'no licence';
    case 'unread':
      return `nothing (${reading.detail})`;
  }
}

/**
 * The problems that fail the check, one line each. A package passes when its licence
 * can be met with allowed ids, or when an exception names its exact version. An
 * exception must also still be needed, still match a package, and, where the package
 * names a licence, name the same one.
 */
export function licenceProblems(packages: readonly DependencyPackage[], allowlist: LicenceAllowlist): string[] {
  const problems: string[] = [];
  const allowed = new Set(allowlist.allowed.map((a) => a.id.toLowerCase()));
  const exceptions = new Map(allowlist.exceptions.map((e) => [exceptionKey(e.ecosystem, e.package, e.version), e]));
  const used = new Set<string>();

  for (const ecosystem of ECOSYSTEMS) {
    if (!packages.some((p) => p.ecosystem === ecosystem)) problems.push(`${ecosystem}: no third-party package was read; the population is empty`);
  }

  for (const pkg of packages) {
    const key = exceptionKey(pkg.ecosystem, pkg.name, pkg.version);
    const label = `${pkg.ecosystem} ${pkg.name}@${pkg.version}${pkg.ecosystem === 'npm' ? ` (${pkg.where})` : ''}`;
    const exception = exceptions.get(key);
    const reading = pkg.reading;
    if (exception === undefined) {
      if (reading.kind === 'spdx') {
        if (!spdxAllowed(reading.expression, allowed)) problems.push(`${label}: licence ${describeReading(reading)} is not on the allowlist`);
      } else {
        problems.push(`${label}: ${describeReading(reading)}`);
      }
      continue;
    }
    used.add(key);
    const granted = parseSpdx(exception.licence);
    if (reading.kind === 'spdx') {
      if (spdxAllowed(reading.expression, allowed)) {
        problems.push(`${label}: has an exception it does not need; its licence ${describeReading(reading)} is on the allowlist`);
      } else if (!sameExpression(reading.expression, granted)) {
        problems.push(`${label}: the exception was granted for "${exception.licence}", but the package reads ${describeReading(reading)}`);
      }
    } else if (reading.kind === 'unknown' && reading.families.length > 0) {
      const ids = spdxIds(granted);
      const unmet = reading.families.filter((f) => !ids.some((id) => FAMILY_MEMBER[f].test(id)));
      if (unmet.length > 0) {
        problems.push(`${label}: the exception names "${exception.licence}", outside the ${unmet.join(' and ')} family the metadata names`);
      }
    }
  }

  for (const exception of allowlist.exceptions) {
    const key = exceptionKey(exception.ecosystem, exception.package, exception.version);
    if (!used.has(key)) problems.push(`exception ${key} matches no installed package; remove it, or move it to the version now locked after a new review`);
  }
  return problems;
}

// ── Code under a dependency-only licence is never copied ───────────────────────────────

/** Words joined by anything a comment block puts between them across lines. */
const words = (...parts: string[]): RegExp => new RegExp(parts.join('[\\s*#/;!-]+'), 'i');

/**
 * What a file under each dependency-only licence carries, so a copy of one is found
 * wherever it lands. Built from parts so this file does not carry them itself. Every
 * dependency-only id in the allowlist needs an entry here, or the check fails: a
 * licence that may not be copied must be one a copy of can be recognised.
 */
export const COPY_MARKERS: Readonly<Record<string, readonly RegExp[]>> = {
  'mpl-2.0': [
    // The notice MPL-2.0 Exhibit A asks every covered file to carry.
    words('This', 'Source', 'Code', 'Form', 'is', 'subject', 'to', 'the', 'terms', 'of', 'the', 'Mozilla', 'Public', 'License'),
    words('SPDX', 'License', 'Identifier:', 'MPL', '2\\.0'),
    new RegExp(['mozilla\\.org', 'MPL', '2\\.0'].join('/'), 'i'),
  ],
};

export interface RepositoryText {
  readonly path: string;
  readonly text: string;
}

/**
 * One problem per dependency-only licence with no marker, and one per file that
 * carries a marker: code under that licence may be installed, never copied in.
 */
export function copiedLicenceProblems(allowlist: LicenceAllowlist, files: Iterable<RepositoryText>): string[] {
  const problems: string[] = [];
  const checks: { id: string; markers: readonly RegExp[] }[] = [];
  for (const { id, use } of allowlist.allowed) {
    if (use !== 'dependency-only') continue;
    const markers = COPY_MARKERS[id.toLowerCase()];
    if (markers === undefined || markers.length === 0) {
      problems.push(`${id} is dependency-only, but COPY_MARKERS in scripts/ci/lib/licences.ts cannot recognise a copy of it; add its notice there`);
    } else {
      checks.push({ id, markers });
    }
  }
  for (const file of files) {
    for (const { id, markers } of checks) {
      if (markers.some((m) => m.test(file.text))) {
        problems.push(`${file.path}: carries the ${id} notice; code under a dependency-only licence is installed as a dependency, never copied in`);
      }
    }
  }
  return problems;
}
