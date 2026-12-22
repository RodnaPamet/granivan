/**
 * The Analyzer's objects (Step 1c; architecture §4.4, §4.5, §6.2, G13, G15, G45, G46):
 *
 * - `SkeletonParameters`: the skeleton strategy's one parameter file,
 *   `py/quant/skeleton/spy_skeleton.json`, marked `"skeleton_only": true` ("Placements this
 *   phase fixes"). Python and TypeScript both read it as data.
 * - `FeeRow`: the v0 IBKR fee row of the worker's configuration (IB-36), until Step 2d.
 * - `Candidate` and `CandidateSet`: what py/quant generates from one snapshot (§4.4). A
 *   candidate's id does not depend on the snapshot (src/analyzer-ids.ts).
 * - `RulesChoice`: the rules twin's one choice, or NO_TRADE with its reason, and every
 *   candidate it set aside with a stable reason code (G13).
 * - `QuantSkeletonRequest`, `QuantSkeletonResponse`, `QuantError`: the bodies of py/quant's
 *   `POST /v1/skeleton/analyze`, canonical JSON both ways.
 * - `Proposal`: the sealed Proposal (§4.5), with `origin` `rules`, `model` or `owner`
 *   (G45). Step 1c produces `rules` only.
 *
 * Everything a candidate states about money is Money with its currency (G1); its maximum
 * loss is (width − credit per share) × multiplier × quantity (G2, G15).
 */
import { z } from 'zod';
import { ContractIdForm, DateText, InstantText, MoneyForm, PositionIntent, PriceForm, QuantityText, Side } from './broker-contract.ts';
import { decimalString } from './decimal.ts';
import { ContentIdText, Snapshot } from './snapshot.ts';

/**
 * A nullable code from a closed list. A nullable enum emits an anyOf without a
 * discriminator (UI-25); a nullable string with a pattern is one scalar node.
 */
const nullableCode = (codes: readonly string[]) => z.string().regex(new RegExp(`^(${codes.join('|')})$`)).nullable();

const STRATEGY_NAME = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

// ---- The skeleton's parameter file -------------------------------------------------------

export const TIE_BREAKS = ['NEAREST_EXPIRY', 'SMALLEST_SHORT_DELTA', 'HIGHEST_NATURAL_CREDIT', 'LOWEST_CANDIDATE_ID'] as const;
export const TIME_EXIT_RULES = ['BEFORE_EXPIRY', 'BEFORE_EX_DIVIDEND'] as const;
export const TimeExitRule = z.enum(TIME_EXIT_RULES);

export const SkeletonParameters = z
  .object({
    /** The marker the placement table asks for: this file belongs to the skeleton only. */
    skeleton_only: z.literal(true),
    schema_version: z.literal(1),
    note: z.string().min(1).max(2000),
    strategy: STRATEGY_NAME,
    /** Changed by hand with any change to the strategy's code (§6.2: the version covers code and parameters). */
    code_version: z.string().regex(/^[a-z][a-z0-9-]{0,63}\/[0-9]{1,6}$/),
    underlying: z.literal('SPY'),
    structure: z.literal('PUT_CREDIT_VERTICAL'),
    entry: z
      .object({
        days_to_expiry_min: z.int().min(1).max(60),
        days_to_expiry_max: z.int().min(1).max(60),
        /** The long strike is this many listed strikes below the short one. */
        width_listed_strikes: z.literal(1),
        quantity: z.literal('1'),
        /** The short strike is at most (1 − this) × the reference price. */
        short_strike_min_otm: decimalString('rate'),
        otm_reference: z.literal('UNDERLYING_BID'),
      })
      .strict(),
    rules_twin: z
      .object({
        short_delta_abs_min: decimalString('rate'),
        short_delta_abs_max: decimalString('rate'),
        width_max: PriceForm,
        credit_min: PriceForm,
        /** Exactly TIE_BREAKS, in that order; the readers refuse any other order. */
        tie_break: z.array(z.enum(TIE_BREAKS)).length(4),
      })
      .strict(),
    exits: z
      .object({
        profit_take_fraction: decimalString('rate'),
        profit_take_tick: PriceForm,
        profit_take_time_in_force: z.literal('GTC'),
        /** 15:30 ET on a 16:00 close; 30 minutes before an early close (MK-17, MK-18). */
        time_exit_minutes_before_close: z.literal(30),
        /** Exactly TIME_EXIT_RULES; the readers refuse any other list. */
        time_exit_rules: z.array(TimeExitRule).length(2),
      })
      .strict(),
    /** The values the owner has not ruled on yet, by key path. */
    pending_owner_ruling: z.array(z.string().min(1).max(120)).max(20),
  })
  .strict()
  .meta({ title: 'SkeletonParameters' });
