// The ExitIntents and the Executor's events on them (Step 1g2; architecture §3.4, §4.7, §6.4.5;
// G3, G38, G48).
//
// - exit_intent: the worker inserts one row per (account, structure, rule, New York day); a
//   second insert of the same key writes nothing (ON CONFLICT DO NOTHING, INSERT privilege
//   only: the worker never reads an intent back). The Executor reads them.
// - exit_intent_event: the Executor's record of each intent, once per (intent, kind, subject).
//   An intent with no ENDED event is live.
//
// Both are append-only; every time in them is the database's. A write that writes no row
// where one is due raises JOURNAL_NOT_WRITTEN (the caller is the Executor's journal work, and
// sets SEND_BLOCKED on it) or EXIT_INTENT_NOT_WRITTEN (the worker's insert).
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';

/** The most live intents one read returns; more is read as a failed read. */
export const EXIT_INTENT_READ_LIMIT = 500;

export const EXIT_RULES = ['BEFORE_EXPIRY', 'BEFORE_EX_DIVIDEND', 'EXPIRY_DAY', 'RULE_NOT_COVERED', 'LOSS'] as const;
export type ExitRule = (typeof EXIT_RULES)[number];

export const EXIT_INTENT_EVENT_KINDS = ['REFUSED', 'CANCEL_REQUESTED', 'SENT', 'ENDED'] as const;
export type ExitIntentEventKind = (typeof EXIT_INTENT_EVENT_KINDS)[number];

export interface ExitIntentInsert {
  readonly structureId: string;
  readonly rule: ExitRule;
  /** The New York date of the position check, YYYY-MM-DD. */
  readonly ruleDay: string;
  readonly intentHash: string;
  /** Canonical JSON text of the ExitIntent. */
  readonly body: string;
}

export interface ExitIntentRow extends ExitIntentInsert {
  readonly intentId: string;
  readonly emittedAt: Date;
}

export interface ExitIntentEventInsert {
  readonly intentId: string;
  readonly kind: ExitIntentEventKind;
  /** What makes the event one: a refusal's code, an order's client order id, END. */
  readonly subject: string;
  readonly clientOrderId: string | null;
  /** IB-17: 1 for an order, 2 for a cancel and a new order; 0 for every other kind. */
  readonly oerActions: 0 | 1 | 2;
  /** Canonical JSON text of its evidence. */
  readonly body: string;
}

export interface ExitIntentEventRow extends ExitIntentEventInsert {
  readonly recordedAt: Date;
}

interface RawIntent {
  intent_id: string;
  structure_id: string;
  rule: string;
  rule_day: string;
  intent_hash: string;
  body: string;
  emitted_at: Date;
}

function ruleOf(r: string): ExitRule {
  if (!(EXIT_RULES as readonly string[]).includes(r)) throw new DbError('JOURNAL_NOT_WRITTEN', 'an exit intent holds an unknown rule');
  return r as ExitRule;
}

