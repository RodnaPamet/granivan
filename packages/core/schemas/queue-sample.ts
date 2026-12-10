/**
 * The payload of the ledger record type `system.queue-sample` v1 (Step 0f, spec 2.3.9): the
 * record the worker's sample job seals once a New York day, on the paper binding only. It
 * proves the queue, the transactional seal and the period key. Strict: an unknown key is
 * refused, never stripped.
 */
import { z } from 'zod';

export const QueueSample = z
  .object({
    period: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/),
  })
  .strict()
  .meta({ title: 'QueueSample' });
export type QueueSample = z.infer<typeof QueueSample>;
