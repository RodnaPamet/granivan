// Spec 3.3 (G43): a chain whose payload_refs point at IBKR blobs still verifies after every
// vendor_blob row is purged (the verifier never reads vendor_blob), and get() then reads
// BLOB_ABSENT.
import { randomBytes } from 'node:crypto';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { sealInTransaction } from '../../src/append.ts';
import { systemChain } from '../../src/chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { BLOB_ABSENT, createVendorBlobStore } from '../../src/vendor-blob.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';

jest.setTimeout(60_000);

test('the chain verifies with every vendor_blob row absent', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const client = dbClientAs('executor', 'paper', db);
      try {
        const store = createVendorBlobStore(client);
        const hashes: string[] = [];
        for (let i = 0; i < 3; i++) hashes.push(await store.put('IBKR', new Uint8Array(randomBytes(64))));
        for (const h of hashes) {
          await client.transaction((tx) =>
            sealInTransaction(
              tx,
              { chainId: systemChain, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: 'priced at IBKR', n: null }, payloadRefs: [{ licence: 'IBKR', sha256: h }] },
              LEDGER_RECORD_TYPES,
              { lockTimeoutMs: 2000 },
            ),
          );
        }
        const m = await t.migrator('paper', db);
        await m.query('DELETE FROM public.vendor_blob_ibkr');
        await m.query('DELETE FROM public.vendor_blob');
        expect(await verifyChain(postgresChainSource(client), systemChain)).toMatchObject({ ok: true, records: 3n });
        expect(await store.get('IBKR', hashes[0] as string)).toEqual({ status: BLOB_ABSENT });
      } finally {
        await client.close();
      }
    }),
  );
});
