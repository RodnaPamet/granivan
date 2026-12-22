// The worker → py/quant call and its one validated reader (Step 1c items 2 to 7; G15):
// py/quant runs as a child on loopback (tests/helpers/cycle.ts) and analyses the snapshot of
// the dev stack's recorded day.
// - the rules twin picks the same candidate from the same snapshot, and the answer is the
//   same bytes: the 575/570 put vertical of 2026-12-18 at a natural credit of 0.15, maximum
//   loss USD 485.00 ((5.00 - 0.15) x 100 x 1);
// - a QuantError is passed through by its code; a status, a deadline or a connection
//   failure is QUANT_CALL_FAILED;
// - every tampered answer is QUANT_RESPONSE_INVALID: not canonical, another pin, a wrong id,
//   a width or maximum loss that does not recompute, a leg not in the chain or already held,
//   a rules choice that is not the first eligible candidate.
import http from 'node:http';
import { candidateId, candidateSetId, canonicalJsonText, codeOf, parseJson } from '@granivan/core';
import type { QuantSkeletonRequest, QuantSkeletonResponse } from '@granivan/core/schemas/analyzer.ts';
import type { Snapshot } from '@granivan/core/schemas/snapshot.ts';
import { IN_SESSION, SKELETON_PARAMETERS_FILE, devReconciledBody, devRecords, devSessionTable, startQuant, stubMarketData, type QuantChild } from '../../../../tests/helpers/cycle.ts';
import { freeLoopbackPort } from '../../../../tests/helpers/loopback-port.ts';
import { observe } from '../observer/snapshot.ts';
import { loadSkeleton } from './parameters.ts';
import { httpQuant, type QuantAnswer } from './quant-client.ts';
import { readQuantAnswer } from './quant-reader.ts';

jest.setTimeout(60_000);

let quant: QuantChild;
let snapshot: Snapshot;
let snapshotId: string;
let request: QuantSkeletonRequest;
let answer: QuantAnswer;
const strategy = loadSkeleton(SKELETON_PARAMETERS_FILE);
const FEE_ROW = { venue: 'ibkr', source: 'IB-36', per_contract: { amount: '0.65', currency: 'USD' }, per_order_minimum: { amount: '1.00', currency: 'USD' } } as const;

const call = (r: QuantSkeletonRequest, deadlineMs = 10_000) => httpQuant({ host: '127.0.0.1', port: quant.port, deadlineMs }, new AbortController().signal)(r);

beforeAll(async () => {
  quant = await startQuant();
  const seen = await observe(
    { asOf: IN_SESSION, binding: 'paper', accountAlias: 'paper-main', strategyName: strategy.pin.name, daysToExpiryMin: 2, daysToExpiryMax: 7, table: devSessionTable() },
    () => Promise.resolve(devRecords()),
    () => Promise.resolve(stubMarketData().session),
  );
  snapshot = seen.snapshot;
  snapshotId = seen.snapshotId;
  request = { schema_version: 1, function: 'skeleton.analyze', strategy: strategy.pin, snapshot_id: snapshotId, snapshot, fee_row: FEE_ROW };
  answer = await call(request);
});
afterAll(async () => {
  await quant.close();
});

const expected = () => ({ pin: strategy.pin, snapshotId, snapshot });
const reading = (a: QuantAnswer, e = expected()): string => {
  try {
    readQuantAnswer(a, e);
  } catch (err) {
    return codeOf(err) ?? String(err);
  }
  return 'accepted';
};

/** The answer changed by `edit`, its candidate-set id recomputed so the edit itself is what is tested. */
function tampered(edit: (r: QuantSkeletonResponse) => void, resign = true): QuantAnswer {
  const r = parseJson(answer.body) as QuantSkeletonResponse;
  edit(r);
  if (resign) r.candidate_set_id = candidateSetId(r.candidate_set);
  return { status: 200, body: canonicalJsonText(r) };
}

test('the rules twin selects the 575/570 vertical, and the same snapshot gives the same bytes', async () => {
  expect(answer.status).toBe(200);
  const r = readQuantAnswer(answer, expected());
  expect(r.rules_choice.outcome).toBe('SELECTED');
  const chosen = r.candidate_set.candidates.find((c) => c.candidate_id === r.rules_choice.candidate_id);
  expect(chosen?.legs.map((l) => [l.side, l.contract.strike.price])).toEqual([
    ['SELL', '575.000'],
    ['BUY', '570.000'],
  ]);
  expect(chosen?.net_price.natural).toEqual({ currency: 'USD', price: '0.15' });
  expect(chosen?.risk.max_loss).toEqual({ amount: '485.00', currency: 'USD' });
  expect(chosen?.exits.time_exit_at).toBe('2026-12-17T20:30:00.000000Z');
  // The held 590/585 legs are never proposed (§4.4).
  expect(r.candidate_set.candidates.flatMap((c) => c.legs.map((l) => l.contract.strike.price))).not.toContain('590.000');
  expect(r.candidate_set.candidates.flatMap((c) => c.legs.map((l) => l.contract.strike.price))).not.toContain('585.000');
  const again = await call(request);
  expect(again.body).toBe(answer.body);
});

test("py/quant's refusals pass through by their code", async () => {
  expect(reading(await call({ ...request, strategy: { ...request.strategy, version: '0'.repeat(64) } }))).toBe('STRATEGY_VERSION_MISMATCH');
  expect(reading(await call({ ...request, snapshot_id: '0'.repeat(64) }))).toBe('SNAPSHOT_ID_MISMATCH');
});

