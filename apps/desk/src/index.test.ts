import { PACKAGE_NAME } from './index.ts';

test('the package loads under its name', () => {
  expect(PACKAGE_NAME).toBe('@granivan/desk');
});
