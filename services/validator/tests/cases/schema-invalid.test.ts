// SCHEMA_INVALID (§6.3.1, G13): a Proposal, snapshot or candidate set that fails its schema,
// does not hash to the id the Proposal names, or could not be loaded refuses, and every check
// that needs it is UNTESTABLE blocked by SCHEMA_INVALID, never a pass.
import { baseline, expectRefused, expectSigned, outcomes, reseal, run } from '../scenario.ts';

test('the baseline passes SCHEMA_INVALID and signs', () => {
  expectSigned(run(baseline()));
});

test('a Proposal without its quantity key refuses, and the checks that need it are untestable', () => {
  const s = baseline();
  delete s.proposal['quantity'];
  const e = run(s);
  expectRefused(e, 'SCHEMA_INVALID');
  const o = outcomes(e);
  for (const c of ['LICENCE_NOT_CLEARED', 'ARITHMETIC_MISMATCH', 'NOT_DEFINED_RISK', 'ENVELOPE_PER_TRADE', 'LIMIT_OUTSIDE_BAND', 'OUTSIDE_WINDOW']) expect(o[c]).toBe('UNTESTABLE');
  expect(e.verdict.checks.find((c) => c.code === 'ENVELOPE_PER_TRADE')?.blocked_by).toBe('SCHEMA_INVALID');
});

test('a snapshot edited after the Proposal named it refuses (its id no longer matches)', () => {
  const s = baseline();
  s.snapshot['as_of'] = '2026-12-14T15:00:01.000000Z';
  expectRefused(run(s), 'SCHEMA_INVALID');
});

test('a blob that could not be loaded refuses with the load problem as a figure', () => {
  const s = baseline();
  s.loadProblem = 'the snapshot the Proposal names is not among its stored blobs';
  const e = run(s);
  expectRefused(e, 'SCHEMA_INVALID');
  expect(e.verdict.checks[0]?.figures.map((f) => f.value)).toContain('the snapshot the Proposal names is not among its stored blobs');
});

test('a Proposal of the other binding or another account refuses', () => {
  const a = baseline();
  a.proposal['binding'] = 'live';
  expectRefused(run(reseal(a)), 'SCHEMA_INVALID');
  const b = baseline();
  b.proposal['account_alias'] = 'paper-other';
  expectRefused(run(reseal(b)), 'SCHEMA_INVALID');
});
