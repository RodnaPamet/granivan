// A Python spool owner for the cross-language tests (Step 0d2): a driver child that opens a
// spool for `processName` (taking its owner lock) and, on request, starts its own child
// sealer through the guarded entry. Records are acked only after fsync (the driver replies
// once SpoolWriter.seal resolved).
import { randomBytes } from 'node:crypto';
import { rolePasswordFile, runRecord, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import type { JsonLineChild } from '../../../../tests/helpers/python-child.ts';
import { startDriver } from './driver.ts';

export const synthetic = (note: string, chainId = 'system') => ({ chain_id: chainId, type: 'ledger-synthetic', schema_version: 1, payload: { kind: 'SYNTHETIC', note, n: null }, payload_refs: [] });
export const procName = (prefix: string): string => `${prefix}-${randomBytes(4).toString('hex')}`;

export interface PyOwner {
  readonly driver: JsonLineChild;
  readonly processName: string;
  readonly root: string;
  /** The Python process itself (the driver runs under uv), or 0 when no spool was opened. */
  readonly pid: number;
  seal(notes: readonly string[]): Promise<string[]>;
  startSealer(o?: { passIntervalMs?: number }): Promise<number>;
  events(): Promise<Record<string, unknown>[]>;
  stopSealer(): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

export async function connectDriver(driver: JsonLineChild, base = 'worker'): Promise<void> {
  const run = runRecord();
  const r = await driver.send({ cmd: 'connect', host: run.host, port: run.port, database: testDatabase('paper').name, role_base: base, binding: 'paper', password_file: rolePasswordFile(base as never, 'paper') });
  if (r['ok'] !== true) throw new Error(`driver connect: ${JSON.stringify(r)}`);
}

export async function startPyOwner(o: { root: string; processName: string; open?: boolean }): Promise<PyOwner> {
  const driver = startDriver();
  await connectDriver(driver);
  const where = { spool_root: o.root, binding: 'paper', database: testDatabase('paper').name, process_name: o.processName };
  let pid = 0;
  if (o.open !== false) {
    const r = await driver.send({ cmd: 'spool_open', ...where });
    if (r['ok'] !== true) {
      await driver.close();
      throw Object.assign(new Error(`spool_open: ${JSON.stringify(r)}`), { reply: r });
    }
    pid = r['pid'] as number;
  }
  return {
    driver,
    processName: o.processName,
    root: o.root,
    pid,
    async seal(notes) {
      const r = await driver.send({ cmd: 'spool_seal', records: notes.map((n) => synthetic(n)) });
      if (r['ok'] !== true) throw new Error(`spool_seal: ${JSON.stringify(r)}`);
      return r['spool_ids'] as string[];
    },
    async startSealer(s) {
      const r = await driver.send({ cmd: 'sealer_start', ...where, pass_interval_ms: s?.passIntervalMs ?? 50 });
      if (r['ok'] !== true) throw Object.assign(new Error(`sealer_start: ${JSON.stringify(r)}`), { reply: r });
      return r['pid'] as number;
    },
    async events() {
      return (await driver.send({ cmd: 'sealer_events' }))['events'] as Record<string, unknown>[];
    },
    stopSealer: () => driver.send({ cmd: 'sealer_stop' }),
    close: () => driver.close(),
  };
}
