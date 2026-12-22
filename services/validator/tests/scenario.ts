// The Validator's test scenario (Step 1d): the dev stack's recorded day (2026-12-14, the SPY
// 575/570 put vertical expiring 2026-12-18, natural 0.15 at 10:00 ET) as a sealed Proposal,
// its snapshot (built by the worker's own snapshot assembler) and candidate set, and a broker
// re-read that agrees with it, so the baseline SIGNs. A case file changes one input, reseals
// the ids (`reseal`) and evaluates; every input is a plain JSON value it may edit.
//
// Baseline figures: NLV 25,075.00, options buying power 12,500.00, no position and no
// working order (the snapshot's and the broker's agree). The venue quote: 575 bid 0.68 ask
// 0.72, 570 bid 0.49 ask 0.53, so natural 0.15, far 0.23, mid 0.19, width 0.08. Maximum loss
// at the worst credit 0.15: (5.00 − 0.15) × 100 = 485.00, above 0.5% of NLV (125.37) and
// under the one-lot floor at 2% (501.50), so it passes as the narrowest one-lot spread.
import { Instant, candidateId, candidateSetId, snapshotId, systemClock, type Clock } from '@granivan/core';
import type { Candidate, CandidateSet, Proposal } from '@granivan/core/schemas/analyzer.ts';
import type { Snapshot } from '@granivan/core/schemas/snapshot.ts';
import { loadSkeleton } from '../../../apps/worker/src/analyzer/parameters.ts';
import { admitSession, assembleSnapshot } from '../../../apps/worker/src/observer/snapshot.ts';
import { IN_SESSION, SKELETON_PARAMETERS_FILE, devChain, devDay, devReconciledBody, devRecords, devSessionTable, devUnderlying } from '../../../tests/helpers/cycle.ts';
import { evaluate, type BrokerReread, type EvaluationContext, type ProposalInput, type Evaluation } from '../src/evaluate.ts';
import { policyOf } from '../src/policy.ts';
import { buildVenueQuote, type QuotesAnswer } from '../src/venue-quote.ts';
import { VALIDATOR_FIXTURE } from '../../../tests/helpers/runtime-config.ts';
import type { ValidatorConfig } from '@granivan/runtime';

type Json = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const ALIAS = 'paper-main';
export const RECORD_HASH = 'a'.repeat(64);
export const CHAIN_ID = '7f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
/** The process clock of a check: five seconds after the snapshot. */
export const NOW = IN_SESSION.plusMicros(5_000_000n);
export const RECEIVED = IN_SESSION.plusMicros(4_000_000n);
export const fixedClock = (at: Instant): Clock => ({ now: () => at, monotonicNs: () => systemClock.monotonicNs() });

const seed = (): Json => devDay()['seed'] as Json;
export const seedContract = (strike: string): Json =>
  clone(((seed()['chain'] as Json[]).find((e) => (e['contract'] as Json)['expiry'] === '2026-12-18' && ((e['contract'] as Json)['strike'] as Json)['price'] === strike) as Json)['contract'] as Json);

/** The validator section of the test configuration, as the start sequence maps it. */
export function testConfig(): ValidatorConfig {
  const at = (o: unknown, k: string): unknown => (o as Record<string, unknown>)[k];
  const n = (o: unknown, k: string): number => at(o, k) as number;
  const t = (o: unknown, k: string): string => at(o, k) as string;
  const v = VALIDATOR_FIXTURE('paper');
  const e = at(v, 'envelope');
  const p = at(v, 'policy');
  const r = at(v, 'ibkr_read');
  return {
    accountAlias: ALIAS,
    pollIntervalMs: n(v, 'poll_interval_ms'),
    batchLimit: n(v, 'batch_limit'),
    ticketTtlSeconds: n(v, 'ticket_ttl_s'),
    ibkrRead: { host: t(r, 'host'), port: n(r, 'port'), connectTimeoutMs: n(r, 'connect_timeout_ms'), callTimeoutMs: n(r, 'call_timeout_ms') },
    envelope: {
      perTradeMaxLossFraction: t(e, 'per_trade_max_loss_fraction'),
      oneLotFloorFraction: t(e, 'one_lot_floor_fraction'),
      dailyLossFraction: t(e, 'daily_loss_fraction'),
      openRiskFraction: t(e, 'open_risk_fraction'),
      drawdownFraction: t(e, 'drawdown_fraction'),
      maxStructures: n(e, 'max_structures'),
    },
    policy: {
      nlvToleranceFraction: t(p, 'nlv_tolerance_fraction'),
      snapshotMaxAgeSeconds: n(p, 'snapshot_max_age_s'),
      quoteMaxAgeMs: n(p, 'quote_max_age_ms'),
      spreadMax: t(p, 'spread_max'),
      limitBand: t(p, 'limit_band'),
      limitTick: t(p, 'limit_tick'),
      marginHouseFactor: t(p, 'margin_house_factor'),
      entryWindow: { afterOpenMinutes: n(p, 'entry_after_open_minutes'), beforeCloseMinutes: n(p, 'entry_before_close_minutes') },
    },
  };
}

