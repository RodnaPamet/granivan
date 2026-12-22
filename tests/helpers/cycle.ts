// The skeleton cycle's test inputs (Step 1c), from the dev stack's recorded day
// (deploy/dev/days/2026-12-14.json): its session table, its reconciled body (as the dev
// stack's setup seeds it), alpaca-read answers built from its chain with the alpaca
// personality's tags, and py/quant started through the guarded Python helper on a free
// loopback port (G49: the child runs the network guard first).
import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Instant, canonicalJsonText, parseJson, sessionTableFromDocument, type SessionTableReader } from '@granivan/core';
import type { ReconciledStateBody } from '@granivan/core/schemas/snapshot.ts';
import { reconciledBodyFromDay } from '../../scripts/db/lib/reconciled-seed.ts';
import type { ChainAnswer, MarketDataSession, UnderlyingAnswer } from '../../apps/worker/src/observer/market-data.ts';
import type { ReconciledRecords } from '../../apps/worker/src/observer/reconciled.ts';
import { freeLoopbackPort } from './fake-broker.ts';
import { spawnPythonChild } from './python-child.ts';
import { REPO_ROOT } from './repo-files.ts';

export const DEV_DAY_FILE = path.join(REPO_ROOT, 'deploy/dev/days/2026-12-14.json');
export const SKELETON_PARAMETERS_FILE = path.join(REPO_ROOT, 'py/quant/skeleton/spy_skeleton.json');

type Json = Record<string, unknown>;
export const devDay = (): Json => parseJson(readFileSync(DEV_DAY_FILE, 'utf8')) as Json;

export const devSessionTable = (): SessionTableReader => sessionTableFromDocument(devDay()['session_table']);

/** An instant inside the recorded day's session (10:00 ET). */
export const IN_SESSION = Instant.parse('2026-12-14T15:00:00.000000Z');
export const RECEIPT = '2026-12-14T15:00:00.100000Z';

export function devReconciledBody(): ReconciledStateBody {
  return parseJson(reconciledBodyFromDay(devDay(), 'ibkr')) as ReconciledStateBody;
}

export function devRecords(body: ReconciledStateBody = devReconciledBody()): ReconciledRecords {
  return { body, eventTime: Instant.parse(body.broker_as_of), receiptTime: Instant.parse('2026-12-14T14:59:00.000000Z') };
}

const OPTION_TAGS = { src: 'alpaca', feed: 'alpaca_indicative', licence: 'ALPACA_MSA', quality: 'indicative', plumbing_only: true } as const;
const UNDERLYING_TAGS = { src: 'alpaca', feed: 'alpaca_iex', licence: 'ALPACA_MSA', quality: 'indicative', plumbing_only: true } as const;

/** get_option_chain's answer for one expiry of the recorded day, as the alpaca fake gives it. */
export function devChain(expiry: string): ChainAnswer {
  const seed = devDay()['seed'] as Json;
  const entries = (seed['chain'] as Json[]).filter((e) => (e['contract'] as Json)['expiry'] === expiry).map((e) => ({ ...OPTION_TAGS, ...e, receipt_time: RECEIPT }));
  return { broker: 'alpaca', as_of: RECEIPT, underlying: 'SPY', expiry, entries } as ChainAnswer;
}

export function devUnderlying(): UnderlyingAnswer {
  const seed = devDay()['seed'] as Json;
  const q = ((seed['quotes'] as Json)['underlying_quotes'] as Json[])[0] as Json;
  return { ...UNDERLYING_TAGS, ...q, receipt_time: RECEIPT } as UnderlyingAnswer;
}

const bytes = (v: unknown) => new TextEncoder().encode(canonicalJsonText(v));

/** get_quotes' whole answer for the recorded day's SPY quote, as the session stores its bytes. */
export const devQuotesAnswer = (): unknown => ({ broker: 'alpaca', as_of: RECEIPT, option_quotes: [], underlying_quotes: [devUnderlying()] });

/** A market-data session over fixed answers; `chain` and `underlying` may be overridden to refuse. */
export function stubMarketData(over: Partial<Pick<MarketDataSession, 'chain' | 'underlying'>> = {}): { session: MarketDataSession; closed: () => boolean } {
  let closed = false;
  const session: MarketDataSession = {
    chain: over.chain ?? ((_u, expiry) => Promise.resolve({ value: devChain(expiry), bytes: bytes(devChain(expiry)) })),
    underlying: over.underlying ?? (() => Promise.resolve({ value: devUnderlying(), bytes: bytes(devQuotesAnswer()) })),
    close: () => {
      closed = true;
      return Promise.resolve();
    },
  };
  return { session, closed: () => closed };
}

export interface QuantChild {
  readonly port: number;
  close(): Promise<void>;
}

function healthy(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/healthz', agent: false }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
  });
}

/** py/quant on a free loopback port with the committed parameter file (or another). */
export async function startQuant(params: string = SKELETON_PARAMETERS_FILE): Promise<QuantChild> {
  const port = await freeLoopbackPort();
  const child = spawnPythonChild({ module: 'granivan_quant', args: ['--params', params, '--listen', `127.0.0.1:${String(port)}`] });
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString('utf8')).slice(-2000)));
  child.stdout.resume();
  const close = () =>
    new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once('exit', () => resolve());
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    });
  for (let waited = 0; waited < 30_000; waited += 100) {
    if (child.exitCode !== null) throw new Error(`py/quant exited ${String(child.exitCode)}: ${stderr}`);
    if (await healthy(port)) return { port, close };
    await new Promise((r) => setTimeout(r, 100));
  }
  await close();
  throw new Error(`py/quant did not answer /healthz: ${stderr}`);
}
