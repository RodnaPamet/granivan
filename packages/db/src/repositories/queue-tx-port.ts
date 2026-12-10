// The narrow handle the queue needs to write in a caller's transaction (Step 0f, spec 2.2.1).
// pg-boss's fromPrisma calls only $queryRawUnsafe on it; exposing that one method keeps every
// Prisma call in packages/db and every pg-boss import in apps/worker (G48 confinement).
import type { Tx } from '../client.ts';

export interface QueueTxPort {
  $queryRawUnsafe<T = unknown>(sql: string, ...values: unknown[]): Promise<T>;
}

export function queueTxPort(tx: Tx): QueueTxPort {
  return { $queryRawUnsafe: <T>(sql: string, ...values: unknown[]) => tx.$queryRawUnsafe<T>(sql, ...values) };
}
