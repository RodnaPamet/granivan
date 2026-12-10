// The body of the two parallel fixtures: connect as desk to this worker's paper clone,
// write {worker, database} to $GRANIVAN_PARALLEL_OUT/<me>.arrived, wait for the other.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { connectAs } from '../../helpers/db/harness.ts';

export async function arriveAndWait(me: string, other: string): Promise<void> {
  const out = process.env['GRANIVAN_PARALLEL_OUT'] ?? '';
  const c = await connectAs('desk', 'paper');
  try {
    const rows = await c.query<{ db: string }>('SELECT current_database()::text AS db');
    writeFileSync(join(out, `${me}.arrived`), JSON.stringify({ worker: process.env['JEST_WORKER_ID'], database: rows[0]?.db }));
  } finally {
    await c.close();
  }
  for (let i = 0; i < 300 && !existsSync(join(out, `${other}.arrived`)); i++) await sleep(100);
  expect(existsSync(join(out, `${other}.arrived`))).toBe(true);
}
