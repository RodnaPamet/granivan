// Run only by tests/tamper/parallel-workers.test.ts in a child Jest: two fixtures that
// each record their worker and database, then wait for the other, so they pass only
// when two workers run them at the same time.
import { arriveAndWait } from './parallel.ts';

jest.setTimeout(45_000);

test('a', () => arriveAndWait('a', 'b'));
