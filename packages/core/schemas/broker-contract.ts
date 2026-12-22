/**
 * The broker tool contract (Step 1a): one contract for every broker. Each broker service,
 * real or fake, serves exactly these tools over MCP; the Executor, the Validator and the
 * read clients call nothing else.
 *
 * Rules the schemas carry (architecture §6.4, G1, G5, OD-58):
 * - Every price and money field is a decimal string with its currency (G1); a quantity is
 *   Quantity's decimal string. No JSON number carries a price, money or a quantity.
 * - `order_type` is the literal `LIMIT`. There is no market order, no stop and no stop
 *   limit field anywhere (G5, OD-58); every object is strict, so an extra key such as
 *   `stop_price` or `order_class` is refused, never stripped.
 * - Every leg carries a full ContractId, multiplier and broker ids included; a leg's
 *   `broker_ids` names at least one broker, and the serving broker checks that its own
 *   entry is there (`BROKER_REQUEST_INVALID`).
 * - Every read answers with `as_of`, the instant the service read the broker, so a caller
 *   can refuse reads taken at different moments (the torn-snapshot fault).
 * - `preview_order` answers `UNSUPPORTED` where the broker has no preview (Alpaca, AL-7,
 *   OD-14): the caller treats margin as unknown, never as zero (G9).
 * - Every market-data record (a chain entry, an option or underlying quote, the market
 *   hours) carries where it came from and what it may be used for (G17, G19, §4.3, Step
 *   1b): `src` (the broker service that delivered it), `feed`, `licence`, `receipt_time`
 *   (when the service received it, from its injected clock) beside the event time
 *   `quote_time`, and for a quote `quality` and `plumbing_only`.
 * - The account's own records (the account, a position, an order, an execution) carry
 *   `licence: 'OWN'` (§16, Step 1b0 item 7): the class is fixed by what the record is, so
 *   the schema states it as a literal and a record of any other class is refused.
 *
 * The value forms match `Money`, `Price`, `Quantity` and `ContractId`'s `toCanonical()`
 * (src/money.ts, price.ts, quantity.ts, contract-id.ts): the schema checks the shape, and
 * `parse` still checks what JSON Schema cannot say (a strike's scale of 3, a positive
 * multiplier, the tick table's existence). broker-contract.test.ts holds the two together
 * on the shared vectors of evals/money.
 */
import { z } from 'zod';
import { CURRENCIES } from '../src/currency.ts';
import { decimalString } from './decimal.ts';
import { LicenceClass } from './licence-class.ts';

const INSTANT_TEXT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/;
const DATE_TEXT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/** An Instant's canonical text (src/instant.ts): six fraction digits and a Z. */
export const InstantText = z.string().regex(INSTANT_TEXT);
/** A CalendarDate's canonical text (src/instant.ts). */
export const DateText = z.string().regex(DATE_TEXT);
export const CurrencyCode = z.enum(CURRENCIES);

/** Money.toCanonical(): `{amount, currency}`. */
export const MoneyForm = z.object({ amount: decimalString('money'), currency: CurrencyCode }).strict().meta({ title: 'MoneyForm' });
/** Price.toCanonical(): `{currency, price}`. */
export const PriceForm = z.object({ currency: CurrencyCode, price: decimalString('price') }).strict().meta({ title: 'PriceForm' });
/** Quantity.toCanonical(): a decimal string; a contract count is whole (Quantity checks it). */
export const QuantityText = decimalString('quantity');

/** The broker names a ContractId's `broker_ids` may carry (contract-id.ts BROKER_NAME_RE). */
export const BROKER_NAMES = ['alpaca', 'ibkr'] as const;
export const BrokerName = z.enum(BROKER_NAMES);
const BROKER_ID = /^[\x21-\x7e]{1,64}$/;

const contractIdShape = {
  expiry: DateText,
  multiplier: MoneyForm,
  right: z.enum(['CALL', 'PUT']),
  root: z.string().regex(/^[A-Z0-9]{1,6}$/),
  settlement: z.enum(['CASH', 'PHYSICAL']),
  settlement_time: z.enum(['AM', 'PM']),
  strike: PriceForm,
  style: z.enum(['EUROPEAN', 'AMERICAN']),
  tick_table: z.object({ effective_from: DateText, name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/) }).strict(),
  underlying: z.string().regex(/^[A-Z0-9][A-Z0-9.]{0,15}$/),
};

