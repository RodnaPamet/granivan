// SNAPSHOT_DISAGREES_WITH_BROKER (§6.3.1, item 4): a position, an order or a leg that differs
// between the snapshot and the signer's re-read, or an NLV difference above 0.5 % of the
// broker's, refuses.
import { baseline, devPositions, expectRefused, figure, outcomes, rereadOf, run, setNlv } from '../scenario.ts';
import { evaluate } from '../../src/evaluate.ts';
import { inputOf } from '../scenario.ts';

test('a position the broker holds and the snapshot does not refuses', () => {
  const s = baseline();
  s.positions = devPositions();
  expectRefused(run(s), 'SNAPSHOT_DISAGREES_WITH_BROKER');
});

test('a working order the broker has and the snapshot does not refuses', () => {
  const s = baseline();
  const legs = devPositions().map((p, i) => ({ contract: p['contract'], side: i === 0 ? 'BUY' : 'SELL', ratio: 1, position_intent: 'CLOSE' }));
  s.openOrders = [
    {
      client_order_id: 'gv-exit-1',
      broker_order_id: '9001',
      status: 'ACCEPTED',
      legs,
      quantity: '1',
      filled_quantity: '0',
      net_limit: { currency: 'USD', price: '0.30' },
      price_effect: 'DEBIT',
      time_in_force: 'GTC',
      source: 'CLIENT',
      source_raw: null,
      submitted_at: '2026-12-14T14:30:00.000000Z',
      updated_at: '2026-12-14T14:30:00.000000Z',
      licence: 'OWN',
    },
  ];
  expectRefused(run(s), 'SNAPSHOT_DISAGREES_WITH_BROKER');
});

test('a venue quote whose legs differ from the candidate refuses', () => {
  const s = baseline();
  const r = rereadOf(s);
  if (!r.venueQuote.ok) throw new Error('baseline quote');
  const swapped = { ...r, venueQuote: { ok: true as const, value: { ...r.venueQuote.value, legs: [...r.venueQuote.value.legs].reverse() } } };
  const e = evaluate(inputOf(s), swapped, s.ctx);
  expectRefused(e, 'SNAPSHOT_DISAGREES_WITH_BROKER');
  expect(figure(e, 'SNAPSHOT_DISAGREES_WITH_BROKER', 'legs')).toBe('differ');
});

test('an NLV difference of exactly 0.5 % of the broker figure passes; one cent more refuses', () => {
  // Broker 25,000.00: the tolerance is 125.00.
  expect(outcomes(run(setNlv(baseline(), '25000.00', '25125.00')))['SNAPSHOT_DISAGREES_WITH_BROKER']).toBe('PASS');
  const e = run(setNlv(baseline(), '25000.00', '25125.01'));
  expectRefused(e, 'SNAPSHOT_DISAGREES_WITH_BROKER');
  expect(figure(e, 'SNAPSHOT_DISAGREES_WITH_BROKER', 'nlv_tolerance')).toBe('125.00');
});
