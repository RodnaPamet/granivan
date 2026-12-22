/**
 * The Recorder's ledger records (Step 1f; architecture §4.13, §6.5, G19, G25, G26, G43):
 *
 * - `CycleRecord` (`recorder.cycle` v1): one per cycle of the worker, traded, NO_TRADE or
 *   refused alike (G26), sealed by the worker in the cycle's claim transaction, after the
 *   Proposal when there is one (the ticket names the Proposal, so the two are sealed together
 *   or not at all). It holds what a replay needs to re-run the deterministic layers: the
 *   cycle's instant, the strategy pin and entry window, the fee row, the session table and the
 *   market-data answers by hash (payload_refs: PUBLIC and ALPACA_MSA bytes in vendor_blob,
 *   never in the ledger), the account's reconciled records inline (OWN), and the snapshot,
 *   py/quant's answer and the candidate set by hash. A refused cycle names its code and the
 *   stage that refused it, with every input read up to there.
 * - `ValidatorInputs` (`validator.inputs` v1): what the Validator's pure evaluator read for one
 *   Verdict beyond the sealed Proposal: the broker re-read (OWN, inline), the VenueQuote by its
 *   hash (IBKR, in vendor_blob_ibkr only, D39), the evaluation clock, the trading state, the
 *   in-flight reservations, the drawdown's peak and the policy. Sealed with the Verdict.
 * - `JournalEventRecord`, `TicketRefusalRecord`, `FillRecord` (`executor.journal-event`,
 *   `executor.ticket-refusal`, `executor.fill` v1): the Executor's outcomes, each a new record
 *   (never an edit), sealed by its Recorder step from its own append-only tables (OWN).
 *
 * Every field is required; absence is `.nullable()` (tests/guards/ledger-payload-schemas-require-every-field.test.ts).
 */
import { z } from 'zod';
import { DateText, GetAccountOutput, GetOpenOrdersOutput, GetPositionsOutput, InstantText, MoneyForm, PriceForm } from './broker-contract.ts';
import { FeeRow, PROPOSAL_ORIGINS, StrategyPin } from './analyzer.ts';
import { ContentIdText, ReconciledStateBody } from './snapshot.ts';
import { TRADING_STATES } from './validator.ts';

const ALIAS = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);
const SEQ = z.string().regex(/^[1-9][0-9]{0,18}$/);
const UUID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const CODE = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);
/** A read part's failure code as the reader gave it. */
const PART_CODE = z.string().regex(/^[A-Za-z0-9_.:-]{1,64}$/);
const CHAIN = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const CLIENT_ORDER_ID = z.string().regex(/^(paper|live)-(0|[1-9][0-9]{0,8})-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const STRUCTURE_ID = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);
/** A canonical JSON object as text, OWN (an evidence or fill body as the Executor stored it). */
const OBJECT_TEXT = z.string().min(2).max(1_048_576);

/**
 * A part that may be missing (UI-25: a nullable is always a scalar, so an object that may be
 * absent is a union discriminated by `status`): `{status: "ABSENT"}` or the part with
 * `status: "PRESENT"`.
 */
const Absent = z.object({ status: z.literal('ABSENT') }).strict();
const maybe = <S extends z.ZodRawShape>(shape: S) => z.discriminatedUnion('status', [Absent, z.object({ status: z.literal('PRESENT'), ...shape }).strict()]);
/** A nullable code from a closed list, as one scalar node (UI-25). */
const nullableCode = (codes: readonly string[]) => z.string().regex(new RegExp(`^(${codes.join('|')})$`)).nullable();

// ---- The cycle record --------------------------------------------------------------------

/** Where a cycle stopped, in the order a cycle runs (apps/worker skeleton-cycle). */
export const CYCLE_STAGES = ['ADMISSION', 'ACCOUNT', 'SESSION', 'RECORDS', 'MARKET_DATA', 'SNAPSHOT', 'ANALYZER'] as const;
export type CycleStage = (typeof CYCLE_STAGES)[number];

