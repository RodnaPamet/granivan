// See a.fixture.ts.
import { arriveAndWait } from './parallel.ts';

jest.setTimeout(45_000);

test('b', () => arriveAndWait('b', 'a'));
