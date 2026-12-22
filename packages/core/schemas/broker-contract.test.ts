// Step 1a: the broker contract. The value forms accept what Money, Price and ContractId
// write and refuse what their parse refuses by shape; an order is limit-only, with no stop
// and no float anywhere; a leg carries a full ContractId with a broker id; every tool is in
// the classification table, and every pin is the content id of its definition.
// Step 1b: every market-data record carries src, feed, licence, quality, plumbing_only and
// its receipt time beside its event time (G17, G19).
// Step 1b0: the account's own records (account, position, order, execution) carry the
// licence class OWN, as a literal (item 7; §16).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ContractId } from '../src/contract-id.ts';
import { contentId } from '../src/content-id.ts';
import { ERROR_CODE_INFO } from '../src/errors.ts';
import { Money } from '../src/money.ts';
import { Price } from '../src/price.ts';
import {
  BROKER_TOOL_ERROR_CODES,
  BrokerOrder,
  ChainEntry,
  ContractIdForm,
  Execution,
  GetAccountOutput,
  GetMarketHoursOutput,
  LegContract,
  MoneyForm,
  OrderRequest,
  Position,
  PreviewOrderOutput,
  PriceForm,
  UnderlyingQuote,
} from './broker-contract.ts';
import { BROKER_TOOL_DEFINITION_DOMAIN, BROKER_TOOL_TABLE, BROKER_TOOLS_FORMAT } from './broker-tools.ts';
import { emitJsonSchema } from './emit.ts';
import { SCHEMAS } from './index.ts';
import { LICENCE_CLASSES } from './licence-class.ts';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const vectors = JSON.parse(readFileSync(path.join(ROOT, 'evals/money/vectors.json'), 'utf8')) as {
  money: { parse: { input: unknown; expected?: { amount: string; currency: string }; refused?: string }[] };
  price: { parse: { input: unknown; expected?: { currency: string; price: string }; refused?: string }[] };
  contract_id: { fixtures: { name: string; canonical: Record<string, unknown> }[] };
};
const asJson = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);

const XSP = vectors.contract_id.fixtures[0]?.canonical as Record<string, unknown>;
const withBroker = (c: Record<string, unknown>) => ({ ...c, broker_ids: { alpaca: 'XSP261218C00600000' } });

describe('the value forms match toCanonical and refuse what parse refuses by shape', () => {
  test('every money vector that parses is a MoneyForm, and its canonical form is too', () => {
    const accepted = vectors.money.parse.filter((v) => v.expected !== undefined);
    expect(accepted.length).toBeGreaterThan(3);
    for (const v of accepted) {
      const canonical = Money.parse(asJson(v.input)).toCanonical();
      expect([v.input, MoneyForm.safeParse(canonical).success]).toEqual([v.input, true]);
    }
  });

  test('every price vector that parses is a PriceForm', () => {
    for (const v of vectors.price.parse.filter((x) => x.expected !== undefined)) {
      expect([v.input, PriceForm.safeParse(Price.parse(asJson(v.input)).toCanonical()).success]).toEqual([v.input, true]);
    }
  });

  test('every ContractId fixture is a ContractIdForm, before and after a parse round trip', () => {
    expect(vectors.contract_id.fixtures.length).toBeGreaterThan(1);
    for (const f of vectors.contract_id.fixtures) {
      expect([f.name, ContractIdForm.safeParse(f.canonical).success]).toEqual([f.name, true]);
      expect([f.name, ContractIdForm.safeParse(ContractId.parse(f.canonical).toCanonical()).success]).toEqual([f.name, true]);
    }
  });

  test('a shape parse refuses, the form refuses: a missing key, an extra key, a number amount', () => {
    const missing = Object.fromEntries(Object.entries(XSP).filter(([k]) => k !== 'multiplier'));
    for (const bad of [missing, { ...XSP, extra: 1 }, { ...XSP, multiplier: { amount: 100, currency: 'USD' } }, { ...XSP, right: 'C' }]) {
      expect(() => ContractId.parse(bad)).toThrow();
      expect(ContractIdForm.safeParse(bad).success).toBe(false);
    }
    expect(MoneyForm.safeParse({ amount: '1.00' }).success).toBe(false);
    expect(PriceForm.safeParse({ currency: 'USD', price: 1.25 }).success).toBe(false);
  });

  test('a leg contract needs a broker id; a ContractId may have none', () => {
    expect((XSP['broker_ids'] as object) && Object.keys(XSP['broker_ids'] as object)).toEqual([]);
    expect(ContractIdForm.safeParse(XSP).success).toBe(true);
    expect(LegContract.safeParse(XSP).success).toBe(false);
    expect(LegContract.safeParse(withBroker(XSP)).success).toBe(true);
    expect(LegContract.safeParse({ ...XSP, broker_ids: { schwab: 'x' } }).success).toBe(false);
  });
});

