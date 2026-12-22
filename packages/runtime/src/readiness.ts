// Readiness (Step 0e, spec 2.1.1). A closed list of checks per process kind, run in
// parallel, each under its own timeout. A check never throws to the server: a thrown error
// becomes a code, and its message is never reported (it could hold driver text). The run
// is single-flight: a request that arrives while a run is in flight gets that run's report.
import { codeOf, type Binding, type ErrorCode } from '@granivan/core';
import type { LedgerWritableReason } from '@granivan/ledger';

export type CheckName = 'database' | 'database_binding' | 'ledger' | 'signing_key' | 'ticket_public_key' | 'desk_live_connection' | 'worker_heartbeat';
/** A ledger reason, a dead sealer child, or the job class of a stale worker heartbeat (Step 0f). */
export type ReadyDetail = LedgerWritableReason | 'SEALER_EXITED' | (string & {});

export type CheckResult =
  | { readonly status: 'ok'; readonly live?: 'closed' }
  | { readonly status: 'error'; readonly code: ErrorCode; readonly detail?: ReadyDetail };

export interface ReadyCheck {
  readonly name: CheckName;
  /** The code a throw from run() reports when the error carries none of the union. */
  readonly failCode: ErrorCode;
  run(signal: AbortSignal): Promise<CheckResult>;
}

export type CheckReport = { readonly name: CheckName } & CheckResult;

export interface ReadinessReport {
  readonly status: 'ready' | 'not_ready';
  readonly binding: Binding | null;
  readonly checks: readonly CheckReport[];
  readonly failed: readonly ErrorCode[];
}

async function runOne(check: ReadyCheck, timeoutMs: number): Promise<CheckReport> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<CheckResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ status: 'error', code: 'READY_CHECK_TIMEOUT' });
    }, timeoutMs);
  });
  const ran = (async (): Promise<CheckResult> => {
    try {
      return await check.run(controller.signal);
    } catch (err) {
      return { status: 'error', code: codeOf(err) ?? check.failCode };
    }
  })();
  try {
    return { name: check.name, ...(await Promise.race([ran, timeout])) };
  } finally {
    clearTimeout(timer);
  }
}

export async function runReadiness(checks: readonly ReadyCheck[], timeoutMs: number, binding: Binding | null): Promise<ReadinessReport> {
  const reports = await Promise.all(checks.map((c) => runOne(c, timeoutMs)));
  const failed: ErrorCode[] = [];
  for (const r of reports) if (r.status === 'error' && !failed.includes(r.code)) failed.push(r.code);
  return { status: failed.length === 0 ? 'ready' : 'not_ready', binding, checks: reports, failed };
}

/** A single-flight runner: concurrent calls during one run share its report. */
export function singleFlightReadiness(checks: readonly ReadyCheck[], timeoutMs: number, binding: Binding | null): () => Promise<ReadinessReport> {
  let inFlight: Promise<ReadinessReport> | null = null;
  return () => {
    if (inFlight !== null) return inFlight;
    const run = runReadiness(checks, timeoutMs, binding).finally(() => {
      inFlight = null;
    });
    inFlight = run;
    return run;
  };
}
