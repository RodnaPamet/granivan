// The one way a TypeScript test starts a Python process (Step 0d2, spec 2.5.2). G49's network
// guard does not reach a child, so every child runs tests/py/guarded_main.py, which installs
// tests/py/netguard.py before the module it is asked to run. The environment is an allowlist:
// nothing else passes, so no secret and no PG* variable reaches a child. A password reaches a
// child only as a path to its secret file (OD-91), on stdin or as --password-file.
// tests/guards/python-test-children-start-through-the-guarded-helper.test.ts holds that no
// other test file starts Python.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { REPO_ROOT } from './repo-files.ts';

export interface PythonChildOptions {
  readonly module: string;
  readonly args: readonly string[];
  readonly stdin?: string;
}

export const GUARDED_MAIN = path.join(REPO_ROOT, 'tests/py/guarded_main.py');

/** The variables a child keeps, when set; LANG is always C.UTF-8. */
export const PYTHON_CHILD_ENV_ALLOWLIST = ['PATH', 'HOME', 'TMPDIR', 'TZ', 'UV_CACHE_DIR', 'UV_PYTHON_INSTALL_DIR', 'GRANIVAN_TEST_DB_HOST'] as const;

export function pythonChildArgv(o: PythonChildOptions): readonly string[] {
  return ['uv', 'run', '--frozen', '--no-sync', 'python', '-I', GUARDED_MAIN, o.module, ...o.args];
}

export function pythonChildEnv(source: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = { LANG: 'C.UTF-8' };
  for (const k of PYTHON_CHILD_ENV_ALLOWLIST) {
    const v = source[k];
    if (v !== undefined && v !== '') env[k] = v;
  }
  return env;
}

export function spawnPythonChild(o: PythonChildOptions): ChildProcessWithoutNullStreams {
  // pythonChildArgv(o)[0] is 'uv', named here so the spawn guard reads this file's one Python spawn.
  const child = spawn('uv', pythonChildArgv(o).slice(1), { cwd: REPO_ROOT, env: pythonChildEnv(process.env), stdio: ['pipe', 'pipe', 'pipe'] });
  if (o.stdin !== undefined) child.stdin.end(o.stdin);
  return child;
}

export async function runPythonChild(o: PythonChildOptions & { readonly timeoutMs: number }): Promise<{ code: number; stdout: string; stderr: string }> {
  const child = spawnPythonChild(o);
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
  child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
  if (o.stdin === undefined) child.stdin.end();
  const code = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`python child ${o.module} ran past ${String(o.timeoutMs)} ms`));
    }, o.timeoutMs);
    child.on('exit', (c, s) => {
      clearTimeout(timer);
      resolve(c ?? (s === null ? 70 : 128));
    });
  });
  return { code, stdout, stderr };
}

/**
 * A long-lived child speaking newline-delimited JSON (the ledger driver): send() writes one
 * command line and resolves with the next reply line.
 */
export interface JsonLineChild {
  readonly child: ChildProcessWithoutNullStreams;
  send(command: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Writes one line as given (a test of the child's transport) and resolves with the reply. */
  sendRaw(line: string): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

export function startJsonLineChild(o: PythonChildOptions, encode: (v: unknown) => string = JSON.stringify): JsonLineChild {
  const child = spawnPythonChild(o);
  let buffer = '';
  let stderr = '';
  const waiting: ((line: string) => void)[] = [];
  const lines: string[] = [];
  child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
  child.stdout.setEncoding('utf8').on('data', (d: string) => {
    buffer += d;
    let i: number;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      const w = waiting.shift();
      if (w !== undefined) w(line);
      else lines.push(line);
    }
  });
  const exited = new Promise<void>((resolve) => child.on('exit', () => resolve()));
  const sendRaw = (text: string) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const onLine = (line: string) => resolve(JSON.parse(line) as Record<string, unknown>);
      const queued = lines.shift();
      if (queued !== undefined) onLine(queued);
      else waiting.push(onLine);
      child.once('exit', (c) => reject(new Error(`python child exited ${String(c)}: ${stderr.slice(-2000)}`)));
      child.stdin.write(`${text}\n`);
    });
  return {
    child,
    send: (command) => sendRaw(encode(command)),
    sendRaw,
    close: async () => {
      child.stdin.end();
      const t = setTimeout(() => child.kill('SIGKILL'), 10_000);
      await exited;
      clearTimeout(t);
    },
  };
}

/** A Python server child that bound its own loopback port and stated it. */
export interface ListeningPythonChild {
  readonly child: ChildProcessWithoutNullStreams;
  /** The port the child bound itself, read from its `<event>` log line. */
  readonly port: number;
  /** The last of its stderr, for an error message. */
  stderr(): string;
}

/**
 * Starts a Python server that is asked to listen on `127.0.0.1:0` (the caller's args say so)
 * and resolves with the port it bound, read from its first stdout log line whose event is
 * `event` (`fields.port`). The parent never picks the port: a port picked by a parent and
 * bound later by its child can be taken in between by another Jest worker's child, which the
 * test then talks to instead of its own (the failure of PR 55's first CI run, Step 1h). The
 * child's exit before that line, or no line within `deadlineMs`, rejects.
 */
export function startListeningPythonChild(o: PythonChildOptions & { readonly event: string; readonly deadlineMs: number }): Promise<ListeningPythonChild> {
  const child = spawnPythonChild(o);
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr = (stderr + d).slice(-4000)));
  return new Promise<ListeningPythonChild>((resolve, reject) => {
    let buffer = '';
    let settled = false;
    const settle = (err: Error | null, port = 0) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err !== null) {
        child.kill('SIGKILL');
        reject(err);
        return;
      }
      // Keep reading stdout so the child never blocks on a full pipe.
      resolve({ child, port, stderr: () => stderr });
    };
    const timer = setTimeout(() => settle(new Error(`python child ${o.module} stated no ${o.event} within ${String(o.deadlineMs)} ms: ${stderr.trim()}`)), o.deadlineMs);
    child.once('exit', (code, signal) => settle(new Error(`python child ${o.module} exited ${String(code ?? signal)} before ${o.event}: ${stderr.trim()}`)));
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      if (settled) return;
      buffer += d;
      let i: number;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 1);
        let parsed: unknown;
        try {
          parsed = JSON.parse(line) as unknown;
        } catch {
          continue;
        }
        const p = parsed as { event?: unknown; fields?: { port?: unknown } } | null;
        if (p?.event !== o.event) continue;
        const port = p.fields?.port;
        if (typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65_536) return settle(null, port);
        return settle(new Error(`python child ${o.module} stated ${o.event} without a port: ${line}`));
      }
    });
  });
}