export const ExitIntentRepository = {
  /**
   * The worker's insert: true when this call wrote the row, false when the key was there.
   * The conflict names no target: a target needs SELECT on its columns, and the worker holds
   * INSERT only. The one key a new row can meet is exit_intent_once (intent_id is drawn fresh).
   */
  async emit(tx: Tx, accountId: AccountId, i: ExitIntentInsert): Promise<boolean> {
    const n = await tx.$executeRaw`INSERT INTO public.exit_intent (account_id, structure_id, rule, rule_day, intent_hash, body)
      VALUES (${accountId}, ${i.structureId}, ${i.rule}, ${i.ruleDay}::date, ${i.intentHash}, ${i.body})
      ON CONFLICT DO NOTHING`;
    if (n !== 0 && n !== 1) throw new DbError('EXIT_INTENT_NOT_WRITTEN', `the exit intent insert wrote ${n} rows`);
    return n === 1;
  },

  /** The live intents of the account (no ENDED event), oldest first; `truncated` past the limit. */
  async live(tx: Tx, accountId: AccountId): Promise<{ readonly rows: readonly ExitIntentRow[]; readonly truncated: boolean }> {
    const rows = await tx.$queryRaw<RawIntent[]>`SELECT i.intent_id::text AS intent_id, i.structure_id, i.rule, to_char(i.rule_day, 'YYYY-MM-DD') AS rule_day,
         i.intent_hash, i.body, i.emitted_at
       FROM public.exit_intent i
       WHERE i.account_id = ${accountId}
         AND NOT EXISTS (SELECT 1 FROM public.exit_intent_event e
                          WHERE e.account_id = i.account_id AND e.intent_id = i.intent_id AND e.kind = 'ENDED')
       ORDER BY i.emitted_at, i.intent_id
       LIMIT ${EXIT_INTENT_READ_LIMIT + 1}`;
    return {
      rows: rows.slice(0, EXIT_INTENT_READ_LIMIT).map((r) => ({
        intentId: r.intent_id,
        structureId: r.structure_id,
        rule: ruleOf(r.rule),
        ruleDay: r.rule_day,
        intentHash: r.intent_hash,
        body: r.body,
        emittedAt: r.emitted_at,
      })),
      truncated: rows.length > EXIT_INTENT_READ_LIMIT,
    };
  },

  /** Every event of one intent, oldest first. */
  async events(tx: Tx, accountId: AccountId, intentId: string): Promise<ExitIntentEventRow[]> {
    const rows = await tx.$queryRaw<{ intent_id: string; kind: string; subject: string; client_order_id: string | null; oer_actions: number; body: string; recorded_at: Date }[]>`
      SELECT intent_id::text AS intent_id, kind, subject, client_order_id, oer_actions, body, recorded_at FROM public.exit_intent_event
       WHERE account_id = ${accountId} AND intent_id = ${intentId}::uuid
       ORDER BY recorded_at, event_id
       LIMIT ${EXIT_INTENT_READ_LIMIT}`;
    return rows.map((r) => {
      if (!(EXIT_INTENT_EVENT_KINDS as readonly string[]).includes(r.kind)) throw new DbError('JOURNAL_NOT_WRITTEN', 'an exit intent event holds an unknown kind');
      return {
        intentId: r.intent_id,
        kind: r.kind as ExitIntentEventKind,
        subject: r.subject,
        clientOrderId: r.client_order_id,
        oerActions: (r.oer_actions === 1 || r.oer_actions === 2 ? r.oer_actions : 0) as 0 | 1 | 2,
        body: r.body,
        recordedAt: r.recorded_at,
      };
    });
  },

  /** Records an event once per (intent, kind, subject); true when this call wrote it. */
  async record(tx: Tx, accountId: AccountId, e: ExitIntentEventInsert): Promise<boolean> {
    const made = await tx.$queryRaw<{ event_id: string }[]>`INSERT INTO public.exit_intent_event
        (account_id, intent_id, kind, subject, client_order_id, oer_actions, body)
      VALUES (${accountId}, ${e.intentId}::uuid, ${e.kind}, ${e.subject}, ${e.clientOrderId}, ${e.oerActions}, ${e.body})
      ON CONFLICT (account_id, intent_id, kind, subject) DO NOTHING
      RETURNING event_id::text AS event_id`;
    return made.length === 1;
  },

  /** IB-17: the Order Efficiency Ratio cost of the account's exit orders recorded in [from, to). */
  async oerActions(tx: Tx, accountId: AccountId, from: Date, to: Date): Promise<number> {
    const rows = await tx.$queryRaw<{ total: bigint | null }[]>`SELECT sum(oer_actions)::bigint AS total FROM public.exit_intent_event
       WHERE account_id = ${accountId} AND kind = 'SENT' AND recorded_at >= ${from} AND recorded_at < ${to}`;
    return Number(rows[0]?.total ?? 0n);
  },
};
