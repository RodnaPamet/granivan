// Spec 2.4.5: the lock's judgement of a holder, with an injected ProcessInfo, and an
// interleaving model of two acquirers.
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJsonText } from '@granivan/core';
import { nodeSpoolFs } from './fs.ts';
import { acquireLock, lockName } from './lock.ts';
import type { ProcessInfo } from './process-info.ts';

interface World {
  boot: string;
  ns: string;
  host: string;
  /** pid -> start token of the processes alive in our namespace. */
  procs: Map<number, string>;
  eperm: Set<number>;
}

function infoFor(w: World, pid: number): ProcessInfo {
  return {
    pid: () => pid,
    startToken: (p) => w.procs.get(p) ?? null,
    bootId: () => w.boot,
    pidNs: () => w.ns,
    host: () => w.host,
    signalable: (p) => w.procs.has(p) || w.eperm.has(p),
  };
}

const world = (): World => ({ boot: 'boot-a', ns: 'pid:[4026531836]', host: 'h1', procs: new Map([[100, '5000']]), eperm: new Set() });
const dirWith = (lock?: { name: string; content: Record<string, unknown> }) => {
  const d = mkdtempSync(join(tmpdir(), 'ledger-lock-'));
  if (lock !== undefined) writeFileSync(join(d, lock.name), canonicalJsonText(lock.content));
  return d;
};
const holderFile = (pid: number, token: string, o: { boot?: string; ns?: string; host?: string } = {}) => ({
  name: lockName('owner', pid, token, o.ns ?? 'pid:[4026531836]'),
  content: { kind: 'owner', pid, startToken: token, bootId: o.boot ?? 'boot-a', pidNs: o.ns ?? 'pid:[4026531836]', host: o.host ?? 'h1', processName: 'worker-paper' },
});
const acquire = (dir: string, info: ProcessInfo) => acquireLock({ fs: nodeSpoolFs, dir, info, kind: 'owner', processName: 'worker-paper' });

test('a live holder refuses LEDGER_SPOOL_LOCKED and the newcomer removes its own file', async () => {
  const w = world();
  w.procs.set(200, '7000');
  const d = dirWith(holderFile(200, '7000'));
  await expect(acquire(d, infoFor(w, 100))).rejects.toThrow(/^LEDGER_SPOOL_LOCKED: .*pid 200 on host h1/);
  expect(readdirSync(d)).toEqual([holderFile(200, '7000').name]);
});

test.each([
  ['a dead pid (ESRCH)', (w: World) => void w, holderFile(300, '1')],
  ['a reused pid (alive, another start token)', (w: World) => w.procs.set(300, '2'), holderFile(300, '1')],
  ['another boot', (w: World) => w.procs.set(300, '1'), holderFile(300, '1', { boot: 'boot-old' })],
  ['another PID namespace on the same host (a restarted container)', (w: World) => void w, holderFile(1, '3', { ns: 'pid:[4026532266]' })],
])('%s is taken over', async (_name, setup, holder) => {
  const w = world();
  setup(w);
  const d = dirWith(holder);
  const events: unknown[] = [];
  const lock = await acquireLock({ fs: nodeSpoolFs, dir: d, info: infoFor(w, 100), kind: 'owner', processName: 'worker-paper', onEvent: (e) => events.push(e) });
  expect(readdirSync(d)).toEqual([lock.name]);
  expect(events).toHaveLength(1);
  await lock.release();
  expect(readdirSync(d)).toEqual([]);
});

test('EPERM counts as alive', async () => {
  const w = world();
  w.eperm.add(300); // kill(300, 0) fails EPERM: another user's process
  const info = { ...infoFor(w, 100), startToken: (p: number) => (p === 300 ? '1' : (w.procs.get(p) ?? null)) };
  await expect(acquire(dirWith(holderFile(300, '1')), info)).rejects.toThrow(/LEDGER_SPOOL_LOCKED/);
});

test('a holder in another PID namespace on another host refuses even when its PID is free in ours', async () => {
  const w = world();
  await expect(acquire(dirWith(holderFile(1, '3', { ns: 'pid:[4026532999]', host: 'h2' })), infoFor(w, 100))).rejects.toThrow(
    /LEDGER_SPOOL_LOCKED: .*host h2/,
  );
});

test('two acquirers interleaved at every step never both hold the lock', async () => {
  // Model: each acquirer is create, then list. All interleavings of the two step lists.
  const orders = [
    ['A1', 'A2', 'B1', 'B2'],
    ['A1', 'B1', 'A2', 'B2'],
    ['A1', 'B1', 'B2', 'A2'],
    ['B1', 'A1', 'A2', 'B2'],
    ['B1', 'A1', 'B2', 'A2'],
    ['B1', 'B2', 'A1', 'A2'],
  ];
  for (const order of orders) {
    const files = new Set<string>();
    const held: Record<string, boolean> = {};
    for (const step of order) {
      const who = step[0] as string;
      const other = who === 'A' ? 'B' : 'A';
      if (step[1] === '1') files.add(who);
      else if (files.has(other)) files.delete(who);
      else held[who] = true;
    }
    expect([order.join(''), held['A'] === true && held['B'] === true]).toEqual([order.join(''), false]);
  }
  // And with the real code: a live second acquirer refuses while the first holds.
  const w = world();
  w.procs.set(200, '7000');
  const d = dirWith();
  const first = await acquire(d, infoFor(w, 100));
  await expect(acquire(d, infoFor(w, 200))).rejects.toThrow(/LEDGER_SPOOL_LOCKED/);
  await first.release();
});
