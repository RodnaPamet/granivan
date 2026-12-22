// The Proposal (Step 1c item 8; §4.5, G45, G22): who selected what, sealed as the ledger
// record `analyzer.proposal` v1 on the account's chain. In this step the rules twin's choice
// is the selection and the origin is `rules`; the `model` and `owner` origins have their
// schema and nothing produces them yet (Steps 10c and 8f2).
//
// decide(): ABSENT never blocks the rules path and is never read as a "yes" (item 9). A slot
// answer is recorded as it is; only an answer that is present, from a slot at VETO or SELECT,
// could ever change the selection, and Phase 1 has neither (G46), so the selection is the
// rules choice whatever the slots answer.
import type { SlotAnswer } from '@granivan/core';
import { Proposal, type QuantSkeletonResponse, type Proposal as ProposalType } from '@granivan/core/schemas/analyzer.ts';
import type { Snapshot } from '@granivan/core/schemas/snapshot.ts';
import { GranivanError, ContractId } from '@granivan/core';

export interface Selection {
  readonly origin: 'rules';
  readonly candidateId: string | null;
  readonly noTradeReason: 'NO_CANDIDATE' | null;
}

export function decide(response: QuantSkeletonResponse, answers: readonly SlotAnswer[]): Selection {
  // Every answer is ABSENT in this phase (the type has no other); none is consulted.
  void answers;
  const r = response.rules_choice;
  return { origin: 'rules', candidateId: r.candidate_id, noTradeReason: r.outcome === 'NO_TRADE' ? 'NO_CANDIDATE' : null };
}

export interface ProposalInputs {
  readonly snapshot: Snapshot;
  readonly snapshotId: string;
  readonly response: QuantSkeletonResponse;
  readonly answers: readonly SlotAnswer[];
  readonly selection: Selection;
  readonly jobId: string;
  readonly admittedAt: string;
}

export function buildProposal(i: ProposalInputs): ProposalType {
  const r = i.response;
  const chosen = i.selection.candidateId === null ? null : (r.candidate_set.candidates.find((c) => c.candidate_id === i.selection.candidateId) ?? null);
  if (i.selection.candidateId !== null && chosen === null) throw new GranivanError('QUANT_RESPONSE_INVALID', 'the selected candidate is not in the set');
  const strike = (k: 0 | 1): string | null => {
    const leg = chosen?.legs[k];
    return leg === undefined ? null : ContractId.parse(leg.contract).strike.text();
  };
  const proposal: ProposalType = {
    schema_version: 1,
    binding: i.snapshot.binding,
    account_alias: i.snapshot.account_alias,
    origin: i.selection.origin,
    cycle: { job_id: i.jobId, admitted_at: i.admittedAt },
    rules_choice: { candidate_id: r.rules_choice.candidate_id, no_trade_reason: r.rules_choice.outcome === 'NO_TRADE' ? 'NO_CANDIDATE' : null },
    model_choices: i.answers.map((a) => ({ slot: a.slot, authority: a.authority, answer: a.answer, call_record_hashes: [...a.callRecordHashes] })),
    selected: { candidate_id: i.selection.candidateId, no_trade_reason: i.selection.noTradeReason },
    references: { strategy: r.strategy, snapshot_id: i.snapshotId, candidate_set_id: r.candidate_set_id, library_chunks: [] },
    selected_structure: chosen === null ? null : chosen.structure,
    selected_expiry: chosen === null ? null : chosen.expiry,
    selected_short_strike: strike(0),
    selected_long_strike: strike(1),
    quantity: chosen === null ? null : chosen.quantity,
    plumbing_only: i.snapshot.plumbing_only,
    owner_command_id: null,
  };
  const parsed = Proposal.safeParse(proposal);
  if (!parsed.success) throw new GranivanError('QUANT_RESPONSE_INVALID', 'the proposal does not form a schema-valid record');
  return parsed.data;
}
