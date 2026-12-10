// A crash-test child (Step 0d, spec 3.4): a spool writer that reports every
// acknowledgement over IPC, and kills itself with SIGKILL either between the write of line
// `killOnWrite` and its fsync, or after `killAfterAcks` acknowledgements. Before a
// kill it sends about-to-kill and waits for the parent's reply: IPC keeps order, so any
// ack a buggy writer resolved early reaches the parent first.
import { recordingFs } from '../../../src/testing/recording-fs.ts';
import { LEDGER_RECORD_TYPES } from '../../../src/record-types.ts';
import { openSpool } from '../../../src/spool/writer.ts';
import type { Binding } from '@granivan/db';

interface Start {
  type: 'start';
  root: string;
  binding: Binding;
  database: string;
  processName: string;
  chainId: string;
  /** Marks this run's payloads, so a test counts only its own rows. */
  tag: string;
  count: number;
  killOnWrite: number | null;
  killAfterAcks: number | null;
}

const send = (m: unknown) => new Promise<void>((r) => process.send?.(m, () => r()));
let replied: (() => void) | null = null;

async function killSelf(): Promise<never> {
  const ok = new Promise<void>((r) => (replied = r));
  await send({ type: 'about-to-kill' });
  await ok;
  process.kill(process.pid, 'SIGKILL');
  return new Promise<never>(() => undefined);
}

process.on('message', (raw: unknown) => {
  const m = raw as { type: string };
  if (m.type === 'kill-ok') replied?.();
  if (m.type === 'start') void run(raw as Start);
});

async function run(s: Start): Promise<void> {
  const fs = recordingFs();
  let writes = 0;
  if (s.killOnWrite !== null) {
    // Count the line writes; die at the fsync that follows write N: after the write, before
    // the fsync, and after anything a buggy writer would run between the two.
    fs.hooks.afterWrite = ({ file }) => {
      if (file.endsWith('.jsonl')) writes += 1;
    };
    fs.hooks.beforeFsync = async ({ file }) => {
      if (file.endsWith('.jsonl') && writes === s.killOnWrite) await killSelf();
    };
  }
  const w = await openSpool({ spoolRoot: s.root, binding: s.binding, database: s.database, processName: s.processName, registry: LEDGER_RECORD_TYPES, fs });
  await send({ type: 'opened', owner: w.owner });
  for (let i = 0; i < s.count; i++) {
    const a = await w.seal({ chainId: s.chainId as never, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: `crash ${s.tag}`, n: i }, payloadRefs: [] });
    await send({ type: 'ack', spoolId: a.spoolId });
    if (s.killAfterAcks !== null && i + 1 === s.killAfterAcks) await killSelf();
  }
  await send({ type: 'done' });
}
