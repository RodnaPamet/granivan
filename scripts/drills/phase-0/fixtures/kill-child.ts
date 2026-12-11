// The process the SIGKILL drill kills (scripts/drills/phase-0/sigkill-sealer.ts): a spool
// writer and its sealer in one process, as a Phase 0 process holds them (the sealer may also
// run as a child, OD-86; one process is what lets a kill land in the writer's write and in
// the sealer's transaction alike). It appends synthetic lines under load (several seals in
// flight, payloads of random size) and seals them as they land.
//
// Started with fork; the options come in the first IPC message. It reports every
// acknowledgement ({type: 'ack'}) and every point it passes ({type: 'phase'}); at the
// window and occurrence the parent chose it reports {type: 'at'} and waits, and the parent
// SIGKILLs it there. For 'mid-write' it first appends a random prefix of the bytes the
// writer is about to write, so the kill leaves a torn tail on disk.
import { appendFileSync } from 'node:fs';
import { systemClock } from '../../../../packages/core/src/clock.ts';
import { createDbClient, type DbClientOptions } from '../../../../packages/db/src/client.ts';
import type { Binding } from '../../../../packages/db/src/roles.ts';
import { systemChain } from '../../../../packages/ledger/src/chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../../../../packages/ledger/src/record-types.ts';
import { postgresSealerDbPort } from '../../../../packages/ledger/src/sealer/db-port.ts';
import { createSealer, type Sealer } from '../../../../packages/ledger/src/sealer/sealer.ts';
import { openSpool } from '../../../../packages/ledger/src/spool/writer.ts';
import { recordingFs } from '../../../../packages/ledger/src/testing/recording-fs.ts';
import { rng } from '../lib/drill-rng.ts';
import type { Window } from '../lib/kill-windows.ts';

export interface KillChildStart {
  readonly type: 'start';
  readonly root: string;
  readonly binding: Binding;
  readonly database: string;
  readonly processName: string;
  readonly tag: string;
  readonly dbClient: DbClientOptions;
  /** null: run until the parent kills it on a timer. */
  readonly window: Window | null;
  readonly occurrence: number;
  readonly inFlight: number;
  readonly seed: number;
}

const send = (m: unknown): Promise<void> => new Promise((r) => (process.connected ? process.send?.(m, () => r()) : r()));
const hang = (): Promise<never> => new Promise<never>(() => undefined);

process.on('message', (raw: unknown) => {
  const m = raw as { type: string };
  if (m.type === 'start') void run(raw as KillChildStart);
});

async function run(s: KillChildStart): Promise<void> {
  const r = rng(s.seed);
  const counts: Record<Window, number> = { 'mid-write': 0, 'after-write-before-fsync': 0, 'after-fsync-before-ack': 0, 'after-append-before-commit': 0, 'after-commit': 0 };
  /** Counts one pass of `w`; at the chosen one, reports and waits for the parent's SIGKILL. */
  const point = async (w: Window, before?: () => void): Promise<void> => {
    counts[w] += 1;
    if (s.window === w && counts[w] === s.occurrence) {
      before?.();
      await send({ type: 'at', window: w, occurrence: counts[w] });
      await hang();
    }
    await send({ type: 'phase', window: w });
  };
  const fs = recordingFs();
  fs.hooks.beforeWrite = async ({ file, bytes }) => {
    if (!file.endsWith('.jsonl') || bytes === undefined) return undefined;
    await point('mid-write', () => {
      // A torn write: some of the bytes reach the file, then the process dies.
      const cut = bytes.length > 1 ? r.int(1, bytes.length - 1) : 0;
      appendFileSync(file, bytes.subarray(0, cut));
      // The write may carry several lines (one flush): those wholly inside the prefix are
      // complete on disk (unsynced: they may seal, D1); the rest are torn or never written.
      const text = Buffer.from(bytes).toString('utf8');
      const lines = text.split('\n').slice(0, -1);
      let at = 0;
      let completeBytes = 0;
      const tornIds: string[] = [];
      for (const l of lines) {
        const len = Buffer.byteLength(l, 'utf8') + 1;
        if (at + len <= cut) completeBytes = at + len;
        else tornIds.push((JSON.parse(l) as { spool_id: string }).spool_id);
        at += len;
      }
      void send({ type: 'torn', bytes: cut, of: bytes.length, partialBytes: cut - completeBytes, tornIds });
    });
    return undefined;
  };
  fs.hooks.afterWrite = async ({ file }) => {
    if (file.endsWith('.jsonl')) await point('after-write-before-fsync');
  };
  fs.hooks.afterFsync = async ({ file }) => {
    if (file.endsWith('.jsonl')) await point('after-fsync-before-ack');
  };
  let sealer: Sealer | null = null;
  const writer = await openSpool({
    spoolRoot: s.root,
    binding: s.binding,
    database: s.database,
    processName: s.processName,
    registry: LEDGER_RECORD_TYPES,
    fs,
    onAccepted: () => sealer?.wake(),
    onSpoolHealth: (h) => sealer?.reportSpoolHealth(h),
  });
  const db = createDbClient(s.dbClient);
  sealer = createSealer({
    spoolRoot: s.root,
    binding: s.binding,
    database: s.database,
    processName: s.processName,
    owner: writer.owner,
    db: postgresSealerDbPort(db, s.processName, 2000, { afterAppend: () => point('after-append-before-commit') }),
    lockTimeoutMs: 2000,
    passIntervalMs: 20,
    chains: [],
    registry: LEDGER_RECORD_TYPES,
    clock: systemClock,
    events: (e) => {
      if (e.type === 'sealer.sealed') void point('after-commit');
      if (e.type === 'sealer.halted') void send({ type: 'halted', code: e.code });
    },
  });
  await sealer.start();
  await send({ type: 'opened' });
  let n = 0;
  const lane = async (): Promise<void> => {
    for (;;) {
      const i = n++;
      const a = await writer.seal({
        chainId: systemChain,
        type: 'ledger-synthetic',
        schemaVersion: 1,
        payload: { kind: 'SYNTHETIC', note: `${s.tag} ${'x'.repeat(r.int(16, 6000))}`, n: i },
        payloadRefs: [],
      });
      await send({ type: 'ack', spoolId: a.spoolId });
    }
  };
  await Promise.all(Array.from({ length: s.inFlight }, lane));
}
