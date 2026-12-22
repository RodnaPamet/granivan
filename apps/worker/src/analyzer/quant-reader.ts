// The one validated reader of py/quant's answer (Step 1c item 2; the inflect per-risk-results
// pattern, ported from its description: one reader per response, and nothing reads the
// response but it). A body py/quant sends is data the worker checks, not a statement it
// trusts; the Validator (Step 1d) recomputes again in its own code (G14).
//
// Refusals:
// - a 400 or 409 QuantError: its own code (QUANT_REQUEST_INVALID, STRATEGY_VERSION_MISMATCH,
//   SNAPSHOT_ID_MISMATCH), so a cycle's failure names what py/quant refused;
// - QUANT_RESPONSE_INVALID for everything else: a body that is not canonical JSON, fails its
//   schema, answers another pin, snapshot or entry date, states an id that is not the
//   content id of what it identifies, a leg that is not in the snapshot's chain or is held
//   or working (§4.4), a width or maximum loss that does not recompute (G2, G15), or a rules
//   choice that does not account for every candidate exactly once.
import {
  ContractId,
  GranivanError,
  Price,
  Quantity,
  canonicalJsonText,
  candidateId,
  candidateSetId,
  maxLoss,
  Money,
  parseJson,
} from '@granivan/core';
import { QuantError, QuantSkeletonResponse, type Candidate, type QuantSkeletonResponse as Response, type StrategyPin } from '@granivan/core/schemas/analyzer.ts';
import type { Snapshot } from '@granivan/core/schemas/snapshot.ts';
import type { QuantAnswer } from './quant-client.ts';

const invalid = (detail: string): GranivanError => new GranivanError('QUANT_RESPONSE_INVALID', detail);

/** A contract's identity: its canonical form with the broker aliases emptied (as py/quant keys it). */
export function identityKey(contract: unknown): string {
  return canonicalJsonText({ ...ContractId.parse(contract).toCanonical(), broker_ids: {} });
}

function parseCanonical(body: string): unknown {
  let json: unknown;
  try {
    json = parseJson(body);
  } catch {
    throw invalid('the body is not JSON');
  }
  if (canonicalJsonText(json) !== body) throw invalid('the body is not canonical JSON');
  return json;
}

const samePin = (a: StrategyPin, b: StrategyPin): boolean => a.name === b.name && a.version === b.version && a.parameters_hash === b.parameters_hash;

function checkCandidate(c: Candidate, pin: StrategyPin, chain: ReadonlyMap<string, string>, held: ReadonlySet<string>, working: ReadonlySet<string>): void {
  const [short, long] = c.legs;
  if (short === undefined || long === undefined) throw invalid('a candidate has two legs');
  if (short.side !== 'SELL' || long.side !== 'BUY' || short.ratio !== 1 || long.ratio !== 1) throw invalid('a candidate is a short put over a long put, ratio one');
  if (candidateId(pin.version, c.legs.map((l) => ({ contract: l.contract, ratio: l.ratio, side: l.side }))) !== c.candidate_id) throw invalid('a candidate id is not the content id of its legs');
  const s = ContractId.parseAs('USD', short.contract);
  const l = ContractId.parseAs('USD', long.contract);
  if (s.right !== 'PUT' || l.right !== 'PUT' || s.underlying !== 'SPY' || l.underlying !== 'SPY') throw invalid('a candidate leg is not a SPY put');
  if (s.expiry.toString() !== c.expiry || l.expiry.toString() !== c.expiry) throw invalid("a candidate leg's expiry is not the candidate's");
  for (const leg of c.legs) {
    const key = identityKey(leg.contract);
    if (chain.get(key) !== canonicalJsonText(ContractId.parse(leg.contract).toCanonical())) throw invalid('a candidate leg is not a contract of the snapshot chain');
    if (held.has(key)) throw invalid('a candidate leg is already held');
    if (working.has(key)) throw invalid('a candidate leg is in a working order');
  }
  const width = s.strike.minus(l.strike);
  if (width.sign() <= 0 || !width.value.equals(Price.parseAs('USD', c.width).value)) throw invalid("a candidate's width is not its strikes' difference");
  const bound = Price.parseAs('USD', c.net_price.strategy_bound);
  let loss: Money<'USD'>;
  try {
    loss = maxLoss(s, Quantity.parse('CONTRACT', c.quantity), width, bound);
  } catch {
    throw invalid("a candidate's credit has no defined loss");
  }
  if (!loss.equals(Money.parseAs('USD', c.risk.max_loss))) throw invalid("a candidate's maximum loss does not recompute (G15)");
}

/** The response of one cycle, checked against the request it answers. */
export function readQuantAnswer(answer: QuantAnswer, expected: { pin: StrategyPin; snapshotId: string; snapshot: Snapshot }): Response {
  const json = parseCanonical(answer.body);
  if (answer.status !== 200) {
    const e = QuantError.safeParse(json);
    if (!e.success) throw invalid(`a ${String(answer.status)} answer is not a QuantError`);
    throw new GranivanError(e.data.error.code, e.data.error.detail);
  }
  const parsed = QuantSkeletonResponse.safeParse(json);
  if (!parsed.success) throw invalid('the body fails the QuantSkeletonResponse schema');
  const r = parsed.data;
  const set = r.candidate_set;
  if (!samePin(r.strategy, expected.pin) || !samePin(set.strategy, expected.pin)) throw invalid('the answer is for another strategy pin');
  if (r.snapshot_id !== expected.snapshotId || set.snapshot_id !== expected.snapshotId) throw invalid('the answer is for another snapshot');
  if (set.entry_date !== expected.snapshot.entry_date) throw invalid('the answer is for another entry date');
  if (candidateSetId(set) !== r.candidate_set_id) throw invalid('the candidate-set id is not the content id of the set');

  const chain = new Map<string, string>();
  for (const slice of expected.snapshot.chain) for (const e of slice.entries) chain.set(identityKey(e.contract), canonicalJsonText(ContractId.parse(e.contract).toCanonical()));
  const held = new Set(expected.snapshot.positions.records.filter((p) => !Quantity.parse('CONTRACT', p.quantity).isZero()).map((p) => identityKey(p.contract)));
  const working = new Set(expected.snapshot.open_orders.records.flatMap((o) => o.legs.map((l) => identityKey(l.contract))));
  const ids = new Set<string>();
  for (const c of set.candidates) {
    if (ids.has(c.candidate_id)) throw invalid('a candidate id repeats');
    ids.add(c.candidate_id);
    checkCandidate(c, expected.pin, chain, held, working);
  }

  const choice = r.rules_choice;
  const seen = [...choice.eligible, ...choice.rejected.map((x) => x.candidate_id)];
  if (seen.length !== ids.size || new Set(seen).size !== ids.size || seen.some((id) => !ids.has(id))) throw invalid('the rules choice does not account for every candidate exactly once');
  if (choice.outcome === 'SELECTED') {
    if (choice.candidate_id === null || choice.candidate_id !== choice.eligible[0] || choice.no_trade_reason !== null) throw invalid('a SELECTED choice is the first eligible candidate');
  } else if (choice.candidate_id !== null || choice.eligible.length !== 0 || choice.no_trade_reason !== 'NO_CANDIDATE') {
    throw invalid('a NO_TRADE choice has no eligible candidate');
  }
  return r;
}
