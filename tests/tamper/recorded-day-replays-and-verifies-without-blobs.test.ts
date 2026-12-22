// A recorded day, end to end, in its own scratch database (Step 1f; §6.5, G25, G26, G43):
// the worker's skeleton cycles (a trade, a NO_TRADE cycle and refusals at MARKET_DATA and at
// SESSION), the Validator signing the trade's Proposal (a Verdict, its inputs, a ticket), the
// Executor sending it and sealing its outcomes, and then `granivan replay --day`:
// - every cycle has a complete sealed record, whatever its outcome (G26);
// - the cycle record and the Proposal the ticket names are sealed before SEND_ATTEMPTED, by
//   ledger order and by the journal's clock;
// - no ALPACA_MSA or IBKR byte is in the ledger: they are payload_refs to vendor_blob and
//   vendor_blob_ibkr only;
// - the replay of the day matches 100%, twice, each in a fresh process, with the same output;
// - with every blob deleted the chain still verifies, and the replay reports each layer that
//   needs a blob as BLOB_ABSENT, never as a match, and continues;
// - an edited sealed record fails verification, and the replay says so.
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import {
  CalendarDate,
  GranivanError,
  InMemoryMetrics,
  Instant,
  canonicalJsonText,
  createLogger,
  makeActorContext,
  noopTracer,
  parseJson,
  systemClock,
  type Clock,
} from '@granivan/core';
import { CycleRecord } from '@granivan/core/schemas/recorder.ts';
import { AccountRepository, ReconciledStateRepository, ValidatorRepository, type AccountId, type DbClient } from '@granivan/db';
import { createVendorBlobStore, postgresChainSource, verifyChain } from '@granivan/ledger';
import { httpQuant } from '../../apps/worker/src/analyzer/quant-client.ts';
import type { MarketDataSession } from '../../apps/worker/src/observer/market-data.ts';
import { skeletonCycle, type CycleServices } from '../../apps/worker/src/queue/jobs/skeleton-cycle.ts';
import { dayReport, replay } from '../../apps/console/src/replay/replay.ts';
import { postgresReplaySource } from '../../apps/console/src/replay/source.ts';
import { createExecutor } from '../../services/executor/src/run.ts';
import { KEYS, depsFor, seedDay, startTcpFake } from '../../services/executor/tests/fixture.ts';
import { policyOf } from '../../services/validator/src/policy.ts';
import { signOne } from '../../services/validator/src/run.ts';
import { NOW, baseline, rereadOf, testConfig } from '../../services/validator/tests/scenario.ts';
import { IN_SESSION, SKELETON_PARAMETERS_FILE, devChain, devReconciledBody, devSessionTable, startQuant, stubMarketData, type QuantChild } from '../helpers/cycle.ts';
import { dbClientAs, dbClientOptionsAs, type RoleConnection, type TestDatabase } from '../helpers/db/harness.ts';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';
import { editSealedPayload } from '../../packages/ledger/tests/tamper/edit-sealed-payload.ts';

jest.setTimeout(300_000);

const ALIAS = 'record-12';
const DAY = '2026-12-14';
const FEE_ROW = { venue: 'ibkr', source: 'IB-36', per_contract: { amount: '0.65', currency: 'USD' }, per_order_minimum: { amount: '1.00', currency: 'USD' } } as const;
const utf8 = (t: string) => new TextEncoder().encode(t);
const quiet = () => createLogger({ clock: systemClock, sink: { write: () => undefined }, process: 'worker-paper', binding: 'paper', level: 'warn', metrics: new InMemoryMetrics({}) });

let quant: QuantChild;
beforeAll(async () => {
  quant = await startQuant();
});
afterAll(async () => {
  await quant.close();
});

const services = (over: Partial<CycleServices> = {}): CycleServices => ({
  binding: 'paper',
  accountAlias: ALIAS,
  parametersFile: SKELETON_PARAMETERS_FILE,
  feeRow: FEE_ROW,
  sessionTable: () => devSessionTable(),
  marketData: () => Promise.resolve(stubMarketData().session),
  marketHours: () => Promise.reject(new Error('the cycle reads no market hours')),
  quant: (signal) => httpQuant({ host: '127.0.0.1', port: quant.port, deadlineMs: 10_000 }, signal),
  ...over,
});

