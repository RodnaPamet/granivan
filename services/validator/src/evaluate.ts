// The Validator v0 evaluator (Step 1d items 1 to 5; §6.3, G13, G14, G16, G19): one pure
// function from (the sealed Proposal and its inputs, the broker re-read, the envelope and
// policy, the trading state, the clock) to a Verdict and, when every check passes, the plan
// of the ticket to sign. It reads nothing and writes nothing; run.ts does the IO.
//
// Every check of VALIDATOR_CHECK_CODES runs, in that order, and records PASS, FAIL or
// UNTESTABLE. There is no early return: a check whose input is missing because an earlier
// check failed is UNTESTABLE with `blocked_by` naming that check (a missing input is never
// 0, never a pass). The decision is SIGN only when every check passes; refusal_codes lists
// every FAIL in check order.
//
// Every envelope limit and the buying-power check are computed from the broker re-read
// (NLV, buying power, positions, open orders), never from the snapshot (item 4); each limit
// is the fraction of NLV rounded DOWN to the cent, and a value passes when it is at most its
// limit. Maximum loss, quantity and price are recomputed here from the legs (arithmetic.ts,
// G14); what the proposer states is only compared.
import { ContractId, Dec, Instant, Money, Quantity, candidateId, candidateSetId, snapshotId, type Price, type TradingState } from '@granivan/core';
import { CandidateSet, Proposal, type Candidate } from '@granivan/core/schemas/analyzer.ts';
import type { GetAccountOutput, GetOpenOrdersOutput, GetPositionsOutput, Leg } from '@granivan/core/schemas/broker-contract.ts';
import { Snapshot } from '@granivan/core/schemas/snapshot.ts';
import { VALIDATOR_CHECK_CODES, Verdict, type CheckResult, type TicketBody, type ValidatorCheckCode, type VenueQuote } from '@granivan/core/schemas/validator.ts';
import type { z } from 'zod';
import { combinationMaxLoss, limitOf, payoffMaxLoss, premiumOf, requiredBuyingPower, uncoveredShort, type ArithmeticLeg, type MaxLossResult, type Usd } from './arithmetic.ts';
import { usdPrice, type ValidatorPolicy } from './policy.ts';
import { identityOf } from './venue-quote.ts';

// ---- Inputs ------------------------------------------------------------------------------

export type ReadPart<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: string };

/** The signer's own re-read from ibkr-read (item 4): account, positions, open orders, quotes. */
export interface BrokerReread {
  readonly account: ReadPart<z.infer<typeof GetAccountOutput>>;
  readonly positions: ReadPart<z.infer<typeof GetPositionsOutput>>;
  readonly openOrders: ReadPart<z.infer<typeof GetOpenOrdersOutput>>;
  readonly venueQuote: ReadPart<VenueQuote>;
  /** The sha256 of the VenueQuote's canonical bytes (stored in vendor_blob_ibkr), or null. */
  readonly venueQuoteSha256: string | null;
}

/** The sealed Proposal and what it names, as loaded (inputs.ts); a load problem is SCHEMA_INVALID. */
export interface ProposalInput {
  readonly chainId: string;
  readonly seq: bigint;
  readonly recordHash: string;
  readonly proposal: unknown;
  readonly snapshot: unknown;
  readonly candidateSet: unknown;
  /** Why a blob could not be loaded, or null. */
  readonly loadProblem: string | null;
}

export interface EvaluationContext {
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  /** The process clock (the replay clock on the dev stack, G3); expiries use the database clock, in run.ts. */
  readonly now: Instant;
  readonly tradingState: TradingState;
  /** The unexpired, unconsumed tickets' reservations by the database clock; null when the read was cut short. */
  readonly inFlight: readonly Money<Usd>[] | null;
  /** The highest NLV the signer has re-read for the account before, or null. */
  readonly peakNlv: Money<Usd> | null;
  readonly policy: ValidatorPolicy;
}

/** The ticket body less what run.ts adds under the account lock (account id, verdict id, expiry, nonce). */
export type TicketPlan = Omit<TicketBody, 'account_id' | 'verdict_id' | 'expires_at' | 'nonce'>;

export interface Evaluation {
  readonly verdict: Verdict;
  readonly ticket: TicketPlan | null;
  /** The re-read NLV in minor units (the drawdown's peak for later verdicts), or null. */
  readonly brokerNlvMinor: bigint | null;
}

// ---- Helpers -----------------------------------------------------------------------------

type Figures = CheckResult['figures'];
const fig = (name: string, value: string | null): Figures[number] => ({ name, value: value === null ? null : value.slice(0, 200) });
const money = (m: Money<Usd> | null): string | null => (m === null ? null : m.amount());

const usd = (form: { amount: string; currency: string }): Money<Usd> => Money.parseAs('USD', form);
const contractOf = (json: unknown): ContractId<Usd> => ContractId.parseAs('USD', json);

function quantityOf(text: string): Quantity<'CONTRACT'> {
  return Quantity.parse('CONTRACT', text);
}

interface Parsed {
  readonly proposal: Proposal;
  readonly snapshot: Snapshot;
  readonly set: CandidateSet;
  readonly candidate: Candidate;
  readonly legs: readonly ArithmeticLeg[];
  readonly quantity: Quantity<'CONTRACT'>;
}