const order = (over: Record<string, unknown> = {}) => ({
  account_ref: 'PA-TEST',
  client_order_id: 'c-1',
  order_type: 'LIMIT',
  legs: [
    { contract: withBroker(XSP), side: 'SELL', ratio: 1, position_intent: 'OPEN' },
    { contract: withBroker({ ...XSP, strike: { currency: 'USD', price: '595.000' } }), side: 'BUY', ratio: 1, position_intent: 'OPEN' },
  ],
  quantity: '1',
  net_limit: { currency: 'USD', price: '0.85' },
  price_effect: 'CREDIT',
  time_in_force: 'DAY',
  ...over,
});

describe('an order request is limit-only, with no stop and no float (G1, G5, OD-58)', () => {
  test('a well-formed two-leg limit order is accepted', () => {
    expect(OrderRequest.safeParse(order()).success).toBe(true);
  });

  test.each(['MARKET', 'STOP', 'STOP_LIMIT', 'TRAILING_STOP', 'limit', ''])('order_type %j is refused', (t) => {
    expect(OrderRequest.safeParse(order({ order_type: t })).success).toBe(false);
  });

  test.each([
    ['a stop price', { stop_price: { currency: 'USD', price: '1.00' } }],
    ['an order class', { order_class: 'bracket' }],
    ['a float net limit', { net_limit: { currency: 'USD', price: 0.85 } }],
    ['a net limit without its currency', { net_limit: { price: '0.85' } }],
    ['a numeric quantity', { quantity: 1 }],
    ['five legs', { legs: Array.from({ length: 5 }, () => order().legs[0]) }],
    ['no legs', { legs: [] }],
    ['a leg without a broker id', { legs: [{ ...order().legs[0], contract: XSP }] }],
    ['a time in force other than DAY or GTC', { time_in_force: 'IOC' }],
  ])('%s is refused', (_n, over) => {
    expect(OrderRequest.safeParse(order(over)).success).toBe(false);
  });

  test('no emitted contract schema has a stop, trigger or trailing field, or an order type but LIMIT', () => {
    const offending: string[] = [];
    const walk = (node: unknown, where: string): void => {
      if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${where}[${String(i)}]`));
      if (typeof node !== 'object' || node === null) return;
      const o = node as Record<string, unknown>;
      if (typeof o['properties'] === 'object' && o['properties'] !== null) {
        for (const key of Object.keys(o['properties'] as object)) if (/stop|trigger|trail/i.test(key)) offending.push(`${where}.${key}`);
        const ot = (o['properties'] as Record<string, unknown>)['order_type'] as Record<string, unknown> | undefined;
        if (ot !== undefined && ot['const'] !== 'LIMIT') offending.push(`${where}.order_type`);
      }
      for (const [k, v] of Object.entries(o)) walk(v, `${where}.${k}`);
    };
    for (const [stem, schema] of Object.entries(SCHEMAS)) if (stem.startsWith('broker-')) walk(emitJsonSchema(schema), stem);
    expect(offending).toEqual([]);
  });

  test('preview answers UNSUPPORTED as its own variant, never a zero margin', () => {
    const header = { broker: 'alpaca', as_of: '2026-12-12T15:00:00.000000Z' };
    expect(PreviewOrderOutput.safeParse({ status: 'UNSUPPORTED', ...header }).success).toBe(true);
    expect(PreviewOrderOutput.safeParse({ status: 'UNSUPPORTED', ...header, margin_delta: { amount: '0.00', currency: 'USD' } }).success).toBe(false);
  });
});

describe('every market-data record says where it came from and what it may be used for (G17, G19)', () => {
  const at = '2026-12-14T14:30:00.000000Z';
  const tags = { src: 'alpaca', feed: 'alpaca_indicative', licence: 'ALPACA_MSA', quality: 'indicative', plumbing_only: true, receipt_time: at };
  const quote = { currency: 'USD', bid: '1.10', ask: '1.20', bid_size: '5', ask_size: '7', quote_time: at };
  const entry = { contract: withBroker(XSP), ...quote, ...tags, delta: '-0.31', implied_volatility: '0.18' };

  test('a fully tagged chain entry and underlying quote are accepted', () => {
    expect(ChainEntry.safeParse(entry).success).toBe(true);
    expect(UnderlyingQuote.safeParse({ symbol: 'SPY', ...quote, ...tags, feed: 'alpaca_iex' }).success).toBe(true);
  });

  test.each(Object.keys(tags))('a chain entry without %s is refused', (key) => {
    const rest = Object.fromEntries(Object.entries(entry).filter(([k]) => k !== key));
    expect(ChainEntry.safeParse(rest).success).toBe(false);
  });

  test.each([
    ['an unknown licence class', { licence: 'ALPACA' }],
    ['an unknown feed', { feed: 'opra' }],
    ['an unknown quality', { quality: 'firm' }],
    ['a string plumbing flag', { plumbing_only: 'true' }],
    ['a receipt time that is not an instant', { receipt_time: '2026-12-14' }],
    ['a null receipt time', { receipt_time: null }],
  ])('%s is refused', (_n, change) => {
    expect(ChainEntry.safeParse({ ...entry, ...change }).success).toBe(false);
  });

  test.each(['ibkr_frozen', 'ibkr_delayed', 'ibkr_delayed_frozen'])('an IBKR %s quote is named, and stated stale with no prices (Step 1b0 item 3)', (feed) => {
    const ibkr = { src: 'ibkr', feed, licence: 'IBKR', quality: 'stale', plumbing_only: false, receipt_time: at };
    const none = { currency: 'USD', bid: null, ask: null, bid_size: null, ask_size: null, quote_time: null };
    expect(UnderlyingQuote.safeParse({ symbol: 'SPY', ...none, ...ibkr }).success).toBe(true);
  });

  test('the licence enum is the closed list of licence-class.ts, and the market hours carry src, licence and receipt time', () => {
    const schema = emitJsonSchema(ChainEntry) as { properties: { licence: unknown } };
    expect(JSON.stringify(schema.properties.licence)).toContain(JSON.stringify([...LICENCE_CLASSES]));
    const hours = { broker: 'alpaca', as_of: at, date: '2026-12-14', is_open: true, open: at, close: '2026-12-14T21:00:00.000000Z' };
    expect(GetMarketHoursOutput.safeParse(hours).success).toBe(false);
    expect(GetMarketHoursOutput.safeParse({ ...hours, src: 'alpaca', licence: 'ALPACA_MSA', receipt_time: at }).success).toBe(true);
  });
});

describe("the account's own records carry the licence class OWN (Step 1b0 item 7; §16)", () => {
  const at = '2026-12-14T14:30:00.000000Z';
  const usd = (amount: string) => ({ amount, currency: 'USD' });
  const contract = withBroker(XSP);
  const leg = { contract, side: 'SELL', ratio: 1, position_intent: 'OPEN' };
  const records = [
    [
      'an account',
      GetAccountOutput,
      { broker: 'ibkr', as_of: at, account_ref: 'paper-1', currency: 'USD', cash: usd('1'), net_liquidation: usd('1'), options_buying_power: usd('1'), options_level: null },
    ],
    ['a position', Position, { contract, quantity: '-1', average_price: { currency: 'USD', price: '1.25' } }],
    [
      'an order',
      BrokerOrder,
      {
        client_order_id: 'paper-1-x',
        broker_order_id: '17',
        status: 'NEW',
        legs: [leg],
        quantity: '1',
        filled_quantity: '0',
        net_limit: { currency: 'USD', price: '1.25' },
        price_effect: 'CREDIT',
        time_in_force: 'DAY',
        source: 'CLIENT',
        source_raw: null,
        submitted_at: at,
        updated_at: at,
      },
    ],
    [
      'an execution',
      Execution,
      {
        execution_id: 'e1',
        client_order_id: 'paper-1-x',
        broker_order_id: '17',
        contract,
        side: 'SELL',
        quantity: '1',
        price: { currency: 'USD', price: '1.25' },
        at,
        corrects_execution_id: null,
        commission: null,
      },
    ],
  ] as const;

  test.each(records)('%s with licence OWN is accepted', (_n, schema, value) => {
    expect(schema.safeParse({ ...value, licence: 'OWN' }).success).toBe(true);
  });

  test.each(records)('%s without its licence is refused', (_n, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });

  test.each(records)('%s of a market-data class (IBKR) is refused', (_n, schema, value) => {
    expect(schema.safeParse({ ...value, licence: 'IBKR' }).success).toBe(false);
  });
});

describe('the classification table and its pins', () => {
  const pins = JSON.parse(readFileSync(path.join(ROOT, 'packages/core/schemas/generated/broker-tools.json'), 'utf8')) as {
    format: string;
    domain: string;
    tools: { name: string; kind: string; status: string; definition_id: string; definition: { name: string; annotations: { readOnlyHint: unknown } } }[];
  };

  test('every tool is named once, with a schema for its input and output', () => {
    const names = BROKER_TOOL_TABLE.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of BROKER_TOOL_TABLE) {
      expect(Object.hasOwn(SCHEMAS, t.input)).toBe(true);
      expect(Object.hasOwn(SCHEMAS, t.output)).toBe(true);
    }
  });

  test('only the three order writes are writes', () => {
    expect(BROKER_TOOL_TABLE.filter((t) => t.kind === 'write').map((t) => t.name).sort()).toEqual(['cancel_order', 'place_order', 'replace_order']);
  });

  test('the pins file covers the table in order; each pin is APPROVED and the content id of its definition', () => {
    expect([pins.format, pins.domain]).toEqual([BROKER_TOOLS_FORMAT, BROKER_TOOL_DEFINITION_DOMAIN]);
    expect(pins.tools.map((t) => t.name)).toEqual(BROKER_TOOL_TABLE.map((t) => t.name));
    for (const t of pins.tools) {
      expect([t.name, t.status, contentId(BROKER_TOOL_DEFINITION_DOMAIN, t.definition)]).toEqual([t.name, 'APPROVED', t.definition_id]);
      expect([t.name, t.definition.annotations.readOnlyHint === true]).toEqual([t.name, t.kind === 'read']);
    }
  });

  test('every contract error code is an order-path code of the union', () => {
    for (const c of BROKER_TOOL_ERROR_CODES) expect([c, ERROR_CODE_INFO[c].orderPath]).toEqual([c, true]);
  });
});