export type SkeletonParameters = z.infer<typeof SkeletonParameters>;

/** A strategy as pinned at cycle admission: its name, version and parameter-file hash. */
export const StrategyPin = z
  .object({ name: STRATEGY_NAME, version: ContentIdText, parameters_hash: ContentIdText })
  .strict()
  .meta({ title: 'StrategyPin' });
export type StrategyPin = z.infer<typeof StrategyPin>;

/** The v0 IBKR fee row (IB-36), from the worker's configuration until Step 2d. */
export const FeeRow = z
  .object({ venue: z.literal('ibkr'), source: z.literal('IB-36'), per_contract: MoneyForm, per_order_minimum: MoneyForm })
  .strict()
  .meta({ title: 'FeeRow' });
export type FeeRow = z.infer<typeof FeeRow>;

// ---- Candidates --------------------------------------------------------------------------

export const CandidateLeg = z
  .object({ contract: ContractIdForm, side: Side, ratio: z.int().min(1).max(100), position_intent: PositionIntent })
  .strict()
  .meta({ title: 'CandidateLeg' });

/** The skip and rejection codes, stable once written (G13). */
export const CANDIDATE_SKIP_REASONS = [
  'CALENDAR_NOT_COVERED',
  'OUTSIDE_DAYS_TO_EXPIRY',
  'EX_DIVIDEND_NOT_COVERED',
  'NOT_AN_EXPIRY',
  'TIME_EXIT_ON_ENTRY_DAY',
  'NO_LOWER_STRIKE',
  'LEG_HELD',
  'LEG_IN_WORKING_ORDER',
  'QUOTE_UNAVAILABLE',
  'NO_CREDIT',
] as const;
export const RULES_REJECT_REASONS = ['DELTA_MISSING', 'DELTA_OUTSIDE_BAND', 'WIDTH_ABOVE_MAX', 'CREDIT_BELOW_MINIMUM'] as const;

export const Candidate = z
  .object({
    candidate_id: ContentIdText,
    structure: z.literal('PUT_CREDIT_VERTICAL'),
    underlying: z.literal('SPY'),
    expiry: DateText,
    days_to_expiry: z.int().min(0).max(366),
    /** The short leg first, then the long leg. */
    legs: z.array(CandidateLeg).length(2),
    quantity: QuantityText,
    /** The two strikes' difference, read from the strikes, never assumed. */
    width: PriceForm,
    net_price: z
      .object({ price_effect: z.literal('CREDIT'), mid: PriceForm, natural: PriceForm, strategy_bound: PriceForm })
      .strict(),
    short_delta: decimalString('rate').nullable(),
    long_delta: decimalString('rate').nullable(),
    risk: z
      .object({ max_loss: MoneyForm, max_profit: MoneyForm, break_even: PriceForm, net_delta: decimalString('rate').nullable() })
      .strict(),
    costs: z.object({ cost_round_trip: MoneyForm, half_spread_at_entry: MoneyForm, fee_source: z.literal('IB-36') }).strict(),
    exits: z
      .object({
        profit_take_limit: PriceForm,
        profit_take_time_in_force: z.literal('GTC'),
        time_exit_at: InstantText,
        time_exit_session: DateText,
        time_exit_rule: TimeExitRule,
      })
      .strict(),
    /** Inherited from the chain it is priced from (§4.3). */
    licence: z.literal('ALPACA_MSA'),
    plumbing_only: z.literal(true),
  })
  .strict()
  .meta({ title: 'Candidate' });
export type Candidate = z.infer<typeof Candidate>;

/** The CandidateSet (§4.4). Its id is contentId('granivan.candidate-set/1', set). */
export const CandidateSet = z
  .object({
    schema_version: z.literal(1),
    strategy: StrategyPin,
    snapshot_id: ContentIdText,
    entry_date: DateText,
    candidates: z.array(Candidate).max(2000),
    /** Every expiry or structure the generator did not propose, with its reason. */
    skipped: z
      .array(z.object({ expiry: DateText, short_strike: decimalString('price').nullable(), reason: z.enum(CANDIDATE_SKIP_REASONS) }).strict())
      .max(10000),
  })
  .strict()
  .meta({ title: 'CandidateSet' });
export type CandidateSet = z.infer<typeof CandidateSet>;

