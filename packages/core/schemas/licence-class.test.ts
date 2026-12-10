// §16: the licence classes are exactly these six, in this order.
import { LICENCE_CLASSES, LicenceClass } from './licence-class.ts';
import { SCHEMAS } from './index.ts';

test('the enum holds exactly the six licence classes of §16, and the pipeline emits it', () => {
  expect(LicenceClass.options).toEqual(['OWN', 'IBKR', 'ALPACA_BROKERAGE', 'ALPACA_MSA', 'THETADATA', 'PUBLIC']);
  expect(LICENCE_CLASSES).toEqual(LicenceClass.options);
  expect(SCHEMAS['licence-class']).toBe(LicenceClass);
  expect(LicenceClass.safeParse('ibkr').success).toBe(false);
});