/** Every input of one evaluation, as editable JSON, plus the context. */
export interface Scenario {
  proposal: Json;
  snapshot: Json;
  candidateSet: Json;
  account: Json;
  positions: Json[];
  openOrders: Json[];
  /** Per leg (short, long): the venue's quote. */
  quotes: { bid: string | null; ask: string | null; quality: string; receipt_time: string; licence: string }[];
  /** A re-read part forced to fail, by part name, with its code. */
  fail: Partial<Record<'account' | 'positions' | 'openOrders' | 'venueQuote', string>>;
  ctx: EvaluationContext;
  loadProblem: string | null;
}

export function baseline(alias: string = ALIAS): Scenario {
  const strategy = loadSkeleton(SKELETON_PARAMETERS_FILE);
  const body = { ...devReconciledBody(), positions: [], open_orders: [] };
  const inputs = {
    asOf: IN_SESSION,
    binding: 'paper' as const,
    accountAlias: alias,
    strategyName: strategy.pin.name,
    daysToExpiryMin: strategy.daysToExpiryMin,
    daysToExpiryMax: strategy.daysToExpiryMax,
    table: devSessionTable(),
  };
  const admitted = admitSession(inputs);
  const snapshot = assembleSnapshot(
    inputs,
    admitted,
    devRecords(body),
    admitted.expiries.map((e) => devChain(e.toString())),
    devUnderlying(),
  );
  const shortC = seedContract('575.000');
  const longC = seedContract('570.000');
  const candidate: Json = {
    candidate_id: '0'.repeat(64),
    structure: 'PUT_CREDIT_VERTICAL',
    underlying: 'SPY',
    expiry: '2026-12-18',
    days_to_expiry: 4,
    legs: [
      { contract: shortC, side: 'SELL', ratio: 1, position_intent: 'OPEN' },
      { contract: longC, side: 'BUY', ratio: 1, position_intent: 'OPEN' },
    ],
    quantity: '1',
    width: { currency: 'USD', price: '5.000' },
    net_price: { price_effect: 'CREDIT', mid: { currency: 'USD', price: '0.19' }, natural: { currency: 'USD', price: '0.15' }, strategy_bound: { currency: 'USD', price: '0.15' } },
    short_delta: '-0.15',
    long_delta: '-0.14',
    risk: { max_loss: { amount: '485.00', currency: 'USD' }, max_profit: { amount: '15.00', currency: 'USD' }, break_even: { currency: 'USD', price: '574.850' }, net_delta: '0.01' },
    costs: { cost_round_trip: { amount: '2.60', currency: 'USD' }, half_spread_at_entry: { amount: '4.00', currency: 'USD' }, fee_source: 'IB-36' },
    exits: {
      profit_take_limit: { currency: 'USD', price: '0.07' },
      profit_take_time_in_force: 'GTC',
      time_exit_at: '2026-12-17T20:30:00.000000Z',
      time_exit_session: '2026-12-17',
      time_exit_rule: 'BEFORE_EXPIRY',
    },
    licence: 'ALPACA_MSA',
    plumbing_only: true,
  };
  const candidateSet: Json = {
    schema_version: 1,
    strategy: strategy.pin,
    snapshot_id: '0'.repeat(64),
    entry_date: snapshot.entry_date,
    candidates: [candidate],
    skipped: [],
  };
  const proposal: Json = {
    schema_version: 1,
    binding: 'paper',
    account_alias: alias,
    origin: 'rules',
    cycle: { job_id: '0f1e2d3c-4b5a-4968-8776-655443322110', admitted_at: IN_SESSION.toString() },
    rules_choice: { candidate_id: null, no_trade_reason: null },
    model_choices: [],
    selected: { candidate_id: null, no_trade_reason: null },
    references: { strategy: strategy.pin, snapshot_id: '0'.repeat(64), candidate_set_id: '0'.repeat(64), library_chunks: [] },
    selected_structure: 'PUT_CREDIT_VERTICAL',
    selected_expiry: '2026-12-18',
    selected_short_strike: '575.000',
    selected_long_strike: '570.000',
    quantity: '1',
    plumbing_only: true,
    owner_command_id: null,
  };
  const acct = seed()['account'] as Json;
  return reseal({
    proposal,
    snapshot: clone(snapshot) as unknown as Json,
    candidateSet,
    account: { broker: 'ibkr', as_of: RECEIVED.toString(), ...clone(acct), options_level: null, licence: 'OWN' },
    positions: [],
    openOrders: [],
    quotes: [
      { bid: '0.68', ask: '0.72', quality: 'ok', receipt_time: RECEIVED.toString(), licence: 'IBKR' },
      { bid: '0.49', ask: '0.53', quality: 'ok', receipt_time: RECEIVED.toString(), licence: 'IBKR' },
    ],
    fail: {},
    ctx: { binding: 'paper', accountAlias: alias, now: NOW, tradingState: 'ACTIVE', inFlight: [], peakNlv: null, policy: policyOf(testConfig()) },
    loadProblem: null,
  });
}

