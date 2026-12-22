// Step 1d: the dev stack's cycle check reads validator-paper's Verdict on the Proposal and
// fails one that names no reason, lists fewer codes than failed checks, answers another
// Proposal, or signs without a ticket.
import { baseline, RECORD_HASH, run, setNlv } from '../../services/validator/tests/scenario.ts';
import { checkVerdictRecord, CycleCheckFailed } from './cycle-check.ts';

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
