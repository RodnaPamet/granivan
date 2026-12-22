// The Observer's market-data client (Step 1c item 1; G18, G49) against the fake broker's
// alpaca personality, seeded with the dev stack's recorded day: a chain or a quote that is
// refused, empty or absent is SNAPSHOT_INPUT_MISSING, never an empty or zero value, and an
// answer keeps the bytes it arrived as.
import { canonicalJsonText, codeOf } from '@granivan/core';
import { devDay } from '../../../../tests/helpers/cycle.ts';
import { freeLoopbackPort, startFakeBroker, type FakeBroker } from '../../../../tests/helpers/fake-broker.ts';
import { OBSERVER_MARKET_DATA_TOOLS, brokerToolPins, marketDataSession, tcpMarketData } from './market-data.ts';

jest.setTimeout(60_000);

let fake: FakeBroker;

beforeAll(async () => {
  fake = await startFakeBroker({ personality: 'alpaca', needed: OBSERVER_MARKET_DATA_TOOLS });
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
