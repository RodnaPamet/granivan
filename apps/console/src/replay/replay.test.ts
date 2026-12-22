// `granivan replay` without a database (Step 1f items 4 to 6): its arguments, the diff, the
// day report's arithmetic, and a cycle id the ledger does not hold. The replay over a recorded
// day on Postgres is tests/tamper/recorded-day-replays-and-verifies-without-blobs.test.ts.
import { CalendarDate, codeOf } from '@granivan/core';
import { main } from '../granivan.ts';
import { parseReplayArgs, runReplay } from './command.ts';
import { dayReport, diffJson, type CycleReport, type LayerReport, type ReplaySource } from './replay.ts';

const CONN = ['--database', 'granivan_paper', '--host', 'db', '--port', '5432', '--password-file', '/run/secrets/db-validator-paper'];
const ID = '0f1e2d3c-4b5a-4968-8776-655443322110';

describe('arguments', () => {
  test('a cycle id or a day, the connection, an optional py/quant', () => {
    expect(parseReplayArgs([ID, ...CONN])).toMatchObject({ target: { cycleId: ID }, binding: 'paper', port: 5432, quant: null });
    const day = parseReplayArgs(['--day', '2026-12-14', ...CONN, '--quant', 'quant:7500']);
    expect([('day' in day.target ? day.target.day.toString() : null), day.quant]).toEqual(['2026-12-14', { host: 'quant', port: 7500 }]);
  });

  test.each([
    ['neither a cycle nor a day', [...CONN]],
    ['both', [ID, '--day', '2026-12-14', ...CONN]],
    ['a cycle id that is not a UUID', ['cycle-1', ...CONN]],
    ['a day that is not a date', ['--day', '2026-13-01', ...CONN]],
    ['a database of no binding', [ID, ...CONN.slice(2), '--database', 'postgres']],
    ['a password on the command line', [ID, ...CONN, '--password', 'x']],
    ['a quant without a port', [ID, ...CONN, '--quant', 'quant']],
  ])('%s is CONSOLE_ARGS_INVALID, exit 2', async (_name, argv) => {
    let thrown: unknown = null;
    try {
      parseReplayArgs(argv);
    } catch (err) {
      thrown = err;
    }
    expect(codeOf(thrown)).toBe('CONSOLE_ARGS_INVALID');
    const lines: string[] = [];
    expect(await main(['replay', ...argv], { out: (l) => lines.push(l) })).toBe(2);
  });
});

const empty: ReplaySource = {
  chains: () => Promise.resolve([]),
  records: () => Promise.resolve([]),
  blob: () => Promise.resolve({ status: 'BLOB_ABSENT' }),
  verify: (chainId) => Promise.resolve({ ok: true, chainId, records: 0n, lastHash: null }),
};

test('a cycle id the ledger does not hold is REPLAY_CYCLE_NOT_FOUND; a day without cycles is an empty report', async () => {
  const lines: string[] = [];
  await expect(runReplay({ source: empty, quant: null }, { cycleId: ID }, { out: (l) => lines.push(l) })).rejects.toMatchObject({ code: 'REPLAY_CYCLE_NOT_FOUND' });
  expect(await runReplay({ source: empty, quant: null }, { day: CalendarDate.parse('2026-12-14') }, { out: (l) => lines.push(l) })).toBe(0);
  expect(lines).toEqual(['{"summary":{"chains_verified":true,"cycles":0,"layers":{"BLOB_ABSENT":0,"DIFF":0,"MATCH":0,"NOT_REPLAYED":0},"match_rate":null,"no_trade":0,"refusals":{},"target":"2026-12-14","trades":0}}']);
});

test('the diff names every leaf that differs, by path', () => {
  expect(diffJson({ a: 1, b: [1, 2], c: { d: 'x' } }, { a: 1, b: [1, 3, 4], c: { d: 'y' }, e: null })).toEqual([
    { path: '$.b[1]', recorded: 2, replayed: 3 },
    { path: '$.b[2]', recorded: null, replayed: 4 },
    { path: '$.c.d', recorded: 'x', replayed: 'y' },
  ]);
  expect(diffJson({ a: [1] }, { a: [1] })).toEqual([]);
});

const L = (result: LayerReport['result']): LayerReport => ({ layer: 'SNAPSHOT', result, detail: null, diff: [] });
const cycle = (over: Partial<CycleReport>): CycleReport => ({
  cycle_id: ID,
  account_alias: 'paper-main',
  admitted_at: '2026-12-14T15:00:00.000000Z',
  outcome: 'PROPOSED',
  refusal: null,
  verdict: null,
  ticket_refusals: [],
  traded: false,
  journal_events: 0,
  fills: 0,
  layers: [],
  ...over,
});

test('the day report: trades, no-trade cycles, refusals by reason, and an absent blob never counted as a match', () => {
  const r = dayReport({
    chains: [{ chain: 'paper-main', ok: true, seq: null, code: null }],
    cycles: [
      cycle({ traded: true, verdict: { decision: 'SIGN', refusal_codes: [] }, layers: [L('MATCH'), L('MATCH')] }),
      cycle({ outcome: 'NO_TRADE', layers: [L('MATCH'), L('BLOB_ABSENT')] }),
      cycle({ outcome: 'REFUSED', refusal: { code: 'SNAPSHOT_INPUT_MISSING', stage: 'MARKET_DATA' }, layers: [L('MATCH'), L('NOT_REPLAYED')] }),
      cycle({ verdict: { decision: 'REFUSE', refusal_codes: ['QUOTE_STALE', 'NLV_MISMATCH'] }, ticket_refusals: [], layers: [L('DIFF')] }),
      cycle({ verdict: { decision: 'SIGN', refusal_codes: [] }, ticket_refusals: ['TICKET_EXPIRED'], layers: [] }),
    ],
  });
  expect(r).toEqual({
    cycles: 5,
    trades: 1,
    no_trade: 1,
    refusals: { 'cycle:SNAPSHOT_INPUT_MISSING': 1, 'executor:TICKET_EXPIRED': 1, 'validator:NLV_MISMATCH': 1, 'validator:QUOTE_STALE': 1 },
    layers: { MATCH: 4, DIFF: 1, BLOB_ABSENT: 1, NOT_REPLAYED: 1 },
    // 4 of the 6 layers replayed: the absent one is not a match; the one not replayed is not counted.
    match_rate: '66.66',
    chains_verified: true,
  });
});
