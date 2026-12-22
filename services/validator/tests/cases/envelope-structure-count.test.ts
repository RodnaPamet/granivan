// ENVELOPE_STRUCTURE_COUNT (§6.3.1, D34): open structures + working opening orders +
// in-flight tickets + this one, at most 4.
import { Money } from '@granivan/core';
import { baseline, expectRefused, outcomes, run } from '../scenario.ts';

const tickets = (n: number) => Array.from({ length: n }, () => Money.parseAmount('USD', '1.00'));

test('three in flight and this one make 4 and pass; four in flight refuse', () => {
  const at = baseline();
  at.ctx = { ...at.ctx, inFlight: tickets(3) };
  expect(outcomes(run(at))['ENVELOPE_STRUCTURE_COUNT']).toBe('PASS');
  const over = baseline();
  over.ctx = { ...over.ctx, inFlight: tickets(4) };
  expectRefused(run(over), 'ENVELOPE_STRUCTURE_COUNT');
});
