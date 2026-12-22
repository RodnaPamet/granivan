// The cross-language property test of Step 1d item 2 (G14, G15): the same generated vertical
// legs go to the Validator's own payoff arithmetic (src/arithmetic.ts) and to py/quant's
// max_loss (through granivan_quant.max_loss_driver, a test-only child behind the network
// guard), and the two agree on every case. The Validator imports nothing from py/quant:
// tests/guards/the-validator-reaches-no-queue-and-no-quant.test.ts holds that.
import { ContractId, Price, Quantity } from '@granivan/core';
import { testMult10, xsp } from '../../../packages/core/src/fixtures/contracts.ts';
import { runPythonChild } from '../../../tests/helpers/python-child.ts';
import { combinationMaxLoss } from '../src/arithmetic.ts';

jest.setTimeout(120_000);

/** A seeded generator (mulberry32), so a failure names its case and reruns the same. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cents = (n: number): string => `${String(Math.floor(n / 100))}.${String(n % 100).padStart(2, '0')}`;

interface Case {
  readonly base: ContractId<'USD'>;
  readonly right: 'PUT' | 'CALL';
  readonly longStrikeCents: number;
  readonly widthCents: number;
  readonly creditCents: number;
  readonly quantity: number;
}

function generate(n: number): Case[] {
  const r = rng(20261222);
  const widths = [50, 100, 250, 500, 1000, 2000];
  return Array.from({ length: n }, () => {
    const widthCents = widths[Math.floor(r() * widths.length)] ?? 100;
    return {
      base: r() < 0.5 ? xsp : testMult10,
      right: r() < 0.5 ? 'PUT' : 'CALL',
      longStrikeCents: (100 + Math.floor(r() * 500)) * 100,
      widthCents,
      creditCents: 1 + Math.floor(r() * (widthCents - 1)),
      quantity: 1 + Math.floor(r() * 10),
    };
  });
}

const strikeText = (c: number) => `${cents(c)}0`;

test('the Validator and py/quant agree on the maximum loss of 300 generated verticals', async () => {
  const cases = generate(300);
  const rows = cases.map((c) => {
    // A credit vertical: for puts the short strike is the higher one, for calls the lower.
    const shortStrike = c.right === 'PUT' ? c.longStrikeCents + c.widthCents : c.longStrikeCents - c.widthCents;
    const contract = (strike: number) => ContractId.parseAs('USD', { ...c.base.toCanonical(), right: c.right, strike: { currency: 'USD', price: strikeText(strike) } });
    const short = contract(shortStrike);
    const long = contract(c.longStrikeCents);
    const credit = Price.parseAs('USD', { currency: 'USD', price: cents(c.creditCents) });
    const ts = combinationMaxLoss(
      [
        { contract: short, side: 'SELL', ratio: 1 },
        { contract: long, side: 'BUY', ratio: 1 },
      ],
      Quantity.contracts(BigInt(c.quantity)),
      credit,
    );
    return {
      ts: ts.kind === 'BOUNDED' ? ts.maxLoss.toCanonical() : { refused: ts.reason },
      py: { contract: short.toCanonical(), quantity: String(c.quantity), width: { currency: 'USD', price: cents(c.widthCents) }, credit: credit.toCanonical() },
    };
  });
  const out = await runPythonChild({ module: 'granivan_quant.max_loss_driver', args: [], stdin: JSON.stringify({ cases: rows.map((r) => r.py) }), timeoutMs: 60_000 });
  expect(out.stderr).toBe('');
  expect(out.code).toBe(0);
  const py = (JSON.parse(out.stdout) as { results: unknown[] }).results;
  expect(py).toHaveLength(rows.length);
  const disagreements = rows.flatMap((r, i) => (JSON.stringify(r.ts) === JSON.stringify(py[i]) ? [] : [{ i, ts: r.ts, py: py[i] }]));
  expect(disagreements).toEqual([]);
  // The worked example is among the shapes: a sign check on both sides.
  expect(rows.every((r) => 'amount' in r.ts && !r.ts.amount.startsWith('-'))).toBe(true);
});
