// The spawned-process harness (Step 0e, spec 3, D-TEST). A main has no flag for another
// secrets root, so a spawned test uses the real /run/secrets, which CI prepares with sudo
// (an empty directory owned by the runner). This harness never removes or overwrites a
// file it did not write:
//   1. it takes a lock file in the temporary directory (a lock whose pid is dead is stale);
//   2. /run/secrets must hold nothing but the names its manifest recorded, with the same
//      SHA-256; anything else fails the test, naming the file;
//   3. it copies the process's start-required files from the harness role-secrets
//      directory (mode 0400), runs the test, then removes them and the manifest.
// Role passwords are cluster-wide, so the harness's files work for granivan_paper.
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { systemClock } from '../../packages/core/src/clock.ts';
import { declaredSecrets, lookupProcess, type ProcessEntry, type ProcessKind } from '../../packages/core/src/process-registry.ts';
import { runRecord } from './db/harness.ts';
import { REPO_ROOT } from './repo-files.ts';
import { processNameOf, renderYaml, setPath, validConfig, type Profile } from './runtime-config.ts';

export const RUN_SECRETS = '/run/secrets';
const LOCK = path.join(tmpdir(), 'granivan-run-secrets.lock');
const MANIFEST = path.join(tmpdir(), 'granivan-run-secrets.manifest');
const PREPARE = 'the test-ts job step "Prepare /run/secrets for the process tests" (.github/workflows/ci.yml)';
const LOCK_WAIT_MS = 150_000;
const NETWORK_GUARD = path.join(REPO_ROOT, 'tests/setup/network-guard.setup.ts');
export const CHILD_ENTRY = path.join(REPO_ROOT, 'packages/ledger/src/sealer/child-main.ts');

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function takeLock(): Promise<void> {
  const waitedFrom = systemClock.monotonicNs();
  for (;;) {
    try {
      writeFileSync(LOCK, JSON.stringify({ pid: process.pid }), { flag: 'wx' });
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    let holder = -1;
    try {
      holder = (JSON.parse(readFileSync(LOCK, 'utf8')) as { pid: number }).pid;
    } catch {
      // Written but not yet filled: wait for it.
    }
    if (holder > 0 && !alive(holder)) {
      unlinkSync(LOCK);
      continue;
    }
    if (Number((systemClock.monotonicNs() - waitedFrom) / 1_000_000n) > LOCK_WAIT_MS) {
      throw new Error(`the /run/secrets harness lock ${LOCK} is held by pid ${holder} for over ${LOCK_WAIT_MS} ms`);
    }
    await sleep(100);
  }
}

function readManifest(): Record<string, string> {
  return existsSync(MANIFEST) ? (JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, string>) : {};
}

/** Every file in /run/secrets must be one this harness wrote, unchanged. */
function checkOnlyOurs(manifest: Record<string, string>): void {
  if (!existsSync(RUN_SECRETS)) throw new Error(`${RUN_SECRETS} does not exist; it is prepared by ${PREPARE}`);
  for (const name of readdirSync(RUN_SECRETS)) {
    const file = path.join(RUN_SECRETS, name);
    const digest = manifest[name];
    if (digest === undefined || sha256(readFileSync(file)) !== digest) {
      throw new Error(`${file} was not written by this harness; empty ${RUN_SECRETS} before running the process tests`);
    }
  }
}

function removeOurs(manifest: Record<string, string>): void {
  for (const name of Object.keys(manifest)) rmSync(path.join(RUN_SECRETS, name), { force: true });
  rmSync(MANIFEST, { force: true });
}

/**
 * Runs fn with /run/secrets holding exactly the process's start-required files (and the
 * `extra` declared names a test asks for, such as desk's live password), mode 0400.
 * `files` writes further files with the given contents (Step 1d: a throwaway ticket key the
 * test generated; never a committed key).
 */
export async function withRunSecrets<T>(processName: string, fn: () => Promise<T>, extra: readonly string[] = [], files: Readonly<Record<string, string>> = {}): Promise<T> {
  const entry = lookupProcess(processName) as ProcessEntry;
  const names = [
    ...declaredSecrets(entry)
      .filter((d) => d.policy === 'start-required')
      .map((d) => d.name),
    ...extra,
  ];
  await takeLock();
  try {
    const previous = readManifest();
    checkOnlyOurs(previous);
    removeOurs(previous);
    const manifest: Record<string, string> = {};
    const sources: [string, Buffer][] = [
      ...names.map((name): [string, Buffer] => [name, readFileSync(path.join(runRecord().roleSecretsDir, name))]),
      ...Object.entries(files).map(([name, text]): [string, Buffer] => [name, Buffer.from(text, 'utf8')]),
    ];
    for (const [name, bytes] of sources) {
      const file = path.join(RUN_SECRETS, name);
      try {
        writeFileSync(file, bytes, { mode: 0o600, flag: 'wx' });
      } catch (e) {
        throw new Error(`cannot write ${file} (${(e as NodeJS.ErrnoException).code ?? 'error'}); ${RUN_SECRETS} is prepared by ${PREPARE}`, { cause: e });
      }
      chmodSync(file, 0o400);
      manifest[name] = sha256(bytes);
    }
    writeFileSync(MANIFEST, JSON.stringify(manifest));
    try {
      return await fn();
    } finally {
      removeOurs(manifest);
    }
  } finally {
    rmSync(LOCK, { force: true });
  }
}

export interface Spawned {
  readonly child: ChildProcess;
  readonly stdout: () => string;
  readonly stderr: () => string;
  /** Resolves with the bound probe address from the `started` line, or rejects if the child exits first. */
  readonly started: Promise<{ host: string; port: number }>;
  readonly exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

export const MAINS = {
  desk: 'apps/desk/src/main.ts',
  worker: 'apps/worker/src/main.ts',
  validator: 'services/validator/src/main.ts',
  'validator-review': 'services/validator-review/src/main.ts',
  executor: 'services/executor/src/main.ts',
} as const;

/** Spawns a main with an environment of PATH only (no PG* variable reaches it). */
export function spawnMain(kind: ProcessKind, processName: string, configPath: string): Spawned {
  const child = spawn(
    process.execPath,
    ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', NETWORK_GUARD, path.join(REPO_ROOT, MAINS[kind]), '--process', processName, '--config', configPath],
    { env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin' }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let out = '';
  let err = '';
  child.stdout?.on('data', (b: Buffer) => (out += b.toString('utf8')));
  child.stderr?.on('data', (b: Buffer) => (err += b.toString('utf8')));
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  const started = new Promise<{ host: string; port: number }>((resolve, reject) => {
    const onData = () => {
      const m = /^started \S+(?: \S+)? probe (\S+):(\d+)$/m.exec(out);
      if (m !== null) {
        child.stdout?.off('data', onData);
        resolve({ host: m[1] as string, port: Number(m[2]) });
      }
    };
    child.stdout?.on('data', onData);
    void exited.then((e) => reject(new Error(`the main exited (${String(e.code)}) before it started: ${err.trim()}`)));
  });
  started.catch(() => undefined);
  return { child, stdout: () => out, stderr: () => err, started, exited };
}

export function get(port: number, p: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: 'GET', path: p }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

/** Polls GET /readyz until `want` holds or the bound passes; returns the last answer. */
export async function readyz(port: number, want: (r: { status: number; body: string }) => boolean, boundMs = 20_000): Promise<{ status: number; body: string }> {
  const from = systemClock.monotonicNs();
  for (;;) {
    const r = await get(port, '/readyz');
    if (want(r) || Number((systemClock.monotonicNs() - from) / 1_000_000n) > boundMs) return r;
    await sleep(200);
  }
}

/** SIGTERM, then the exit, within the bound. */
export async function terminate(s: Spawned, boundMs = 15_000): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  s.child.kill('SIGTERM');
  const timer = setTimeout(() => s.child.kill('SIGKILL'), boundMs);
  try {
    return await s.exited;
  } finally {
    clearTimeout(timer);
  }
}

/** The child processes of a pid (Linux: /proc/<pid>/task/<pid>/children). */
export function childrenOf(pid: number): number[] {
  const text = readFileSync(`/proc/${String(pid)}/task/${String(pid)}/children`, 'utf8').trim();
  return text === '' ? [] : text.split(/\s+/).map(Number);
}

export interface ConfigDir {
  readonly file: string;
  remove(): void;
}

/**
 * A configuration for a spawned process on the real granivan_<binding> of the harness
 * cluster: probe port 0 (the started line reports the bound port), a fresh spool root, a
 * 200 ms sealer pass. `over` sets further key paths.
 */
export function processConfig(kind: ProcessKind, profile: Profile, over: Readonly<Record<string, string | number | boolean>> = {}): ConfigDir {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-process-'));
  const spoolRoot = path.join(dir, 'spool');
  mkdirSync(spoolRoot, { mode: 0o700 });
  const { host, port } = clusterAddress();
  let doc = validConfig(kind, profile);
  const sections = kind === 'desk' ? ['connections.paper', 'connections.live'] : ['database'];
  for (const s of sections) {
    doc = setPath(setPath(setPath(doc, `${s}.host`, host), `${s}.port`, port), `${s}.pool_size`, 1);
  }
  if (kind === 'worker' || kind === 'executor' || kind === 'validator') {
    doc = setPath(setPath(setPath(doc, 'ledger.spool_root', spoolRoot), 'ledger.pass_interval_ms', 200), 'ledger.sealer_child_entry', CHILD_ENTRY);
  }
  for (const [k, v] of Object.entries(over)) doc = setPath(doc, k, v);
  const file = path.join(dir, `${processNameOf(kind, profile)}.yaml`);
  writeFileSync(file, renderYaml(doc));
  return { file, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** The harness cluster's host and port, for a configuration's database sections. */
export function clusterAddress(): { host: string; port: number } {
  const r = runRecord();
  return { host: r.host, port: r.port };
}
