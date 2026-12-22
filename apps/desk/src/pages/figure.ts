// Every figure a page shows renders through the display formatter (Step 1h item 2; §9.5;
// packages/core/src/display.ts, the vectors of evals/display/vectors.json): a missing value
// is "— REASON", never 0, and a stale one shows its age. A price whose tick table the desk
// does not hold is "— TICK_TABLE_UNKNOWN", never a guessed scale.
import { DisplayError, formatDisplayVector } from '@granivan/core';
import type { Figure } from '../contract.ts';
import { deskTickTables } from '../display-tables.ts';

const TABLES = deskTickTables();

export interface FigureContext {
  /** The page's time, an instant text from the server's clock; null shows no age. */
  readonly now: string | null;
  /** Older than this, a figure with an as-of time shows its age. */
  readonly staleAfterS: number | null;
}

export function renderFigure(f: Figure, ctx: FigureContext): string {
  const hasAsOf = f.value.state === 'present' && f.value.as_of !== null;
  const context = hasAsOf && ctx.now !== null && ctx.staleAfterS !== null ? { surface: 'table', now: ctx.now, stale_after_s: String(ctx.staleAfterS) } : { surface: 'table', now: null, stale_after_s: null };
  try {
    return formatDisplayVector({ value: f.value, instrument: f.instrument, kind: f.kind, context }, TABLES);
  } catch (err) {
    if (err instanceof DisplayError) return `— ${err.reason === 'TICK_TABLE' ? 'TICK_TABLE_UNKNOWN' : 'DISPLAY_INPUT_INVALID'}`;
    return '— DISPLAY_INPUT_INVALID';
  }
}
