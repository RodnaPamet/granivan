// The desk's one layout (Step 1h items 5 and 6; §9.3). Every page header carries HALT: one
// tap, no reason, no confirmation, no signature. Its form posts to /halt, which the server
// sends to POST /api/v1/halt with the caller's session. The trading state in the header is
// the page's own read of /api/v1/trading-state.
//
// Styles and the one script carry the response's CSP nonce; no font, script or style is
// loaded from anywhere else (no font CDN: the system font stack).
import type { TradingStateResponse } from '../contract.ts';
import { esc } from './html.ts';

export const NAV = [
  { path: '/cycles', label: 'Cycles' },
  { path: '/positions', label: 'Positions' },
  { path: '/orders', label: 'Orders' },
  { path: '/journal', label: 'Journal' },
  { path: '/state', label: 'Trading state' },
] as const;

const TONE: Record<string, string> = { ACTIVE: 'ok', REDUCING: 'warn', HALTED: 'bad' };

const CSS = `
:root { --bg: #fafafa; --fg: #1a1a1a; --muted: #5c5c5c; --line: #d9d9d9; --ok: #1f6f43; --warn: #8a5a00; --bad: #a3141e; --halt: #b3121c;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 15px; color: var(--fg); background: var(--bg); }
@media (prefers-color-scheme: dark) { :root { --bg: #141414; --fg: #ececec; --muted: #a3a3a3; --line: #333; --ok: #5fc48b; --warn: #e0b25c; --bad: #ff7a80; } }
body { margin: 0; }
header { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; padding: 10px 16px; border-bottom: 1px solid var(--line); position: sticky; top: 0; background: var(--bg); }
header nav a { margin-right: 12px; color: var(--fg); }
header nav a[aria-current="page"] { font-weight: 600; text-decoration: none; }
.scope { color: var(--muted); }
.state { font-weight: 600; }
.state.ok { color: var(--ok); } .state.warn { color: var(--warn); } .state.bad { color: var(--bad); }
form.halt { margin-left: auto; }
form.halt button { background: var(--halt); color: #fff; border: 0; border-radius: 6px; font-size: 16px; font-weight: 700; padding: 10px 22px; min-height: 44px; cursor: pointer; }
main { padding: 16px; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
.fig { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.empty, .note { color: var(--muted); }
.error { color: var(--bad); font-weight: 600; }
#live { display: none; padding: 6px 16px; background: var(--line); }
#live.on { display: block; }
`;

/** Opens the ledger stream and says when new records arrived; it never reloads by itself. */
const SCRIPT = `
(() => {
  const bar = document.getElementById('live');
  if (!bar || !('EventSource' in window)) return;
  let n = 0;
  const es = new EventSource('/api/v1/stream', { withCredentials: true });
  const show = (text) => { bar.textContent = text; bar.className = 'on'; };
  es.addEventListener('ledger', () => { n += 1; show(n + ' new ledger record' + (n === 1 ? '' : 's') + ': reload to see them.'); });
  es.addEventListener('reset', () => show('The ledger moved on: reload.'));
})();
`;

export interface LayoutInput {
  readonly title: string;
  readonly path: string;
  readonly nonce: string;
  readonly state: TradingStateResponse | null;
  readonly body: string;
}

export function layout(o: LayoutInput): string {
  const nav = NAV.map((n) => `<a href="${n.path}"${n.path === o.path ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`).join('');
  const state =
    o.state === null
      ? '<span class="state bad">— STATE_UNREAD</span>'
      : `<span class="scope">${esc(o.state.binding.toUpperCase())} · ${esc(o.state.account_alias)}</span> <span class="state ${TONE[o.state.state] ?? 'bad'}">${esc(o.state.state)}</span>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="same-origin">
<title>${esc(o.title)} · granivan desk</title>
<style nonce="${o.nonce}">${CSS}</style>
</head>
<body>
<header>
<nav>${nav}</nav>
<div>${state}</div>
<form class="halt" method="post" action="/halt"><button type="submit" id="halt">HALT</button></form>
</header>
<div id="live" role="status"></div>
<main>
<h1>${esc(o.title)}</h1>
${o.body}
</main>
<script nonce="${o.nonce}">${SCRIPT}</script>
</body>
</html>
`;
}
