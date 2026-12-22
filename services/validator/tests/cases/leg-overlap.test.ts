// LEG_OVERLAP (§6.3.1): a leg already held, or in a working order, refuses.
import { baseline, expectRefused, hold, legsOf, run } from '../scenario.ts';

test('a held long 575 put (the candidate short leg) refuses', () => {
  const s = baseline();
  const contract = legsOf(s)[0]?.['contract'];
  const e = run(hold(s, [{ contract, quantity: '1', average_price: { currency: 'USD', price: '0.70' }, licence: 'OWN' }]));
  expectRefused(e, 'LEG_OVERLAP');
});
