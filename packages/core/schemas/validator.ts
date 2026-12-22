/**
 * The Validator signer's objects (Step 1d; architecture §4.6, §4.9, §4.12, §6.3, G13, G14,
 * G16, G19):
 *
 * - `VenueQuote` (§4.9): the venue's own quote of every leg and of the combination, read by
 *   the signer from ibkr-read at check time. Class `IBKR` (D39): its bytes live only in
 *   `vendor_blob_ibkr`, written by the Validator (G43), and a Verdict names it by sha256.
 * - `CheckResult` and `Verdict` (§4.6): every check that ran, in the order of §6.3, each with
 *   its stable reason code (§6.3.1), its outcome and the figures it used (G13). A figure whose
 *   input is missing is null, never 0. A refusal is a Verdict too and lists every failing
 *   check. Sealed as `validator.verdict` v1 on the account's chain (G26).
 * - `TicketBody` and `SignedTicket` (§4.12): what the signer signs with the binding's
 *   Ed25519 key, over the content id `granivan.ticket/1` of the body (src/ticket.ts). Sealed
 *   as `validator.ticket` v1 beside its Verdict.
 *
 * Every price, money and quantity is a decimal string with its currency (G1); a contract
 * carries its multiplier (G2). Every amount here is USD: Phase 1 has no FX conversion, so
 * the Verdict records none. A nullable is a scalar (UI-25).
 */
import { z } from 'zod';
import {
  BrokerName,
  CurrencyCode,
  DataQuality,
  InstantText,
  Leg,
  LegContract,
  MarketDataFeed,
  MoneyForm,
  PriceEffect,
  PriceForm,
  QuantityText,
  Side,
  TimeInForce,
} from './broker-contract.ts';
import { decimalString } from './decimal.ts';
import { LicenceClass } from './licence-class.ts';
import { ContentIdText } from './snapshot.ts';

const nullableCode = (codes: readonly string[]) => z.string().regex(new RegExp(`^(${codes.join('|')})$`)).nullable();
const ALIAS = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const UUID_V4 = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);
const SEQ = z.string().regex(/^[1-9][0-9]{0,18}$/);
/** A price in credit terms: a credit is positive, a debit negative (the grammar carries the sign). */
const signedPrice = decimalString('price');

// ---- VenueQuote (§4.9) -------------------------------------------------------------------

/** One leg as the venue quoted it: the contract as ibkr-read answered it (its IBKR conId included). */
export const VenueQuoteLeg = z
  .object({
    contract: LegContract,
    side: Side,
    ratio: z.int().min(1).max(100),
    bid: decimalString('price').nullable(),
    ask: decimalString('price').nullable(),
    quote_time: InstantText.nullable(),
    src: BrokerName,
    feed: MarketDataFeed,
    licence: LicenceClass,
    quality: DataQuality,
    /** When ibkr-read received the quote, by its injected clock. */
    receipt_time: InstantText,
  })
  .strict()
  .meta({ title: 'VenueQuoteLeg' });

/**
 * The combination in credit terms (SELL legs add, BUY legs subtract, each × its ratio):
 * `natural` sells at every bid and buys at every ask, `far` the other way, `mid` halfway;
 * `width` is far − natural. Null when any leg has no bid or ask.
 */
export const VenueQuoteCombination = z
  .object({
    price_effect: PriceEffect,
    natural: signedPrice.nullable(),
    far: signedPrice.nullable(),
    mid: signedPrice.nullable(),
    width: decimalString('price').nullable(),
  })
  .strict()
  .meta({ title: 'VenueQuoteCombination' });

export const VenueQuote = z
  .object({
    schema_version: z.literal(1),
    src: z.literal('ibkr'),
    /** ibkr-read's `as_of`: when it read the venue. */
    read_as_of: InstantText,
    /** When the Validator received the answer, by the database clock (§4.9). */
    receipt_time: InstantText,
    currency: CurrencyCode,
    legs: z.array(VenueQuoteLeg).min(1).max(4),
    combination: VenueQuoteCombination,
  })
  .strict()
  .meta({ title: 'VenueQuote' });
export type VenueQuote = z.infer<typeof VenueQuote>;

// ---- Verdict (§4.6) ----------------------------------------------------------------------

/**
 * The checks Validator v0 runs, in the order of §6.3. The checks of later steps (Mandate,
 * feed agreement, cost drag, order meters, review verdicts) are not here (Step 1d prompt).
 * SNAPSHOT_STALE is v0's own (its row in §6.3.1).
 */
export const VALIDATOR_CHECK_CODES = [
  'SCHEMA_INVALID',
  'LICENCE_NOT_CLEARED',
  'DATA_NOT_DECISION_GRADE',
  'SNAPSHOT_STALE',
  'BROKER_READ_FAILED',
  'SNAPSHOT_DISAGREES_WITH_BROKER',
  'ARITHMETIC_MISMATCH',
  'NOT_DEFINED_RISK',
  'ENVELOPE_PER_TRADE',
  'ENVELOPE_DAILY_LOSS',
  'ENVELOPE_OPEN_RISK',
  'ENVELOPE_DRAWDOWN',
  'ENVELOPE_STRUCTURE_COUNT',
  'QUOTE_STALE',
  'SPREAD_TOO_WIDE',
  'LIMIT_OUTSIDE_BAND',
  'LEG_OVERLAP',
  'OUTSIDE_WINDOW',
  'PREVIEW_REFUSED',
  'TRADING_STATE_FORBIDS',
] as const;
export type ValidatorCheckCode = (typeof VALIDATOR_CHECK_CODES)[number];
export const ValidatorCheckCode = z.enum(VALIDATOR_CHECK_CODES);

