import { PACKAGE_NAME } from './index.ts';

test('the placeholder module loads under its package name', () => {
  expect(PACKAGE_NAME).toBe('@granivan/validator-review');
});
