// Run only by tests/guards/quarantine-runners.test.ts, never by the main Jest run.
test('listed in the quarantine file', () => {
  throw new Error('this test must be skipped');
});

test('not listed', () => {
  expect(1).toBe(1);
});
