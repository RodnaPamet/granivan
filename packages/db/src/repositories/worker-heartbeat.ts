// The worker's proof-of-work heartbeat (Step 0f, spec 2.4). Written only through the two
// SECURITY DEFINER functions, with database time and the caller's own session user; read for
// readiness. Liveness only: the dead-man switch that runs off the Mac is Step 7f's.
import type { Tx } from '../client.ts';

export interface HeartbeatReading {
  readonly watchSince: Date;
  readonly lastFinishedAt: Date | null;
  readonly dbNow: Date;
}

export const WorkerHeartbeatRepository = {
  async watch(tx: Tx, jobClass: string): Promise<void> {
    await tx.$queryRaw`SELECT public.worker_heartbeat_watch(${jobClass})::text AS ok`;
  },

  async record(tx: Tx, jobClass: string, jobId: string): Promise<void> {
    await tx.$queryRaw`SELECT public.worker_heartbeat_record(${jobClass}, ${jobId}::uuid)::text AS ok`;
  },

  async read(tx: Tx, processName: string, jobClass: string): Promise<HeartbeatReading | null> {
    const rows = await tx.$queryRaw<{ watch_since: Date; last_finished_at: Date | null; db_now: Date }[]>`SELECT h.watch_since,
      h.last_finished_at, now() AS db_now FROM public.worker_heartbeat AS h
      WHERE h.process_name = ${processName} AND h.job_class = ${jobClass}`;
    const r = rows[0];
    return r === undefined ? null : { watchSince: r.watch_since, lastFinishedAt: r.last_finished_at, dbNow: r.db_now };
  },
};