/** The rules twin's choice (§4.5: always present). */
export const RulesChoice = z
  .object({
    outcome: z.enum(['SELECTED', 'NO_TRADE']),
    candidate_id: ContentIdText.nullable(),
    no_trade_reason: nullableCode(['NO_CANDIDATE']),
    /** The candidates inside every rule, best first by the stated tie-break order. */
    eligible: z.array(ContentIdText).max(2000),
    rejected: z.array(z.object({ candidate_id: ContentIdText, reason: z.enum(RULES_REJECT_REASONS) }).strict()).max(2000),
  })
  .strict()
  .meta({ title: 'RulesChoice' });
export type RulesChoice = z.infer<typeof RulesChoice>;

// ---- py/quant's HTTP bodies --------------------------------------------------------------

export const QUANT_SKELETON_FUNCTION = 'skeleton.analyze' as const;

export const QuantSkeletonRequest = z
  .object({
    schema_version: z.literal(1),
    function: z.literal(QUANT_SKELETON_FUNCTION),
    strategy: StrategyPin,
    snapshot_id: ContentIdText,
    snapshot: Snapshot,
    fee_row: FeeRow,
  })
  .strict()
  .meta({ title: 'QuantSkeletonRequest' });
export type QuantSkeletonRequest = z.infer<typeof QuantSkeletonRequest>;

export const QuantSkeletonResponse = z
  .object({
    schema_version: z.literal(1),
    function: z.literal(QUANT_SKELETON_FUNCTION),
    strategy: StrategyPin,
    snapshot_id: ContentIdText,
    candidate_set_id: ContentIdText,
    candidate_set: CandidateSet,
    rules_choice: RulesChoice,
  })
  .strict()
  .meta({ title: 'QuantSkeletonResponse' });
export type QuantSkeletonResponse = z.infer<typeof QuantSkeletonResponse>;

export const QUANT_ERROR_CODES = ['QUANT_REQUEST_INVALID', 'STRATEGY_VERSION_MISMATCH', 'SNAPSHOT_ID_MISMATCH'] as const;
export const QuantError = z
  .object({ schema_version: z.literal(1), error: z.object({ code: z.enum(QUANT_ERROR_CODES), detail: z.string().max(512) }).strict() })
  .strict()
  .meta({ title: 'QuantError' });

// ---- The Proposal ------------------------------------------------------------------------

/** One model slot's answer as the Proposal records it (§4.5). In Phase 1 every slot is OFF and ABSENT (G46). */
export const ModelChoice = z
  .object({
    slot: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
    authority: z.enum(['OFF', 'SHADOW', 'VETO', 'SELECT']),
    answer: z.literal('ABSENT'),
    call_record_hashes: z.array(ContentIdText).max(0),
  })
  .strict()
  .meta({ title: 'ModelChoice' });

export const PROPOSAL_ORIGINS = ['rules', 'model', 'owner'] as const;
export const NO_TRADE_REASONS = ['NO_CANDIDATE', 'OWNER_ABSENT'] as const;

/** The Proposal (§4.5), sealed as the ledger record `analyzer.proposal` v1. */
export const Proposal = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    /** Who selected the candidate that goes forward (G45); every cycle record copies it. */
    origin: z.enum(PROPOSAL_ORIGINS),
    /** The job that ran the cycle, and when it was admitted. */
    cycle: z.object({ job_id: z.string().regex(/^[0-9a-f-]{36}$/), admitted_at: InstantText }).strict(),
    rules_choice: z.object({ candidate_id: ContentIdText.nullable(), no_trade_reason: nullableCode(NO_TRADE_REASONS) }).strict(),
    model_choices: z.array(ModelChoice).max(20),
    selected: z.object({ candidate_id: ContentIdText.nullable(), no_trade_reason: nullableCode(NO_TRADE_REASONS) }).strict(),
    references: z
      .object({
        strategy: StrategyPin,
        snapshot_id: ContentIdText,
        candidate_set_id: ContentIdText,
        library_chunks: z.array(ContentIdText).max(0),
      })
      .strict(),
    /**
     * The selected structure in plain terms (contract identity, `PUBLIC`), so a reader of the
     * record needs no blob: all null for NO_TRADE.
     */
    selected_structure: nullableCode(['PUT_CREDIT_VERTICAL']),
    selected_expiry: DateText.nullable(),
    selected_short_strike: decimalString('price').nullable(),
    selected_long_strike: decimalString('price').nullable(),
    /** Computed by code (the skeleton's one contract until the envelope of Step 1d), never by a model. */
    quantity: QuantityText.nullable(),
    plumbing_only: z.boolean(),
    /** An owner command's id for origin `owner` (§9.4, Step 8f2); null otherwise. */
    owner_command_id: z.string().regex(/^[0-9a-f-]{36}$/).nullable(),
  })
  .strict()
  .meta({ title: 'Proposal' });
export type Proposal = z.infer<typeof Proposal>;