function parseInputs(input: ProposalInput, ctx: EvaluationContext): { parsed: Parsed | null; problems: string[]; proposal: Proposal | null } {
  const problems: string[] = [];
  const p = Proposal.safeParse(input.proposal);
  if (!p.success) return { parsed: null, problems: ['the Proposal fails its schema'], proposal: null };
  const proposal = p.data;
  if (proposal.binding !== ctx.binding) problems.push('the Proposal is of the other binding');
  if (proposal.account_alias !== ctx.accountAlias) problems.push('the Proposal names another account');
  if (proposal.selected.candidate_id === null) problems.push('the Proposal selects no candidate');
  if (proposal.quantity === null) problems.push('the Proposal states no quantity');
  if (input.loadProblem !== null) problems.push(input.loadProblem);
  const s = Snapshot.safeParse(input.snapshot);
  const c = CandidateSet.safeParse(input.candidateSet);
  if (input.loadProblem === null && !s.success) problems.push('the snapshot fails its schema');
  if (input.loadProblem === null && !c.success) problems.push('the candidate set fails its schema');
  if (!s.success || !c.success || problems.length > 0) return { parsed: null, problems, proposal };
  const snapshot = s.data;
  const set = c.data;
  if (snapshotId(snapshot) !== proposal.references.snapshot_id) problems.push('the snapshot is not the one the Proposal names');
  if (candidateSetId(set) !== proposal.references.candidate_set_id) problems.push('the candidate set is not the one the Proposal names');
  if (set.snapshot_id !== proposal.references.snapshot_id) problems.push('the candidate set was built from another snapshot');
  if (snapshot.binding !== ctx.binding || snapshot.account_alias !== ctx.accountAlias) problems.push('the snapshot is of another binding or account');
  const hits = set.candidates.filter((x) => x.candidate_id === proposal.selected.candidate_id);
  const candidate = hits[0];
  if (hits.length !== 1 || candidate === undefined) {
    problems.push('the selected candidate is not in the candidate set once');
    return { parsed: null, problems, proposal };
  }
  if (candidateId(set.strategy.version, candidate.legs.map((l) => ({ contract: l.contract, ratio: l.ratio, side: l.side }))) !== candidate.candidate_id) {
    problems.push('the candidate id is not the content id of its legs');
  }
  if (set.strategy.version !== proposal.references.strategy.version) problems.push('the candidate set is of another strategy version');
  let legs: ArithmeticLeg[] = [];
  let quantity: Quantity<'CONTRACT'> | null = null;
  try {
    legs = candidate.legs.map((l) => ({ contract: contractOf(l.contract), side: l.side, ratio: l.ratio }));
    quantity = quantityOf(proposal.quantity ?? candidate.quantity);
    if (quantity.sign() <= 0) problems.push('the quantity is not positive');
  } catch {
    problems.push('a leg or the quantity does not parse');
  }
  if (problems.length > 0 || quantity === null) return { parsed: null, problems, proposal };
  return { parsed: { proposal, snapshot, set, candidate, legs, quantity }, problems, proposal };
}

/** A multiset of keys, sorted, for comparing two lists. */
const bag = (keys: readonly string[]): string => JSON.stringify([...keys].sort());

const legKey = (l: { contract: unknown; side: string; ratio: number; position_intent: string }): string =>
  `${identityOf(l.contract as { broker_ids: Record<string, string> })}|${l.side}|${String(l.ratio)}|${l.position_intent}`;

/** The working orders that open risk: any leg with position intent OPEN. */
const isOpening = (legs: readonly z.infer<typeof Leg>[]): boolean => legs.some((l) => l.position_intent === 'OPEN');

// ---- The evaluator -----------------------------------------------------------------------

