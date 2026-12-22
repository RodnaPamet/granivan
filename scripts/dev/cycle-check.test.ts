// Step 1d: the dev stack's cycle check reads validator-paper's Verdict on the Proposal and
// fails one that names no reason, lists fewer codes than failed checks, answers another
// Proposal, or signs without a ticket.
import { baseline, RECORD_HASH, run, setNlv } from '../../services/validator/tests/scenario.ts';
import { checkCycleRecord, checkVerdictRecord, CycleCheckFailed } from './cycle-check.ts';

const refused = () => {
  const e = run(setNlv(baseline(), '1000.00'));
  expect(e.verdict.decision).toBe('REFUSE');
  return e.verdict;
};

test('a REFUSE that lists every failed check passes, with its codes', () => {
  const v = refused();
  expect(checkVerdictRecord(JSON.stringify(v), RECORD_HASH, null)).toEqual({ decision: 'REFUSE', refusalCodes: v.refusal_codes });
});

test('a REFUSE whose codes miss a failed check fails (G13)', () => {
  const v = refused();
  expect(() => checkVerdictRecord(JSON.stringify({ ...v, refusal_codes: v.refusal_codes.slice(1) }), RECORD_HASH, null)).toThrow(CycleCheckFailed);
});

test('a verdict on another proposal fails', () => {
  expect(() => checkVerdictRecord(JSON.stringify(refused()), 'c'.repeat(64), null)).toThrow(/another proposal/);
});

test('a SIGN without its ticket record fails', () => {
  const v = run(baseline()).verdict;
  expect(v.decision).toBe('SIGN');
  expect(() => checkVerdictRecord(JSON.stringify(v), RECORD_HASH, null)).toThrow(/no ticket record/);
});

// Step 1f: the cycle record that follows the Proposal.
const JOB = '0f1e2d3c-4b5a-4968-8776-655443322110';
const cycleRecord = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    schema_version: 1,
    binding: 'paper',
    account_alias: 'paper-main',
    cycle_id: JOB,
    admitted_at: '2026-12-14T15:00:00.000000Z',
    outcome: 'PROPOSED',
    refusal: { status: 'ABSENT' },
    origin: 'rules',
    strategy: { status: 'PRESENT', pin: { name: 'spy-skeleton', version: 'a'.repeat(64), parameters_hash: 'b'.repeat(64) } },
    entry_window: { status: 'PRESENT', days_to_expiry_min: 1, days_to_expiry_max: 7 },
    fee_row: { venue: 'ibkr', source: 'IB-36', per_contract: { amount: '0.65', currency: 'USD' }, per_order_minimum: { amount: '1.00', currency: 'USD' } },
    session_table: { status: 'PRESENT', table_hash: 'c'.repeat(64), sha256: 'd'.repeat(64) },
    reconciled: { status: 'ABSENT' },
    market_reads: [],
    snapshot_id: null,
    snapshot_sha256: null,
    quant_answer: { status: 'ABSENT' },
    candidate_set_id: null,
    proposal: { status: 'PRESENT', seq: '7', record_hash: RECORD_HASH },
    plumbing_only: true,
    ...over,
  });

test('the cycle check fails a record after the proposal that is not its PROPOSED cycle record', () => {
  const p = { seq: '7', recordHash: RECORD_HASH };
  expect(() => checkCycleRecord('validator.verdict', cycleRecord(), JOB, p)).toThrow(/not recorder.cycle/);
  expect(() => checkCycleRecord('recorder.cycle', cycleRecord({ outcome: 'NO_TRADE' }), JOB, p)).toThrow(/not PROPOSED/);
  expect(() => checkCycleRecord('recorder.cycle', cycleRecord({ proposal: { status: 'PRESENT', seq: '8', record_hash: RECORD_HASH } }), JOB, p)).toThrow(/another proposal/);
  // A record that parses but misses what a replay needs (no reconciled records, no reads).
  expect(() => checkCycleRecord('recorder.cycle', cycleRecord(), JOB, p)).toThrow(/misses an input/);
});