/** ContractId.toCanonical(); `broker_ids` may be empty, as ContractId allows. */
export const ContractIdForm = z
  .object({ broker_ids: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,31}$/), z.string().regex(BROKER_ID)), ...contractIdShape })
  .strict()
  .meta({ title: 'ContractIdForm' });

/** A leg's contract: a full ContractId that names at least one broker's id. */
export const LegContract = z
  .object({
    // The refinement holds the Zod side; minProperties writes the same rule into the JSON
    // Schema the pydantic model and every MCP client read.
    broker_ids: z
      .partialRecord(BrokerName, z.string().regex(BROKER_ID))
      .refine((ids) => Object.keys(ids).length > 0, 'a leg names at least one broker id')
      .meta({ minProperties: 1 }),
    ...contractIdShape,
  })
  .strict()
  .meta({ title: 'LegContract' });

export const Side = z.enum(['BUY', 'SELL']);
export const PositionIntent = z.enum(['OPEN', 'CLOSE']);
export const TimeInForce = z.enum(['DAY', 'GTC']);
/** A net limit is a non-negative price; whether it is paid or received is `price_effect`, never a sign. */
export const PriceEffect = z.enum(['CREDIT', 'DEBIT']);
export const OrderStatus = z.enum([
  'NEW',
  'ACCEPTED',
  'PARTIALLY_FILLED',
  'FILLED',
  'PENDING_CANCEL',
  'CANCELED',
  'PENDING_REPLACE',
  'REPLACED',
  'REJECTED',
  'EXPIRED',
]);
/** Who sent the order: the client, or the broker on its own (AL-11: `alpaca::auto_liquidate` or `admin`). */
export const OrderSource = z.enum(['CLIENT', 'BROKER_LIQUIDATION', 'BROKER_ADMIN']);
const CLIENT_ORDER_ID = z.string().regex(/^[A-Za-z0-9_.:-]{1,64}$/);
const BROKER_ORDER_ID = z.string().regex(BROKER_ID);

/**
 * The licence class of the account's own records (§16: "The account's own orders, fills,
 * positions, fees and cash", cleared for every use). A literal, not LicenceClass: an
 * account, position, order or execution record is never another class (Step 1b0 item 7).
 */
export const OWN_LICENCE = 'OWN' as const;
const ownLicence = { licence: z.literal(OWN_LICENCE) };

export const Leg = z
  .object({
    contract: LegContract,
    side: Side,
    /** Leg ratio; the service reduces the ratios by their greatest common divisor (AL-5). */
    ratio: z.int().min(1).max(100),
    position_intent: PositionIntent,
  })
  .strict()
  .meta({ title: 'Leg' });

/** What a client asks a broker to place. */
export const OrderRequest = z
  .object({
    account_ref: z.string().min(1).max(64),
    client_order_id: CLIENT_ORDER_ID,
    order_type: z.literal('LIMIT'),
    legs: z.array(Leg).min(1).max(4),
    quantity: QuantityText,
    net_limit: PriceForm,
    price_effect: PriceEffect,
    time_in_force: TimeInForce,
  })
  .strict()
  .meta({ title: 'OrderRequest' });

/** An order as the broker reports it. */
export const BrokerOrder = z
  .object({
    client_order_id: CLIENT_ORDER_ID,
    broker_order_id: BROKER_ORDER_ID,
    status: OrderStatus,
    legs: z.array(Leg).min(1).max(4),
    quantity: QuantityText,
    filled_quantity: QuantityText,
    net_limit: PriceForm,
    price_effect: PriceEffect,
    time_in_force: TimeInForce,
    source: OrderSource,
    /** The broker's own word for the source, kept as received (`alpaca::auto_liquidate`), or null. */
    source_raw: z.string().max(64).nullable(),
    submitted_at: InstantText,
    updated_at: InstantText,
    ...ownLicence,
  })
  .strict()
  .meta({ title: 'BrokerOrder' });

const readHeader = { broker: BrokerName, as_of: InstantText };
const empty = z.object({}).strict();

// ---- Read tools -------------------------------------------------------------------------

export const GetAccountInput = empty.meta({ title: 'GetAccountInput' });
export const GetAccountOutput = z
  .object({
    ...readHeader,
    account_ref: z.string().min(1).max(64),
    currency: CurrencyCode,
    cash: MoneyForm,
    net_liquidation: MoneyForm,
    options_buying_power: MoneyForm,
    /** The broker's options trading level (AL-3), or null where the broker has none. */
    options_level: z.int().min(0).max(9).nullable(),
    ...ownLicence,
  })
  .strict()
  .meta({ title: 'GetAccountOutput' });

