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
// A settle that updated zero rows (JOURNAL_STATE_CONFLICT) stops the Executor: no further
// pass runs until a restart, and it pages. A failure to read or write the journal or the
// trading state sets SEND_BLOCKED and pages; the next pass tries again.
import { GranivanError, codeOf } from '@granivan/core';
import { ExecutorRepository, TradingTriggerRepository, type AccountId } from '@granivan/db';
import { accountOf, type ExecutorDeps, type SenderState } from './deps.ts';
import { enterOne, type EntryOutcome } from './entry.ts';
import { exitOne, type ExitOutcome } from './exit.ts';
import { recover } from './recovery.ts';
import { VENUE } from './send.ts';
import { passSession } from './session.ts';

export interface PassReport {
  readonly leaseHeld: boolean;
  readonly entries: readonly EntryOutcome[];
  readonly exits: readonly ExitOutcome[];
}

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

  async function exitNow(accountId: AccountId, intent: unknown): Promise<ExitOutcome> {
    const session = passSession(deps.orders);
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
        if (state.stopped) return { leaseHeld: false, entries: [], exits: [] };
        try {
          account ??= await accountOf(deps);
        } catch (err) {
          if (codeOf(err) === 'CONFIG_REFUSED') throw err;
          blocked('the account could not be read');
          return { leaseHeld: false, entries: [], exits: [] };
        }
        const accountId = account;
        const leaseHeld = await lease();
        if (!leaseHeld) return { leaseHeld, entries: [], exits: [] };
        if (await healthy(accountId)) state.sendBlocked = false;
        else blocked('the trading state or the journal could not be read');
        const session = passSession(deps.orders);
        const entries: EntryOutcome[] = [];
        const exits: ExitOutcome[] = [];
        try {
          if (!state.sendBlocked) await recover(deps, state, session, accountId);
          for (const intent of held.splice(0)) {
            const out = await exitOne(deps, state, session, accountId, intent);
            if (out.kind === 'HELD') held.push(intent);
            exits.push(out);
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
        return { leaseHeld, entries, exits };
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
