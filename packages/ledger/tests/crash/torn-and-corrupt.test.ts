// Spec 3.4 (Step 0d hardening: a torn tail is cut and logged; a corrupt middle line stops
// the sealer and is never skipped), against the real database.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import { prepareRecord } from '../../src/record.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { spoolFileName } from '../../src/spool/files.ts';
import { encodeSpoolLine } from '../../src/spool/line.ts';
import { processName, sealerRig, synthetic, testDb, until, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'ledger-torn-'));
  const name = processName();
  const dir = join(root, 'paper', name);
  mkdirSync(join(root, 'paper'), { mode: 0o700 });
  mkdirSync(dir, { mode: 0o700 });
  const line = (note: string) =>
    Buffer.from(
      encodeSpoolLine(prepareRecord(synthetic(systemChain, note), LEDGER_RECORD_TYPES), crypto.randomUUID(), {
        process: name,
        binding: 'paper' as const,
        database: testDb('paper').name,
      }).bytes,
    );
  return { root, name, dir, line, file: join(dir, spoolFileName(name, 1n)) };
}

const sealedCount = (tag: string) =>
  withConn('worker', 'paper', async (c) => {
    const [r] = await c.query<{ n: number }>('SELECT count(*)::int AS n FROM public.ledger_record r WHERE r.payload LIKE $1', [`%${tag}%`]);
    return r?.n ?? 0;
  });

test('a closed file with a torn tail: cut, logged, and the rest sealed', async () => {
  const s = setup();
  const good = Buffer.concat([s.line(`torn ${s.name} 1`), s.line(`torn ${s.name} 2`)]);
  writeFileSync(s.file, good, { mode: 0o600 });
  appendFileSync(s.file, s.line(`torn ${s.name} 3`).subarray(0, 40));
  const db = dbClientAs('worker', 'paper');
  const rig = await sealerRig({ db, database: testDb('paper'), processName: s.name, root: s.root });
  try {
    await until(async () => (await sealedCount(`torn ${s.name}`)) === 2, 10_000, 'two sealed');
    const cut = rig.events.find((e) => e.type === 'spool.torn_tail_cut');
    expect(cut).toMatchObject({ offset: good.length, bytes: 40 });
  } finally {
    await rig.close();
    await db.close();
  }
});

test('a corrupt middle line: LEDGER_SPOOL_CORRUPT, nothing after it sealed, the file kept whole', async () => {
  const s = setup();
  const text = Buffer.concat([
    s.line(`corrupt ${s.name} 1`),
    Buffer.from(s.line(`corrupt ${s.name} 2`).toString('utf8').replace('"binding":', '"binding": ')),
    s.line(`corrupt ${s.name} 3`),
  ]);
  writeFileSync(s.file, text, { mode: 0o600 });
  const db = dbClientAs('worker', 'paper');
  const rig = await sealerRig({ db, database: testDb('paper'), processName: s.name, root: s.root });
  try {
    await until(() => rig.sealer.state === 'HALTED', 10_000, 'HALTED');
    expect(rig.sealer.haltCode).toBe('LEDGER_SPOOL_CORRUPT');
    expect(await sealedCount(`corrupt ${s.name}`)).toBe(1);
    expect(readFileSync(s.file).equals(text)).toBe(true);
  } finally {
    await rig.close();
    await db.close();
  }
});