/** One skeleton cycle in its own worker transaction, as run-job runs it. */
async function cycle(worker: DbClient, at: Instant, cycleServices: CycleServices): Promise<string> {
  const clock: Clock = { now: () => at, monotonicNs: () => systemClock.monotonicNs() };
  const out = await worker.transaction((tx) =>
    skeletonCycle({
      job: 'skeleton-cycle',
      jobId: randomUUID(),
      attempt: 1,
      period: null,
      session: null,
      tx,
      log: quiet(),
      span: noopTracer.startSpan('job.run'),
      clock,
      actor: makeActorContext({ actorType: 'JOB', actorId: null, zone: 'BRAIN', binding: 'paper', accountId: null }),
      ledger: { lockTimeoutMs: 5000 },
      signal: new AbortController().signal,
      cycle: cycleServices,
      at: null,
      enqueue: () => Promise.reject(new Error('the cycle enqueues nothing')),
    }),
  );
  return out.kind;
}

/** The whole day on `db`: four cycles, the signer, the Executor. Returns the account. */
async function recordDay(db: TestDatabase): Promise<AccountId> {
  const worker = dbClientAs('worker', 'paper', db, { poolSize: 1 });
  const validator = dbClientAs('validator', 'paper', db, { poolSize: 1 });
  const executor = dbClientAs('executor', 'paper', db, { poolSize: 2 });
  const fake = await startTcpFake('ibkr');
  try {
    const accountId = (await worker.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === ALIAS)?.accountId;
    if (accountId === undefined) throw new Error(`no ${ALIAS}`);
    // The account as the Validator scenario's broker sees it: no position, no working order.
    await executor.transaction((tx) =>
      ReconciledStateRepository.append(tx, { stateId: randomUUID(), accountId, body: parseJson(canonicalJsonText({ ...devReconciledBody(), positions: [], open_orders: [] })) as never }),
    );

    // A trade and a NO_TRADE cycle; the refusals at MARKET_DATA and at SESSION come after the
    // send, since each holds the account REDUCING (DATA_STALE since Step 1g, CALENDAR_NOT_COVERED).
    expect(await cycle(worker, IN_SESSION, services())).toBe('done');
    const noDelta: MarketDataSession = {
      ...stubMarketData().session,
      chain: (_u, expiry) => {
        const c = devChain(expiry);
        const v = { ...c, entries: c.entries.map((e) => ({ ...e, delta: null })) } as typeof c;
        return Promise.resolve({ value: v, bytes: utf8(canonicalJsonText(v)) });
      },
    };
    expect(await cycle(worker, IN_SESSION.plusMicros(60_000_000n), services({ marketData: () => Promise.resolve(noDelta) }))).toBe('done');

    // The signer: the trade's Proposal is the one pending (a NO_TRADE Proposal is not).
    const pending = await validator.transaction((tx) => ValidatorRepository.pendingProposals(tx, accountId, 100));
    expect(pending).toHaveLength(1);
    const s = baseline(ALIAS);
    const evaluation = await signOne(
      {
        db: validator,
        binding: 'paper',
        accountAlias: ALIAS,
        clock: { now: () => NOW, monotonicNs: () => systemClock.monotonicNs() },
        policy: policyOf(testConfig()),
        ticketTtlSeconds: 120,
        batchLimit: 10,
        ledgerLockTimeoutMs: 5000,
        reread: () => {
          const { venueQuoteSha256: _sha, ...r } = rereadOf(s);
          void _sha;
          return Promise.resolve(r);
        },
        blobs: createVendorBlobStore(validator),
        signingKey: () => Promise.resolve(KEYS.priv),
        log: quiet(),
      },
      accountId,
      pending[0] as (typeof pending)[number],
    );
    expect([evaluation.verdict.decision, evaluation.verdict.refusal_codes]).toEqual(['SIGN', []]);

    // The Executor sends it and seals its outcomes.
    await seedDay(fake, ALIAS);
    const h = depsFor(executor, ALIAS, fake.port);
    const ex = createExecutor(h.deps);
    try {
      const pass = await ex.pass();
      expect(pass.entries.map((e) => e.kind)).toEqual(['SENT']);
      expect(pass.recorded).toBeGreaterThanOrEqual(3);
    } finally {
      await ex.release();
    }
    // The refusal at SESSION: no session table is CALENDAR_NOT_COVERED, which also holds the
    // account REDUCING (Step 1g0), so it runs after the trade has been signed and sent.
    const missing = stubMarketData({ chain: () => Promise.reject(new GranivanError('SNAPSHOT_INPUT_MISSING', 'the chain: the service answered no entry')) });
    expect(await cycle(worker, IN_SESSION.plusMicros(120_000_000n), services({ marketData: () => Promise.resolve(missing.session) }))).toBe('refused-recorded');
    expect(await cycle(worker, IN_SESSION.plusMicros(180_000_000n), services({ sessionTable: () => null }))).toBe('refused-recorded');
    return accountId;
  } finally {
    await fake.stop();
    await Promise.all([worker.close(), validator.close(), executor.close()]);
  }
}

