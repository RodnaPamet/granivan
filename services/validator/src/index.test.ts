import * as validator from './index.ts';

test('the package loads under its name and exports its pure evaluator and arithmetic', () => {
  expect(validator.PACKAGE_NAME).toBe('@granivan/validator');
  expect(typeof validator.evaluate).toBe('function');
  expect(typeof validator.combinationMaxLoss).toBe('function');
  expect(typeof validator.buildVenueQuote).toBe('function');
});
