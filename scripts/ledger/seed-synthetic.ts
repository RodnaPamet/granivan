// Step 0H-evidence: seals synthetic records into one chain of a scratch database, shaped like
// real records so that a verifier timing taken on them holds on real ones:
// - payload sizes: 99% between 1 KB and 3 KB of canonical text (median 2 KB), 1% at 32 KB
//   (a note near ledger-synthetic's 32,768-character limit);
// - payload_refs on 10% of records, one to three {licence, sha256} each, and no referenced
//   blob is ever stored (G43: the verifier never reads vendor_blob, so absence costs nothing);
// - every record goes through prepareRecord (canonical form, schema, egress scan, size) and
//   public.ledger_append, as a real seal does; records are batched in transactions of `batch`.
// Deterministic for a seed: the same seed gives the same payloads and refs (the spool ids
// and written_at differ). The verifier timing workflow is scripts/ledger/measure-verify.ts.
import type { DbClient } from '@granivan/db';
import { systemClock } from '../../packages/core/src/clock.ts';
import { sealInTransaction } from '../../packages/ledger/src/append.ts';
import { systemChain, type ChainId } from '../../packages/ledger/src/chain-id.ts';
import type { LedgerRecordInput, PayloadRef } from '../../packages/ledger/src/record.ts';
import { LEDGER_RECORD_TYPES } from '../../packages/ledger/src/record-types.ts';
import { rng, type Rng } from '../drills/phase-0/lib/drill-rng.ts';

/** The 1% tail: a note of this many characters makes a payload of about 32 KB. */
export const TAIL_NOTE_CHARS = 32_700;
export const TAIL_SHARE = 0.01;
export const REFS_SHARE = 0.1;
const REF_LICENCES = ['OWN', 'IBKR', 'THETADATA', 'ALPACA_MSA'] as const;
/** Plain words, so the egress scanner reads the notes as the prose they stand for. */
const WORDS = 'order fill quote leg spread delta gamma vega theta strike expiry limit cancel replace exit entry mandate ticket review signal observer analyzer validator executor reconcile session ladder budget premium width wing condor vertical calendar roll hedge close open working filled partial rejected refused expired'.split(' ');

export interface SeedOptions {
  readonly count: number;
  readonly seed: number;
  readonly chainId?: ChainId;
  /** Records per transaction (each transaction holds the chain lock for its length). */
  readonly batch?: number;
}

export interface SeedReport {
  readonly records: number;
  readonly chainId: string;
  readonly seed: number;
  readonly withRefs: number;
  readonly refs: number;
  /** UTF-8 bytes of each payload as JSON text (the canonical text differs only in key order). */
  readonly payloadBytes: { readonly median: number; readonly p99: number; readonly max: number; readonly total: number };
  readonly ms: number;
}

function note(r: Rng, chars: number): string {
  const parts: string[] = [];
  let length = 0;
  while (length < chars) {
    const w = r.pick(WORDS);
    parts.push(w);
    length += w.length + 1;
  }
  return parts.join(' ').slice(0, chars);
}

function hex64(r: Rng): string {
  let out = '';
  while (out.length < 64) out += r.int(0, 0xffff).toString(16).padStart(4, '0');
  return out;
}

/** The `i`-th synthetic record of a seeded sequence; `r` is advanced. */
export function syntheticRecord(r: Rng, i: number, chainId: ChainId = systemChain): LedgerRecordInput {
  // The canonical payload adds about 45 bytes around the note.
  const chars = r.next() < TAIL_SHARE ? TAIL_NOTE_CHARS : r.int(980, 3030);
  const refs: PayloadRef[] = [];
  if (r.next() < REFS_SHARE) {
    const n = r.int(1, 3);
    for (let k = 0; k < n; k++) refs.push({ licence: r.pick(REF_LICENCES), sha256: hex64(r) });
  }
  return {
    chainId,
    type: 'ledger-synthetic',
    schemaVersion: 1,
    payload: { kind: 'SYNTHETIC', note: note(r, chars), n: i % 7 === 0 ? null : i },
    payloadRefs: refs,
  };
}

const quantile = (sorted: readonly number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

/** Seals `count` synthetic records as the role behind `db`, in transactions of `batch`. */
export async function seedSynthetic(db: DbClient, o: SeedOptions): Promise<SeedReport> {
  const started = systemClock.monotonicNs();
  const chainId = o.chainId ?? systemChain;
  const batch = o.batch ?? 250;
  const r = rng(o.seed);
  const sizes: number[] = [];
  let withRefs = 0;
  let refs = 0;
  for (let from = 0; from < o.count; from += batch) {
    const records: LedgerRecordInput[] = [];
    for (let i = from; i < Math.min(o.count, from + batch); i++) records.push(syntheticRecord(r, i, chainId));
    await db.transaction(async (tx) => {
      for (const rec of records) await sealInTransaction(tx, rec, LEDGER_RECORD_TYPES, { lockTimeoutMs: 10_000 });
    });
    for (const rec of records) {
      sizes.push(Buffer.byteLength(JSON.stringify(rec.payload), 'utf8'));
      if (rec.payloadRefs.length > 0) {
        withRefs += 1;
        refs += rec.payloadRefs.length;
      }
    }
  }
  const sorted = [...sizes].sort((a, b) => a - b);
  return {
    records: o.count,
    chainId,
    seed: o.seed,
    withRefs,
    refs,
    payloadBytes: { median: quantile(sorted, 0.5), p99: quantile(sorted, 0.99), max: sorted.at(-1) ?? 0, total: sizes.reduce((a, b) => a + b, 0) },
    ms: Number((systemClock.monotonicNs() - started) / 1_000_000n),
  };
}