export function evaluate(input: ProposalInput, reread: BrokerReread, ctx: EvaluationContext): Evaluation {
  const P = ctx.policy;
  const results = new Map<ValidatorCheckCode, CheckResult>();
  const put = (code: ValidatorCheckCode, outcome: CheckResult['outcome'], figures: Figures, blockedBy: ValidatorCheckCode | null = null) => {
    results.set(code, { code, outcome, blocked_by: blockedBy, figures: figures.slice(0, 24) });
  };
  /** The first prerequisite that did not pass, or null. */
  const blocker = (...deps: ValidatorCheckCode[]): ValidatorCheckCode | null => deps.find((d) => results.get(d)?.outcome !== 'PASS') ?? null;
  const untestable = (code: ValidatorCheckCode, by: ValidatorCheckCode) => put(code, 'UNTESTABLE', [], by);

  const { parsed, problems, proposal } = parseInputs(input, ctx);
  const account = reread.account.ok ? reread.account.value : null;
  const nlv = account === null ? null : usd(account.net_liquidation);
  const buyingPower = account === null ? null : usd(account.options_buying_power);
  const positions = reread.positions.ok ? reread.positions.value.positions : null;
  const orders = reread.openOrders.ok ? reread.openOrders.value.orders : null;
  const vq = reread.venueQuote.ok ? reread.venueQuote.value : null;

  // 1. SCHEMA_INVALID
  put('SCHEMA_INVALID', problems.length === 0 && parsed !== null ? 'PASS' : 'FAIL', problems.map((p, i) => fig(`problem_${String(i + 1)}`, p)));

  // 2. LICENCE_NOT_CLEARED (G19): the snapshot's market fields are ALPACA_MSA, cleared for a
  // decision only under the PAPER plumbing exception (G16); the venue quote must be IBKR; the
  // account's own records are OWN by their schema.
  {
    const by = blocker('SCHEMA_INVALID');
    if (by !== null || parsed === null) untestable('LICENCE_NOT_CLEARED', by ?? 'SCHEMA_INVALID');
    else {
      const s = parsed.snapshot;
      const market = new Set<string>([s.underlying.licence, ...s.chain.flatMap((c) => c.entries.map((e) => e.licence)), parsed.candidate.licence]);
      const f: Figures = [fig('snapshot_market_licences', [...market].sort().join(','))];
      let ok = true;
      for (const l of market) {
        if (l === 'ALPACA_MSA' && !(ctx.binding === 'paper' && s.plumbing_only)) ok = false;
        if (l !== 'ALPACA_MSA' && l !== 'IBKR') ok = false;
      }
      if (vq !== null) {
        const venue = new Set(vq.legs.map((l) => `${l.src}:${l.licence}`));
        f.push(fig('venue_quote_licences', [...venue].sort().join(',')));
        if (vq.legs.some((l) => l.licence !== 'IBKR' || l.src !== 'ibkr')) ok = false;
      }
      put('LICENCE_NOT_CLEARED', ok ? 'PASS' : 'FAIL', f);
    }
  }

  // 3. DATA_NOT_DECISION_GRADE (G16): at LIVE only a decision-grade, non-plumbing snapshot decides.
  {
    const by = blocker('SCHEMA_INVALID');
    if (by !== null || parsed === null) untestable('DATA_NOT_DECISION_GRADE', by ?? 'SCHEMA_INVALID');
    else {
      const s = parsed.snapshot;
      const plumbing = s.plumbing_only || parsed.proposal.plumbing_only || parsed.candidate.plumbing_only;
      const fail = ctx.binding === 'live' && (!s.decision_grade || plumbing);
      put('DATA_NOT_DECISION_GRADE', fail ? 'FAIL' : 'PASS', [fig('binding', ctx.binding), fig('decision_grade', String(s.decision_grade)), fig('plumbing_only', String(plumbing))]);
    }
  }

  // 4. SNAPSHOT_STALE: the snapshot is older (or newer) than the policy allows by the clock.
  {
    const by = blocker('SCHEMA_INVALID');
    if (by !== null || parsed === null) untestable('SNAPSHOT_STALE', by ?? 'SCHEMA_INVALID');
    else {
      const age = ctx.now.microsSince(Instant.parse(parsed.snapshot.as_of));
      const fail = age > P.snapshotMaxAgeMicros || age < -P.snapshotMaxAgeMicros;
      put('SNAPSHOT_STALE', fail ? 'FAIL' : 'PASS', [fig('snapshot_as_of', parsed.snapshot.as_of), fig('age_ms', (age / 1000n).toString()), fig('max_age_ms', (P.snapshotMaxAgeMicros / 1000n).toString())]);
    }
  }

  // 5. BROKER_READ_FAILED: any part of the re-read failed.
  {
    const parts: [string, ReadPart<unknown>][] = [
      ['account', reread.account],
      ['positions', reread.positions],
      ['open_orders', reread.openOrders],
      ['venue_quote', reread.venueQuote],
    ];
    const failed = parts.filter(([, r]) => !r.ok);
    put(
      'BROKER_READ_FAILED',
      failed.length === 0 ? 'PASS' : 'FAIL',
      failed.map(([n, r]) => fig(n, r.ok ? null : r.code)),
    );
  }

  // 6. SNAPSHOT_DISAGREES_WITH_BROKER: positions, orders or legs differ, or NLV beyond tolerance.
  {
    const by = blocker('SCHEMA_INVALID', 'BROKER_READ_FAILED');
    if (by !== null || parsed === null || nlv === null || positions === null || orders === null || vq === null) untestable('SNAPSHOT_DISAGREES_WITH_BROKER', by ?? 'BROKER_READ_FAILED');
    else {
      const s = parsed.snapshot;
      const f: Figures = [];
      const snapPos = bag(s.positions.records.map((p) => `${identityOf(p.contract)}|${Dec.parse(p.quantity).toString()}`));
      const brokerPos = bag(positions.map((p) => `${identityOf(p.contract)}|${Dec.parse(p.quantity).toString()}`));
      const ordKey = (o: { client_order_id: string; quantity: string; legs: readonly z.infer<typeof Leg>[] }) =>
        `${o.client_order_id}|${Dec.parse(o.quantity).toString()}|${bag(o.legs.map(legKey))}`;
      const snapOrd = bag(s.open_orders.records.map(ordKey));
      const brokerOrd = bag(orders.map(ordKey));
      const legsAgree =
        vq.legs.length === parsed.candidate.legs.length &&
        parsed.candidate.legs.every((l, i) => {
          const v = vq.legs[i];
          return v !== undefined && identityOf(v.contract) === identityOf(l.contract) && v.side === l.side && v.ratio === l.ratio;
        });
      const snapNlv = usd(s.account.value.net_liquidation);
      const diff = snapNlv.minus(nlv).abs();
      const tolerance = limitOf(nlv, P.nlvToleranceFraction);
      const nlvOk = nlv.sign() > 0 && diff.compare(tolerance) <= 0;
      if (snapPos !== brokerPos) f.push(fig('positions', 'differ'));
      if (snapOrd !== brokerOrd) f.push(fig('open_orders', 'differ'));
      if (!legsAgree) f.push(fig('legs', 'differ'));
      f.push(fig('snapshot_nlv', snapNlv.amount()), fig('broker_nlv', nlv.amount()), fig('nlv_difference', diff.amount()), fig('nlv_tolerance', tolerance.amount()));
      put('SNAPSHOT_DISAGREES_WITH_BROKER', snapPos === brokerPos && snapOrd === brokerOrd && legsAgree && nlvOk ? 'PASS' : 'FAIL', f);
    }
  }

  // The venue quote's fitness (QUOTE_STALE's rule), read early: the envelope's worst credit.
  const quoteProblems: string[] = [];
  if (vq !== null) {
    for (const [i, l] of vq.legs.entries()) {
      const ok = l.quality === 'ok' || (l.quality === 'indicative' && ctx.binding === 'paper');
      if (!ok) quoteProblems.push(`leg ${String(i + 1)} quality ${l.quality}`);
      if (l.bid === null || l.ask === null) quoteProblems.push(`leg ${String(i + 1)} has no bid or ask`);
      const age = ctx.now.microsSince(Instant.parse(l.receipt_time));
      if (age > P.quoteMaxAgeMicros) quoteProblems.push(`leg ${String(i + 1)} is ${(age / 1000n).toString()} ms old`);
    }
    if (vq.combination.natural === null) quoteProblems.push('the combination has no natural price');
  }
  const quoteFit = vq !== null && quoteProblems.length === 0;
  const natural = quoteFit && vq.combination.natural !== null ? usdPrice(vq.combination.natural) : null;
  const far = quoteFit && vq.combination.far !== null ? usdPrice(vq.combination.far) : null;
  const mid = quoteFit && vq.combination.mid !== null ? usdPrice(vq.combination.mid) : null;
  // The worst credit the order may take: the venue's natural when the quote is fit and a
  // credit, else no credit at all (the conservative bound, recorded as such).
  const worstCredit: Price<Usd> = natural !== null && natural.sign() > 0 ? natural : usdPrice('0');

  // 7. ARITHMETIC_MISMATCH (G14): width, natural credit, maximum loss, quantity, strikes.
  let tradeLoss: MaxLossResult | null = null;
  {
    const by = blocker('SCHEMA_INVALID');
    if (by !== null || parsed === null) untestable('ARITHMETIC_MISMATCH', by ?? 'SCHEMA_INVALID');
    else {
      const c = parsed.candidate;
      const f: Figures = [];
      const bad: string[] = [];
      const short = c.legs.find((l) => l.side === 'SELL');
      const long = c.legs.find((l) => l.side === 'BUY');
      const shortStrike = short === undefined ? null : usdPrice(short.contract.strike.price);
      const longStrike = long === undefined ? null : usdPrice(long.contract.strike.price);
      if (shortStrike !== null && longStrike !== null) {
        const width = shortStrike.minus(longStrike).abs();
        f.push(fig('width', width.text()));
        if (!width.equals(usdPrice(c.width.price))) bad.push('width');
      }
      // The natural credit from the snapshot's own chain quotes: SELL bids less BUY asks.
      const entries = new Map(parsed.snapshot.chain.flatMap((sl) => sl.entries.map((e) => [identityOf(e.contract), e] as const)));
      let snapNatural: Price<Usd> | null = usdPrice('0');
      for (const l of c.legs) {
        const e = entries.get(identityOf(l.contract));
        const px = e === undefined ? null : l.side === 'SELL' ? e.bid : e.ask;
        if (px === null || snapNatural === null) {
          snapNatural = null;
          continue;
        }
        const leg = usdPrice(px).times(Dec.fromInteger(BigInt(l.ratio)), usdPrice(px).scale, 'HALF_EVEN');
        snapNatural = l.side === 'SELL' ? snapNatural.plus(leg) : snapNatural.minus(leg);
      }
      f.push(fig('snapshot_natural', snapNatural === null ? null : snapNatural.text()), fig('stated_natural', c.net_price.natural.price));
      if (snapNatural === null || !snapNatural.equals(usdPrice(c.net_price.natural.price))) bad.push('natural');
      const stated = combinationMaxLoss(parsed.legs, parsed.quantity, usdPrice(c.net_price.natural.price));
      f.push(fig('recomputed_max_loss', stated.kind === 'BOUNDED' ? stated.maxLoss.amount() : null), fig('stated_max_loss', c.risk.max_loss.amount));
      if (stated.kind === 'BOUNDED' && !stated.maxLoss.equals(usd(c.risk.max_loss))) bad.push('max_loss');
      const p = parsed.proposal;
      if (p.quantity === null || !quantityOf(c.quantity).equals(parsed.quantity)) bad.push('quantity');
      if (p.selected_expiry !== c.expiry || c.legs.some((l) => l.contract.expiry !== c.expiry)) bad.push('expiry');
      if (
        p.selected_short_strike === null ||
        p.selected_long_strike === null ||
        shortStrike === null ||
        longStrike === null ||
        !usdPrice(p.selected_short_strike).equals(shortStrike) ||
        !usdPrice(p.selected_long_strike).equals(longStrike)
      ) {
        bad.push('strikes');
      }
      tradeLoss = combinationMaxLoss(parsed.legs, parsed.quantity, worstCredit);
      f.push(fig('worst_credit', worstCredit.text()), fig('max_loss_at_worst_credit', tradeLoss.kind === 'BOUNDED' ? tradeLoss.maxLoss.amount() : null));
      if (tradeLoss.kind === 'BOUNDED' && tradeLoss.maxLoss.sign() <= 0) bad.push('max_loss_not_positive');
      if (bad.length > 0) f.unshift(fig('mismatched', bad.join(',')));
      put('ARITHMETIC_MISMATCH', bad.length === 0 ? 'PASS' : 'FAIL', f);
    }
  }

  // 8. NOT_DEFINED_RISK: every short leg covered by a long leg of the same right and expiry.
  {
    const by = blocker('SCHEMA_INVALID');
    if (by !== null || parsed === null) untestable('NOT_DEFINED_RISK', by ?? 'SCHEMA_INVALID');
    else {
      const why = uncoveredShort(parsed.legs) ?? (tradeLoss !== null && (tradeLoss as MaxLossResult).kind === 'UNBOUNDED' ? (tradeLoss as { reason: string }).reason : null);
      put('NOT_DEFINED_RISK', why === null ? 'PASS' : 'FAIL', why === null ? [] : [fig('uncovered', why)]);
    }
  }

  // The re-read book: open structures (positions grouped by underlying and expiry, marked at
  // their maximum loss: OD-53's v0 mark) and the working opening orders.
  const groups = new Map<string, { contract: ContractId<Usd>; count: bigint; premium: Money<Usd> }[]>();
  let bookProblem: string | null = null;
  if (positions !== null) {
    try {
      for (const p of positions) {
        const contract = contractOf(p.contract);
        const count = quantityOf(p.quantity).count;
        if (count === 0n) continue;
        const premium = premiumOfPosition(contract, count, usdPrice(p.average_price.price));
        const key = `${contract.underlying}|${contract.expiry.toString()}`;
        groups.set(key, [...(groups.get(key) ?? []), { contract, count, premium }]);
      }
    } catch {
      bookProblem = 'a position does not parse';
    }
  }
  let openLoss: Money<Usd> | null = Money.zero('USD');
  for (const g of groups.values()) {
    const premium = g.reduce((a, x) => a.plus(x.premium), Money.zero('USD'));
    const r = payoffMaxLoss(
      g.map((x) => ({ contract: x.contract, count: x.count })),
      premium,
    );
    if (r.kind === 'UNBOUNDED' || openLoss === null) {
      openLoss = null;
      bookProblem ??= `an open structure has no bounded loss: ${r.kind === 'UNBOUNDED' ? r.reason : ''}`;
    } else openLoss = openLoss.plus(r.maxLoss);
  }
  const workingOpening = orders === null ? [] : orders.filter((o) => isOpening(o.legs));
  let workingLoss: Money<Usd> | null = Money.zero('USD');
  for (const o of workingOpening) {
    try {
      const remaining = quantityOf(o.quantity).minus(quantityOf(o.filled_quantity));
      if (remaining.sign() <= 0) continue;
      const legs = o.legs.map((l) => ({ contract: contractOf(l.contract), side: l.side, ratio: l.ratio }));
      const net = usdPrice(o.net_limit.price);
      const r = combinationMaxLoss(legs, remaining, o.price_effect === 'CREDIT' ? net : net.negated());
      if (r.kind === 'UNBOUNDED' || workingLoss === null) {
        workingLoss = null;
        bookProblem ??= `a working order has no bounded loss: ${r.kind === 'UNBOUNDED' ? r.reason : ''}`;
      } else workingLoss = workingLoss.plus(r.maxLoss);
    } catch {
      workingLoss = null;
      bookProblem ??= 'a working order does not parse';
    }
  }
  const inFlightLoss = ctx.inFlight === null ? null : ctx.inFlight.reduce((a, m) => a.plus(m), Money.zero('USD'));
  const envelopeDeps: ValidatorCheckCode[] = ['SCHEMA_INVALID', 'BROKER_READ_FAILED', 'NOT_DEFINED_RISK'];
  const thisLoss = tradeLoss !== null && (tradeLoss as MaxLossResult).kind === 'BOUNDED' ? (tradeLoss as { maxLoss: Money<Usd> }).maxLoss : null;

  // 9. ENVELOPE_PER_TRADE (D34, D37).
  {
    const by = blocker(...envelopeDeps);
    if (by !== null || parsed === null || nlv === null || thisLoss === null) untestable('ENVELOPE_PER_TRADE', by ?? 'NOT_DEFINED_RISK');
    else {
      const limit = limitOf(nlv, P.perTradeFraction);
      const floor = limitOf(nlv, P.oneLotFloorFraction);
      const narrowest = isNarrowest(parsed);
      const within = thisLoss.compare(limit) <= 0;
      const byFloor = !within && narrowest && thisLoss.compare(floor) < 0;
      put('ENVELOPE_PER_TRADE', within || byFloor ? 'PASS' : 'FAIL', [
        fig('max_loss', thisLoss.amount()),
        fig('limit', limit.amount()),
        fig('one_lot_floor', floor.amount()),
        fig('narrowest_one_lot', String(narrowest)),
        fig('passed_by_floor', String(byFloor)),
        fig('nlv', nlv.amount()),
      ]);
    }
  }

  // 10. ENVELOPE_DAILY_LOSS: v0 marks every open structure at its maximum loss (OD-53 open).
  {
    const by = blocker('SCHEMA_INVALID', 'BROKER_READ_FAILED');
    if (by !== null || nlv === null) untestable('ENVELOPE_DAILY_LOSS', by ?? 'BROKER_READ_FAILED');
    else {
      const limit = limitOf(nlv, P.dailyLossFraction);
      const ok = openLoss !== null && openLoss.compare(limit) <= 0;
      put('ENVELOPE_DAILY_LOSS', ok ? 'PASS' : 'FAIL', [
        fig('open_structures_at_max_loss', money(openLoss)),
        fig('limit', limit.amount()),
        fig('mark', 'OD-53 v0: maximum loss'),
        ...(bookProblem === null ? [] : [fig('problem', bookProblem)]),
      ]);
    }
  }

  // 11. ENVELOPE_OPEN_RISK: open + working opening orders + in-flight tickets + this trade.
  {
    const by = blocker(...envelopeDeps);
    if (by !== null || nlv === null || thisLoss === null) untestable('ENVELOPE_OPEN_RISK', by ?? 'NOT_DEFINED_RISK');
    else {
      const limit = limitOf(nlv, P.openRiskFraction);
      const total = openLoss === null || workingLoss === null || inFlightLoss === null ? null : openLoss.plus(workingLoss).plus(inFlightLoss).plus(thisLoss);
      put('ENVELOPE_OPEN_RISK', total !== null && total.compare(limit) <= 0 ? 'PASS' : 'FAIL', [
        fig('open_structures', money(openLoss)),
        fig('working_orders', money(workingLoss)),
        fig('in_flight_tickets', money(inFlightLoss)),
        fig('this_trade', thisLoss.amount()),
        fig('total', money(total)),
        fig('limit', limit.amount()),
      ]);
    }
  }

  // 12. ENVELOPE_DRAWDOWN: from the highest NLV the signer has re-read.
  {
    const by = blocker('BROKER_READ_FAILED');
    if (by !== null || nlv === null) untestable('ENVELOPE_DRAWDOWN', by ?? 'BROKER_READ_FAILED');
    else {
      const peak = ctx.peakNlv !== null && ctx.peakNlv.compare(nlv) > 0 ? ctx.peakNlv : nlv;
      const drawdown = peak.minus(nlv);
      const limit = limitOf(peak, P.drawdownFraction);
      put('ENVELOPE_DRAWDOWN', drawdown.compare(limit) <= 0 ? 'PASS' : 'FAIL', [fig('peak_nlv', peak.amount()), fig('nlv', nlv.amount()), fig('drawdown', drawdown.amount()), fig('limit', limit.amount())]);
    }
  }

  // 13. ENVELOPE_STRUCTURE_COUNT: open structures + working opening orders + in flight + this one.
  {
    const by = blocker('SCHEMA_INVALID', 'BROKER_READ_FAILED');
    if (by !== null) untestable('ENVELOPE_STRUCTURE_COUNT', by);
    else {
      const count = ctx.inFlight === null ? null : groups.size + workingOpening.length + ctx.inFlight.length + 1;
      put('ENVELOPE_STRUCTURE_COUNT', count !== null && count <= P.maxStructures ? 'PASS' : 'FAIL', [
        fig('open_structures', String(groups.size)),
        fig('working_orders', String(workingOpening.length)),
        fig('in_flight_tickets', ctx.inFlight === null ? null : String(ctx.inFlight.length)),
        fig('with_this_trade', count === null ? null : String(count)),
        fig('limit', String(P.maxStructures)),
      ]);
    }
  }

  // 14. QUOTE_STALE: every leg fit (quality, bid and ask, age).
  {
    const by = blocker('BROKER_READ_FAILED');
    if (by !== null || vq === null) untestable('QUOTE_STALE', by ?? 'BROKER_READ_FAILED');
    else put('QUOTE_STALE', quoteFit ? 'PASS' : 'FAIL', [...quoteProblems.map((p, i) => fig(`problem_${String(i + 1)}`, p)), fig('max_age_ms', (P.quoteMaxAgeMicros / 1000n).toString())]);
  }

  // 15. SPREAD_TOO_WIDE: the combination's market (far − natural) above the policy.
  {
    const by = blocker('BROKER_READ_FAILED', 'QUOTE_STALE');
    if (by !== null || natural === null || far === null) untestable('SPREAD_TOO_WIDE', by ?? 'QUOTE_STALE');
    else {
      const width = far.minus(natural);
      put('SPREAD_TOO_WIDE', width.compare(P.spreadMax) <= 0 ? 'PASS' : 'FAIL', [fig('combination_width', width.text()), fig('max', P.spreadMax.text())]);
    }
  }

  // 16. LIMIT_OUTSIDE_BAND: the net limit is the venue's mid rounded DOWN to the tick (a
  // credit never asks for more than the middle); the proposer's bound must sit inside the
  // venue's band [natural − band, far + band]; the limit and the worst price are credits.
  let netLimit: Price<Usd> | null = null;
  {
    const by = blocker('SCHEMA_INVALID', 'BROKER_READ_FAILED', 'QUOTE_STALE');
    if (by !== null || parsed === null || natural === null || far === null || mid === null) untestable('LIMIT_OUTSIDE_BAND', by ?? 'QUOTE_STALE');
    else {
      const tick = P.limitTick;
      const ticks = mid.value.dividedBy(tick.value, 0, 'FLOOR');
      netLimit = usdPrice('0').plus(usdPrice(ticks.times(tick.value).toFixed(tick.scale)));
      const bound = usdPrice(parsed.candidate.net_price.strategy_bound.price);
      const low = natural.minus(P.limitBand);
      const high = far.plus(P.limitBand);
      const inBand = bound.compare(low) >= 0 && bound.compare(high) <= 0;
      const ok = inBand && netLimit.sign() > 0 && natural.sign() > 0 && netLimit.compare(natural) >= 0;
      put('LIMIT_OUTSIDE_BAND', ok ? 'PASS' : 'FAIL', [
        fig('net_limit', netLimit.text()),
        fig('worst_price', natural.text()),
        fig('venue_mid', mid.text()),
        fig('proposer_bound', bound.text()),
        fig('band_low', low.text()),
        fig('band_high', high.text()),
      ]);
    }
  }

  // 17. LEG_OVERLAP: no leg is held, or in a working order, already.
  {
    const by = blocker('SCHEMA_INVALID', 'BROKER_READ_FAILED');
    if (by !== null || parsed === null || positions === null || orders === null) untestable('LEG_OVERLAP', by ?? 'BROKER_READ_FAILED');
    else {
      const held = new Set(positions.map((p) => identityOf(p.contract)));
      const working = new Set(orders.flatMap((o) => o.legs.map((l) => identityOf(l.contract))));
      const overlaps = parsed.candidate.legs.filter((l) => held.has(identityOf(l.contract)) || working.has(identityOf(l.contract)));
      put('LEG_OVERLAP', overlaps.length === 0 ? 'PASS' : 'FAIL', [fig('overlapping_legs', String(overlaps.length))]);
    }
  }

  // 18. OUTSIDE_WINDOW: v0 reads the entry day's session from the snapshot's calendar (the
  // one session table, G3) until Step 1g supplies the window.
  {
    const by = blocker('SCHEMA_INVALID');
    if (by !== null || parsed === null) untestable('OUTSIDE_WINDOW', by ?? 'SCHEMA_INVALID');
    else {
      const day = parsed.snapshot.calendar.sessions.find((d) => d.date === parsed.snapshot.entry_date);
      if (day === undefined) put('OUTSIDE_WINDOW', 'FAIL', [fig('session', 'none on the entry day')]);
      else {
        const opens = Instant.parse(day.open).plusMicros(P.entryAfterOpenMicros);
        const closes = Instant.parse(day.close).plusMicros(-P.entryBeforeCloseMicros);
        const ok = ctx.now.compare(opens) >= 0 && ctx.now.compare(closes) <= 0;
        put('OUTSIDE_WINDOW', ok ? 'PASS' : 'FAIL', [fig('now', ctx.now.toString()), fig('window_opens', opens.toString()), fig('window_closes', closes.toString())]);
      }
    }
  }

  // 19. PREVIEW_REFUSED: OD-14 (a) against the re-read buying power; the preview is
  // `unsupported` until Step 5c2 and is never read as zero margin.
  let required: Money<Usd> | null = null;
  {
    const by = blocker('SCHEMA_INVALID', 'BROKER_READ_FAILED', 'NOT_DEFINED_RISK');
    if (by !== null || parsed === null || buyingPower === null) untestable('PREVIEW_REFUSED', by ?? 'BROKER_READ_FAILED');
    else {
      const r = requiredBuyingPower(parsed.legs, parsed.quantity, worstCredit, P.marginHouseFactor);
      required = r.kind === 'BOUNDED' ? r.maxLoss : null;
      const ok = required !== null && required.compare(buyingPower) <= 0;
      put('PREVIEW_REFUSED', ok ? 'PASS' : 'FAIL', [
        fig('preview', 'UNSUPPORTED'),
        fig('rule', 'OD-14-a'),
        fig('required_buying_power', money(required)),
        fig('options_buying_power', buyingPower.amount()),
        fig('house_factor', P.marginHouseFactor.toString()),
      ]);
    }
  }

  // 20. TRADING_STATE_FORBIDS: a new entry only in ACTIVE.
  put('TRADING_STATE_FORBIDS', ctx.tradingState === 'ACTIVE' ? 'PASS' : 'FAIL', [fig('trading_state', ctx.tradingState)]);

  const checks = VALIDATOR_CHECK_CODES.map((c) => results.get(c) as CheckResult);
  const refusal = checks.filter((c) => c.outcome === 'FAIL').map((c) => c.code);
  const sign = checks.every((c) => c.outcome === 'PASS');
  const plumbing = parsed !== null ? parsed.snapshot.plumbing_only || parsed.proposal.plumbing_only : (proposal?.plumbing_only ?? true);
  const verdict = Verdict.parse({
    schema_version: 1,
    binding: ctx.binding,
    account_alias: ctx.accountAlias,
    proposal: { chain_id: input.chainId, seq: input.seq.toString(), record_hash: input.recordHash },
    snapshot_id: proposal?.references.snapshot_id ?? null,
    candidate_set_id: proposal?.references.candidate_set_id ?? null,
    candidate_id: proposal?.selected.candidate_id ?? null,
    evaluated_at: ctx.now.toString(),
    decision: sign ? 'SIGN' : 'REFUSE',
    refusal_codes: sign ? [] : refusal,
    checks,
    reread: {
      status: reread.account.ok && reread.positions.ok && reread.openOrders.ok && reread.venueQuote.ok ? 'OK' : 'FAILED',
      as_of: account?.as_of ?? null,
      net_liquidation_usd: nlv === null ? null : nlv.amount(),
      options_buying_power_usd: buyingPower === null ? null : buyingPower.amount(),
      positions: positions === null ? null : Math.min(positions.length, 500),
      open_orders: orders === null ? null : Math.min(orders.length, 500),
      venue_quote_sha256: reread.venueQuoteSha256,
    },
    preview: { status: 'UNSUPPORTED', rule: 'OD-14-a', required_buying_power_usd: money(required) },
    review_verdicts: [],
    trading_state: ctx.tradingState,
    plumbing_only: plumbing,
  });

  let ticket: TicketPlan | null = null;
  if (sign && parsed !== null && vq !== null && netLimit !== null && natural !== null && thisLoss !== null) {
    ticket = {
      schema_version: 1,
      account_alias: ctx.accountAlias,
      venue: 'ibkr',
      binding: ctx.binding,
      order_type: 'LIMIT',
      legs: vq.legs.map((l, i) => ({ contract: l.contract, side: l.side, ratio: l.ratio, position_intent: parsed.candidate.legs[i]?.position_intent ?? 'OPEN' })),
      quantity: parsed.quantity.toCanonical(),
      net_limit: { currency: 'USD', price: netLimit.text() },
      price_effect: 'CREDIT',
      worst_price: { currency: 'USD', price: natural.text() },
      time_in_force: 'DAY',
      strategy_instance: parsed.proposal.references.strategy.name,
      strategy_version: parsed.proposal.references.strategy.version,
      proposal_hash: input.recordHash,
      snapshot_id: parsed.proposal.references.snapshot_id,
      mandate_version: null,
      approval_request_hash: null,
      plumbing_only: plumbing,
      max_loss: { amount: thisLoss.amount(), currency: 'USD' },
    };
  }
  return { verdict, ticket, brokerNlvMinor: nlv === null ? null : nlv.minor };
}

