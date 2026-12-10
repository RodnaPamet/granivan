// Fixtures for the Step 0e runtime tests: a valid configuration document for each process
// kind and profile, a renderer to the YAML subset, the shared vectors, and a temporary
// secrets directory written with the modes a test asks for.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ProcessKind } from '../../packages/core/src/process-registry.ts';
import { REPO_ROOT } from './repo-files.ts';

export type Profile = 'dev' | 'paper' | 'live';
export type Doc = { [key: string]: string | number | boolean | Doc };

export interface SecretFile {
  readonly name: string;
  readonly mode: string;
  readonly content: string;
}

export interface LoaderVector {
  readonly name: string;
  readonly process: string;
  readonly dev: boolean;
  readonly config: string;
  readonly secrets: readonly SecretFile[];
  readonly expected: { readonly code: string | null; readonly key_path?: string; readonly secret?: string };
}

export const CHILD_ENTRY = path.join(REPO_ROOT, 'packages/ledger/src/sealer/child-main.ts');

export function configVectors(): { tokens: unknown[]; yaml: unknown[]; loader: LoaderVector[] } {
  return JSON.parse(readFileSync(path.join(REPO_ROOT, 'evals/config/vectors.json'), 'utf8')) as {
    tokens: unknown[];
    yaml: unknown[];
    loader: LoaderVector[];
  };
}

export function connection(binding: 'paper' | 'live', applicationName: string, over: Partial<Doc> = {}): Doc {
  return {
    host: '127.0.0.1',
    port: 5432,
    name: `granivan_${binding}`,
    pool_size: 2,
    connect_timeout_ms: 5000,
    lock_wait_timeout_ms: 2000,
    transaction_timeout_ms: 7000,
    application_name: applicationName,
    ...over,
  } as Doc;
}

/** A valid document for a kind and profile; order-path kinds take the profile's binding (dev: paper). */
export function validConfig(kind: ProcessKind, profile: Profile): Doc {
  const common: Doc = { profile, probe: { host: '127.0.0.1', port: 0, check_timeout_ms: 2000 }, shutdown: { deadline_ms: 10_000 } };
  if (kind === 'desk') return { ...common, connections: { paper: connection('paper', 'desk'), live: connection('live', 'desk') } };
  const binding = profile === 'live' ? 'live' : 'paper';
  const doc: Doc = { ...common, binding, database: connection(binding, `${kind}-${binding}`) };
  if (kind === 'worker' || kind === 'executor') {
    doc['ledger'] = {
      spool_root: '/var/lib/granivan/spool',
      sealer_child_entry: CHILD_ENTRY,
      lock_timeout_ms: 2000,
      pass_interval_ms: 500,
      sealer_seen_limit_ms: 5000,
      oldest_unsealed_limit_ms: 60_000,
    };
  }
  if (kind === 'worker' && profile === 'dev') doc['dev_fake_broker'] = false;
  return doc;
}

export function processNameOf(kind: ProcessKind, profile: Profile): string {
  return kind === 'desk' ? 'desk' : `${kind}-${profile === 'live' ? 'live' : 'paper'}`;
}

/** Renders a document in the configuration subset (strings double-quoted, no backslash). */
export function renderYaml(doc: Doc, indent = ''): string {
  let out = '';
  for (const [k, v] of Object.entries(doc)) {
    if (typeof v === 'object') out += `${indent}${k}:\n${renderYaml(v, `${indent}  `)}`;
    else if (typeof v === 'string') out += `${indent}${k}: "${v}"\n`;
    else out += `${indent}${k}: ${String(v)}\n`;
  }
  return out;
}

export function clone(doc: Doc): Doc {
  return JSON.parse(JSON.stringify(doc)) as Doc;
}

/** Every leaf key path of a document. */
export function leafPaths(doc: Doc, prefix = ''): string[] {
  return Object.entries(doc).flatMap(([k, v]) => {
    const p = prefix === '' ? k : `${prefix}.${k}`;
    return typeof v === 'object' ? leafPaths(v, p) : [p];
  });
}

export function setPath(doc: Doc, keyPath: string, value: string | number | boolean | undefined): Doc {
  const out = clone(doc);
  const parts = keyPath.split('.');
  let cur: Doc = out;
  for (const p of parts.slice(0, -1)) {
    if (typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p] as Doc;
  }
  const last = parts[parts.length - 1] as string;
  if (value === undefined) {
    Reflect.deleteProperty(cur, last);
    return out;
  }
  cur[last] = value;
  return out;
}

export interface TempDir {
  readonly dir: string;
  remove(): void;
}

export function tempDir(prefix: string): TempDir {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A secrets directory holding exactly these files, with these modes. */
export function secretsDir(files: readonly SecretFile[]): TempDir {
  const t = tempDir('granivan-secrets-');
  for (const f of files) {
    const file = path.join(t.dir, f.name);
    writeFileSync(file, f.content, { encoding: 'latin1', mode: 0o600 });
    chmodSync(file, Number.parseInt(f.mode, 8));
  }
  return t;
}
