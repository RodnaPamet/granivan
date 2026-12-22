// The /api/v1 contract (Step 1h items 1 to 4; architecture §9.1, §9.2, §9.5; OD-36; G1).
// Every response of the desk's API is one of these Zod schemas, and the OpenAPI 3.1 file
// (apps/desk/openapi.json) is generated from them (openapi.ts). Nothing here is a JSON
// number: a time, a sequence, a quantity and a price are strings, and a figure the desk
// shows is a display value (§9.5: the formatter's own wire form, evals/display/vectors.json)
// that a page renders through formatDisplayVector. A missing figure carries its reason and
// renders "— REASON", never 0.
//
// Pages import this file for its types and parsers only; it imports nothing of the
// database (G44).
import { z } from 'zod';

/** The API's version prefix: every endpoint lives under it. */
export const API_PREFIX = '/api/v1';

const Text = z.string().max(4096);
const Code = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);
/** An instant as canonical text (microseconds, Z), as the database renders it. */
const InstantText = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
/** A sequence number or a count, as a decimal string. */
const SeqText = z.string().regex(/^(0|[1-9][0-9]{0,18})$/);
const DecimalText = z.string().regex(/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/);
const DateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

export const ErrorEnvelope = z
  .strictObject({ error: z.strictObject({ code: Code, message: Text, request_id: Uuid }) })
  .meta({ id: 'ErrorEnvelope', description: 'The one error shape of every endpoint.' });
export type ErrorEnvelope = z.infer<typeof ErrorEnvelope>;

// ── Display values (§9.5; packages/core/src/display.ts) ────────────────────

const Missing = z.strictObject({ state: z.literal('missing'), reason: z.string().regex(/^[A-Z][A-Z_]{0,63}$/) });
const PriceForm = z.strictObject({ currency: z.literal('USD'), price: DecimalText });
const TickTableRef = z.strictObject({ name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/), effective_from: DateText });

export const PriceFigure = z
  .strictObject({
    kind: z.literal('price'),
    instrument: z.strictObject({ currency: z.literal('USD'), tick_table: TickTableRef }),
    value: z.union([z.strictObject({ state: z.literal('present'), value: PriceForm, as_of: InstantText.nullable() }), Missing]),
  })
  .meta({ id: 'PriceFigure', description: 'A price as the display formatter reads it: rendered at its tick table’s scale.' });

export const QuantityFigure = z
  .strictObject({
    kind: z.literal('quantity'),
    instrument: z.null(),
    value: z.union([z.strictObject({ state: z.literal('present'), value: z.string().regex(/^-?(0|[1-9][0-9]{0,17})$/), as_of: InstantText.nullable() }), Missing]),
  })
  .meta({ id: 'QuantityFigure', description: 'A count of contracts or combinations as the display formatter reads it.' });

export type PriceFigure = z.infer<typeof PriceFigure>;
export type QuantityFigure = z.infer<typeof QuantityFigure>;
export type Figure = PriceFigure | QuantityFigure;

// ── Shared parts ──────────────────────────────────────────────────────────

const Scope = { binding: z.literal('paper'), account_alias: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/) };

export const Leg = z
  .strictObject({
    underlying: z.string().max(16),
    root: z.string().max(6),
    expiry: DateText,
    right: z.enum(['CALL', 'PUT']),
    strike: PriceFigure,
    style: z.enum(['EUROPEAN', 'AMERICAN']),
    settlement: z.enum(['CASH', 'PHYSICAL']),
    side: z.enum(['BUY', 'SELL']),
    ratio: SeqText,
  })
  .meta({ id: 'Leg', description: 'One leg of a combination: its contract identity, side and ratio. No broker id.' });
export type Leg = z.infer<typeof Leg>;

// ── GET /cycles ───────────────────────────────────────────────────────────

export const Cycle = z
  .strictObject({
    chain_id: Text,
    seq: SeqText,
    written_at: InstantText,
    cycle_id: Text.nullable(),
    admitted_at: Text.nullable(),
    outcome: z.enum(['PROPOSED', 'NO_TRADE', 'REFUSED']).nullable(),
    refusal: z.strictObject({ code: Code, stage: Text }).nullable(),
    origin: z.enum(['rules', 'model', 'owner']).nullable(),
    plumbing_only: z.enum(['true', 'false']).nullable(),
    proposal_seq: SeqText.nullable(),
  })
  .meta({ id: 'Cycle', description: 'One sealed cycle record: PROPOSED, NO_TRADE or REFUSED with its reason (G26).' });

export const CyclesResponse = z
  .strictObject({ ...Scope, cycles: z.array(Cycle), next_before: SeqText.nullable() })
  .meta({ id: 'CyclesResponse' });
export type CyclesResponse = z.infer<typeof CyclesResponse>;

// ── GET /positions ────────────────────────────────────────────────────────

export const Structure = z
  .strictObject({
    structure_id: Text,
    status: Code,
    open_quantity: QuantityFigure,
    legs: z.array(Leg),
    uneven_since: Text.nullable(),
    detail: Text.nullable(),
  })
  .meta({ id: 'Structure', description: 'One structure as the Reconciler’s latest run attributed it.' });

