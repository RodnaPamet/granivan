// Spec 3.4 (Step 0d hardening: a reused PID does not inherit the lock), on Linux /proc: a
// lock naming a live process with its real start token refuses; the same PID with another
// token (a reused PID) is taken over; a dead PID is taken over.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJsonText } from '@granivan/core';
import { nodeSpoolFs } from '../../src/spool/fs.ts';
import { acquireLock, lockName } from '../../src/spool/lock.ts';
import { linuxProcessInfo } from '../../src/spool/process-info.ts';

jest.setTimeout(30_000);

const linux = process.platform === 'linux' ? test : test.skip;

function plant(pid: number, token: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-pid-'));
  const info = linuxProcessInfo;
  writeFileSync(
    join(dir, lockName('owner', pid, token, info.pidNs())),
    canonicalJsonText({ kind: 'owner', pid, startToken: token, bootId: info.bootId(), pidNs: info.pidNs(), host: info.host(), processName: 'worker-paper' }),
  );
  return dir;
}

const acquire = (dir: string) => acquireLock({ fs: nodeSpoolFs, dir, info: linuxProcessInfo, kind: 'owner', processName: 'worker-paper' });

linux('a live holder refuses; the same PID with a wrong start token and a dead PID are taken over', async () => {
  const holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e9)'], { stdio: 'ignore' });
  try {
    const pid = holder.pid as number;
    const token = linuxProcessInfo.startToken(pid);
    expect(token).toMatch(/^[0-9]+$/);
    await expect(acquire(plant(pid, token as string))).rejects.toThrow(/^LEDGER_SPOOL_LOCKED/);
    const reused = await acquire(plant(pid, `${token as string}9`));
    await reused.release();
  } finally {
    holder.kill('SIGKILL');
  }
  await new Promise((r) => holder.once('exit', r));
  const dead = await acquire(plant(holder.pid as number, '1'));
  await dead.release();
});
