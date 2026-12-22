// The desk's test fixture (Step 1h): a desk API on the desk role of the test database, one
// account per test file (`view-1` to `view-5`, seed-paper.sql), and seeders that write as
// the roles that own each row in production: the worker seals cycle records, the Executor
// journals orders, holds triggers and records reconciliations.
import { randomUUID } from 'node:crypto';
import { Instant, InMemoryMetrics, createLogger, systemClock, type Clock } from '@granivan/core';
import { AccountRepository, ExecutorRepository, ReconcilerRepository, TradingTriggerRepository, type AccountId, type DbClient, type JournalState } from '@granivan/db';
import { dbClientAs } from '../../../tests/helpers/db/harness.ts';
import { emptyDraft, sealCycleRecord } from '../../worker/src/recorder/cycle-record.ts';
import type { ApiRequest, DeskApiDeps } from '../src/api/router.ts';
import { SessionStore } from '../src/api/session.ts';

/** The one tailnet login the tests admit; not a person's login. */
export const OWNER_LOGIN = 'desk-owner';
export const OTHER_LOGIN = 'someone-else';
/** A fake broker account reference planted in every order body: the desk must never show it. */
export const ACCOUNT_REF = 'PA-DESK-PLANTED';

export interface Logged {
  readonly level: string;
  readonly event: string;
  readonly code: string | null;
}

export function capturingLogger(lines: Logged[], clock: Clock) {
  return createLogger({
    clock,
    sink: {
      write: (line: string) => {
        const l = JSON.parse(line) as Logged;
        lines.push({ level: l.level, event: l.event, code: l.code });
      },
    },
    process: 'desk',
    binding: null,
    level: 'debug',
    metrics: new InMemoryMetrics({}),
  });
}

export async function accountOf(alias: string): Promise<AccountId> {
  const db = dbClientAs('worker', 'paper');
  try {
    const found = (await db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === alias);
    if (found === undefined) throw new TypeError(`no fixture account ${alias}`);
    return found.accountId;
  } finally {
    await db.close();
  }
}

export function deskDeps(alias: string, o: { clock?: Clock; ttlS?: number; allowedLogin?: () => string | null; db?: DbClient } = {}) {
  const clock = o.clock ?? systemClock;
  const logged: Logged[] = [];
  const db = o.db ?? dbClientAs('desk', 'paper');
  const sessions = new SessionStore({ clock, ttlS: o.ttlS ?? 3600, allowedLogin: o.allowedLogin ?? (() => OWNER_LOGIN) });
  const deps: DeskApiDeps = { db, accountAlias: alias, clock, log: capturingLogger(logged, clock), sessions };
  return { deps, logged, db, sessions };
}

export const request = (method: string, pathAndQuery: string, headers: Record<string, string> = {}): ApiRequest => {
  const url = new URL(pathAndQuery, 'http://desk.invalid');
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  return { method, path: url.pathname, query: url.searchParams, headers: lower };
};

export const owner = (extra: Record<string, string> = {}): Record<string, string> => ({ 'tailscale-user-login': OWNER_LOGIN, ...extra });

// ── Seeders ───────────────────────────────────────────────────────────────

const FEE_ROW = { venue: 'ibkr', source: 'IB-36', per_contract: { amount: '0.65', currency: 'USD' }, per_order_minimum: { amount: '1.00', currency: 'USD' } } as const;

/** Seals one REFUSED cycle record on the account's chain, as the worker does. */
export async function sealRefusedCycle(alias: string, accountId: AccountId, cycleId: string, code: 'SESSION_NOT_OPEN' | 'CALENDAR_NOT_COVERED', admittedAt: string): Promise<void> {
  const db = dbClientAs('worker', 'paper');
  try {
    await db.transaction((tx) =>
      sealCycleRecord(
        tx,
        { binding: 'paper', accountAlias: alias, cycleId, admittedAt: Instant.parse(admittedAt), feeRow: FEE_ROW, accountId },
        emptyDraft(),
        { outcome: 'REFUSED', refusal: { code, stage: 'SESSION' }, origin: null, proposal: null },
        5000,
      ),
    );
  } finally {
    await db.close();
  }
}