interface Cli {
  readonly status: number | null;
  readonly lines: readonly string[];
}

/** `granivan replay --day` in a fresh node process, as the owner runs it. */
function replayCli(db: TestDatabase): Cli {
  const o = dbClientOptionsAs('validator', 'paper', db);
  const r = spawnSync(
    process.execPath,
    [
      path.join(REPO_ROOT, 'apps/console/src/granivan.ts'),
      'replay',
      '--day',
      DAY,
      '--database',
      o.database,
      '--host',
      o.host,
      '--port',
      String(o.port),
      '--password-file',
      o.passwordFile,
      '--quant',
      `127.0.0.1:${String(quant.port)}`,
    ],
    { cwd: REPO_ROOT, env: { PATH: process.env['PATH'] ?? '' }, encoding: 'utf8', timeout: 120_000 },
  );
  return { status: r.status, lines: r.stdout.split('\n').filter((l) => l !== '') };
}

const summaryOf = (cli: Cli) => (parseJson(cli.lines.at(-1) ?? '{}') as { summary: Record<string, unknown> }).summary;

async function ledgerRows(su: RoleConnection, accountId: AccountId) {
  return su.query<{ seq: string; type: string; payload: string; payload_refs: string; written_at: Date }>(
    'SELECT seq::text AS seq, type, payload, payload_refs, written_at FROM public.ledger_record WHERE chain_id = $1 ORDER BY ledger_record.seq',
    [accountId],
  );
}

