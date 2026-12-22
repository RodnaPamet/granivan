// The Executor's own work in the start sequence (Step 1e; G48): a poll of its own tables,
// never a queue. Every `poll_interval_ms` one pass runs (run.ts); a pass that throws is logged
// and the next one runs on time, except after JOURNAL_STATE_CONFLICT, which stops the polls
// until a restart. Shutdown: stop taking work ends the loop; the drain waits for the pass in
// flight and lets the lease expire; the cut leaves it (its transaction rolls back).
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { GranivanError, PROFIT_TAKE_FACTS, codeOf, publicKeyFromPem, type OrderPathProcess, type ProfitTakeParameters } from '@granivan/core';
import { SkeletonParameters } from '@granivan/core/schemas/analyzer.ts';
import { createLedgerWritableReader, isLedgerWritable } from '@granivan/ledger';
import { sntpReference, type ExtendContext, type ProcessExtension } from '@granivan/runtime';
import { dbClockOf, type ExecutorDeps } from './deps.ts';
import { hardCapsReader, ownerPublicKeyReader } from './hard-caps.ts';
import { ladderReader } from './owner-control.ts';
import { brokerToolPins, clientTokenReader, tcpOrderService } from './order-service.ts';
import { reconciledFromJournal } from './reconciled.ts';
import { createExecutor } from './run.ts';
import { usd } from './venue-quote.ts';

/** The binding's ticket public key file (registry kind `ticket-public-key`), parsed on every call. */
export function ticketPublicKeyReader(secretsRoot: string, entry: OrderPathProcess): () => Promise<Uint8Array> {
  const decl = entry.secrets.find((s) => s.kind === 'ticket-public-key');
  return async () => {
    if (decl === undefined) throw new GranivanError('TICKET_PUBLIC_KEY_ABSENT', 'this process declares no ticket public key');
    let text: string;
    try {
      text = await readFile(path.join(secretsRoot, decl.name), 'utf8');
    } catch {
      throw new GranivanError('TICKET_PUBLIC_KEY_ABSENT', `${decl.name} could not be read`);
    }
    return publicKeyFromPem(text);
  };
}

/** The skeleton parameter file's `exits` group (Step 1c), parsed on every call; throws when unreadable or out of shape. */
export function profitTakeParametersReader(file: string): () => Promise<ProfitTakeParameters> {
  return async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      throw new GranivanError('CONFIG_REFUSED', 'the skeleton parameter file could not be read');
    }
    const p = SkeletonParameters.safeParse(parsed);
    if (!p.success) throw new GranivanError('CONFIG_REFUSED', 'the skeleton parameter file fails its schema');
    return p.data.exits;
  };
}

export function executorDeps(ctx: ExtendContext): ExecutorDeps {
  const x = ctx.config.executor;
  const ledger = ctx.config.ledger;
  if (x === null || ledger === null || !ctx.entry.orderPath) throw new GranivanError('CONFIG_REFUSED', 'the executor needs its executor and ledger sections');
  const reader = createLedgerWritableReader({
    db: ctx.db,
    processName: ctx.entry.name,
    sealerSeenLimitMs: ledger.sealerSeenLimitMs,
    oldestUnsealedLimitMs: ledger.oldestUnsealedLimitMs,
  });
  const ownerKey = ownerPublicKeyReader(ctx.secretsRoot, ctx.entry);
  const base = { db: ctx.db, binding: ctx.binding, accountAlias: x.accountAlias };
  return {
    db: ctx.db,
    binding: ctx.binding,
    accountAlias: x.accountAlias,
    clock: ctx.clock,
    dbNow: dbClockOf,
    log: ctx.log,
    holder: `${ctx.entry.name}:${randomBytes(8).toString('hex')}`,
    leaseTtlMs: x.leaseTtlMs,
    batchLimit: x.batchLimit,
    ledgerLockTimeoutMs: ledger.lockTimeoutMs,
    limitTick: usd(x.limitTick),
    quoteMaxAgeMicros: BigInt(x.quoteMaxAgeMs) * 1000n,
    exitReconMaxAgeMicros: BigInt(x.exitReconMaxAgeSeconds) * 1_000_000n,
    exitLadder: { stepMicros: BigInt(x.exitStepSeconds) * 1_000_000n, maxMicros: BigInt(x.exitMaxMinutes) * 60_000_000n },
    gatewayRestart: x.gatewayRestart,
    orders: tcpOrderService(x.ibkrOrders, brokerToolPins(), ctx.entry.name, clientTokenReader(ctx.secretsRoot, ctx.entry)),
    ticketPublicKey: ticketPublicKeyReader(ctx.secretsRoot, ctx.entry),
    hardCaps: hardCapsReader(x.hardCapsFile, ctx.secretsRoot, ctx.entry),
    ledgerWritable: async (chainId) => isLedgerWritable(await reader.readLedgerWritable(chainId)),
    spool: ctx.spool,
    reconciled: reconciledFromJournal(ctx.db),
    reconciler: {
      runs: x.reconcilerRuns,
      intervalMicros: BigInt(x.reconIntervalSeconds) * 1_000_000n,
      legSkewMicros: BigInt(x.legSkewSeconds) * 1_000_000n,
      profitTakeParameters: profitTakeParametersReader(x.skeletonParametersFile),
      profitTakeFacts: PROFIT_TAKE_FACTS,
    },
    ownerControl: { dir: x.ownerControlDir, widenDwellMicros: BigInt(x.ladderWidenDwellSeconds) * 1_000_000n, publicKey: ownerKey },
    ladder: ladderReader(base, ownerKey),
    clockSkew:
      x.clockSkew === null
        ? null
        : {
            reference: sntpReference(ctx.clock, x.clockSkew.ntpHost, x.clockSkew.ntpPort, x.clockSkew.timeoutMs),
            maxSkewMicros: BigInt(x.clockSkew.maxSkewMs) * 1000n,
            intervalMicros: BigInt(x.clockSkew.intervalSeconds) * 1_000_000n,
          },
  };
}

export async function startExecutor(ctx: ExtendContext): Promise<ProcessExtension> {
  const deps = executorDeps(ctx);
  const executor = createExecutor(deps);
  const interval = ctx.config.executor?.pollIntervalMs ?? 0;
  let stopping = false;
  let wake: () => void = () => {};
  const loop = (async () => {
    while (!stopping && !executor.state.stopped) {
      try {
        await executor.pass();
      } catch (err) {
        deps.log.error('executor.pass_failed', codeOf(err) ?? 'JOURNAL_NOT_WRITTEN');
      }
      if (stopping || executor.state.stopped) break;
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, interval);
        wake = () => {
          clearTimeout(t);
          resolve();
        };
      });
    }
  })();
  return {
    checks: [],
    stopTakingWork: async () => {
      stopping = true;
      wake();
    },
    drain: async () => {
      await loop;
      await executor.release();
    },
    onDrainCut: () => {
      stopping = true;
      wake();
    },
  };
}