/** A position's premium: a long one paid its average price (−), a short one received it (+). */
function premiumOfPosition(contract: ContractId<Usd>, count: bigint, average: Price<Usd>): Money<Usd> {
  const m = premiumOf(contract, Quantity.contracts(count < 0n ? -count : count), average);
  return count > 0n ? m.negated() : m;
}

/**
 * D37's "narrowest spread": a two-leg vertical, one contract, whose two strikes are adjacent
 * in the snapshot's listed chain for its right and expiry (no listed strike between them).
 */
function isNarrowest(p: Parsed): boolean {
  if (p.legs.length !== 2 || !p.quantity.equals(Quantity.contracts(1n))) return false;
  const [a, b] = p.legs as [ArithmeticLeg, ArithmeticLeg];
  if (a.side === b.side || a.ratio !== 1 || b.ratio !== 1) return false;
  if (a.contract.right !== b.contract.right || a.contract.expiry.toString() !== b.contract.expiry.toString() || a.contract.root !== b.contract.root) return false;
  const aLower = a.contract.strike.compare(b.contract.strike) < 0;
  const lo = aLower ? a.contract.strike : b.contract.strike;
  const hi = aLower ? b.contract.strike : a.contract.strike;
  if (lo.equals(hi)) return false;
  const listed = p.snapshot.chain
    .filter((s) => s.expiry === a.contract.expiry.toString())
    .flatMap((s) => s.entries)
    .filter((e) => e.contract.right === a.contract.right && e.contract.root === a.contract.root)
    .map((e) => usdPrice(e.contract.strike.price));
  return !listed.some((k) => k.compare(lo) > 0 && k.compare(hi) < 0);
}
