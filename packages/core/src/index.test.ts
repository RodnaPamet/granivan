import * as core from './index.ts';

test('the package exports the Step 0b surface under its name', () => {
  expect(core.PACKAGE_NAME).toBe('@granivan/core');
  expect(typeof core.canonicalJson).toBe('function');
  expect(typeof core.parseJson).toBe('function');
  expect(typeof core.contentId).toBe('function');
  expect(typeof core.isDecimalString).toBe('function');
  expect(typeof core.ed25519.verify).toBe('function');
});
