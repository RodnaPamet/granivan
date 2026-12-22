// The desk's pages (Step 1h items 3 and 5; §9.6 v0). Each reads /api/v1 through the client
// it is given, parses the answer with the contract, and renders every figure through the
// display formatter (figure.ts). No page imports the database client, a repository or the
// API's own modules (G44: lint local/desk-pages-import-no-database and
// tests/guards/desk-pages-reach-no-database-client.test.ts).
import type { z } from 'zod';
import { CyclesResponse, ErrorEnvelope, JournalResponse, OrdersResponse, PositionsResponse, TradingStateResponse, TriggersResponse, type Leg, type Order } from '../contract.ts';
import { ApiReadRefused, type ApiClient } from './api-client.ts';
import { renderFigure, type FigureContext } from './figure.ts';
import { esc, table } from './html.ts';

export interface PageContext extends FigureContext {
  readonly client: ApiClient;
}

export interface Page {
  readonly title: string;
  readonly body: string;
}

/** GET `path` and parse it with `schema`; an error envelope or a body out of contract refuses the page. */
export async function fetchParsed<S extends z.ZodType>(client: ApiClient, path: string, schema: S): Promise<z.infer<S>> {
  const reply = await client.get(path);
  if (reply.status !== 200) {
    const e = ErrorEnvelope.safeParse(reply.body);
    throw new ApiReadRefused(reply.status, e.success ? e.data.error.code : 'DESK_READ_FAILED');
  }
  const parsed = schema.safeParse(reply.body);
  if (!parsed.success) throw new ApiReadRefused(502, 'DESK_READ_FAILED');
  return parsed.data;
}

const legText = (l: Leg, ctx: FigureContext): string =>
  `${l.side} ${l.ratio} ${l.underlying} ${l.expiry} ${renderFigure(l.strike, ctx)} ${l.right}`;
const legsText = (legs: readonly Leg[], ctx: FigureContext): string => legs.map((l) => legText(l, ctx)).join(' / ');
const more = (path: string, next: string | null): string => (next === null ? '' : `<p><a href="${esc(`${path}?before=${encodeURIComponent(next)}`)}">Older</a></p>`);
const beforeQuery = (before: string | null): string => (before === null ? '' : `?before=${encodeURIComponent(before)}`);

function orderTable(orders: readonly Order[], ctx: FigureContext, empty: string): string {
  return table<Order>(
    [
      { head: 'Reserved', cell: (o) => o.reserved_at },
      { head: 'Order', cell: (o) => o.client_order_id },
      { head: 'Intent', cell: (o) => o.intent },
      { head: 'State', cell: (o) => o.state },
      { head: 'Legs', cell: (o) => legsText(o.legs, ctx) },
      { head: 'Qty', cell: (o) => renderFigure(o.quantity, ctx), figure: true },
      { head: 'Limit', cell: (o) => `${renderFigure(o.net_limit, ctx)} ${o.price_effect ?? ''}`.trim(), figure: true },
      { head: 'TIF', cell: (o) => o.time_in_force ?? '—' },
      { head: 'Structure', cell: (o) => o.structure_id },
    ],
    orders,
    empty,
  );
}

export async function cyclesPage(ctx: PageContext, before: string | null): Promise<Page> {
  const r = await fetchParsed(ctx.client, `/cycles${beforeQuery(before)}`, CyclesResponse);
  const body = table(
    [
      { head: 'Sealed', cell: (c) => c.written_at },
      { head: 'Seq', cell: (c) => c.seq, figure: true },
      { head: 'Outcome', cell: (c) => c.outcome ?? '—' },
      { head: 'Refusal', cell: (c) => (c.refusal === null ? '' : `${c.refusal.code} at ${c.refusal.stage}`) },
      { head: 'Origin', cell: (c) => c.origin ?? '—' },
      { head: 'Plumbing only', cell: (c) => c.plumbing_only ?? '—' },
      { head: 'Cycle', cell: (c) => c.cycle_id ?? '—' },
    ],
    r.cycles,
    'No cycle has been recorded.',
  );
  return { title: 'Cycles', body: body + more('/cycles', r.next_before) };
}