/** A position: its signed quantity and the average price the broker states for it. */
export const Position = z
  .object({ contract: ContractIdForm, quantity: QuantityText, average_price: PriceForm, ...ownLicence })
  .strict()
  .meta({ title: 'Position' });
export const GetPositionsInput = empty.meta({ title: 'GetPositionsInput' });
export const GetPositionsOutput = z.object({ ...readHeader, positions: z.array(Position) }).strict().meta({ title: 'GetPositionsOutput' });

export const GetOpenOrdersInput = empty.meta({ title: 'GetOpenOrdersInput' });
export const OrdersOutput = z.object({ ...readHeader, orders: z.array(BrokerOrder) }).strict();
export const GetOpenOrdersOutput = OrdersOutput.meta({ title: 'GetOpenOrdersOutput' });
export const GetCompletedOrdersInput = z.object({ since: InstantText }).strict().meta({ title: 'GetCompletedOrdersInput' });
export const GetCompletedOrdersOutput = OrdersOutput.meta({ title: 'GetCompletedOrdersOutput' });

/**
 * The feed that delivered a market-data record (§4.3's `src` examples name feeds; here
 * `src` names the delivering broker service and `feed` the feed). Closed: a new feed is
 * one more value, added with the step that first reads it.
 * - `alpaca_indicative`: Alpaca's free options feed, "not actual OPRA quotes" (AL-25).
 * - `alpaca_iex`: Alpaca's free equity feed, one exchange's quote, not the consolidated
 *   NBBO (AL-25, DV-10).
 * - `ibkr_realtime`: IBKR's real-time market data through the API (market data type 1).
 * - `ibkr_frozen`, `ibkr_delayed`, `ibkr_delayed_frozen`: IBKR's market data types 2, 3
 *   and 4. ibkr-read names what IBKR sent and refuses it: such a record is quality `stale`
 *   with null prices, and the Validator answers QUOTE_STALE (Step 1b0 item 3).
 */
export const MARKET_DATA_FEEDS = ['alpaca_indicative', 'alpaca_iex', 'ibkr_realtime', 'ibkr_frozen', 'ibkr_delayed', 'ibkr_delayed_frozen'] as const;
export const MarketDataFeed = z.enum(MARKET_DATA_FEEDS).meta({ title: 'MarketDataFeed' });
/**
 * A record's quality (§4.3). An indicative free-plan quote is `indicative`, never `ok`
 * (DV-13); a requested quote the source did not deliver is `unavailable`, with null prices.
 */
export const DATA_QUALITIES = ['ok', 'stale', 'unavailable', 'indicative'] as const;
export const DataQuality = z.enum(DATA_QUALITIES).meta({ title: 'DataQuality' });

/**
 * A quote's prices share one currency, so an absent bid or ask is a null decimal string
 * (a nullable object would be an undiscriminated union, which UI-25 refuses).
 * `quote_time` is the event time (when the venue or vendor says the quote was true);
 * `receipt_time` is when the serving broker service received it, from its injected clock
 * (G3, G17). `plumbing_only` is true for every record from an indicative source (§4.3,
 * G16): such a record may build a paper snapshot only and never sets a limit price or a
 * Validator check (DV-13, D39).
 */
const quoteFields = {
  currency: CurrencyCode,
  bid: decimalString('price').nullable(),
  ask: decimalString('price').nullable(),
  bid_size: QuantityText.nullable(),
  ask_size: QuantityText.nullable(),
  quote_time: InstantText.nullable(),
  src: BrokerName,
  feed: MarketDataFeed,
  licence: LicenceClass,
  quality: DataQuality,
  plumbing_only: z.boolean(),
  receipt_time: InstantText,
};

export const ChainEntry = z
  .object({
    contract: ContractIdForm,
    ...quoteFields,
    /** As the source states them, or null where the feed carries none (Step 1b probes the free plan). */
    delta: decimalString('rate').nullable(),
    implied_volatility: decimalString('iv').nullable(),
  })
  .strict()
  .meta({ title: 'ChainEntry' });
export const GetOptionChainInput = z.object({ underlying: z.string().regex(/^[A-Z0-9][A-Z0-9.]{0,15}$/), expiry: DateText }).strict().meta({ title: 'GetOptionChainInput' });
export const GetOptionChainOutput = z
  .object({ ...readHeader, underlying: z.string().min(1).max(16), expiry: DateText, entries: z.array(ChainEntry).max(2000) })
  .strict()
  .meta({ title: 'GetOptionChainOutput' });

