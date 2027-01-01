// Detectors for tests/guards/every-live-process-refuses.test.ts and
// tests/guards/every-main-runs-the-start-sequence.test.ts (G31, OD-90).
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { ProcessEntry } from '../../../packages/core/src/process-registry.ts';
import type { SecretsFs } from '../../../packages/runtime/src/config/read.ts';
import type { RunStartOptions, StartOutcome } from '../../../packages/runtime/src/start.ts';
import { runPythonChild } from '../../helpers/python-child.ts';
import { REPO_ROOT } from '../../helpers/repo-files.ts';

export type StartFn = (o: RunStartOptions) => Promise<StartOutcome>;

/** Each live entry refuses LIVE_NOT_ENABLED with status 64, and no file is read first. */
export async function liveRefusalProblems(start: StartFn, entries: readonly ProcessEntry[]): Promise<string[]> {
  const out: string[] = [];
  for (const e of entries) {
    const reads: string[] = [];
    const fs: SecretsFs = {
      readdir: (d) => (reads.push(d), []),
      lstat: (f) => (reads.push(f), { isFile: true, isSymbolicLink: false, mode: 0o100400, size: 1 }),
      read: (f) => (reads.push(f), new Uint8Array([0x70])),
    };
    const outcome = await start({
      kind: e.kind,
      argv: ['--process', e.name, '--config', '/nonexistent/c.yaml'],
      secretsRoot: '/nonexistent/secrets',
      env: {},
      stdout: () => {},
      stderr: () => {},
      secretsFs: fs,
      readConfig: (f) => (reads.push(f), ''),
    });
    if (outcome.kind !== 'refused' || outcome.code !== 'LIVE_NOT_ENABLED' || outcome.status !== 64) out.push(`${e.name} did not refuse LIVE_NOT_ENABLED with 64`);
    if (reads.length > 0) out.push(`${e.name} read ${reads.join(', ')} before refusing`);
  }
  return out;
}

export const NETWORK_GUARD = path.join(REPO_ROOT, 'tests/setup/network-guard.setup.ts');

/**
 * Spawns a main with a live process name and a configuration file that does not exist.
 * It must exit 64 within the bound, with `refused LIVE_NOT_ENABLED` on stderr and no
 * `started` line. A main that does not run the start sequence is killed at the bound.
 */
export function mainRefusalProblem(mainFile: string, processName: string, boundMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', NETWORK_GUARD, mainFile, '--process', processName, '--config', '/nonexistent/c.yaml'], {
      env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (b: Buffer) => (stdout += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (stderr += b.toString('utf8')));
    const timer = setTimeout(() => child.kill('SIGKILL'), boundMs);
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      const rel = path.relative(REPO_ROOT, mainFile);
      if (signal !== null) return resolve(`${rel}: did not exit within ${boundMs} ms`);
      if (code !== 64) return resolve(`${rel}: exited ${String(code)}, not 64`);
      if (!stderr.startsWith('refused LIVE_NOT_ENABLED')) return resolve(`${rel}: stderr is not the LIVE_NOT_ENABLED refusal`);
      if (stdout.includes('started')) return resolve(`${rel}: printed a started line`);
      resolve(null);
    });
  });
}

export interface PythonBrokerService {
  readonly name: string;
  readonly kind: string;
  readonly binding: string;
  readonly module: string;
  readonly secrets: readonly string[];
}

/** The Python broker services' registry, as granivan_core.broker_services prints it. */
export async function pythonBrokerServices(run: typeof runPythonChild = runPythonChild): Promise<PythonBrokerService[]> {
  const r = await run({ module: 'granivan_core.broker_services', args: [], timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(`granivan_core.broker_services exited ${String(r.code)}: ${r.stderr.slice(-500)}`);
  return (JSON.parse(r.stdout) as { services: PythonBrokerService[] }).services;
}

/**
 * Starts a Python broker service's module (through the guarded helper) with a live process
 * name and a configuration file that does not exist. It must exit 64, with
 * `refused LIVE_NOT_ENABLED` on stderr and nothing on stdout.
 */
export async function pythonRefusalProblem(module: string, processName: string, timeoutMs: number): Promise<string | null> {
  const r = await runPythonChild({ module, args: ['--process', processName, '--config', '/nonexistent/c.yaml'], timeoutMs });
  if (r.code !== 64) return `${module} ${processName}: exited ${String(r.code)}, not 64`;
  if (!r.stderr.startsWith('refused LIVE_NOT_ENABLED')) return `${module} ${processName}: stderr is not the LIVE_NOT_ENABLED refusal`;
  if (r.stdout !== '') return `${module} ${processName}: wrote to stdout before refusing`;
  return null;
}
