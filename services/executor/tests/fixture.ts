// The Executor's test fixture (Step 1e): real Postgres (this worker's harness clone, as
// executor_paper, the ticket written as validator_paper, the stand-in cycle record sealed as
// worker_paper) and the fake broker over TCP in either personality, reached through the
// production connector (tcpOrderService) so every pass opens a fresh connection. No journal,
// lease, nonce or trigger is stubbed.
//
// The fake serves one TCP client at a time, so the test's control calls (`fake/*`) open their
// own connection, call, close, and wait for the fake to let it go before the Executor's next
// pass connects.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GranivanError, canonicalJsonText, contentId, createLogger, generateKeyPairPem, Instant, InMemoryMetrics, Money, privateKeyFromPem, publicKeyFromPem, signHardCaps, signTicket, systemClock, type Clock, type LadderReading } from '@granivan/core';
import type { HardCapsBody } from '@granivan/core/schemas/executor.ts';
import type { TicketBody } from '@granivan/core/schemas/validator.ts';
import { AccountRepository, ExecutorRepository, ValidatorRepository, type AccountId, type DbClient, type Tx } from '@granivan/db';
import { LEDGER_RECORD_TYPES, parseChainId, putVendorBlobInTransaction, sealInTransaction } from '@granivan/ledger';
import { JsonRpcConnection } from '@granivan/core/src/mcp/json-rpc.ts';
import { tcpTransport } from '@granivan/core/src/mcp/tcp.ts';
import { dbClientAs } from '../../../tests/helpers/db/harness.ts';
import { startListeningPythonChild } from '../../../tests/helpers/python-child.ts';
import { baseline, seedContract } from '../../validator/tests/scenario.ts';
import type { ExecutorDeps } from '../src/deps.ts';
import { dbClockOf } from '../src/deps.ts';
import { hardCapsReader } from '../src/hard-caps.ts';
import { brokerToolPins, tcpOrderService } from '../src/order-service.ts';
import { NO_RECONCILER } from '../src/reconciled.ts';
import { usd } from '../src/venue-quote.ts';
import { PROCESSES, PROFIT_TAKE_FACTS, type OrderPathProcess, type ProfitTakeFacts, type ProfitTakeParameters } from '@granivan/core';

export type Personality = 'alpaca' | 'ibkr';
type Json = Record<string, unknown>;

/** The fake's clock at start (granivan_broker_fake DEFAULT_START), 09:30 New York time. */
export const FAKE_START = Instant.parse('2026-12-14T14:30:00.000000Z');
/** The skeleton file's `exits` group (py/quant/skeleton/spy_skeleton.json). */
export const SKELETON_EXITS: ProfitTakeParameters = { profit_take_fraction: '0.5', profit_take_tick: { currency: 'USD', price: '0.01' }, profit_take_time_in_force: 'GTC' };
/** Step 1b2's two facts as a test records them (the repository records neither yet). */
export const RECORDED_FACTS: ProfitTakeFacts = { gtcOnBag: 'test-recorded', netLimitSign: 'test-recorded' };

export const fixedClock = (at: Instant): Clock => ({ now: () => at, monotonicNs: () => systemClock.monotonicNs() });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const utf8 = (t: string) => new TextEncoder().encode(t);

// ---- the fake broker over TCP ------------------------------------------------------------

export interface TcpFake {
  readonly port: number;
  readonly personality: Personality;
  control(method: `fake/${string}`, params?: Json): Promise<unknown>;
  stop(): Promise<void>;
}

export async function startTcpFake(personality: Personality): Promise<TcpFake> {
  // The fake binds port 0 itself and states the port (never one this worker picked first: another
  // worker's fake could take it in between, and this test would drive that fake instead).
  const { child, port } = await startListeningPythonChild({
    module: 'granivan_broker_fake',
    args: ['--personality', personality, '--control', '--listen', '127.0.0.1:0'],
    event: 'fake_broker.listening',
    deadlineMs: 30_000,
  });
  const control = async (method: `fake/${string}`, params: Json = {}): Promise<unknown> => {
    let last: unknown;
    for (let attempt = 0; attempt < 100; attempt++) {
      let conn: JsonRpcConnection | null = null;
      try {
        conn = new JsonRpcConnection(await tcpTransport('127.0.0.1', port, 1000));
        const out = await conn.request(method, params, 10_000);
        return out;
      } catch (err) {
        last = err;
        await pause(100);
      } finally {
        await conn?.close().catch(() => undefined);
        // Let the fake see the end of this connection before the next one arrives.
        await pause(60);
      }
    }
    throw last;
  };
  await control('fake/state');
  return {
    port,
    personality,
    control,
    stop: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 3000).unref();
      }),
  };
}

