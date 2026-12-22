// What the signer reads before it checks a Proposal (Step 1d item 9; G48): the sealed
// `analyzer.proposal` record, verified against its own record hash, and the snapshot and
// candidate set it names, found among its payload_refs in vendor_blob and verified by their
// content ids. Nothing here trusts the worker: a record whose hash does not recompute, a
// payload that is not canonical JSON, or a blob that is absent or does not hash to the id
// the Proposal names, is a load problem, and the evaluator refuses SCHEMA_INVALID with it.
//
// The snapshot and the candidate set are ALPACA_MSA bytes (the Alpaca free plan, Step 1c):
// the signer reads them under the PAPER exception of G16 and LICENCE_NOT_CLEARED refuses
// them at LIVE.
import { parseJson, snapshotId, candidateSetId } from '@granivan/core';
import type { PendingProposal } from '@granivan/db';
import { BLOB_ABSENT, recordHash, type VendorBlobStore } from '@granivan/ledger';
import type { ProposalInput } from './evaluate.ts';

const utf8 = new TextDecoder('utf-8', { fatal: true });

function refsOf(text: string): { licence: string; sha256: string }[] {
  const v = parseJson(text);
  if (!Array.isArray(v)) return [];
  return v.filter((r): r is { licence: string; sha256: string } => typeof r === 'object' && r !== null && typeof (r as Record<string, unknown>)['sha256'] === 'string' && typeof (r as Record<string, unknown>)['licence'] === 'string');
}

/** Loads one pending Proposal. Never throws for a bad input: it returns the problem instead. */
export async function loadProposal(row: PendingProposal, blobs: VendorBlobStore): Promise<ProposalInput> {
  const base = { chainId: row.chainId, seq: row.seq, recordHash: row.recordHash };
  const problem = (why: string, proposal: unknown = null): ProposalInput => ({ ...base, proposal, snapshot: null, candidateSet: null, loadProblem: why });
  let computed: string;
  try {
    computed = recordHash(row);
  } catch {
    return problem('the Proposal record does not hash');
  }
  if (computed !== row.recordHash) return problem('the Proposal record does not match its record hash');
  if (row.schemaVersion !== 1) return problem('the Proposal record is of another schema version');
  let proposal: unknown;
  try {
    proposal = parseJson(row.payload);
  } catch {
    return problem('the Proposal payload is not canonical JSON');
  }
  const refs = (() => {
    try {
      return refsOf(row.payloadRefs);
    } catch {
      return null;
    }
  })();
  if (refs === null) return problem('the Proposal payload refs are not JSON', proposal);
  const references = (proposal as { references?: { snapshot_id?: unknown; candidate_set_id?: unknown } }).references;
  const wantSnapshot = references?.snapshot_id;
  const wantSet = references?.candidate_set_id;
  let snapshot: unknown = null;
  let candidateSet: unknown = null;
  for (const r of refs) {
    if (r.licence !== 'ALPACA_MSA') continue;
    const read = await blobs.get('ALPACA_MSA', r.sha256);
    if (read.status === BLOB_ABSENT) continue;
    let json: unknown;
    try {
      json = parseJson(utf8.decode(read.bytes));
    } catch {
      continue;
    }
    if (typeof json !== 'object' || json === null || Array.isArray(json)) continue;
    try {
      if (snapshot === null && snapshotId(json) === wantSnapshot) snapshot = json;
      else if (candidateSet === null && candidateSetId(json) === wantSet) candidateSet = json;
    } catch {
      continue;
    }
  }
  if (snapshot === null) return { ...base, proposal, snapshot: null, candidateSet, loadProblem: 'the snapshot the Proposal names is not among its stored blobs' };
  if (candidateSet === null) return { ...base, proposal, snapshot, candidateSet: null, loadProblem: 'the candidate set the Proposal names is not among its stored blobs' };
  return { ...base, proposal, snapshot, candidateSet, loadProblem: null };
}
