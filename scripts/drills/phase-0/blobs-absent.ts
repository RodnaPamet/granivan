// Drill: every vendor_blob row referenced by payload_refs deleted (Step 0H-review, G43).
// Expected: both verifiers pass; a reader asking for a blob gets BLOB_ABSENT, never a
// silent empty value.
//
// On a clone of the paper template: the executor stores IBKR-class blobs and seals records
// whose payload_refs name them, plus one blob no record names. The binding's migrator (the
// owner; the plan's "superuser" step, narrowed) then deletes every row any payload_refs on
// any chain of the database references, from vendor_blob and vendor_blob_ibkr; 0d attached
// only BEFORE UPDATE triggers to those tables, so no trigger is disabled. Both verifiers
// run over the chain; the blobs are read back by validator and executor in both languages.
// Usage: node --import tests/setup/network-guard.setup.ts scripts/drills/phase-0/blobs-absent.ts
import { randomBytes } from 'node:crypto';
import { dbClientAs, rolePasswordFile, runRecord, testDatabase } from '../../../tests/helpers/db/harness.ts';
import { sealInTransaction } from '../../../packages/ledger/src/append.ts';
import { systemChain } from '../../../packages/ledger/src/chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../../../packages/ledger/src/record-types.ts';
import { BLOB_ABSENT, createVendorBlobStore } from '../../../packages/ledger/src/vendor-blob.ts';
import { startDriver } from '../../../packages/ledger/tests/cross-language/driver.ts';
import { withConn } from '../../../packages/ledger/tests/lib/ledger-db.ts';
import { bothVerifiersPass, ownerConnection, runDrill } from './lib/drill.ts';

const READERS = ['validator', 'executor'] as const;

await runDrill('blobs-absent', 'Both verifiers pass; a blob read returns BLOB_ABSENT', async (ctx) => {
  const db = testDatabase('paper');
  const executor = dbClientAs('executor', 'paper', db, { poolSize: 1 });
  const referenced: string[] = [];
  let unreferenced: string;
  try {
    const store = createVendorBlobStore(executor);
    for (let i = 0; i < 6; i++) referenced.push(await store.put('IBKR', new Uint8Array(randomBytes(64 + ctx.rng.int(0, 4096)))));
    unreferenced = await store.put('IBKR', new Uint8Array(randomBytes(128)));
    // Records with one and with two refs each.
    for (let i = 0; i < referenced.length; i += 2) {
      const refs = [referenced[i], referenced[i + 1]].filter((h): h is string => h !== undefined).map((sha256) => ({ licence: 'IBKR' as const, sha256 }));
      for (const r of [refs, refs.slice(0, 1)]) {
        await executor.transaction((tx) =>
          sealInTransaction(
            tx,
            { chainId: systemChain, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: 'drill blobs-absent', n: i }, payloadRefs: r },
            LEDGER_RECORD_TYPES,
            { lockTimeoutMs: 2000 },
          ),
        );
      }
    }
    for (const h of referenced) ctx.check(`blob ${h.slice(0, 12)} reads PRESENT before the purge`, (await store.get('IBKR', h)).status === 'PRESENT');
  } finally {
    await executor.close();
  }

  // Every (licence, sha256) any payload_refs names, read as worker (who reads the ledger, not the blobs).
  const refs = await withConn('worker', 'paper', async (c) => {
    const rows = await c.query<{ payload_refs: string }>("SELECT r.payload_refs FROM public.ledger_record r WHERE r.payload_refs <> '[]'");
    return rows.flatMap((r) => JSON.parse(r.payload_refs) as { licence: string; sha256: string }[]);
  }, db);
  const keys = [...new Set(refs.map((r) => `${r.licence}:${r.sha256}`))];
  ctx.data['referencedPairs'] = keys.length;
  ctx.check('every blob the drill stored is referenced by a payload_refs', referenced.every((h) => keys.includes(`IBKR:${h}`)));

  const owner = await ownerConnection('paper', db.name);
  let deleted = 0;
  try {
    for (const table of ['public.vendor_blob', 'public.vendor_blob_ibkr']) {
      // The pairs were read from payload_refs above; this statement names only the blob table.
      const r = await owner.query(`DELETE FROM ${table} b WHERE (b.licence || ':' || b.sha256) = ANY($1)`, [keys]);
      deleted += r.rowCount ?? 0;
    }
    const left = await owner.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM (SELECT licence, sha256 FROM public.vendor_blob UNION ALL SELECT licence, sha256 FROM public.vendor_blob_ibkr) b
        WHERE (b.licence || ':' || b.sha256) = ANY($1)`,
      [keys],
    );
    ctx.data['rowsDeleted'] = deleted;
    ctx.check('no referenced vendor_blob row is left', left.rows[0]?.n === '0' && deleted >= referenced.length, { deleted, left: left.rows[0]?.n });
  } finally {
    await owner.end();
  }

  await bothVerifiersPass(ctx, db.name, 'system');

  for (const role of READERS) {
    const client = dbClientAs(role, 'paper', db, { poolSize: 1 });
    try {
      const store = createVendorBlobStore(client);
      const reads = await Promise.all(referenced.map((h) => store.get('IBKR', h)));
      ctx.check(`TypeScript get as ${role}: every referenced blob reads BLOB_ABSENT`, reads.every((r) => r.status === BLOB_ABSENT && !('bytes' in r)), reads);
      ctx.check(`TypeScript has as ${role}: false for every referenced blob`, (await Promise.all(referenced.map((h) => store.has('IBKR', h)))).every((x) => !x));
      const kept = await store.get('IBKR', unreferenced);
      ctx.check(`TypeScript get as ${role}: the unreferenced blob still reads PRESENT (the read path works)`, kept.status === 'PRESENT' && kept.bytes.length === 128);
    } finally {
      await client.close();
    }
    const driver = startDriver();
    try {
      const run = runRecord();
      const conn = await driver.send({ cmd: 'connect', host: run.host, port: run.port, database: db.name, role_base: role, binding: 'paper', password_file: rolePasswordFile(role, 'paper') });
      ctx.check(`Python connects as ${role}`, conn['ok'] === true, conn);
      const replies = [];
      for (const h of referenced) replies.push(await driver.send({ cmd: 'blob_get', licence: 'IBKR', sha256: h }));
      ctx.check(`Python get as ${role}: every referenced blob reads BLOB_ABSENT`, replies.every((r) => r['ok'] === true && r['status'] === BLOB_ABSENT && !('hex' in r)), replies);
    } finally {
      await driver.close();
    }
  }
});
