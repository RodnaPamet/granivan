// A crash-test Executor (Step 1e item 13; §13.6 "crash tests that kill at each journal
// state"). A real Executor on this Jest worker's database clone and the fake broker over
// TCP, with a send hook that SIGKILLs the process at the named point:
//
//   RESERVED        the reservation committed, SEND_ATTEMPTED not yet;
//   SEND_ATTEMPTED  SEND_ATTEMPTED and the record committed, the order not yet sent;
//   SENT            the order sent, its answer not yet classified;
//   CLASSIFIED      the pass ended: the broker's answer classified and committed;
//
// It reports each point it reaches over IPC before it dies, so the parent knows the kill
// happened where it asked.
import { publicKeyFromPem } from '@granivan/core';
import { createExecutor } from '../src/run.ts';
import { depsFor, executorDb } from './fixture.ts';

type Point = 'RESERVED' | 'SEND_ATTEMPTED' | 'SENT' | 'CLASSIFIED';

interface Start {
  readonly alias: string;
  readonly port: number;
  readonly killAt: Point;
  readonly publicPem: string;
  readonly holder: string;
  readonly leaseTtlMs: number;
}

const send = (m: unknown) => new Promise<void>((resolve) => process.send?.(m, () => resolve()));

async function die(point: Point, clientOrderId: string | null): Promise<never> {
  await send({ type: 'killing', point, clientOrderId });
  process.kill(process.pid, 'SIGKILL');
  return new Promise<never>(() => undefined);
}

process.once('message', (raw: unknown) => {
  const s = raw as Start;
  void (async () => {
    const db = executorDb();
    const h = depsFor(db, s.alias, s.port, {
      ticketPublicKey: async () => publicKeyFromPem(s.publicPem),
      holder: s.holder,
      leaseTtlMs: s.leaseTtlMs,
      hooks: {
        afterCommit: async (state, id) => {
          if (state === s.killAt) await die(state, id);
        },
        afterSend: async (id) => {
          if (s.killAt === 'SENT') await die('SENT', id);
        },
      },
    });
    const ex = createExecutor(h.deps);
    const r = await ex.pass();
    const sent = r.entries.find((e) => e.kind === 'SENT');
    if (s.killAt === 'CLASSIFIED') await die('CLASSIFIED', sent?.kind === 'SENT' ? sent.clientOrderId : null);
    await send({ type: 'done', entries: r.entries });
    await db.close();
    process.disconnect?.();
  })().catch(async (err: unknown) => {
    await send({ type: 'error', message: String(err) });
    process.exit(1);
  });
});
