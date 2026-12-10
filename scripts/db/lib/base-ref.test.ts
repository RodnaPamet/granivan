// The base of a migration-safety run is main before this change, for each event, and a
// missing base is refused rather than passed.
import { resolveBase } from './base-ref.ts';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

test('pull_request: the merge commit\'s first parent', () => {
  expect(resolveBase({ event: 'pull_request', ref: 'refs/pull/18/merge', headParents: [A, B], before: '' })).toBe(A);
});

test('push to main: the tip before the push; dispatch on main: the parent', () => {
  expect(resolveBase({ event: 'push', ref: 'refs/heads/main', headParents: [A], before: B })).toBe(B);
  expect(resolveBase({ event: 'workflow_dispatch', ref: 'refs/heads/main', headParents: [A], before: '' })).toBe(A);
});

test.each([
  [{ event: 'pull_request', ref: 'x', headParents: [A], before: '' }, /MIGRATION_BASE_MISSING: a pull_request head with 1 parents/],
  [{ event: 'push', ref: 'refs/heads/main', headParents: [A], before: '0'.repeat(40) }, /MIGRATION_BASE_MISSING: the push has no earlier tip/],
  [{ event: 'push', ref: 'refs/heads/main', headParents: [A], before: '' }, /MIGRATION_BASE_MISSING/],
  [{ event: 'push', ref: 'refs/heads/main', headParents: [A], before: 'abc' }, /MIGRATION_BASE_MISSING/],
  [{ event: 'push', ref: 'refs/heads/feature', headParents: [A], before: B }, /MIGRATION_BASE_MISSING/],
  [{ event: 'workflow_dispatch', ref: 'refs/heads/feature', headParents: [A], before: '' }, /MIGRATION_DISPATCH_NOT_MAIN/],
  [{ event: 'workflow_dispatch', ref: 'refs/heads/main', headParents: [], before: '' }, /MIGRATION_BASE_MISSING/],
  [{ event: 'schedule', ref: 'refs/heads/main', headParents: [A], before: '' }, /MIGRATION_BASE_MISSING/],
])('%j is refused', (input, message) => {
  expect(() => resolveBase(input)).toThrow(message);
});