export const PositionsResponse = z
  .strictObject({
    ...Scope,
    reconciliation: z
      .strictObject({ reconciliation_id: Uuid, reason: Code, outcome: Code, reconciled_at: InstantText, structures: z.array(Structure) })
      .nullable(),
  })
  .meta({ id: 'PositionsResponse', description: 'The positions of the Reconciler’s latest run; null when it has not run.' });
export type PositionsResponse = z.infer<typeof PositionsResponse>;

// ── GET /orders, GET /journal ─────────────────────────────────────────────

export const Order = z
  .strictObject({
    client_order_id: Text,
    venue: Text,
    intent: Code,
    structure_id: Text,
    origin: Text,
    state: Code,
    reserved_at: InstantText,
    send_attempted_at: InstantText.nullable(),
    updated_at: InstantText,
    legs: z.array(Leg),
    quantity: QuantityFigure,
    net_limit: PriceFigure,
    price_effect: z.enum(['CREDIT', 'DEBIT']).nullable(),
    time_in_force: z.enum(['DAY', 'GTC']).nullable(),
  })
  .meta({ id: 'Order', description: 'One journal order: its state and its form. Never the broker account.' });
export type Order = z.infer<typeof Order>;

export const OrdersResponse = z.strictObject({ ...Scope, orders: z.array(Order), next_before: Text.nullable() }).meta({ id: 'OrdersResponse' });
export type OrdersResponse = z.infer<typeof OrdersResponse>;

export const JournalEvent = z
  .strictObject({ event_id: Uuid, client_order_id: Text, kind: Code, from_state: Code.nullable(), to_state: Code.nullable(), recorded_at: InstantText })
  .meta({ id: 'JournalEvent', description: 'One journal transition, without the broker’s evidence.' });

export const JournalResponse = z
  .strictObject({
    ...Scope,
    unknown: z.array(Order).meta({ description: 'Every order in UNKNOWN, oldest first: never retried, never aged out (G7).' }),
    unknown_more: z.boolean(),
    events: z.array(JournalEvent),
    next_before: Text.nullable(),
  })
  .meta({ id: 'JournalResponse' });
export type JournalResponse = z.infer<typeof JournalResponse>;

// ── GET /trading-state, GET /triggers ─────────────────────────────────────

export const TradingStateResponse = z
  .strictObject({
    ...Scope,
    state: z.enum(['ACTIVE', 'REDUCING', 'HALTED']),
    read_failed: z.boolean(),
    held: z.array(Code),
    frozen: z.array(Text),
    as_of: InstantText,
  })
  .meta({ id: 'TradingStateResponse', description: 'The trading state computed from the held triggers; a failed read reads HALTED.' });
export type TradingStateResponse = z.infer<typeof TradingStateResponse>;

export const Trigger = z
  .strictObject({ trigger_id: Uuid, code: Code, scope: z.enum(['ACCOUNT', 'STRUCTURE']), structure_id: Text.nullable(), held_at: InstantText, held_by: Text })
  .meta({ id: 'Trigger' });

export const TriggersResponse = z.strictObject({ ...Scope, triggers: z.array(Trigger), more: z.boolean() }).meta({ id: 'TriggersResponse' });
export type TriggersResponse = z.infer<typeof TriggersResponse>;

// ── POST /halt ────────────────────────────────────────────────────────────

export const HaltResponse = z
  .strictObject({ ...Scope, command_id: Uuid, kind: z.literal('HALT') })
  .meta({ id: 'HaltResponse', description: 'One owner_command row was written; the Executor’s poll reads it and holds HALTED.' });
export type HaltResponse = z.infer<typeof HaltResponse>;

// ── GET /stream ───────────────────────────────────────────────────────────

export const LedgerEvent = z
  .strictObject({ projection: z.literal('ledger'), chain_id: Text, seq: SeqText, type: Text, written_at: InstantText, record_hash: Text })
  .meta({ id: 'LedgerEvent', description: 'The data of one SSE `ledger` event; its id is `<chain_id>:<seq>`.' });
export type LedgerEvent = z.infer<typeof LedgerEvent>;

export const ResetEvent = z
  .strictObject({ projection: z.literal('ledger'), chain_id: Text, head: SeqText })
  .meta({ id: 'ResetEvent', description: 'The data of an SSE `reset` event: refetch, then resume after `head`.' });
export type ResetEvent = z.infer<typeof ResetEvent>;

/** Every JSON endpoint: its method, path, response schema and summary, for the router and OpenAPI. */
export const ENDPOINTS = [
  { method: 'get', path: '/cycles', response: CyclesResponse, summary: 'Cycles, newest first, with refusal reasons.', query: ['before', 'limit'] },
  { method: 'get', path: '/positions', response: PositionsResponse, summary: 'Positions of the Reconciler’s latest run.', query: [] },
  { method: 'get', path: '/orders', response: OrdersResponse, summary: 'Orders, newest first.', query: ['before', 'limit'] },
  { method: 'get', path: '/journal', response: JournalResponse, summary: 'The UNKNOWN queue and the journal’s transitions, newest first.', query: ['before', 'limit'] },
  { method: 'get', path: '/trading-state', response: TradingStateResponse, summary: 'The trading state.', query: [] },
  { method: 'get', path: '/triggers', response: TriggersResponse, summary: 'The held triggers.', query: [] },
  { method: 'post', path: '/halt', response: HaltResponse, summary: 'HALT: append one owner_command row. One tap, no reason, no signature (G40).', query: [] },
] as const;
