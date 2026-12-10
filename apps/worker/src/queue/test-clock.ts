// Tests only (Step 0f, spec 2.1.5): drives pg-boss's TestClock from 0b2's SteppingClock, so a
// schedule test moves granivan's clock and pg-boss's clock (and pgboss.job_now()) together.
// pg-boss documents its clock option as test-only; production leaves it unset. No non-test
// file imports this module (apps/worker/src/queue/test-clock.test.ts holds that).
import type { SteppingClock } from '@granivan/core';
import { TestClock } from 'pg-boss';

export interface LinkedClocks {
  readonly pgboss: TestClock;
  /** Moves both clocks to the SteppingClock's next instant. */
  step(): Promise<void>;
}

export function linkClocks(clock: SteppingClock): LinkedClocks {
  const ms = () => Number(clock.now().epochMicros / 1000n);
  const pgboss = new TestClock(ms());
  return {
    pgboss,
    step: async () => {
      await pgboss.setTime(ms());
    },
  };
}