export const CYCLE_OUTCOMES = ['PROPOSED', 'NO_TRADE', 'REFUSED'] as const;
export type CycleOutcome = (typeof CYCLE_OUTCOMES)[number];

/** The refusals a cycle records as its outcome (G13, G26); any other failure fails the job. */
export const CYCLE_REFUSAL_CODES = [
  'STRATEGY_PARAMETERS_INVALID',
  'SNAPSHOT_INPUT_MISSING',
  'SESSION_NOT_OPEN',
  'CALENDAR_NOT_COVERED',
  'LICENCE_NOT_CLEARED',
  'QUANT_CALL_FAILED',
  'QUANT_RESPONSE_INVALID',
  'QUANT_REQUEST_INVALID',
  'STRATEGY_VERSION_MISMATCH',
  'SNAPSHOT_ID_MISMATCH',
] as const;

/** One market-data answer the Observer read, by the sha256 of its bytes (ALPACA_MSA, payload_refs). */
export const CycleMarketRead = z
  .object({
    tool: z.enum(['get_option_chain', 'get_quotes']),
    underlying: z.string().regex(/^[A-Z0-9][A-Z0-9.]{0,15}$/),
    /** get_option_chain: the expiry asked for; get_quotes: null. */
    expiry: DateText.nullable(),
    sha256: SHA256,
  })
  .strict()
  .meta({ title: 'CycleMarketRead' });
export type CycleMarketRead = z.infer<typeof CycleMarketRead>;

export const CycleRecord = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    /** The job that ran the cycle: the Proposal's `cycle.job_id`. */
    cycle_id: UUID,
    /** The cycle's instant (its clock at admission): the replay clock. */
    admitted_at: InstantText,
    outcome: z.enum(CYCLE_OUTCOMES),
    refusal: maybe({ code: z.enum(CYCLE_REFUSAL_CODES), stage: z.enum(CYCLE_STAGES) }),
    /** Copied from the Proposal (§4.5); null when the cycle was refused before one existed. */
    origin: nullableCode(PROPOSAL_ORIGINS),
    strategy: maybe({ pin: StrategyPin }),
    entry_window: maybe({ days_to_expiry_min: z.int().min(1).max(60), days_to_expiry_max: z.int().min(1).max(60) }),
    fee_row: FeeRow,
    /** The session table read (PUBLIC): its content id and the sha256 of its document's bytes. */
    session_table: maybe({ table_hash: ContentIdText, sha256: SHA256 }),
    /** The account's reconciled records as read (OWN), with their event and receipt times. */
    reconciled: maybe({ body: ReconciledStateBody, event_time: InstantText, receipt_time: InstantText }),
    market_reads: z.array(CycleMarketRead).max(64),
    snapshot_id: ContentIdText.nullable(),
    snapshot_sha256: SHA256.nullable(),
    /** py/quant's answer (its HTTP status and the sha256 of its body, ALPACA_MSA). */
    quant_answer: maybe({ http_status: z.int().min(200).max(409).refine((v) => v === 200 || v === 400 || v === 409), sha256: SHA256 }),
    candidate_set_id: ContentIdText.nullable(),
    /** The sealed Proposal this cycle produced, on the same chain; null for a refusal. */
    proposal: maybe({ seq: SEQ, record_hash: SHA256 }),
    plumbing_only: z.boolean(),
  })
  .strict()
  .meta({ title: 'CycleRecord' });
export type CycleRecord = z.infer<typeof CycleRecord>;

// ---- The Validator's evaluation inputs ---------------------------------------------------

/** One part of the broker re-read: OK with what was read, or FAILED with the reader's code. */
const readPart = <S extends z.ZodRawShape>(shape: S) =>
  z.discriminatedUnion('status', [z.object({ status: z.literal('OK'), ...shape }).strict(), z.object({ status: z.literal('FAILED'), code: PART_CODE }).strict()]);
const DEC = z.string().regex(/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/);