/** The dev day's SPY 575/570 put contracts (both brokers' ids). */
export const SHORT = (): Json => seedContract('575.000');
export const LONG = (): Json => seedContract('570.000');

/** Real-time IBKR tags: in the alpaca personality too, so its order path can be priced (G16). */
const IBKR_TAGS = { src: 'ibkr', feed: 'ibkr_realtime', licence: 'IBKR', quality: 'ok', plumbing_only: false };

export function quote(contract: Json, bid: string | null, ask: string | null, tags: Json = IBKR_TAGS): Json {
  return { contract, currency: 'USD', bid, ask, bid_size: '10', ask_size: '12', quote_time: '2026-12-14T14:29:59.000000Z', ...tags };
}

/** 575 bid 0.68 ask 0.72, 570 bid 0.49 ask 0.53: natural 0.15, mid 0.19, far 0.23. */
export async function seedDay(fake: TcpFake, alias: string, over: { quotes?: Json[]; positions?: Json[] } = {}): Promise<void> {
  await fake.control('fake/seed', {
    account: { account_ref: alias },
    positions: over.positions ?? [],
    quotes: { option_quotes: over.quotes ?? [quote(SHORT(), '0.68', '0.72'), quote(LONG(), '0.49', '0.53')], underlying_quotes: [] },
  });
}

export interface FakeState {
  orders: { client_order_id: string; status: string; legs: Json[]; quantity: string; net_limit: Json; price_effect: string; time_in_force: string }[];
  placed_count: number;
  calls: string[];
}

export const fakeState = async (fake: TcpFake): Promise<FakeState> => (await fake.control('fake/state')) as FakeState;

// ---- the database ------------------------------------------------------------------------

export async function accountOf(alias: string): Promise<AccountId> {
  const db = dbClientAs('worker', 'paper');
  try {
    const found = (await db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === alias);
    if (found === undefined) throw new GranivanError('WRONG_ACCOUNT', `no fixture account ${alias}`);
    return found.accountId;
  } finally {
    await db.close();
  }
}

/** Seals the Validator scenario's Proposal on the account's chain as the worker does: the stand-in cycle record. */
export async function sealStandIn(accountId: AccountId): Promise<string> {
  // The same payload sealed again is a new record (its seq and link differ), with its own hash.
  const s = baseline('fixture-6');
  const proposal = s.proposal;
  const db = dbClientAs('worker', 'paper');
  try {
    return await db.transaction(async (tx) => {
      const refs = [];
      for (const v of [s.snapshot, s.candidateSet]) refs.push({ sha256: await putVendorBlobInTransaction(tx, 'ALPACA_MSA', utf8(canonicalJsonText(v))), licence: 'ALPACA_MSA' as const });
      const sealed = await sealInTransaction(
        tx,
        { chainId: parseChainId(accountId), type: 'analyzer.proposal', schemaVersion: 1, payload: proposal, payloadRefs: refs.sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1)) },
        LEDGER_RECORD_TYPES,
        { lockTimeoutMs: 5000 },
      );
      return sealed.recordHash;
    });
  } finally {
    await db.close();
  }
}

export const KEYS = (() => {
  const p = generateKeyPairPem();
  return { privatePem: p.privatePem, publicPem: p.publicPem, priv: privateKeyFromPem(p.privatePem), pub: publicKeyFromPem(p.publicPem) };
})();

