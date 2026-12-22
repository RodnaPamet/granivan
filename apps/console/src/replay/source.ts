// The ledger and its blobs as the replay reads them (Step 1f item 4), through the ledger
// package's own readers: the verifier's page source for the records and the chains, the
// vendor-blob store for the bytes, the verifier for each chain. Read-only: the role the
// console connects as (validator_<binding>) holds SELECT on ledger_record, vendor_blob and
// vendor_blob_ibkr and no write on any of them.
import type { DbClient } from '@granivan/db';
import { PAGE_SIZE, createVendorBlobStore, postgresChainSource, verifyChain, type StoredRecordRow } from '@granivan/ledger';
import type { ReplaySource } from './replay.ts';

export function postgresReplaySource(db: DbClient): ReplaySource {
  const pages = postgresChainSource(db);
  const blobs = createVendorBlobStore(db);
  return {
    async chains() {
      const out: string[] = [];
      let after: string | null = null;
      for (;;) {
        const next = await pages.nextChains(after, 100);
        out.push(...next);
        const last = next.at(-1);
        if (last === undefined) return out;
        after = last;
      }
    },
    async records(chainId) {
      const out: StoredRecordRow[] = [];
      let after = 0n;
      for (;;) {
        const page = await pages.readPage(chainId, after, PAGE_SIZE);
        out.push(...page);
        const last = page.at(-1);
        if (last === undefined || page.length < PAGE_SIZE) return out;
        after = BigInt(last.seq);
      }
    },
    blob: (licence, sha256) => blobs.get(licence, sha256),
    verify: (chainId) => verifyChain(pages, chainId),
  };
}
