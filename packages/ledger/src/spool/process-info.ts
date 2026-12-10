// Who a process is, for the spool lock (Step 0d, spec 2.4.5): its PID, its start time as a
// token (so a reused PID does not inherit a dead process's lock), the boot it runs in,
// its PID namespace (a PID read in one namespace says nothing about another) and its host
// name (Docker sets one per container). The lock idea is TradingAgents' store lock
// (docs/roadmap/04-port-github.md); its source was not read, and nothing is copied.
import { execFileSync } from 'node:child_process';
import { readFileSync, readlinkSync } from 'node:fs';
import { hostname } from 'node:os';

export interface ProcessInfo {
  pid(): number;
  /** A file-name-safe token of the process's start time, or null when no such process. */
  startToken(pid: number): string | null;
  bootId(): string;
  /** The PID namespace, e.g. pid:[4026531836] (Linux), or 'macos'. */
  pidNs(): string;
  host(): string;
  /** kill(pid, 0): ALIVE when it succeeds or fails EPERM, DEAD on ESRCH. */
  signalable(pid: number): boolean;
}

function signalable(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as { code?: string }).code === 'EPERM';
  }
}

/** Field 22 (starttime, clock ticks since boot) of /proc/<pid>/stat, read after the last ')'. */
export function linuxStartToken(stat: string): string | null {
  const close = stat.lastIndexOf(')');
  if (close < 0) return null;
  const fields = stat.slice(close + 2).trim().split(/\s+/);
  const t = fields[19];
  return t !== undefined && /^[0-9]+$/.test(t) ? t : null;
}

export const linuxProcessInfo: ProcessInfo = {
  pid: () => process.pid,
  startToken(pid) {
    try {
      return linuxStartToken(readFileSync(`/proc/${pid}/stat`, 'utf8'));
    } catch {
      return null;
    }
  },
  bootId: () => readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(),
  pidNs: () => readlinkSync('/proc/self/ns/pid'),
  host: () => hostname(),
  signalable,
};

/**
 * Developer machines only (production runs Linux, OD-32). `ps -o lstart=` has one-second
 * resolution: a PID reused within the same second looks alive, and the lock then refuses
 * (it fails safe). Not probed on a Mac.
 */
export const macosProcessInfo: ProcessInfo = {
  pid: () => process.pid,
  startToken(pid) {
    try {
      const out = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { LC_ALL: 'C', PATH: '/bin:/usr/bin' } }).trim();
      return out === '' ? null : out.replace(/[^A-Za-z0-9]+/g, '-');
    } catch {
      return null;
    }
  },
  bootId: () => execFileSync('sysctl', ['-n', 'kern.boottime'], { encoding: 'utf8', env: { PATH: '/usr/sbin:/sbin:/bin:/usr/bin' } }).trim(),
  pidNs: () => 'macos',
  host: () => hostname(),
  signalable,
};

export function defaultProcessInfo(): ProcessInfo {
  return process.platform === 'darwin' ? macosProcessInfo : linuxProcessInfo;
}

/** The inode of a PID namespace link (pid:[4026531836] -> 4026531836); the text itself otherwise. */
export function pidNsKey(pidNs: string): string {
  const m = /^pid:\[([0-9]+)\]$/.exec(pidNs);
  return m !== null ? (m[1] as string) : pidNs.replace(/[^A-Za-z0-9]+/g, '-');
}