/** Recomputes every id the inputs carry (candidate, candidate set, snapshot) after an edit. */
export function reseal(s: Scenario): Scenario {
  const set = s.candidateSet as unknown as CandidateSet;
  const sid = snapshotId(s.snapshot as unknown as Snapshot);
  for (const c of set.candidates as Candidate[]) {
    (c as { candidate_id: string }).candidate_id = candidateId(
      set.strategy.version,
      c.legs.map((l) => ({ contract: l.contract, ratio: l.ratio, side: l.side })),
    );
  }
  (set as { snapshot_id: string }).snapshot_id = sid;
  const p = s.proposal as unknown as Proposal;
  const chosen = set.candidates[0]?.candidate_id ?? null;
  (p as { selected: Proposal['selected'] }).selected = { candidate_id: chosen, no_trade_reason: null };
  (p as { rules_choice: Proposal['rules_choice'] }).rules_choice = { candidate_id: chosen, no_trade_reason: null };
  (p as { references: Proposal['references'] }).references = { ...p.references, snapshot_id: sid, candidate_set_id: candidateSetId(set) };
  return s;
}

/** The candidate's legs (short, long), editable. */
export const legsOf = (s: Scenario): Json[] => ((s.candidateSet['candidates'] as Json[])[0] as Json)['legs'] as Json[];
export const candidateOf = (s: Scenario): Json => (s.candidateSet['candidates'] as Json[])[0] as Json;

/** The re-read the evaluator is given. */
export function rereadOf(s: Scenario): BrokerReread {
  const answer: QuotesAnswer = {
    broker: 'ibkr',
    as_of: RECEIVED.toString(),
    option_quotes: legsOf(s).map((l, i) => {
      const q = s.quotes[i] ?? s.quotes[0];
      return {
        contract: l['contract'],
        currency: 'USD',
        bid: q?.bid ?? null,
        ask: q?.ask ?? null,
        bid_size: '10',
        ask_size: '10',
        quote_time: RECEIVED.toString(),
        src: 'ibkr',
        feed: 'ibkr_realtime',
        licence: q?.licence ?? 'IBKR',
        quality: q?.quality ?? 'ok',
        plumbing_only: false,
        receipt_time: q?.receipt_time ?? RECEIVED.toString(),
      };
    }),
    underlying_quotes: [],
  } as unknown as QuotesAnswer;
  const built = buildVenueQuote(
    legsOf(s).map((l) => ({ contract: l['contract'] as never, side: l['side'] as 'BUY' | 'SELL', ratio: l['ratio'] as number })),
    answer,
    RECEIVED,
  );
  const part = <T>(name: keyof Scenario['fail'], value: T) => (s.fail[name] !== undefined ? { ok: false as const, code: s.fail[name] } : { ok: true as const, value });
  return {
    account: part('account', s.account as never),
    positions: part('positions', { broker: 'ibkr', as_of: RECEIVED.toString(), positions: s.positions } as never),
    openOrders: part('openOrders', { broker: 'ibkr', as_of: RECEIVED.toString(), orders: s.openOrders } as never),
    venueQuote: s.fail.venueQuote !== undefined ? { ok: false, code: s.fail.venueQuote } : built.ok ? { ok: true, value: built.quote } : { ok: false, code: built.code },
    venueQuoteSha256: s.fail.venueQuote !== undefined ? null : 'b'.repeat(64),
  };
}

