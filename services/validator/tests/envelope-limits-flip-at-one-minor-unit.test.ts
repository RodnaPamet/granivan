// Mutation test per envelope limit (Step 1d Hardening; D34, D37, G12): each limit is the
// fraction of the re-read NLV rounded DOWN to the cent; moving the limit (or the value
// against it) by one minor unit flips the verdict on that check. And every limit is computed
// from the broker's NLV, never the snapshot's.
import { Money } from '@granivan/core';
import { baseline, devPositions, figure, hold, outcomes, run, setNlv, withShortStrike } from './scenario.ts';

const outcome = (s: ReturnType<typeof baseline>, code: string) => {
  const e = run(s);
  return [outcomes(e)[code], figure(e, code, 'limit')];
};

test('per trade (0.5 %): 954.00 against a limit of 954.00 passes, against 953.99 refuses', () => {
  const at = () => withShortStrike(baseline(), '580.000', { bid: '0.99', ask: '1.03' }, { width: '10.000', natural: '0.46', mid: '0.50', maxLoss: '954.00' });
  expect(outcome(setNlv(at(), '190800.00'), 'ENVELOPE_PER_TRADE')).toEqual(['PASS', '954.00']);
  expect(outcome(setNlv(at(), '190799.00'), 'ENVELOPE_PER_TRADE')).toEqual(['FAIL', '953.99']);
});

test('one-lot floor (2 %): 485.00 under a floor of 485.01 passes, under 485.00 refuses', () => {
  const floor = (nlv: string) => {
    const e = run(setNlv(baseline(), nlv));
    return [outcomes(e)['ENVELOPE_PER_TRADE'], figure(e, 'ENVELOPE_PER_TRADE', 'one_lot_floor')];
  };
  expect(floor('24250.50')).toEqual(['PASS', '485.01']);
  expect(floor('24250.00')).toEqual(['FAIL', '485.00']);
});

test('daily loss (1.5 %): 425.00 against 425.00 passes, against 424.99 refuses', () => {
  expect(outcome(setNlv(hold(baseline(), devPositions()), '28333.34'), 'ENVELOPE_DAILY_LOSS')).toEqual(['PASS', '425.00']);
  expect(outcome(setNlv(hold(baseline(), devPositions()), '28333.33'), 'ENVELOPE_DAILY_LOSS')).toEqual(['FAIL', '424.99']);
});

test('open risk (6 %): 1,504.50 against 1,504.50 passes, against 1,504.49 refuses', () => {
  const s = (nlv: string) => {
    const x = setNlv(baseline(), nlv);
    x.ctx = { ...x.ctx, inFlight: [Money.parseAmount('USD', '1019.50')] };
    return x;
  };
  expect(outcome(s('25075.00'), 'ENVELOPE_OPEN_RISK')).toEqual(['PASS', '1504.50']);
  expect(outcome(s('25074.99'), 'ENVELOPE_OPEN_RISK')).toEqual(['FAIL', '1504.49']);
});

test('drawdown (10 %): 2,786.11 against 2,786.11 passes; one minor unit more refuses', () => {
  const s = (peak: string) => {
    const x = baseline();
    x.ctx = { ...x.ctx, peakNlv: Money.parseAmount('USD', peak) };
    return x;
  };
  expect(outcome(s('27861.11'), 'ENVELOPE_DRAWDOWN')).toEqual(['PASS', '2786.11']);
  expect(outcome(s('27861.12'), 'ENVELOPE_DRAWDOWN')).toEqual(['FAIL', '2786.11']);
});

test('structure count (4): one structure more refuses', () => {
  const s = (n: number) => {
    const x = baseline();
    x.ctx = { ...x.ctx, inFlight: Array.from({ length: n }, () => Money.parseAmount('USD', '1.00')) };
    return x;
  };
  expect(outcome(s(3), 'ENVELOPE_STRUCTURE_COUNT')).toEqual(['PASS', '4']);
  expect(outcome(s(4), 'ENVELOPE_STRUCTURE_COUNT')).toEqual(['FAIL', '4']);
});

test("every limit comes from the broker's NLV: a snapshot NLV 0.4 % higher changes none", () => {
  // Broker 25,000.00, snapshot 25,100.00 (+0.4 %, inside the 0.5 % tolerance).
  const e = run(setNlv(baseline(), '25000.00', '25100.00'));
  expect(outcomes(e)['SNAPSHOT_DISAGREES_WITH_BROKER']).toBe('PASS');
  expect(figure(e, 'ENVELOPE_PER_TRADE', 'nlv')).toBe('25000.00');
  expect(figure(e, 'ENVELOPE_PER_TRADE', 'limit')).toBe('125.00');
  expect(figure(e, 'ENVELOPE_PER_TRADE', 'one_lot_floor')).toBe('500.00');
  expect(figure(e, 'ENVELOPE_DAILY_LOSS', 'limit')).toBe('375.00');
  expect(figure(e, 'ENVELOPE_OPEN_RISK', 'limit')).toBe('1500.00');
  expect(figure(e, 'ENVELOPE_DRAWDOWN', 'limit')).toBe('2500.00');
  expect(e.verdict.reread.net_liquidation_usd).toBe('25000.00');
});
