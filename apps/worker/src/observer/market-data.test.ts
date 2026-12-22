// The Observer's market-data client (Step 1c item 1; G18, G49) against the fake broker's
// alpaca personality, seeded with the dev stack's recorded day: a chain or a quote that is
// refused, empty or absent is SNAPSHOT_INPUT_MISSING, never an empty or zero value, and an
// answer keeps the bytes it arrived as. Step 1g0: the market-hours read of the daily calendar
// check; a refusal, an absent service, another day's answer or an answer whose hours do not
// fit its is_open is BROKER_READ_FAILED, never a guessed day.
import { canonicalJsonText, codeOf } from '@granivan/core';
import { devDay } from '../../../../tests/helpers/cycle.ts';
import { startFakeBroker, type FakeBroker } from '../../../../tests/helpers/fake-broker.ts';
import { freeLoopbackPort } from '../../../../tests/helpers/loopback-port.ts';
import { CALENDAR_MARKET_HOURS_TOOLS, OBSERVER_MARKET_DATA_TOOLS, brokerToolPins, marketDataSession, marketHoursOf, tcpMarketData, tcpMarketHours } from './market-data.ts';

jest.setTimeout(60_000);

let fake: FakeBroker;

beforeAll(async () => {
  fake = await startFakeBroker({ personality: 'alpaca', needed: [...OBSERVER_MARKET_DATA_TOOLS, ...CALENDAR_MARKET_HOURS_TOOLS] });
  await fake.control('fake/seed', devDay()['seed'] as Record<string, unknown>);
});
afterAll(async () => {
  await fake.close();
});

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    return codeOf(err) ?? String(err);
  }
  return 'no refusal';
}

// The session's close() would close the fake's one connection; these tests close it once, in afterAll.
const session = () => marketDataSession(fake.client);

test("the chain and the underlying quote are the fake's alpaca answers, with their bytes", async () => {
  const chain = await session().chain('SPY', '2026-12-18');
  expect(chain.value.entries).toHaveLength(8);
  expect(new Set(chain.value.entries.map((e) => e.licence))).toEqual(new Set(['ALPACA_MSA']));
  expect(new TextDecoder().decode(chain.bytes)).toBe(canonicalJsonText(chain.value));
  const quote = await session().underlying('SPY');
  expect(quote.value).toMatchObject({ symbol: 'SPY', bid: '602.38', ask: '602.42', licence: 'ALPACA_MSA', plumbing_only: true });
});

test('an expiry with no entry is a missing input, never an empty chain (G18)', async () => {
  expect(await refusal(session().chain('SPY', '2026-12-16'))).toBe('SNAPSHOT_INPUT_MISSING');
});

test('an underlying the service has no quote for is a missing input', async () => {
  expect(await refusal(session().underlying('QQQ'))).toBe('SNAPSHOT_INPUT_MISSING');
});

test('a service that is not listening is a missing input', async () => {
  const port = await freeLoopbackPort();
  const connect = tcpMarketData({ host: '127.0.0.1', port, connectTimeoutMs: 500, callTimeoutMs: 500 }, brokerToolPins(), 'jest-observer');
  expect(await refusal(connect())).toBe('SNAPSHOT_INPUT_MISSING');
});

describe('the market hours (Step 1g0)', () => {
  test("a seeded day is the fake's alpaca answer", async () => {
    expect(await marketHoursOf(fake.client, '2026-12-14')).toMatchObject({
      date: '2026-12-14',
      is_open: true,
      open: '2026-12-14T14:30:00.000000Z',
      close: '2026-12-14T21:00:00.000000Z',
    });
  });

  test('a day the broker states no hours for is a failed read', async () => {
    expect(await refusal(marketHoursOf(fake.client, '2026-12-15'))).toBe('BROKER_READ_FAILED');
  });

  test('a service that is not listening is a failed read', async () => {
    const port = await freeLoopbackPort();
    const read = tcpMarketHours({ host: '127.0.0.1', port, connectTimeoutMs: 500, callTimeoutMs: 500 }, brokerToolPins(), 'jest-observer');
    expect(await refusal(read('2026-12-14'))).toBe('BROKER_READ_FAILED');
  });

  const answering = (value: Record<string, unknown>) => ({ call: () => Promise.resolve({ ok: true as const, value }) }) as unknown as Parameters<typeof marketHoursOf>[0];
  const good = { broker: 'alpaca', as_of: '2026-12-14T13:00:00.000000Z', date: '2026-12-14', is_open: true, open: '2026-12-14T14:30:00.000000Z', close: '2026-12-14T21:00:00.000000Z', src: 'alpaca', licence: 'ALPACA_MSA', receipt_time: '2026-12-14T13:00:00.000000Z' };

  test.each([
    ['another day', { ...good, date: '2026-12-15' }],
    ['an open day without its close', { ...good, close: null }],
    ['a closed day with hours', { ...good, is_open: false }],
  ])('an answer for %s is a failed read', async (_why, value) => {
    expect(await marketHoursOf(answering(good), '2026-12-14')).toMatchObject({ date: '2026-12-14' });
    expect(await refusal(marketHoursOf(answering(value), '2026-12-14'))).toBe('BROKER_READ_FAILED');
  });

  test('a refused call is a failed read', async () => {
    const refusing = { call: () => Promise.resolve({ ok: false as const, code: 'BROKER_CALL_FAILED' }) } as unknown as Parameters<typeof marketHoursOf>[0];
    expect(await refusal(marketHoursOf(refusing, '2026-12-14'))).toBe('BROKER_READ_FAILED');
  });
});
