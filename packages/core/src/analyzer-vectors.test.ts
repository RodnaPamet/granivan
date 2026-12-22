// Runs evals/analyzer/{ids,risk,session-table}.json through packages/core (Step 1c). Their
// Python twins are py/core/tests/test_session_table.py and py/quant/tests/test_vectors.py:
// each language reads the same files, so the ids, the risk numbers and the session lookups
// agree byte for byte.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ids from '../../../evals/analyzer/ids.json';
import risk from '../../../evals/analyzer/risk.json';
import sessions from '../../../evals/analyzer/session-table.json';
import { candidateId, candidateSetId, snapshotId, strategyParametersHash, strategyVersion, type CandidateIdentityLeg } from './analyzer-ids.ts';
import { ContractId } from './contract-id.ts';
import { Dec } from './decimal.ts';
import { GranivanError } from './errors.ts';
import { CalendarDate } from './instant.ts';
import { Price } from './price.ts';
import { Quantity } from './quantity.ts';
import { sessionTableFromDocument } from './session-table.ts';
import { maxLoss, maxProfit, profitTakeLimit } from './spread-risk.ts';

const REPO = join(__dirname, '..', '..', '..');
const usd = (text: string) => Price.parseAs('USD', { currency: 'USD', price: text });
const contracts = risk.contracts as Record<string, unknown>;
const contract = (name: string) => ContractId.parseAs('USD', contracts[name]);
const qty = (text: string) => Quantity.parse('CONTRACT', text);

function refusalCode(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    if (e instanceof GranivanError) return e.code;
    throw e;
  }
  throw new Error('not refused');
}

describe('evals/analyzer/ids.json', () => {
  const version = strategyVersion(ids.strategy.name, ids.strategy.code_version, strategyParametersHash(ids.strategy.parameters));

  it('derives the parameters hash and the strategy version', () => {
    expect(strategyParametersHash(ids.strategy.parameters)).toBe(ids.expected_parameters_hash);
    expect(version).toBe(ids.expected_strategy_version);
  });

  const byName = new Map(ids.candidates.map((c) => [c.name, c]));
  it.each(ids.candidates.map((c) => [c.name, c] as const))('candidate id: %s', (_name, c) => {
    const legs: CandidateIdentityLeg[] = c.legs.map((l) => ({ contract: (ids.contracts as Record<string, unknown>)[l.contract], ratio: l.ratio, side: l.side as 'BUY' | 'SELL' }));
    const expected = 'same_as' in c && typeof c.same_as === 'string' ? byName.get(c.same_as)?.expected : (c as { expected?: string }).expected;
    expect(typeof expected).toBe('string');
    expect(candidateId(version, legs)).toBe(expected);
  });

  it('gives distinct candidates distinct ids', () => {
    const own = ids.candidates.filter((c) => 'expected' in c).map((c) => (c as { expected: string }).expected);
    expect(new Set(own).size).toBe(own.length);
  });

  it('derives the snapshot and candidate-set ids', () => {
    expect(snapshotId(ids.snapshot_id.value)).toBe(ids.snapshot_id.expected);
    expect(candidateSetId(ids.candidate_set_id.value)).toBe(ids.candidate_set_id.expected);
  });

  it('refuses a strategy version that is not a content id, and a candidate with no leg', () => {
    expect(() => candidateId('not-an-id', [])).toThrow(TypeError);
    expect(() => candidateId(version, [])).toThrow(TypeError);
  });
});

describe('evals/analyzer/risk.json (G15: the known worst case and the sign check)', () => {
  it.each(risk.max_loss.map((v) => [v.name, v] as const))('max loss: %s', (_name, v) => {
    const run = () => maxLoss(contract(v.contract), qty(v.quantity), usd(v.width), usd(v.credit));
    if ('refused' in v) {
      expect(refusalCode(run)).toBe(v.refused);
      return;
    }
    const loss = run();
    expect(loss.toCanonical()).toEqual(v.expected);
    // The sign check: a maximum loss is a positive amount, never zero or a gain.
    expect(loss.sign()).toBe(1);
  });

  it('the known worst case is width 1.00, credit 0.10: USD 90.00 for one contract', () => {
    expect(maxLoss(contract('spy_575p'), Quantity.contracts(1n), usd('1.00'), usd('0.10')).toCanonical()).toEqual({ amount: '90.00', currency: 'USD' });
  });

  it.each(risk.max_profit.map((v) => [v.name, v] as const))('max profit: %s', (_name, v) => {
    const p = maxProfit(contract(v.contract), qty(v.quantity), usd(v.credit));
    expect(p.toCanonical()).toEqual(v.expected);
    expect(p.sign()).toBe(1);
  });

  it.each(risk.profit_take.map((v) => [v.name, v] as const))('profit take: %s', (_name, v) => {
    const run = () => profitTakeLimit(usd(v.credit), Dec.parse(v.fraction), usd(v.tick));
    if ('refused' in v) {
      expect(refusalCode(run)).toBe(v.refused);
      return;
    }
    expect(run().text()).toBe(v.expected);
  });
});

describe('evals/analyzer/session-table.json', () => {
  const fixture: unknown = JSON.parse(readFileSync(join(REPO, sessions.fixture), 'utf8'));
  const table = sessionTableFromDocument(fixture);

  it('hashes the fixture', () => {
    expect(table.tableHash).toBe(sessions.expected_table_hash);
  });

  it.each(sessions.sessions.map((s) => [s.date, s] as const))('session %s', (date, s) => {
    const got = table.session(CalendarDate.parse(date));
    expect(got.kind).toBe(s.expected.kind);
    if (got.kind !== 'OPEN') return;
    const e = s.expected as {
      open: string;
      close: string;
      early_close: boolean;
      option_close: Record<string, string>;
      expiring_close: Record<string, string>;
      expiries: string[];
      quarterly_expiry: boolean;
      post_quarterly_expiry: boolean;
    };
    expect(got.day.open.toString()).toBe(e.open);
    expect(got.day.close.toString()).toBe(e.close);
    expect(got.day.earlyClose).toBe(e.early_close);
    expect(Object.fromEntries([...got.day.optionClose].map(([k, v]) => [k, v.toString()]))).toEqual(e.option_close);
    expect(Object.fromEntries([...got.day.expiringClose].map(([k, v]) => [k, v.toString()]))).toEqual(e.expiring_close);
    expect([...got.day.expiries].sort()).toEqual(e.expiries);
    expect([got.day.quarterlyExpiry, got.day.postQuarterlyExpiry]).toEqual([e.quarterly_expiry, e.post_quarterly_expiry]);
  });

  it.each(sessions.ex_dividend.map((x) => [`${x.underlying} ${x.from}..${x.to}`, x] as const))('ex-dividend %s', (_n, x) => {
    const got = table.exDividendDates(x.underlying, CalendarDate.parse(x.from), CalendarDate.parse(x.to));
    expect(got.kind).toBe(x.expected.kind);
    if (got.kind === 'COVERED') expect(got.dates.map(String)).toEqual((x.expected as { dates: string[] }).dates);
  });

  it.each(sessions.refused.map((r) => [r.name, r] as const))('refuses: %s', (_n, r) => {
    expect(refusalCode(() => sessionTableFromDocument(r.document))).toBe('SCHEMA_INVALID');
  });
});
