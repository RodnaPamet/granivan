// The process harness holds pg-boss's cron pass for a worker under test (PR 55's CI, Steps 1g0
// to 1g2): a worker fires its binding's schedules on the database clock, so a process test that
// spans a cron instant (09:05 New York for the calendar check; every five minutes from 09:00 to
// 16:55 on weekdays for the market tick) ran that job and read its failure on stderr. These tests
// show the hold against the real pg-boss (the pass never claims while held, and the same start
// claims once it is put back, the planted failure) and that withRunSecrets places it for a
// worker and for no other process.
import { PROCESSES } from '../../packages/core/src/process-registry.ts';
import { CRON_PASS_HELD, holdCronPass, holdsCronPass, withRunSecrets } from './process-harness.ts';
import { connectAs, realDatabase, reserveConnections, testDatabase, type TestDatabase } from './db/harness.ts';
import { queueAs } from './queue.ts';

jest.setTimeout(60_000);

const UTC_TEXT = `to_char(cron_on AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')`;
/** CRON_PASS_HELD as UTC_TEXT reads it back. */
const HELD_TEXT = `${CRON_PASS_HELD.slice(0, 19)}.000000`;

async function cronOn(db: TestDatabase): Promise<string | null> {
  const c = await connectAs('worker', 'paper', db);
  try {
    const [row] = await c.query<{ t: string | null }>(`SELECT ${UTC_TEXT} AS t FROM pgboss.version`);
    return row?.t ?? null;
  } finally {
    await c.close();
  }
}

/** A stamp an hour old: a claim is due, so only the hold can refuse it. */
async function staleStamp(db: TestDatabase): Promise<string> {
  const c = await connectAs('worker', 'paper', db);
  try {
    const [row] = await c.query<{ t: string }>(`UPDATE pgboss.version SET cron_on = now() - interval '1 hour' RETURNING ${UTC_TEXT} AS t`);
    return row?.t as string;
  } finally {
    await c.close();
  }
}

/** Starts pg-boss as the worker does (schedule: true, so its timekeeper's first pass runs at start), waits, stops. */
async function startAndWatch(db: TestDatabase, ms: number, until: (stamp: string | null) => boolean): Promise<string | null> {
  const q = queueAs('paper', db, { poolSize: 1 });
  try {
    await q.client.start();
    let seen = await cronOn(db);
    for (let waited = 0; waited < ms && !until(seen); waited += 100) {
      await new Promise((r) => setTimeout(r, 100));
      seen = await cronOn(db);
    }
    expect(q.errors).toEqual([]);
    return seen;
  } finally {
    await q.stop();
  }
}

test('while held, the cron pass pg-boss runs at start never claims; put back, the same start claims at once', async () => {
  const db = testDatabase('paper');
  const stale = await staleStamp(db);
  const release = await holdCronPass('paper', db);
  try {
    expect(await cronOn(db)).toBe(HELD_TEXT);
    // Three seconds is many times the start's first pass (it runs on the next turn of the loop).
    expect(await startAndWatch(db, 3000, (s) => s !== HELD_TEXT)).toBe(HELD_TEXT);
  } finally {
    await release();
  }
  // The release puts back the stamp it found, to the microsecond.
  expect(await cronOn(db)).toBe(stale);
  // Planted failure: without the hold the start's first pass claims the due pass (it stamps now).
  const claimed = await startAndWatch(db, 5000, (s) => s !== stale);
  expect(claimed).not.toBe(stale);
  expect(claimed).not.toBe(HELD_TEXT);
});

test('a release with nothing found puts back null', async () => {
  const db = testDatabase('paper');
  const c = await connectAs('worker', 'paper', db);
  try {
    await c.query('UPDATE pgboss.version SET cron_on = NULL');
  } finally {
    await c.close();
  }
  const release = await holdCronPass('paper', db);
  expect(await cronOn(db)).toBe(HELD_TEXT);
  await release();
  expect(await cronOn(db)).toBeNull();
});

test('withRunSecrets holds the cron pass for every worker and for no other process', () => {
  const held = Object.values(PROCESSES).filter(holdsCronPass).map((e) => e.name);
  expect(held.sort()).toEqual(['worker-live', 'worker-paper']);
});

test('withRunSecrets holds the cron pass on granivan_paper while a worker-paper run is inside it', async () => {
  // Read inside the run: the lock it takes keeps every other process test out meanwhile.
  const release = reserveConnections(1);
  try {
    expect(await withRunSecrets('worker-paper', () => cronOn(realDatabase('paper')))).toBe(HELD_TEXT);
  } finally {
    release();
  }
});