export function ticketBody(alias: string, accountId: AccountId, proposalHash: string, expiresAt: Instant): TicketBody {
  return {
    schema_version: 1,
    account_id: accountId,
    account_alias: alias,
    venue: 'ibkr',
    binding: 'paper',
    order_type: 'LIMIT',
    legs: [
      { contract: SHORT() as TicketBody['legs'][number]['contract'], side: 'SELL', ratio: 1, position_intent: 'OPEN' },
      { contract: LONG() as TicketBody['legs'][number]['contract'], side: 'BUY', ratio: 1, position_intent: 'OPEN' },
    ],
    quantity: '1',
    net_limit: { currency: 'USD', price: '0.19' },
    price_effect: 'CREDIT',
    worst_price: { currency: 'USD', price: '0.15' },
    time_in_force: 'DAY',
    strategy_instance: 'spy-put-credit-skeleton',
    strategy_version: '1'.repeat(64),
    proposal_hash: proposalHash,
    snapshot_id: '3'.repeat(64),
    verdict_id: randomBytes(32).toString('hex'),
    mandate_version: null,
    approval_request_hash: null,
    plumbing_only: true,
    max_loss: { amount: '485.00', currency: 'USD' },
    expires_at: expiresAt.toString(),
    nonce: randomBytes(32).toString('hex'),
  };
}

export interface Issued {
  readonly ticketId: string;
  readonly body: TicketBody;
}

/**
 * Writes a signed ticket as validator_paper does: a Verdict row, then the ticket row expiring
 * `ttlS` after the database clock. `edit` changes the body before signing; `tamper` after.
 */
export async function issueTicket(
  alias: string,
  accountId: AccountId,
  proposalHash: string,
  o: { ttlS?: number; edit?: (b: TicketBody) => TicketBody; tamper?: (signed: Json) => Json; key?: Uint8Array } = {},
): Promise<Issued> {
  const db = dbClientAs('validator', 'paper');
  try {
    return await db.transaction(async (tx: Tx) => {
      const now = Instant.fromEpochMillis((await ExecutorRepository.databaseNow(tx)).getTime());
      const expires = now.plusMicros(BigInt(o.ttlS ?? 120) * 1_000_000n);
      let body = ticketBody(alias, accountId, proposalHash, expires);
      if (o.edit !== undefined) body = o.edit(body);
      const signed = signTicket(o.key ?? KEYS.priv, body);
      const stored = o.tamper === undefined ? (signed as unknown as Json) : o.tamper(JSON.parse(JSON.stringify(signed)) as Json);
      await ValidatorRepository.insertVerdict(tx, {
        verdictId: body.verdict_id,
        accountId,
        proposalRecordHash: randomBytes(32).toString('hex'),
        decision: 'SIGN',
        brokerNlvMinor: 2_507_500n,
        body: canonicalJsonText({ stand_in: true }),
      });
      await ValidatorRepository.insertTicket(tx, {
        ticketId: signed.ticket_id,
        accountId,
        verdictId: body.verdict_id,
        nonce: body.nonce,
        body: canonicalJsonText(stored),
        signature: signed.signature,
        expiresAt: new Date(Number(expires.epochMicros / 1000n)),
        maxLossMinor: Money.parseAs('USD', body.max_loss).sign() > 0 ? Money.parseAs('USD', body.max_loss).minor : 1n,
      });
      return { ticketId: signed.ticket_id, body };
    });
  } finally {
    await db.close();
  }
}

// ---- the hard caps -----------------------------------------------------------------------

export const CAPS = (alias: string, over: Partial<HardCapsBody> = {}): HardCapsBody => ({
  schema_version: 1,
  binding: 'paper',
  venue: 'ibkr',
  account_alias: alias,
  defined_risk_only: true,
  max_loss_per_trade: { amount: '500.00', currency: 'USD' },
  max_contracts: 2,
  universe: ['SPY'],
  ...over,
});