/** PASS, FAIL, or UNTESTABLE: an input it needs is missing because an earlier check failed (`blocked_by`). */
export const CHECK_OUTCOMES = ['PASS', 'FAIL', 'UNTESTABLE'] as const;

/** A figure a check used: a decimal string or a short text, or null when its input is missing (never 0). */
export const CheckFigure = z
  .object({ name: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/), value: z.string().min(1).max(200).nullable() })
  .strict()
  .meta({ title: 'CheckFigure' });

export const CheckResult = z
  .object({
    code: ValidatorCheckCode,
    outcome: z.enum(CHECK_OUTCOMES),
    blocked_by: nullableCode(VALIDATOR_CHECK_CODES),
    figures: z.array(CheckFigure).max(24),
  })
  .strict()
  .meta({ title: 'CheckResult' });
export type CheckResult = z.infer<typeof CheckResult>;

export const TRADING_STATES = ['ACTIVE', 'REDUCING', 'HALTED'] as const;

/** The broker re-read as the Verdict records it (OWN figures; the VenueQuote only by its hash). */
export const VerdictReread = z
  .object({
    status: z.enum(['OK', 'FAILED']),
    as_of: InstantText.nullable(),
    net_liquidation_usd: decimalString('money').nullable(),
    options_buying_power_usd: decimalString('money').nullable(),
    positions: z.int().min(0).max(500).nullable(),
    open_orders: z.int().min(0).max(500).nullable(),
    /** The sha256 of the VenueQuote's bytes in vendor_blob_ibkr; null when none was read. */
    venue_quote_sha256: SHA256.nullable(),
  })
  .strict()
  .meta({ title: 'VerdictReread' });

/** The preview slot of §6.3: IBKR's WhatIf arrives in Step 5c2; until then OD-14's rule (a). */
export const VerdictPreview = z
  .object({
    status: z.literal('UNSUPPORTED'),
    rule: z.literal('OD-14-a'),
    required_buying_power_usd: decimalString('money').nullable(),
  })
  .strict()
  .meta({ title: 'VerdictPreview' });

export const Verdict = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    /** The sealed Proposal this Verdict answers: its chain, seq and record hash. */
    proposal: z.object({ chain_id: UUID_V4, seq: SEQ, record_hash: SHA256 }).strict(),
    snapshot_id: ContentIdText.nullable(),
    candidate_set_id: ContentIdText.nullable(),
    candidate_id: ContentIdText.nullable(),
    /** The database clock when the checks ran (G3). */
    evaluated_at: InstantText,
    decision: z.enum(['SIGN', 'REFUSE']),
    /** The codes of every FAIL, in check order; empty only for SIGN. */
    refusal_codes: z.array(ValidatorCheckCode).max(VALIDATOR_CHECK_CODES.length),
    checks: z.array(CheckResult).length(VALIDATOR_CHECK_CODES.length),
    reread: VerdictReread,
    preview: VerdictPreview,
    /** Review verdicts read at their slot authority: none in Phase 1 (G46). */
    review_verdicts: z.array(ContentIdText).max(0),
    trading_state: z.enum(TRADING_STATES),
    plumbing_only: z.boolean(),
  })
  .strict()
  .meta({ title: 'Verdict' });
export type Verdict = z.infer<typeof Verdict>;

// ---- Ticket (§4.12) ----------------------------------------------------------------------

export const TicketBody = z
  .object({
    schema_version: z.literal(1),
    /** The account: its opaque id and its alias, never the broker number (G37). */
    account_id: UUID_V4,
    account_alias: ALIAS,
    venue: z.literal('ibkr'),
    binding: z.enum(['paper', 'live']),
    /** A limit order only (G5). */
    order_type: z.literal('LIMIT'),
    /** Every leg's full contract (its multiplier and IBKR conId included), side, ratio and position intent. */
    legs: z.array(Leg).min(1).max(4),
    quantity: QuantityText,
    net_limit: PriceForm,
    price_effect: PriceEffect,
    /** The worst acceptable net price, from the VenueQuote (§4.12). */
    worst_price: PriceForm,
    time_in_force: TimeInForce,
    strategy_instance: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
    strategy_version: ContentIdText,
    /** The sealed Proposal's record hash, the Snapshot's content id, the Verdict's content id. */
    proposal_hash: SHA256,
    snapshot_id: ContentIdText,
    verdict_id: ContentIdText,
    /** No Mandate exists before Phase 4. */
    mandate_version: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    /** APPROVE_EACH and origin owner only (Step 4h); null in Phase 1. */
    approval_request_hash: SHA256.nullable(),
    /** At PAPER a plumbing-only snapshot may pass, and the ticket says so (G16). */
    plumbing_only: z.boolean(),
    /** The structure's maximum loss at the worst price: the open-risk reservation while in flight. */
    max_loss: MoneyForm,
    /** Database time at signing + TICKET_TTL_S (OD-08); compared with the database clock only. */
    expires_at: InstantText,
    nonce: SHA256,
  })
  .strict()
  .meta({ title: 'TicketBody' });
export type TicketBody = z.infer<typeof TicketBody>;

export const SignedTicket = z
  .object({
    schema_version: z.literal(1),
    ticket_id: ContentIdText,
    body: TicketBody,
    /** Ed25519 over the 32 bytes of ticket_id, lowercase hex. */
    signature: z.string().regex(/^[0-9a-f]{128}$/),
  })
  .strict()
  .meta({ title: 'SignedTicket' });
export type SignedTicket = z.infer<typeof SignedTicket>;