/** The policy the evaluator ran under, in the form services/validator policyRecordOf writes. */
export const ValidatorPolicyRecord = z
  .object({
    per_trade_fraction: DEC,
    one_lot_floor_fraction: DEC,
    daily_loss_fraction: DEC,
    open_risk_fraction: DEC,
    drawdown_fraction: DEC,
    max_structures: z.int().min(1).max(100),
    nlv_tolerance_fraction: DEC,
    snapshot_max_age_micros: z.int().min(0).max(1e15),
    quote_max_age_micros: z.int().min(0).max(1e15),
    spread_max: PriceForm,
    limit_band: PriceForm,
    limit_tick: PriceForm,
    margin_house_factor: DEC,
    entry_after_open_micros: z.int().min(0).max(1e15),
    entry_before_close_micros: z.int().min(0).max(1e15),
  })
  .strict()
  .meta({ title: 'ValidatorPolicyRecord' });
export type ValidatorPolicyRecord = z.infer<typeof ValidatorPolicyRecord>;

export const ValidatorInputs = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    proposal: z.object({ chain_id: CHAIN, seq: SEQ, record_hash: SHA256 }).strict(),
    verdict_id: SHA256,
    /** The evaluation clock (the process clock; the replay clock on the dev stack). */
    now: InstantText,
    trading_state: z.enum(TRADING_STATES),
    /** The in-flight reservations by the database clock; ABSENT when the read was cut short. */
    in_flight: maybe({ reservations: z.array(MoneyForm).max(100) }),
    /** The highest NLV the signer re-read before; ABSENT when there is none. */
    peak_nlv: maybe({ amount: MoneyForm }),
    policy: ValidatorPolicyRecord,
    account: readPart({ value: GetAccountOutput }),
    positions: readPart({ value: GetPositionsOutput }),
    open_orders: readPart({ value: GetOpenOrdersOutput }),
    /** The VenueQuote by the sha256 of its bytes in vendor_blob_ibkr (IBKR, never inline). */
    venue_quote: readPart({ sha256: SHA256 }),
  })
  .strict()
  .meta({ title: 'ValidatorInputs' });
export type ValidatorInputs = z.infer<typeof ValidatorInputs>;

// ---- The Executor's outcomes -------------------------------------------------------------

const JOURNAL_STATE = z.string().regex(/^[A-Z][A-Z_]{0,31}$/);

export const JournalEventRecord = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    event_id: UUID,
    client_order_id: CLIENT_ORDER_ID,
    intent: z.enum(['ENTRY', 'EXIT']),
    /** ENTRY: the ticket's id; EXIT: null. */
    ticket_id: SHA256.nullable(),
    exit_intent_hash: SHA256.nullable(),
    structure_id: STRUCTURE_ID,
    kind: z.enum(['TRANSITION', 'LOOKUP']),
    from_state: JOURNAL_STATE.nullable(),
    to_state: JOURNAL_STATE.nullable(),
    /** The broker evidence as the journal stored it (OWN). */
    evidence: OBJECT_TEXT,
    /** When the journal recorded it (the database clock): the event time. */
    recorded_at: InstantText,
  })
  .strict()
  .meta({ title: 'JournalEventRecord' });
export type JournalEventRecord = z.infer<typeof JournalEventRecord>;

export const TicketRefusalRecord = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    ticket_id: SHA256,
    code: CODE,
    refused_at: InstantText,
  })
  .strict()
  .meta({ title: 'TicketRefusalRecord' });
export type TicketRefusalRecord = z.infer<typeof TicketRefusalRecord>;

export const FillRecord = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    fill_id: UUID,
    client_order_id: CLIENT_ORDER_ID,
    /** The filled quantity and average price as the Reconciler stored them (OWN). */
    body: OBJECT_TEXT,
    recorded_at: InstantText,
  })
  .strict()
  .meta({ title: 'FillRecord' });
export type FillRecord = z.infer<typeof FillRecord>;
