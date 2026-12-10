// Per-item failure isolation (Step 0f, spec 2.3.8): one item's failure is caught, reduced to its
// code and counted, and never stops the others. Each item's key is the period key plus the
// item's own key, so it changes every period.
import { codeOf, type ErrorCode, type Logger } from '@granivan/core';

export interface FanOutResult {
  readonly ok: number;
  readonly failed: number;
  readonly failedCodes: readonly ErrorCode[];
}

export async function fanOut<T>(
  items: readonly T[],
  periodKey: string,
  keyOf: (t: T) => string,
  perItem: (t: T, key: string) => Promise<void>,
  o: { readonly concurrency: number; readonly log: Logger },
): Promise<FanOutResult> {
  let ok = 0;
  const failedCodes: ErrorCode[] = [];
  let next = 0;
  const lane = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      const item = items[i] as T;
      try {
        await perItem(item, `${periodKey}:${keyOf(item)}`);
        ok++;
      } catch (err) {
        const code = codeOf(err) ?? 'JOB_HANDLER_FAILED';
        failedCodes.push(code);
        o.log.warn('fan_out.item_failed', { code });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(o.concurrency, items.length)) }, lane));
  return { ok, failed: failedCodes.length, failedCodes };
}
