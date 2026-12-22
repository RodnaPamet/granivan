// One order-service connection per pass, opened only when the pass has broker work (a dev
// stack with no ticket never connects) and closed at the pass's end.
import { codeOf } from '@granivan/core';
import { Refusal } from './deps.ts';
import type { OrderServiceConnector, OrderSession } from './order-service.ts';

export interface PassSession {
  /** The pass's session; a failed connect is a transient refusal with its code. */
  get(): Promise<OrderSession>;
  close(): Promise<void>;
}

export function passSession(orders: OrderServiceConnector): PassSession {
  let open: Promise<OrderSession> | null = null;
  return {
    get() {
      open ??= orders.open().catch((err: unknown) => {
        open = null;
        throw new Refusal('BROKER_READ_FAILED', false, `the order service did not connect (${codeOf(err) ?? 'BROKER_CALL_FAILED'})`);
      });
      return open;
    },
    async close() {
      const s = open;
      open = null;
      if (s !== null) await (await s.catch(() => null))?.close();
    },
  };
}