export const contract = (strike: string, expiry = '2026-12-31') => ({
  broker_ids: { ibkr: '700001' },
  expiry,
  multiplier: { amount: '100.00', currency: 'USD' },
  right: 'PUT',
  root: 'SPY',
  settlement: 'PHYSICAL',
  settlement_time: 'PM',
  strike: { currency: 'USD', price: strike },
  style: 'AMERICAN',
  tick_table: { effective_from: '2026-11-16', name: 'penny-all-prices' },
  underlying: 'SPY',
});

export const orderBody = (netLimit: string) => ({
  account_ref: ACCOUNT_REF,
  client_order_id: 'ignored-by-the-view',
  order_type: 'LIMIT',
  legs: [
    { contract: contract('600.000'), side: 'BUY', ratio: 1, position_intent: 'CLOSE' },
    { contract: contract('595.000'), side: 'SELL', ratio: 1, position_intent: 'CLOSE' },
  ],
  quantity: '1',
  net_limit: { currency: 'USD', price: netLimit },
  price_effect: 'DEBIT',
  time_in_force: 'DAY',
});

/** Journals one EXIT order as the Executor does and moves it through `states`. */
export async function journalExit(accountId: AccountId, structureId: string, netLimit: string, states: readonly JournalState[]): Promise<string> {
  const db = dbClientAs('executor', 'paper');
  const uuid = randomUUID().split('-');
  const clientOrderId = `paper-0-${uuid[0]}-${uuid[1]}-7${(uuid[2] as string).slice(1)}-${uuid[3]}-${uuid[4]}`;
  try {
    await db.transaction(async (tx) => {
      await ExecutorRepository.insertJournal(
        tx,
        {
          clientOrderId,
          accountId,
          binding: 'paper',
          venue: 'ibkr',
          intent: 'EXIT',
          ticketId: null,
          exitIntentHash: 'a'.repeat(64),
          structureId,
          origin: 'rules',
          orderBody: JSON.stringify(orderBody(netLimit)),
          venueQuoteSha256: 'b'.repeat(64),
          preSendPositions: JSON.stringify({ planted: ACCOUNT_REF }),
          senderEpoch: 1n,
          restoreEpoch: 0,
        },
        JSON.stringify({ planted: ACCOUNT_REF }),
      );
      let from: JournalState = 'RESERVED';
      for (const to of states) {
        if (!(await ExecutorRepository.moveState(tx, accountId, clientOrderId, from, to, JSON.stringify({ planted: ACCOUNT_REF })))) throw new TypeError(`no move ${from} to ${to}`);
        from = to;
      }
    });
  } finally {
    await db.close();
  }
  return clientOrderId;
}

export async function hold(accountId: AccountId, code: string, scope: 'ACCOUNT' | 'STRUCTURE', structureId: string | null): Promise<void> {
  const db = dbClientAs('executor', 'paper');
  try {
    await db.transaction((tx) => TradingTriggerRepository.hold(tx, accountId, { code, scope, structureId, once: false }));
  } finally {
    await db.close();
  }
}

export async function reconcile(accountId: AccountId, structures: readonly Record<string, unknown>[]): Promise<void> {
  const db = dbClientAs('executor', 'paper');
  try {
    const body = { schema_version: 1, broker: 'ibkr', broker_as_of: '2026-12-22T15:00:00.000000Z', structures, breaks: [], activities_read: true, account: ACCOUNT_REF };
    await db.transaction((tx) => ReconcilerRepository.recordReconciliation(tx, accountId, 'TIMER', 'MATCHED', JSON.stringify(body)));
  } finally {
    await db.close();
  }
}

/** Replaces what differs between runs (instants, ids, hashes) so a snapshot pins the shape and the fixed values. */
export function normalized(value: unknown, accountId: string): unknown {
  return JSON.parse(
    JSON.stringify(value)
      .split(accountId)
      .join('<account>')
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z/g, '<instant>')
      .replace(/paper-0-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<client-order-id>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>')
      .replace(/"[0-9a-f]{64}"/g, '"<sha256>"'),
  );
}

/** Every JSON number in a value, by its path: a response with one fails (G1). */
export function numbersIn(value: unknown, at = '$'): string[] {
  if (typeof value === 'number') return [at];
  if (Array.isArray(value)) return value.flatMap((v, i) => numbersIn(v, `${at}[${i}]`));
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([k, v]) => numbersIn(v, `${at}.${k}`));
  return [];
}
