// Helpers for the crash tests: starting the writer child and collecting what it reported.
import { fork, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { TEST_EXEC_ARGV } from '../lib/ledger-db.ts';

export const WRITER_CHILD = join(REPO_ROOT, 'packages/ledger/tests/crash/fixtures/writer-child.ts');
export const KILLED_IN_APPEND_CHILD = join(REPO_ROOT, 'packages/ledger/tests/crash/fixtures/sealer-child-killed-in-append.ts');

export interface WriterRun {
  readonly acked: string[];
  readonly aboutToKill: boolean;
  readonly signal: string | null;
  readonly code: number | null;
}

/** Runs the writer child to its end (done, or killed) and returns what it acknowledged. */
export function runWriterChild(start: Record<string, unknown>): Promise<WriterRun> {
  return new Promise((resolve, reject) => {
    const child: ChildProcess = fork(WRITER_CHILD, [], { execArgv: [...TEST_EXEC_ARGV], serialization: 'json', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    const acked: string[] = [];
    let aboutToKill = false;
    child.on('message', (raw: unknown) => {
      const m = raw as { type: string; spoolId?: string };
      if (m.type === 'ack') acked.push(m.spoolId as string);
      if (m.type === 'about-to-kill') {
        aboutToKill = true;
        child.send({ type: 'kill-ok' });
      }
      if (m.type === 'done') child.disconnect();
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => resolve({ acked, aboutToKill, signal, code }));
    child.send({ type: 'start', ...start });
  });
}