export const OptionQuote = z.object({ contract: ContractIdForm, ...quoteFields }).strict().meta({ title: 'OptionQuote' });
export const UnderlyingQuote = z.object({ symbol: z.string().min(1).max(16), ...quoteFields }).strict().meta({ title: 'UnderlyingQuote' });
export const GetQuotesInput = z
  .object({ contracts: z.array(ContractIdForm).max(100), underlyings: z.array(z.string().regex(/^[A-Z0-9][A-Z0-9.]{0,15}$/)).max(20) })
  .strict()
  .meta({ title: 'GetQuotesInput' });
export const GetQuotesOutput = z
  .object({ ...readHeader, option_quotes: z.array(OptionQuote), underlying_quotes: z.array(UnderlyingQuote) })
  .strict()
  .meta({ title: 'GetQuotesOutput' });

/**
 * The broker's own id of each contract asked for, found by its terms (Step 1d's ruling of
 * 2026-12-22: a leg the Observer picked from Alpaca's chain carries no IBKR conId, and the
 * Validator asks ibkr-read for it before it quotes the leg). Each answer is the contract
 * asked for, in the same order, with the same terms and with the serving broker's id
 * added; a contract the broker does not list, or lists more than once, fails the read
 * (G18), never answers fewer contracts. A request that already names this broker's id
 * must name the id the broker gives for those terms (`BROKER_REQUEST_INVALID`).
 */
export const ResolveContractsInput = z.object({ contracts: z.array(ContractIdForm).min(1).max(8) }).strict().meta({ title: 'ResolveContractsInput' });
export const ResolveContractsOutput = z
  .object({ ...readHeader, contracts: z.array(LegContract).min(1).max(8) })
  .strict()
  .meta({ title: 'ResolveContractsOutput' });

/**
 * Assignment, exercise and expiry are activities, not order events (AL-16). The contract
 * carries option activities only; a broker's other activity types (fees, transfers) are
 * not part of it.
 */
export const ActivityType = z.enum(['ASSIGNMENT', 'EXERCISE', 'EXPIRY', 'OPTION_TRADE']);
export const Activity = z
  .object({
    activity_id: z.string().regex(BROKER_ID),
    type: ActivityType,
    /** The broker's own type code, kept as received (OPASN, OPEXC, OPEXP, OPTRD, …). */
    type_raw: z.string().min(1).max(32),
    contract: ContractIdForm,
    quantity: QuantityText,
    at: InstantText,
  })
  .strict()
  .meta({ title: 'Activity' });
export const GetActivitiesInput = z.object({ since: InstantText }).strict().meta({ title: 'GetActivitiesInput' });
export const GetActivitiesOutput = z.object({ ...readHeader, activities: z.array(Activity) }).strict().meta({ title: 'GetActivitiesOutput' });

/**
 * One execution; a correction is a new execution that names the one it corrects.
 * `commission` is the commission and fees the broker reported for this execution, keyed by
 * its execution id (IBKR's commission report, Step 1b2). It is absent where the broker has
 * not reported one: never a zero standing in for an absent report. Absent, not null: a
 * nullable object has no Swift mapping (UI-25, §4.1).
 */
export const Execution = z
  .object({
    execution_id: z.string().regex(BROKER_ID),
    client_order_id: CLIENT_ORDER_ID,
    broker_order_id: BROKER_ORDER_ID,
    contract: ContractIdForm,
    side: Side,
    quantity: QuantityText,
    price: PriceForm,
    at: InstantText,
    corrects_execution_id: z.string().regex(BROKER_ID).nullable(),
    commission: MoneyForm.optional(),
    ...ownLicence,
  })
  .strict()
  .meta({ title: 'Execution' });
/** The execution stream, read by cursor: `null` starts from the beginning of the day. */
export const GetExecutionsInput = z.object({ cursor: z.string().max(128).nullable() }).strict().meta({ title: 'GetExecutionsInput' });
export const GetExecutionsOutput = z
  .object({ ...readHeader, executions: z.array(Execution), next_cursor: z.string().max(128) })
  .strict()
  .meta({ title: 'GetExecutionsOutput' });

