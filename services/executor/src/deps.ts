// What the Executor's work needs (Step 1e), wired from the process in extension.ts and from
// real Postgres and the fake broker in tests. Nothing here is a journal stand-in: the journal,
// the lease, the nonce, the triggers and the ledger are the database's.
import { GranivanError, Instant, type Clock, type LadderReading, type ErrorCode, type Logger, type Price, type ProfitTakeFacts, type ProfitTakeParameters } from '@granivan/core';
import { AccountRepository, ExecutorRepository, type AccountId, type DbClient, type Tx } from '@granivan/db';
import type { ChainId, LedgerRecordInput } from '@granivan/ledger';
import type { Usd } from './arithmetic.ts';
import type { HardCapsLoad } from './hard-caps.ts';
import type { OrderServiceConnector } from './order-service.ts';
import type { OwnerControlSettings } from './owner-control.ts';
import type { ReconciledStructures } from './reconciled.ts';
import type { DailyRestart } from './restart-window.ts';

/** The spool writer's one call the Executor uses: resolves after fsync, or throws LEDGER_SPOOL_UNWRITABLE. */
export interface RecordSpool {
  seal(record: LedgerRecordInput): Promise<unknown>;
}

/** Test-only points between the journal's commits and the send (crash tests kill the process here). */
export interface SendHooks {
  afterCommit?(state: 'RESERVED' | 'SEND_ATTEMPTED', clientOrderId: string): Promise<void> | void;
  afterSend?(clientOrderId: string): Promise<void> | void;
  /** Step 1g: called each time an entry sender is constructed (DRY_RUN constructs none). */
  senderConstructed?(): void;
}

/** The Reconciler's settings (Step 1e2). */
export interface ReconcilerSettings {
  /** False only on the dev stack (`dev_reconciler.run`); paper and live always reconcile. */
  readonly runs: boolean;
  /** RECON_INTERVAL_S, in microseconds: the timer on the database clock. */
  readonly intervalMicros: bigint;
  /** §6.4.6's `leg_skew_s`, in microseconds on the broker's clock. */
  readonly legSkewMicros: bigint;
  /** The skeleton parameter file's `exits` group (Step 1c); throws when it cannot be read. */
  readonly profitTakeParameters: () => Promise<ProfitTakeParameters>;
  /** Step 1b2's two fact files; while either is null no profit-take is sent. */
  readonly profitTakeFacts: ProfitTakeFacts;
}

export interface ExecutorDeps {
  readonly db: DbClient;
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  /** The process clock (G3): quote ages, UUIDv7 times. Expiries and the lease read the database's. */
  readonly clock: Clock;
  /** The database clock; tests shift it to simulate days. */
  readonly dbNow: (tx: Tx) => Promise<Instant>;
  readonly log: Logger;
  /** This process's lease holder name: `<process>:<random>`, new at each start. */
  readonly holder: string;
  readonly leaseTtlMs: number;
  readonly batchLimit: number;
  readonly ledgerLockTimeoutMs: number;
  readonly limitTick: Price<Usd>;
  readonly quoteMaxAgeMicros: bigint;
  /** §6.4.5 point 1's `exit_recon_max_age_s`, in microseconds. */
  readonly exitReconMaxAgeMicros: bigint;
  readonly gatewayRestart: DailyRestart;
  readonly orders: OrderServiceConnector;
  /** The binding's ticket public key (32 raw bytes); throws when absent or malformed. */
  readonly ticketPublicKey: () => Promise<Uint8Array>;
  readonly hardCaps: () => Promise<HardCapsLoad>;
  /** The ledger's writable signal for this process and chain; UNKNOWN reads false (G25). */
  readonly ledgerWritable: (chainId: ChainId) => Promise<boolean>;
  readonly spool: RecordSpool | null;
  readonly reconciled: ReconciledStructures;
  readonly reconciler: ReconcilerSettings;
  readonly hooks?: SendHooks;
  /** Step 1g: the HALT sentinel, the signed command files and the owner_command poll. */
  readonly ownerControl: OwnerControlSettings | null;
  /** Step 1g: the execution ladder the Executor obeys for one (venue, strategy) (owner-control.ts's ladderReader). */
  readonly ladder: (accountId: AccountId, venue: string, strategy: string) => Promise<LadderReading>;
  /** Step 1g: the clock-skew check against the NTP reference; null on the dev stack (its replay clock). */
  readonly clockSkew: ClockSkewSettings | null;
  /** Step 1g2 (§6.4.5): the exit price ladder's policy keys, `exit_step_s` and `exit_max_min`, in microseconds. No code default (G12). */
  readonly exitLadder: ExitLadderSettings;
}

/** Step 1g2: one tick toward the natural every `stepMicros`; at the natural within `maxMicros`. */
export interface ExitLadderSettings {
  readonly stepMicros: bigint;
  readonly maxMicros: bigint;
}

/** Step 1g (§5.5, §17): the process clock against the NTP reference, at start and every interval. */
export interface ClockSkewSettings {
  /** The reference's answer (an SNTP query in production; tests inject it and open no socket). */
  readonly reference: () => Promise<Instant>;
  readonly maxSkewMicros: bigint;
  readonly intervalMicros: bigint;
}

/** The process's sending state: the lease epoch it holds, and SEND_BLOCKED. */
export interface SenderState {
  epoch: bigint | null;
  sendBlocked: boolean;
  /** Step 1g: the owner-control directory could not be read this pass; the pass reads HALTED. */
  controlUnreadable?: boolean;
}

/** A refusal: `final` ones are recorded against their ticket and never taken again. */
export class Refusal extends Error {
  readonly code: ErrorCode;
  readonly final: boolean;
  constructor(code: ErrorCode, final: boolean, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'Refusal';
    this.code = code;
    this.final = final;
  }
}

export const dbClockOf = async (tx: Tx): Promise<Instant> => Instant.fromEpochMillis((await ExecutorRepository.databaseNow(tx)).getTime());

/** Instant of a database timestamp. */
export const instantOf = (d: Date): Instant => Instant.fromEpochMillis(d.getTime());

export async function accountOf(deps: ExecutorDeps): Promise<AccountId> {
  const want = deps.binding === 'live' ? 'LIVE' : 'PAPER';
  const found = (await deps.db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === deps.accountAlias && a.binding === want);
  if (found === undefined) throw new GranivanError('CONFIG_REFUSED', `no ${want} account row has the alias in executor.account_alias`);
  return found.accountId;
}
