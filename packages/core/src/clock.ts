/**
 * The injected clock (Step 0b2, G3). No module outside this file reads the wall clock:
 * local/no-wall-clock refuses Date.now, new Date(), performance.now, process.hrtime and
 * Temporal.Now everywhere else, and ruff's TID251 bans the Python equivalents outside
 * granivan_core/clock.py.
 *
 * This file imports only ./instant.ts and no npm package: scripts/ci/ci-wall-time.ts runs
 * it under plain node with no node_modules (ci-wall-time.yml), and
 * clock-runs-without-node-modules.test.ts runs that import graph in a directory with
 * none. Ticket and lease times read the database clock in later steps; this is only the
 * type and the process clock.
 */
import { Instant } from './instant.ts';

export interface Clock {
  /** A UTC instant. */
  now(): Instant;
  /** For durations and budgets only; never stored and never compared across processes. */
  monotonicNs(): bigint;
}

/** The process clock: Date.now() (millisecond resolution) and performance.now() as integer nanoseconds. */
export const systemClock: Clock = {
  now: () => Instant.fromEpochMillis(Date.now()),
  monotonicNs: () => BigInt(Math.round(performance.now() * 1_000_000)),
};

/** A clock that always reads `at`, for tests and for an age measured against a fixed `now`. */
export class FixedClock implements Clock {
  readonly #at: Instant;
  readonly #monotonicNs: bigint;

  constructor(at: Instant, monotonicNs = 0n) {
    this.#at = at;
    this.#monotonicNs = monotonicNs;
  }

  now(): Instant {
    return this.#at;
  }

  monotonicNs(): bigint {
    return this.#monotonicNs;
  }
}

/**
 * A clock that advances by `stepMicros` after every read. One counter t (µs): now() is
 * start + t, monotonicNs() is t × 1000; each read returns the current value, then adds
 * the step. advance(d) adds d without a read.
 */
export class SteppingClock implements Clock {
  readonly #start: Instant;
  readonly #step: bigint;
  #t = 0n;

  constructor(start: Instant, stepMicros: bigint) {
    if (stepMicros < 0n) throw new RangeError('a SteppingClock never steps backwards');
    this.#start = start;
    this.#step = stepMicros;
  }

  now(): Instant {
    const at = this.#start.plusMicros(this.#t);
    this.#t += this.#step;
    return at;
  }

  monotonicNs(): bigint {
    const ns = this.#t * 1000n;
    this.#t += this.#step;
    return ns;
  }

  advance(us: bigint): void {
    if (us < 0n) throw new RangeError('a SteppingClock never steps backwards');
    this.#t += us;
  }
}

/**
 * The dev stack's replayed day (Step 1a2); twin of ReplayClock in granivan_core/clock.py.
 * now() is the replay instant of the last reading plus the monotonic time since that reading,
 * times the rate, and never steps backwards. monotonicNs() is the process's own: a duration
 * or a budget is real time at every rate. A reading comes from the replay clock service
 * through packages/runtime/src/replay-clock-source.ts; a jump of the replayed day arrives
 * with the next reading.
 */
export class ReplayClock implements Clock {
  readonly #monotonic: Clock;
  #at: Instant;
  #rate: bigint;
  #readNs: bigint;
  #last: Instant;

  constructor(at: Instant, rate: number, monotonic: Clock = systemClock) {
    ReplayClock.#checkRate(rate);
    this.#monotonic = monotonic;
    this.#at = at;
    this.#rate = BigInt(rate);
    this.#readNs = monotonic.monotonicNs();
    this.#last = at;
  }

  static #checkRate(rate: number): void {
    if (!Number.isSafeInteger(rate) || rate < 1) throw new RangeError('a replay rate is a whole number of at least 1');
  }

  setReading(at: Instant, rate: number): void {
    ReplayClock.#checkRate(rate);
    this.#at = at;
    this.#rate = BigInt(rate);
    this.#readNs = this.#monotonic.monotonicNs();
  }

  now(): Instant {
    const elapsedNs = this.#monotonic.monotonicNs() - this.#readNs;
    let at = this.#at.plusMicros((elapsedNs * this.#rate) / 1000n);
    if (at.epochMicros < this.#last.epochMicros) at = this.#last;
    this.#last = at;
    return at;
  }

  monotonicNs(): bigint {
    return this.#monotonic.monotonicNs();
  }
}