test('a 500, no answer within the deadline, or no listener is QUANT_CALL_FAILED', async () => {
  const silent = http.createServer(() => undefined);
  const failing = http.createServer((_q, s) => s.writeHead(500).end('{}'));
  await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
  await new Promise<void>((r) => failing.listen(0, '127.0.0.1', r));
  const at = (s: http.Server, deadlineMs: number) => httpQuant({ host: '127.0.0.1', port: (s.address() as { port: number }).port, deadlineMs }, new AbortController().signal)(request);
  const code = async (p: Promise<unknown>) => p.then(() => 'answered', (e: unknown) => codeOf(e));
  try {
    expect(await code(at(failing, 5000))).toBe('QUANT_CALL_FAILED');
    expect(await code(at(silent, 300))).toBe('QUANT_CALL_FAILED');
    const none = await freeLoopbackPort();
    expect(await code(httpQuant({ host: '127.0.0.1', port: none, deadlineMs: 2000 }, new AbortController().signal)(request))).toBe('QUANT_CALL_FAILED');
  } finally {
    silent.closeAllConnections();
    await new Promise((r) => silent.close(r));
    await new Promise((r) => failing.close(r));
  }
});

test('a body that is not canonical JSON, or another pin or snapshot, is refused', () => {
  expect(reading({ status: 200, body: `${answer.body} ` })).toBe('QUANT_RESPONSE_INVALID');
  expect(reading({ status: 400, body: canonicalJsonText({ not: 'an error' }) })).toBe('QUANT_RESPONSE_INVALID');
  expect(reading(answer, { ...expected(), pin: { ...strategy.pin, parameters_hash: 'f'.repeat(64) } })).toBe('QUANT_RESPONSE_INVALID');
  expect(reading(answer, { ...expected(), snapshotId: 'f'.repeat(64) })).toBe('QUANT_RESPONSE_INVALID');
  expect(reading(tampered(() => undefined, false))).toBe('accepted');
  expect(reading(tampered((r) => (r.candidate_set.entry_date = '2026-12-15')))).toBe('QUANT_RESPONSE_INVALID');
  expect(reading(tampered((r) => (r.candidate_set_id = 'a'.repeat(64)), false))).toBe('QUANT_RESPONSE_INVALID');
});

test('a maximum loss or width that does not recompute is refused (G15)', () => {
  expect(reading(tampered((r) => ((r.candidate_set.candidates[0] as { risk: { max_loss: unknown } }).risk.max_loss = { amount: '90.00', currency: 'USD' })))).toBe('QUANT_RESPONSE_INVALID');
  expect(reading(tampered((r) => ((r.candidate_set.candidates[0] as { width: unknown }).width = { currency: 'USD', price: '10.00' })))).toBe('QUANT_RESPONSE_INVALID');
});

test('a candidate id that is not its legs, or a leg not in the chain, is refused', () => {
  expect(reading(tampered((r) => {
    const c = r.candidate_set.candidates[0] as { candidate_id: string };
    const old = c.candidate_id;
    c.candidate_id = 'b'.repeat(64);
    r.rules_choice.eligible = r.rules_choice.eligible.map((id) => (id === old ? c.candidate_id : id));
    r.rules_choice.rejected = r.rules_choice.rejected.map((x) => (x.candidate_id === old ? { ...x, candidate_id: c.candidate_id } : x));
    if (r.rules_choice.candidate_id === old) r.rules_choice.candidate_id = c.candidate_id;
  }))).toBe('QUANT_RESPONSE_INVALID');
  expect(reading(tampered((r) => {
    const c = r.candidate_set.candidates[0] as QuantSkeletonResponse['candidate_set']['candidates'][number];
    const long = c.legs[1] as { contract: { strike: { price: string }; broker_ids: Record<string, string> } };
    long.contract.strike.price = '571.000';
    const old = c.candidate_id;
    c.candidate_id = candidateId(strategy.pin.version, c.legs.map((l) => ({ contract: l.contract, ratio: l.ratio, side: l.side })));
    r.rules_choice.eligible = r.rules_choice.eligible.map((id) => (id === old ? c.candidate_id : id));
    r.rules_choice.rejected = r.rules_choice.rejected.map((x) => (x.candidate_id === old ? { ...x, candidate_id: c.candidate_id } : x));
    if (r.rules_choice.candidate_id === old) r.rules_choice.candidate_id = c.candidate_id;
  }))).toBe('QUANT_RESPONSE_INVALID');
});

test('a candidate whose leg the account holds is refused', () => {
  const r = readQuantAnswer(answer, expected());
  const chosen = r.candidate_set.candidates.find((c) => c.candidate_id === r.rules_choice.candidate_id);
  const held = { ...devReconciledBody().positions[0], contract: chosen?.legs[1]?.contract } as Snapshot['positions']['records'][number];
  const withHeld = { ...snapshot, positions: { ...snapshot.positions, records: [...snapshot.positions.records, held] } };
  expect(reading(answer, { ...expected(), snapshot: withHeld })).toBe('QUANT_RESPONSE_INVALID');
});

test('a rules choice that is not the first eligible candidate, or that leaves one out, is refused', () => {
  const r = readQuantAnswer(answer, expected());
  expect(r.rules_choice.eligible.length).toBeGreaterThan(1);
  expect(reading(tampered((x) => (x.rules_choice.candidate_id = x.rules_choice.eligible[1] as string)))).toBe('QUANT_RESPONSE_INVALID');
  expect(reading(tampered((x) => (x.rules_choice.eligible = x.rules_choice.eligible.slice(0, 1))))).toBe('QUANT_RESPONSE_INVALID');
  expect(reading(tampered((x) => {
    x.rules_choice = { outcome: 'NO_TRADE', candidate_id: null, no_trade_reason: 'NO_CANDIDATE', eligible: x.rules_choice.eligible, rejected: x.rules_choice.rejected };
  }))).toBe('QUANT_RESPONSE_INVALID');
});
