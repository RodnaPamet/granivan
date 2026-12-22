// The Executor's work (Step 1e item 14; §6.4.1; G7, G48). It takes no work from a queue: each
// pass polls its own tables. One pass at a time, and an exit offered between passes waits
// for the pass in flight (one lock), so the journal's own work never meets a send in flight.
//
// A pass: take or renew the sender lease on the database clock (§6.4.1); without it, send
// nothing (a second Executor reserves nothing: LEASE_NOT_HELD). Clear SEND_BLOCKED only when
// the lease write and the trading-state and journal reads all succeed (§5.5: "clears when both
// read and write"). Then the journal's work (recovery.ts), the exits held for their record,
// and the account's pending tickets, oldest first, up to the batch limit.
//
// The Reconciler (reconciler.ts, Step 1e2) runs in the pass after the journal's work, before
// the held exits and the entries, when the sender is not SEND_BLOCKED and it is due: after a
// restart (the first pass of a process), after a connect (an order-service session that opens
// after one that failed), and on the timer (RECON_INTERVAL_S since the account's latest run, on
// the database clock). A run that could not compare (a broker read failed) is tried again one
// interval later by the process clock, or at the next connect, so it pages once per interval.
//
// Step 1g2: after the held exits and before the entries, the code exits (code-exit.ts): the
// worker's live ExitIntents, each worked to its end over passes (the profit-take cancelled
// first, the ladder's reprices). A code exit that waits for a reconciliation newer than its
// structure's last exit change makes the Reconciler due on the next pass.
//
// Step 1f: at the end of a pass that held the lease, the Recorder step (recorder.ts) seals the
// account's unsealed journal events, ticket refusals and fills as new ledger records; it never
// throws into the pass, and a failure pages once (OUTCOME_RECORD_NOT_SEALED).
//
// A settle that updated zero rows (JOURNAL_STATE_CONFLICT) stops the Executor: no further
// pass runs until a restart, and it pages. A failure to read or write the journal or the
// trading state sets SEND_BLOCKED and pages; the next pass tries again.
import { GranivanError, codeOf, type Instant } from '@granivan/core';
import { ExecutorRepository, ReconcilerRepository, TradingTriggerRepository, type AccountId } from '@granivan/db';
import { accountOf, instantOf, type ExecutorDeps, type SenderState } from './deps.ts';
import { enterOne, readState, type EntryOutcome } from './entry.ts';
import { exitOne, type ExitOutcome } from './exit.ts';
import { reconcile, type ReconcileOutcome, type ReconcileReason } from './reconciler.ts';
import { recordOutcomes } from './recorder.ts';
import { recover } from './recovery.ts';
import { VENUE } from './send.ts';
import { passSession, type PassSession } from './session.ts';
import { cancelWorkingEntries, type CancelOutcome } from './cancel-entries.ts';
import { ownerControlStep, type OwnerControlOutcome } from './owner-control.ts';
import { checkClockSkew } from '@granivan/runtime';
import { codeExits, type CodeExitReport } from './code-exit.ts';

export interface PassReport {
  readonly leaseHeld: boolean;
  readonly entries: readonly EntryOutcome[];
  readonly exits: readonly ExitOutcome[];
  /** The Reconciler's run in this pass, or null when none was due. */
  readonly reconciled: ReconcileOutcome | null;
  /** Step 1f: the outcome rows the Recorder step sealed at the end of the pass (absent when it did not run). */
  readonly recorded?: number;
  /** Step 1g: the owner-control step (absent when the Executor has none, as in most tests). */
  readonly owner?: OwnerControlOutcome;
  /** Step 1g: the working entries cancelled because the account is REDUCING or HALTED. */
  readonly cancelled?: readonly CancelOutcome[];
  /** Step 1g2: what the pass did with each live ExitIntent of the worker's rules. */
  readonly codeExits?: readonly CodeExitReport[];
}

/** §5.5: the clock-skew trigger code (Step 1g). */
export const CLOCK_SKEW_TRIGGER_CODE = 'CLOCK_SKEW';

export interface Executor {
  readonly state: SenderState & { stopped: boolean };
  /** One pass; resolves with what it did. */
  pass(): Promise<PassReport>;
  /** Offers one ExitIntent now (it waits for a pass in flight). A held exit is offered again each pass. */
  exit(intent: unknown): Promise<ExitOutcome>;
  /** Lets the lease expire now (a clean stop). */
  release(): Promise<void>;
}

