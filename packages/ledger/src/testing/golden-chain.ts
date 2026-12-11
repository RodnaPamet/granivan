// The golden chain of Step 0d2 (evals/ledger/chain-v1.jsonl), read for the tests that check it
// in TypeScript, in SQL and against both verifiers. Lines split on \n only: a payload may hold
// U+2028, which is not a line end here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Instant } from '@granivan/core';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import type { StoredRecordRow } from '../verify/verify.ts';

export interface GoldenRow {
  readonly chain_id: string;
  readonly seq: string;
  readonly prev_hash: string;
  readonly type: string;
  readonly schema_version: string;
  readonly payload: string;
  readonly payload_refs: string;
  readonly written_at: string;
  readonly spool_id: string;
  readonly record_hash: string;
}

export const GOLDEN: readonly GoldenRow[] = readFileSync(path.join(REPO_ROOT, 'evals/ledger/chain-v1.jsonl'), 'utf8')
  .split('\n')
  .filter((l) => l !== '')
  .map((l) => JSON.parse(l) as GoldenRow);

export function goldenStoredRows(): StoredRecordRow[] {
  return GOLDEN.map((r) => ({
    seq: r.seq,
    prevHash: r.prev_hash,
    recordHash: r.record_hash,
    type: r.type,
    schemaVersion: Number(r.schema_version),
    payload: r.payload,
    payloadRefs: r.payload_refs,
    writtenAtMicros: Instant.parse(r.written_at).epochMicros.toString(),
    spoolId: r.spool_id,
  }));
}
