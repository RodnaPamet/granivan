// Reads what the licence check needs from a work tree: package-lock.json, the installed
// npm manifests, uv.lock, the allowlist, and the Python metadata of .venv (through
// scripts/ci/python-licence-metadata.py). scripts/ci/lib/licences.ts decides.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type DependencyPackage,
  type NpmInstalledManifest,
  type PythonMetadata,
  licenceProblems,
  npmInstalledProblems,
  npmPackagesFromLock,
  parseLicenceAllowlist,
  pythonLockedPackages,
  pythonPackages,
} from './licences.ts';

export const ALLOWLIST_FILE = 'deploy/licence-allowlist.yaml';

export interface LicenceCheckOptions {
  /** The work tree to check. */
  readonly root: string;
  /** scripts/ci/python-licence-metadata.py. */
  readonly helper: string;
  /** The interpreter that reads the metadata; default <root>/.venv/bin/python. */
  readonly python?: string;
  /** Read distributions from these directories instead of the interpreter's own. */
  readonly sitePaths?: readonly string[];
}

export interface LicenceCheckResult {
  readonly packages: readonly DependencyPackage[];
  readonly problems: readonly string[];
}

function installedManifest(root: string, lockKey: string): NpmInstalledManifest | undefined {
  const path = join(root, lockKey, 'package.json');
  if (!existsSync(path)) return undefined;
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  return { version: manifest['version'], license: manifest['license'], licenses: manifest['licenses'] };
}

const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string';

/** Runs the metadata helper and checks the shape of what it prints. */
export function readPythonMetadata(options: LicenceCheckOptions): PythonMetadata[] {
  const python = options.python ?? join(options.root, '.venv', 'bin', 'python');
  if (!existsSync(python)) {
    throw new Error(`no Python interpreter at ${python}; run uv sync --all-packages --frozen first`);
  }
  const args = ['-I', options.helper, ...(options.sitePaths ?? []).flatMap((p) => ['--path', p])];
  const out = execFileSync(python, args, { cwd: options.root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const records: unknown = JSON.parse(out);
  if (!Array.isArray(records)) throw new Error('python-licence-metadata.py did not print a JSON list');
  return records.map((r: unknown, i: number): PythonMetadata => {
    const rec = r as Record<string, unknown>;
    const classifiers = rec['classifiers'];
    if (
      typeof rec['name'] !== 'string' ||
      typeof rec['version'] !== 'string' ||
      !isStringOrNull(rec['licenseExpression']) ||
      !isStringOrNull(rec['license']) ||
      !Array.isArray(classifiers) ||
      !classifiers.every((c) => typeof c === 'string')
    ) {
      throw new Error(`python-licence-metadata.py: record ${i} has an unexpected shape`);
    }
    return {
      name: rec['name'],
      version: rec['version'],
      licenseExpression: rec['licenseExpression'],
      license: rec['license'],
      classifiers: classifiers as string[],
    };
  });
}

/** Reads every input and returns every package read and every problem found. */
export function checkLicences(options: LicenceCheckOptions): LicenceCheckResult {
  const { root } = options;
  const allowlist = parseLicenceAllowlist(readFileSync(join(root, ALLOWLIST_FILE), 'utf8'));
  const npm = npmPackagesFromLock(JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')));
  const python = pythonPackages(pythonLockedPackages(readFileSync(join(root, 'uv.lock'), 'utf8')), readPythonMetadata(options));
  const packages = [...npm.packages, ...python.packages];
  const problems = [
    ...npm.problems,
    ...npmInstalledProblems(npm.packages, (key) => installedManifest(root, key)),
    ...python.problems,
    ...licenceProblems(packages, allowlist),
  ];
  return { packages, problems };
}