export async function positionsPage(ctx: PageContext): Promise<Page> {
  const r = await fetchParsed(ctx.client, '/positions', PositionsResponse);
  if (r.reconciliation === null) return { title: 'Positions', body: '<p class="empty">The Reconciler has not run for this account.</p>' };
  const rec = r.reconciliation;
  const head = `<p class="note">As reconciled at ${esc(rec.reconciled_at)} (${esc(rec.reason)}, ${esc(rec.outcome)}).</p>`;
  const body = table(
    [
      { head: 'Structure', cell: (s) => s.structure_id },
      { head: 'Status', cell: (s) => s.status },
      { head: 'Open qty', cell: (s) => renderFigure(s.open_quantity, ctx), figure: true },
      { head: 'Legs', cell: (s) => legsText(s.legs, ctx) },
      { head: 'Detail', cell: (s) => [s.uneven_since === null ? '' : `uneven since ${s.uneven_since}`, s.detail ?? ''].filter((x) => x !== '').join('; ') },
    ],
    rec.structures,
    'No structure is open.',
  );
  return { title: 'Positions', body: head + body };
}

export async function ordersPage(ctx: PageContext, before: string | null): Promise<Page> {
  const r = await fetchParsed(ctx.client, `/orders${beforeQuery(before)}`, OrdersResponse);
  return { title: 'Orders', body: orderTable(r.orders, ctx, 'No order has been journalled.') + more('/orders', r.next_before) };
}

export async function journalPage(ctx: PageContext, before: string | null): Promise<Page> {
  const r = await fetchParsed(ctx.client, `/journal${beforeQuery(before)}`, JournalResponse);
  const unknown = `<h2>UNKNOWN (never retried, never aged out)</h2>${orderTable(r.unknown, ctx, 'No order is UNKNOWN.')}${r.unknown_more ? '<p class="error">More orders are UNKNOWN than one page shows.</p>' : ''}`;
  const events = table(
    [
      { head: 'Recorded', cell: (e) => e.recorded_at },
      { head: 'Order', cell: (e) => e.client_order_id },
      { head: 'Event', cell: (e) => e.kind },
      { head: 'From', cell: (e) => e.from_state ?? '—' },
      { head: 'To', cell: (e) => e.to_state ?? '—' },
    ],
    r.events,
    'No journal event has been recorded.',
  );
  return { title: 'Journal', body: `${unknown}<h2>Transitions</h2>${events}${more('/journal', r.next_before)}` };
}

export async function statePage(ctx: PageContext, state: TradingStateResponse): Promise<Page> {
  const t = await fetchParsed(ctx.client, '/triggers', TriggersResponse);
  const head = `<p>The account is <strong>${esc(state.state)}</strong>${state.read_failed ? ' (its triggers could not be read: read as HALTED)' : ''}, as of ${esc(state.as_of)}.</p>
<p class="note">HALT is lifted only by a signed command at the host console; the desk has no lift (§9.3).</p>`;
  const body = table(
    [
      { head: 'Held at', cell: (x) => x.held_at },
      { head: 'Code', cell: (x) => x.code },
      { head: 'Scope', cell: (x) => x.scope },
      { head: 'Structure', cell: (x) => x.structure_id ?? '' },
      { head: 'Held by', cell: (x) => x.held_by },
    ],
    t.triggers,
    'No trigger is held.',
  );
  return { title: 'Trading state', body: head + body + (t.more ? '<p class="error">More triggers are held than one read returns.</p>' : '') };
}

/** The trading state every header shows. */
export const readState = (client: ApiClient): Promise<TradingStateResponse> => fetchParsed(client, '/trading-state', TradingStateResponse);