export function inputOf(s: Scenario): ProposalInput {
  return { chainId: CHAIN_ID, seq: 7n, recordHash: RECORD_HASH, proposal: s.proposal, snapshot: s.snapshot, candidateSet: s.candidateSet, loadProblem: s.loadProblem };
}

export function run(s: Scenario): Evaluation {
  return evaluate(inputOf(s), rereadOf(s), s.ctx);
}

/** Each check's outcome, by code. */
export function outcomes(e: Evaluation): Record<string, string> {
  return Object.fromEntries(e.verdict.checks.map((c) => [c.code, c.outcome]));
}

/** A held position of the dev day: the 590/585 put vertical (−1 at 2.15, +1 at 1.40). */
export function devPositions(): Json[] {
  return clone((seed()['positions'] as Json[]).map((p) => ({ ...p, licence: 'OWN' })));
}

/** A figure of one check. */
export function figure(e: Evaluation, code: string, name: string): string | null | undefined {
  return e.verdict.checks.find((c) => c.code === code)?.figures.find((f) => f.name === name)?.value;
}

/** The verdict refuses, lists `code` among its refusal codes, and no ticket is planned. */
export function expectRefused(e: Evaluation, code: string): void {
  expect(e.verdict.decision).toBe('REFUSE');
  expect(e.verdict.refusal_codes).toContain(code);
  expect(e.verdict.checks.find((c) => c.code === code)?.outcome).toBe('FAIL');
  expect(e.ticket).toBeNull();
}

/** The verdict signs: every check passed and a ticket is planned. */
export function expectSigned(e: Evaluation): void {
  expect(e.verdict.refusal_codes).toEqual([]);
  expect(e.verdict.checks.every((c) => c.outcome === 'PASS')).toBe(true);
  expect(e.verdict.decision).toBe('SIGN');
  expect(e.ticket).not.toBeNull();
}

/** Sets the account's NLV, the broker's and the snapshot's alike (the snapshot resealed). */
export function setNlv(s: Scenario, amount: string, snapshotAmount: string = amount): Scenario {
  (s.account['net_liquidation'] as Json)['amount'] = amount;
  (((s.snapshot['account'] as Json)['value'] as Json)['net_liquidation'] as Json)['amount'] = snapshotAmount;
  return reseal(s);
}

/** Holds `positions` at the broker and in the snapshot alike. */
export function hold(s: Scenario, positions: Json[]): Scenario {
  s.positions = clone(positions);
  (s.snapshot['positions'] as Json)['records'] = positions.map((p) => {
    const rest = clone(p);
    delete rest['licence'];
    return rest;
  });
  return reseal(s);
}

/** The short leg becomes the given dev-day strike of 2026-12-18, the candidate's numbers restated. */
export function withShortStrike(s: Scenario, strike: string, quote: { bid: string; ask: string }, stated: { width: string; natural: string; mid: string; maxLoss: string }): Scenario {
  legsOf(s)[0] = { ...legsOf(s)[0], contract: seedContract(strike) };
  const c = candidateOf(s);
  c['width'] = { currency: 'USD', price: stated.width };
  c['net_price'] = { price_effect: 'CREDIT', mid: { currency: 'USD', price: stated.mid }, natural: { currency: 'USD', price: stated.natural }, strategy_bound: { currency: 'USD', price: stated.natural } };
  (c['risk'] as Json)['max_loss'] = { amount: stated.maxLoss, currency: 'USD' };
  s.proposal['selected_short_strike'] = strike;
  const q = s.quotes[0];
  if (q !== undefined) {
    q.bid = quote.bid;
    q.ask = quote.ask;
  }
  return reseal(s);
}
