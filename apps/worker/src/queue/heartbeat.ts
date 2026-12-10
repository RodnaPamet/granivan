// Readiness from the proof-of-work heartbeat (Step 0f, spec 2.4). One check per watched job
// class of this worker's binding: WORKER_STALE when an occurrence came due after the last
// finished run and more than the class's limit has passed since. Database time throughout.
// Liveness only: the dead-man switch that runs off the Mac is Step 7f's.
import { GranivanError } from '@granivan/core';
import { WorkerHeartbeatRepository, type DbClient } from '@granivan/db';
import type { ReadyCheck } from '@granivan/runtime';
import { isStale, type Preview } from './staleness.ts';

export interface WatchedClass {
  readonly jobClass: string;
  readonly cron: string;
  readonly limitS: number;
}

export function workerHeartbeatChecks(db: DbClient, processName: string, watched: readonly WatchedClass[], preview: Preview): ReadyCheck[] {
  return watched.map((w) => ({
    name: 'worker_heartbeat' as const,
    failCode: 'DATABASE_UNREACHABLE' as const,
    run: async () => {
      let reading;
      try {
        reading = await db.transaction((tx) => WorkerHeartbeatRepository.read(tx, processName, w.jobClass));
      } catch {
        throw new GranivanError('DATABASE_UNREACHABLE', 'the heartbeat read failed');
      }
      if (reading === null) return { status: 'error' as const, code: 'WORKER_STALE' as const, detail: w.jobClass };
      const since = reading.lastFinishedAt ?? reading.watchSince;
      if (isStale(w.cron, since, reading.dbNow, w.limitS, preview)) return { status: 'error' as const, code: 'WORKER_STALE' as const, detail: w.jobClass };
      return { status: 'ok' as const };
    },
  }));
}