/** Orders at the broker whose client order id the caller's journal does not name. */
export const GetUntrackedOrdersInput = z.object({ known_client_order_ids: z.array(CLIENT_ORDER_ID).max(10000) }).strict().meta({ title: 'GetUntrackedOrdersInput' });
export const GetUntrackedOrdersOutput = OrdersOutput.meta({ title: 'GetUntrackedOrdersOutput' });

/**
 * Today's hours as the broker states them (§17 compares them with the session table). The
 * answer is market data too: `src`, `licence` and `receipt_time` say who delivered it,
 * what it may be used for and when the service received it (G17, G19).
 */
export const GetMarketHoursInput = z.object({ date: DateText }).strict().meta({ title: 'GetMarketHoursInput' });
export const GetMarketHoursOutput = z
  .object({
    ...readHeader,
    date: DateText,
    is_open: z.boolean(),
    open: InstantText.nullable(),
    close: InstantText.nullable(),
    src: BrokerName,
    licence: LicenceClass,
    receipt_time: InstantText,
  })
  .strict()
  .meta({ title: 'GetMarketHoursOutput' });

export const GetOrderInput = z.object({ client_order_id: CLIENT_ORDER_ID }).strict().meta({ title: 'GetOrderInput' });
export const OrderOutput = z.object({ ...readHeader, order: BrokerOrder }).strict();
export const GetOrderOutput = OrderOutput.meta({ title: 'GetOrderOutput' });

/** Margin and commission from the broker's own preview, or the literal UNSUPPORTED (OD-14). */
export const PreviewOrderInput = z.object({ order: OrderRequest }).strict().meta({ title: 'PreviewOrderInput' });
export const PreviewOrderOutput = z
  .discriminatedUnion('status', [
    z.object({ status: z.literal('UNSUPPORTED'), ...readHeader }).strict(),
    z.object({ status: z.literal('OK'), ...readHeader, margin_delta: MoneyForm, commission: MoneyForm }).strict(),
  ])
  .meta({ title: 'PreviewOrderOutput' });

// ---- Write tools ------------------------------------------------------------------------

export const PlaceOrderInput = z.object({ order: OrderRequest }).strict().meta({ title: 'PlaceOrderInput' });
export const PlaceOrderOutput = OrderOutput.meta({ title: 'PlaceOrderOutput' });
export const CancelOrderInput = z.object({ client_order_id: CLIENT_ORDER_ID }).strict().meta({ title: 'CancelOrderInput' });
export const CancelOrderOutput = OrderOutput.meta({ title: 'CancelOrderOutput' });
/** A replace names a new client order id; the broker either replaces in place or reports the new order. */
export const ReplaceOrderInput = z
  .object({ client_order_id: CLIENT_ORDER_ID, new_client_order_id: CLIENT_ORDER_ID, quantity: QuantityText, net_limit: PriceForm })
  .strict()
  .meta({ title: 'ReplaceOrderInput' });
export const ReplaceOrderOutput = OrderOutput.meta({ title: 'ReplaceOrderOutput' });

/**
 * The error body of a tool result with `isError: true`: a contract code and fixed text.
 *
 * What a write's error says about the send (Step 1b2; §4.8, §6.4): BROKER_REQUEST_INVALID,
 * BROKER_CLIENT_ORDER_ID_REUSED and the three GATEWAY_* codes are answered before anything
 * reached the broker (the order was not sent); BROKER_ORDER_REJECTED is the broker's own
 * status read back; BROKER_CALL_FAILED on a write means the request may have reached the
 * broker and its outcome is unknown: it is never read as "not sent" (G7, G8).
 * GATEWAY_RESTART_WINDOW: inside the gateway's configured daily restart window;
 * GATEWAY_NOT_STARTED and GATEWAY_UNHEALTHY: the session was down and the reconnect's
 * health check failed, before the first byte of the write.
 */
export const BROKER_TOOL_ERROR_CODES = [
  'BROKER_REQUEST_INVALID',
  'BROKER_CLIENT_ORDER_ID_REUSED',
  'BROKER_ORDER_NOT_FOUND',
  'BROKER_ORDER_REJECTED',
  'BROKER_CALL_FAILED',
  'GATEWAY_RESTART_WINDOW',
  'GATEWAY_NOT_STARTED',
  'GATEWAY_UNHEALTHY',
] as const;
export const BrokerToolError = z
  .object({ code: z.enum(BROKER_TOOL_ERROR_CODES), detail: z.string().max(512) })
  .strict()
  .meta({ title: 'BrokerToolError' });