export function createExecutor(deps: ExecutorDeps): Executor {
  const state: SenderState & { stopped: boolean } = { epoch: null, sendBlocked: false, stopped: false };
  const held: unknown[] = [];
  let account: AccountId | null = null;
  // The Reconciler's triggers: a restart (this process's first run), a connect after a failed one.
  let restartPending = true;
  let connectPending = false;
  let lastOpenFailed = false;
  let retryAfter: Instant | null = null;
  // Step 1g2: a code exit waits for a reconciliation newer than its structure's last exit change.
  let reconcileRequested = false;
  // The Recorder step pages once when it cannot seal, and again only after it has sealed.
  let recorderPaged = false;
  // Step 1g: the clock-skew check runs at the first pass and then every interval (process clock).
  let skewDueAt: Instant | null = null;
  const onOpen = (ok: boolean) => {
    if (ok && lastOpenFailed) {
      connectPending = true;
      retryAfter = null;
    }
    lastOpenFailed = !ok;
  };
  let lock: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const run = lock.then(work, work);
    lock = run.catch(() => undefined);
    return run;
  };

  const blocked = (reason: string) => {
    state.sendBlocked = true;
    deps.log.page('executor.send_blocked', 'SEND_BLOCKED', { reason });
  };

  const stopOn = (err: unknown) => {
    if (codeOf(err) === 'JOURNAL_STATE_CONFLICT') {
      state.stopped = true;
      deps.log.page('executor.stopped', 'JOURNAL_STATE_CONFLICT', {});
    }
  };

  async function lease(): Promise<boolean> {
    try {
      state.epoch = await deps.db.transaction(async (tx) => {
        if (state.epoch !== null && (await ExecutorRepository.renewLease(tx, VENUE, deps.holder, state.epoch, deps.leaseTtlMs))) return state.epoch;
        return ExecutorRepository.takeLease(tx, VENUE, deps.holder, deps.leaseTtlMs);
      });
    } catch {
      blocked('the sender lease could not be written');
      return false;
    }
    return state.epoch !== null;
  }

  async function healthy(accountId: AccountId): Promise<boolean> {
    try {
      await deps.db.transaction(async (tx) => {
        const t = await TradingTriggerRepository.held(tx, accountId);
        if (t.truncated) throw new GranivanError('SEND_BLOCKED', 'the trigger read was cut short');
        await ExecutorRepository.journalInStates(tx, accountId, ['RESERVED']);
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Step 1g (§5.5, §17): the process clock against the NTP reference, at the first pass and
   * every interval. A skew above the limit holds CLOCK_SKEW (REDUCING) once; an unreachable
   * reference pages and holds nothing. Never throws: a hold that cannot be written is the
   * pass's SEND_BLOCKED, found by its health check.
   */
  async function clockSkew(accountId: AccountId): Promise<void> {
    const cs = deps.clockSkew;
    if (cs === null) return;
    const now = deps.clock.now();
    if (skewDueAt !== null && now.compare(skewDueAt) < 0) return;
    skewDueAt = now.plusMicros(cs.intervalMicros);
    const r = await checkClockSkew(deps.clock, cs.reference, cs.maxSkewMicros);
    if (r.kind === 'UNREACHABLE') {
      deps.log.page('executor.clock_reference_unreachable', 'CLOCK_REFERENCE_UNREACHABLE', {});
      return;
    }
    if (r.kind === 'OK') return;
    const held = await deps.db
      .transaction((tx) => TradingTriggerRepository.hold(tx, accountId, { code: CLOCK_SKEW_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: true }))
      .catch(() => false);
    if (held) deps.log.page('executor.clock_skew', 'CLOCK_SKEW', { skew_ms: (r.skewMicros / 1000n).toString() });
  }

  /** The Recorder step (recorder.ts): never throws; a failure pages once and the rows wait. */
  async function record(accountId: AccountId): Promise<number | undefined> {
    try {
      const n = await recordOutcomes(deps, accountId);
      recorderPaged = false;
      return n;
    } catch (err) {
      if (!recorderPaged) deps.log.page('executor.outcomes_not_sealed', 'OUTCOME_RECORD_NOT_SEALED', { cause: codeOf(err) ?? 'UNKNOWN' });
      recorderPaged = true;
      return undefined;
    }
  }

  /** Whether the Reconciler is due in this pass: a restart or a connect not yet reconciled, or the timer. */
  async function reconcileDue(accountId: AccountId): Promise<boolean> {
    if (!deps.reconciler.runs) return false;
    if (connectPending) return true;
    if (reconcileRequested) return true;
    if (retryAfter !== null && deps.clock.now().microsSince(retryAfter) < 0n) return false;
    if (restartPending) return true;
    return deps.db.transaction(async (tx) => {
      const latest = await ReconcilerRepository.latestReconciliation(tx, accountId);
      if (latest === null) return true;
      const now = await deps.dbNow(tx);
      return now.microsSince(instantOf(latest.reconciledAt)) >= deps.reconciler.intervalMicros;
    });
  }

  /** The run's reason, read once its session has opened (an open after a failed one is a connect). */
  async function reconcileReason(session: PassSession): Promise<ReconcileReason> {
    await session.get().catch(() => undefined);
    return restartPending ? 'RESTART' : connectPending ? 'CONNECT' : 'TIMER';
  }

  async function exitNow(accountId: AccountId, intent: unknown): Promise<ExitOutcome> {
    const session = passSession(deps.orders, onOpen);
    try {
      const out = await exitOne(deps, state, session, accountId, intent);
      if (out.kind === 'HELD') held.push(intent);
      return out;
    } finally {
      await session.close();
    }
  }

  return {
    state,
    pass: () =>
      serial(async () => {
        if (state.stopped) return { leaseHeld: false, entries: [], exits: [], reconciled: null };
        try {
          account ??= await accountOf(deps);
        } catch (err) {
          if (codeOf(err) === 'CONFIG_REFUSED') throw err;
          blocked('the account could not be read');
          return { leaseHeld: false, entries: [], exits: [], reconciled: null };
        }
        const accountId = account;
        await clockSkew(accountId);
        const leaseHeld = await lease();
        if (!leaseHeld) return { leaseHeld, entries: [], exits: [], reconciled: null };
        if (await healthy(accountId)) state.sendBlocked = false;
        else blocked('the trading state or the journal could not be read');
        let owner: OwnerControlOutcome | undefined;
        if (deps.ownerControl !== null && !state.sendBlocked) {
          owner = await ownerControlStep(deps, deps.ownerControl, accountId);
          state.controlUnreadable = owner.unreadable;
        }
        let cancelled: CancelOutcome[] | undefined;
        const session = passSession(deps.orders, onOpen);
        const entries: EntryOutcome[] = [];
        const exits: ExitOutcome[] = [];
        let reconciled: ReconcileOutcome | null = null;
        let coded: readonly CodeExitReport[] | undefined;
        try {
          if (!state.sendBlocked) await recover(deps, state, session, accountId);
          if (!state.sendBlocked && (await reconcileDue(accountId))) {
            const reason = await reconcileReason(session);
            reconciled = await reconcile(deps, state, session, accountId, reason);
            reconcileRequested = false;
            if (reconciled.ran) {
              if (reason === 'RESTART') restartPending = false;
              connectPending = false;
              retryAfter = null;
            } else {
              connectPending = false;
              retryAfter = deps.clock.now().plusMicros(deps.reconciler.intervalMicros);
            }
          }
          if (!state.sendBlocked) {
            const ts = await readState(deps, state, accountId).catch(() => null);
            if (ts !== null && ts.state !== 'ACTIVE') cancelled = await cancelWorkingEntries(deps, state, session, accountId, ts.state);
          }
          for (const intent of held.splice(0)) {
            const out = await exitOne(deps, state, session, accountId, intent);
            if (out.kind === 'HELD') held.push(intent);
            exits.push(out);
          }
          // Step 1g2: the worker's ExitIntents, before any entry (G11).
          if (!state.sendBlocked) {
            const ce = await codeExits(deps, state, session, accountId);
            coded = ce.reports;
            if (ce.wantsReconcile) reconcileRequested = true;
          }
          const pending = await deps.db.transaction((tx) => ExecutorRepository.pendingTickets(tx, accountId, deps.batchLimit));
          for (const row of pending) entries.push(await enterOne(deps, state, session, accountId, row));
        } catch (err) {
          stopOn(err);
          if (!state.stopped && codeOf(err) !== null && /^(JOURNAL|LEASE)_NOT_WRITTEN$/.test(codeOf(err) ?? '')) blocked('the journal could not be written');
          throw err;
        } finally {
          await session.close();
        }
        // Step 1f: the pass's outcomes (and any left by an earlier pass) become ledger records.
        const recorded = await record(accountId);
        return {
          leaseHeld,
          entries,
          exits,
          reconciled,
          ...(recorded === undefined ? {} : { recorded }),
          ...(owner === undefined ? {} : { owner }),
          ...(cancelled === undefined ? {} : { cancelled }),
          ...(coded === undefined ? {} : { codeExits: coded }),
        };
      }),
    exit: (intent) =>
      serial(async (): Promise<ExitOutcome> => {
        if (state.stopped) return { kind: 'REFUSED', code: 'JOURNAL_STATE_CONFLICT', detail: 'the Executor stopped on a journal conflict; it sends nothing until restarted' };
        account ??= await accountOf(deps);
        // An exit offered between passes renews (or takes) the lease itself: without it, it
        // reserves nothing (LEASE_NOT_HELD).
        await lease();
        try {
          return await exitNow(account, intent);
        } catch (err) {
          stopOn(err);
          throw err;
        }
      }),
    release: () =>
      serial(async () => {
        const epoch = state.epoch;
        state.epoch = null;
        if (epoch !== null) await deps.db.transaction((tx) => ExecutorRepository.releaseLease(tx, VENUE, deps.holder, epoch)).catch(() => undefined);
      }),
  };
}
