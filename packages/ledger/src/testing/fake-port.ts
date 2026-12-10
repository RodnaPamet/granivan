// An in-memory SealerDbPort for the sealer's unit tests: a database clock that moves
// forward on every read, chains, status rows, and scripted refusals.
import { Instant } from '@granivan/core';
import type { ChainId } from '../chain-id.ts';
import { LedgerDbError } from '../codes.ts';
import type { AppendResult, DatabaseIdentity, OwnedRow, SealerDbPort } from '../sealer/db-port.ts';
import type { SpoolLineRecord } from '../spool/line.ts';

export interface StatusWrite {
  readonly chainId: string;
  readonly event: 'SEEN' | 'SUCCESS' | 'FAILURE';
  readonly code: string | null;
  readonly oldest: string | null;
  readonly at: string;
}

export const dbError = {
  lockTimeout: () => new LedgerDbError('LEDGER_LOCK_TIMEOUT', '55P03', 'canceling statement due to lock timeout'),
  revoked: () => new LedgerDbError(null, '42501', 'permission denied for function ledger_append'),
  chainUnknown: () => new LedgerDbError('LEDGER_CHAIN_UNKNOWN', '22023', 'LEDGER_CHAIN_UNKNOWN'),
  clockRegression: () => new LedgerDbError('LEDGER_CLOCK_REGRESSION', '22008', 'LEDGER_CLOCK_REGRESSION'),
  notOwner: () => new LedgerDbError('LEDGER_STATUS_NOT_OWNER', '42501', 'LEDGER_STATUS_NOT_OWNER'),
  connection: () => new LedgerDbError(null, null, 'Connection terminated'),
};

export class FakePort implements SealerDbPort {
  #tick = 0n;
  readonly base = Instant.parse('2026-12-10T00:00:00.000000Z');
  readonly identityValue: DatabaseIdentity = { database: 'granivan_paper', binding: 'paper' };
  readonly sealed = new Map<string, { chainId: string; seq: bigint }>();
  readonly order: string[] = [];
  readonly seqs = new Map<string, bigint>();
  readonly writes: StatusWrite[] = [];
  readonly appendCalls: { spoolId: string; oldest: string | null; spoolFailure: boolean }[] = [];
  /** Rows of this process another role holds: every write to them is refused. */
  readonly foreign = new Set<string>();
  ownedRowsValue: OwnedRow[] = [];
  /** Consumed one per append attempt: an Error to throw, or null to succeed. */
  appendScript: (Error | null)[] = [];
  /** Runs inside an append before it resolves (to hold one in flight). */
  appendGate: (() => Promise<void>) | null = null;

  now(): string {
    this.#tick += 1000n;
    return this.base.plusMicros(this.#tick).toString();
  }

  async dbTime(): Promise<string> {
    return this.now();
  }

  async identity(): Promise<DatabaseIdentity> {
    return this.identityValue;
  }

  async ownedRows(): Promise<readonly OwnedRow[]> {
    return this.ownedRowsValue;
  }

  #write(chainId: string, event: StatusWrite['event'], code: string | null, oldest: string | null): void {
    if (this.foreign.has(chainId)) throw dbError.notOwner();
    this.writes.push({ chainId, event, code, oldest, at: this.now() });
  }

  async appendAndRecord(line: SpoolLineRecord, oldest: string | null, spoolFailure: boolean): Promise<AppendResult> {
    this.appendCalls.push({ spoolId: line.spoolId, oldest, spoolFailure });
    const scripted = this.appendScript.shift();
    if (scripted instanceof Error) throw scripted;
    await this.appendGate?.();
    if (this.foreign.has(line.chainId)) throw dbError.notOwner();
    const old = this.sealed.get(line.spoolId);
    let seq: bigint;
    if (old !== undefined) seq = old.seq;
    else {
      seq = (this.seqs.get(line.chainId) ?? 0n) + 1n;
      this.seqs.set(line.chainId, seq);
      this.sealed.set(line.spoolId, { chainId: line.chainId, seq });
      this.order.push(line.spoolId);
    }
    this.#write(line.chainId, 'SUCCESS', null, oldest);
    if (spoolFailure) this.#write(line.chainId, 'FAILURE', 'LEDGER_SPOOL_UNWRITABLE', oldest);
    return { seq, recordHash: '0'.repeat(64), replayed: old !== undefined };
  }

  async recordStatus(chainId: ChainId, event: 'SEEN' | 'FAILURE', code: string | null, oldest: string | null): Promise<void> {
    this.#write(chainId, event, code, oldest);
  }

  async countSealed(spoolIds: readonly string[]): Promise<number> {
    return spoolIds.filter((s) => this.sealed.has(s)).length;
  }

  writesFor(chainId: string): StatusWrite[] {
    return this.writes.filter((w) => w.chainId === chainId);
  }
}

/** Polls until `cond` holds or `ms` passes (timers only; no clock read). */
export async function until(cond: () => boolean, ms = 5000, what = 'condition'): Promise<void> {
  for (let waited = 0; !cond(); waited += 10) {
    if (waited >= ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