test('a recorded day: complete records, sealed before the send, replayed 100% twice; blobs deleted are absent, never a match; a tampered record breaks', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const accountId = await recordDay(db);
      const su = await t.superuserOn(db);
      const rows = await ledgerRows(su, accountId);
      const types = rows.map((r) => r.type);

      // Every cycle has its sealed record; the trade's chain has the whole story.
      const cycles = rows.filter((r) => r.type === 'recorder.cycle').map((r) => CycleRecord.parse(parseJson(r.payload)));
      expect(cycles.map((c) => [c.outcome, c.refusal.status === 'PRESENT' ? c.refusal.stage : null])).toEqual([
        ['PROPOSED', null],
        ['NO_TRADE', null],
        ['REFUSED', 'MARKET_DATA'],
        ['REFUSED', 'SESSION'],
      ]);
      for (const ty of ['analyzer.proposal', 'validator.verdict', 'validator.inputs', 'validator.ticket', 'executor.order', 'executor.journal-event']) expect(types).toContain(ty);

      // Sealed before SEND_ATTEMPTED: the trade's cycle record and Proposal come before the
      // order record (sealed in SEND_ATTEMPTED's transaction), and before the journal's stamp.
      const seq = (ty: string) => rows.filter((r) => r.type === ty).map((r) => Number(r.seq));
      const tradeCycle = rows.find((r) => r.type === 'recorder.cycle');
      expect(Number(tradeCycle?.seq)).toBeLessThan(seq('executor.order')[0] ?? 0);
      expect(Math.max(...seq('analyzer.proposal').slice(0, 1))).toBeLessThan(Number(tradeCycle?.seq));
      const [sent] = await su.query<{ recorded_at: Date }>(`SELECT recorded_at FROM public.order_journal_event WHERE account_id = $1 AND to_state = 'SEND_ATTEMPTED'`, [accountId]);
      expect(tradeCycle?.written_at.getTime()).toBeLessThan(sent?.recorded_at.getTime() ?? 0);

      // No vendor byte inline: every ALPACA_MSA and IBKR ref is a stored blob, and no stored
      // blob's text appears in any payload.
      const refs = rows.flatMap((r) => parseJson(r.payload_refs) as { sha256: string; licence: string }[]);
      expect(refs.every((r) => ['PUBLIC', 'ALPACA_MSA', 'IBKR'].includes(r.licence))).toBe(true);
      const blobs = await su.query<{ bytes: Buffer }>(`SELECT bytes FROM public.vendor_blob WHERE licence = 'ALPACA_MSA' UNION ALL SELECT bytes FROM public.vendor_blob_ibkr`);
      expect(blobs.length).toBeGreaterThan(0);
      for (const b of blobs) {
        const text = b.bytes.toString('utf8');
        expect(rows.some((r) => r.payload.includes(text))).toBe(false);
      }

      // The replay of the day, in process and then twice in fresh processes: 100%, the same bytes.
      const validator = dbClientAs('validator', 'paper', db, { poolSize: 1 });
      try {
        const run = await replay({ source: postgresReplaySource(validator), quant: httpQuant({ host: '127.0.0.1', port: quant.port, deadlineMs: 10_000 }, new AbortController().signal) }, { day: CalendarDate.parse(DAY) });
        const report = dayReport(run);
        expect(report).toMatchObject({ cycles: 4, trades: 1, no_trade: 1, match_rate: '100.00', chains_verified: true, layers: { DIFF: 0, BLOB_ABSENT: 0 } });
        expect(report.refusals).toEqual({ 'cycle:CALENDAR_NOT_COVERED': 1, 'cycle:SNAPSHOT_INPUT_MISSING': 1 });
        const trade = run.cycles[0];
        expect(trade?.layers.map((l) => [l.layer, l.result])).toEqual([
          ['SESSION', 'MATCH'],
          ['SNAPSHOT', 'MATCH'],
          ['CANDIDATES', 'MATCH'],
          ['RULES', 'MATCH'],
          ['VALIDATOR', 'MATCH'],
          ['OUTCOME', 'MATCH'],
        ]);
        expect([trade?.traded, (trade?.journal_events ?? 0) >= 3]).toEqual([true, true]);
      } finally {
        await validator.close();
      }
      const first = replayCli(db);
      const second = replayCli(db);
      expect(first.status).toBe(0);
      expect(second.lines).toEqual(first.lines);
      expect(summaryOf(first)).toMatchObject({ cycles: 4, trades: 1, no_trade: 1, match_rate: '100.00', chains_verified: true });

      // Every blob deleted: the chains verify; each layer that needs a blob is BLOB_ABSENT.
      const m = await t.migrator('paper', db);
      await m.query('DELETE FROM public.vendor_blob_ibkr');
      await m.query('DELETE FROM public.vendor_blob');
      const v = dbClientAs('validator', 'paper', db, { poolSize: 1 });
      try {
        const source = postgresChainSource(v);
        expect(await verifyChain(source, accountId)).toMatchObject({ ok: true });
        expect(await verifyChain(source, 'system')).toMatchObject({ ok: true });
      } finally {
        await v.close();
      }
      const purged = replayCli(db);
      expect(purged.status).toBe(3);
      expect(purged.lines.at(-1)).toBe(replayCli(db).lines.at(-1));
      const layers = purged.lines.filter((l) => l.startsWith('{"cycle"')).map((l) => (parseJson(l) as { cycle: { layers: { layer: string; result: string }[] } }).cycle.layers);
      const tradeLayers = Object.fromEntries((layers[0] ?? []).map((l) => [l.layer, l.result]));
      expect(tradeLayers).toEqual({ SESSION: 'BLOB_ABSENT', SNAPSHOT: 'BLOB_ABSENT', CANDIDATES: 'BLOB_ABSENT', RULES: 'BLOB_ABSENT', VALIDATOR: 'BLOB_ABSENT', OUTCOME: 'BLOB_ABSENT' });
      // The replay continued: the refusal at SESSION needs no blob (no table was read) and still matches.
      expect(Object.fromEntries((layers[3] ?? []).map((l) => [l.layer, l.result]))).toMatchObject({ SESSION: 'MATCH', OUTCOME: 'MATCH' });
      const s = summaryOf(purged) as { match_rate: string; layers: { MATCH: number; BLOB_ABSENT: number } };
      expect(s.layers.BLOB_ABSENT).toBeGreaterThan(0);
      expect(s.match_rate).not.toBe('100.00');

      // An edited sealed record (the NO_TRADE cycle made a trade) fails verification.
      const noTrade = rows.filter((r) => r.type === 'recorder.cycle')[1];
      await editSealedPayload(su, accountId, noTrade?.seq ?? '0', '"outcome":"NO_TRADE"', '"outcome":"PROPOSED"');
      const v2 = dbClientAs('validator', 'paper', db, { poolSize: 1 });
      try {
        expect(await verifyChain(postgresChainSource(v2), accountId)).toMatchObject({ ok: false, code: 'LEDGER_HASH_MISMATCH', seq: BigInt(noTrade?.seq ?? '0') });
      } finally {
        await v2.close();
      }
      const tampered = replayCli(db);
      expect(tampered.status).toBe(3);
      expect(tampered.lines.some((l) => l.startsWith('{"chain"') && l.includes('"ok":false') && l.includes('LEDGER_HASH_MISMATCH'))).toBe(true);
      expect(summaryOf(tampered)).toMatchObject({ chains_verified: false });
    }),
  );
});