/** A secrets directory and a hard-caps file signed with a throwaway stub-signer key. */
export function hardCapsFiles(body: HardCapsBody | null, o: { publicPem?: string | null; text?: string } = {}): { secretsRoot: string; file: string; entry: OrderPathProcess } {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-hard-caps-'));
  const signer = generateKeyPairPem();
  const pub = o.publicPem === undefined ? signer.publicPem : o.publicPem;
  if (pub !== null) {
    writeFileSync(path.join(dir, 'hard-caps-public-key-paper'), pub);
    chmodSync(path.join(dir, 'hard-caps-public-key-paper'), 0o400);
  }
  const file = path.join(dir, 'hard-caps-paper.json');
  if (o.text !== undefined) writeFileSync(file, o.text);
  else if (body !== null) writeFileSync(file, canonicalJsonText(signHardCaps(privateKeyFromPem(signer.privatePem), body)));
  return { secretsRoot: dir, file, entry: PROCESSES['executor-paper'] as OrderPathProcess };
}

// ---- the deps ----------------------------------------------------------------------------

export interface Logged {
  readonly level: string;
  readonly event: string;
  readonly code: string | null;
}

export function capturingLogger(lines: Logged[], clock: Clock) {
  return createLogger({
    clock,
    sink: {
      write: (line: string) => {
        const l = JSON.parse(line) as Logged;
        lines.push({ level: l.level, event: l.event, code: l.code });
      },
    },
    process: 'executor-paper',
    binding: 'paper',
    level: 'debug',
    metrics: new InMemoryMetrics({}),
  });
}

export interface Harness {
  readonly db: DbClient;
  readonly deps: ExecutorDeps;
  readonly logged: Logged[];
}

export function depsFor(db: DbClient, alias: string, port: number, over: Partial<ExecutorDeps> = {}, caps: HardCapsBody | null = CAPS(alias)): Harness {
  const logged: Logged[] = [];
  const clock = fixedClock(FAKE_START.plusMicros(1_000_000n));
  const files = hardCapsFiles(caps);
  const deps: ExecutorDeps = {
    db,
    binding: 'paper',
    accountAlias: alias,
    clock,
    dbNow: dbClockOf,
    log: capturingLogger(logged, clock),
    holder: `executor-paper:${randomBytes(4).toString('hex')}`,
    leaseTtlMs: 5000,
    batchLimit: 10,
    ledgerLockTimeoutMs: 5000,
    limitTick: usd('0.01'),
    quoteMaxAgeMicros: 10_000_000n,
    exitReconMaxAgeMicros: 300_000_000n,
    gatewayRestart: { timeEt: '23:45', windowBeforeMinutes: 5, windowAfterMinutes: 20 },
    orders: tcpOrderService({ host: '127.0.0.1', port, connectTimeoutMs: 2000, callTimeoutMs: 5000 }, brokerToolPins(), 'executor-paper', async () => undefined),
    ticketPublicKey: async () => KEYS.pub,
    hardCaps: hardCapsReader(files.file, files.secretsRoot, files.entry),
    ledgerWritable: async () => true,
    spool: null,
    reconciled: NO_RECONCILER,
    reconciler: { runs: false, intervalMicros: 60_000_000n, legSkewMicros: 10_000_000n, profitTakeParameters: async () => SKELETON_EXITS, profitTakeFacts: PROFIT_TAKE_FACTS },
    // Step 1g: the tests of Steps 1e to 1f send at AUTOMATIC with no owner-control directory and
    // no clock-skew check; the ladder, owner-control and skew tests inject their own.
    ownerControl: null,
    ladder: async () => AUTOMATIC_LADDER,
    clockSkew: null,
    // Step 1g2: the exit ladder's policy keys as the deploy files set them (30 s, 10 min).
    exitLadder: { stepMicros: 30_000_000n, maxMicros: 600_000_000n },
    ...over,
  };
  return { db, deps, logged };
}

/** The ladder at AUTOMATIC on PAPER, as the owner's signed moves would leave it. */
export const AUTOMATIC_LADDER: LadderReading = { binding: 'PAPER', stored: 'AUTOMATIC', effective: 'AUTOMATIC', narrowedBy: null };

/** The database clock shifted by `micros` (a week of simulated time, the absent rule's wait). */
export const shiftedDbNow =
  (micros: bigint) =>
  async (tx: Tx): Promise<Instant> =>
    (await dbClockOf(tx)).plusMicros(micros);

export const executorDb = (): DbClient => dbClientAs('executor', 'paper', undefined, { poolSize: 3 });

export { contentId };
