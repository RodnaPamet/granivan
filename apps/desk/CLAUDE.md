# apps/desk

The desk: the view API (`/api/v1`) and the web desk v0 (Step 1h; architecture §9). One
process for both bindings; while the brake holds it serves the paper account only. The root
[CLAUDE.md](../../CLAUDE.md) holds the index of every G rule, what enforces each one, the
working agreements and the commands; §11 holds the full text. This file names the rules
that bind this directory.

## Rules that bind this directory

- **G44.** No page, server component or layout imports the database client or a
  repository. Pages live in `src/pages/` and read `/api/v1` only, through the `ApiClient`
  the server gives them; the database is reached only from `src/api/` (and
  `src/connections.ts`, which opens it). Lint `local/desk-pages-import-no-database` holds the
  direct imports and `tests/guards/desk-pages-reach-no-database-client.test.ts` the whole
  import closure. Every view is an `/api/v1` operation with a full Zod schema in
  `src/contract.ts`; `openapi.json` is generated from them (`npm run openapi:generate`) and a
  difference fails CI (`src/openapi.test.ts`, `npm run openapi:check` in schema-drift).
- **G1.** No JSON number leaves the API: money, prices, quantities, sequences and times are
  strings. Every response is parsed by its contract before it is sent, and
  `tests/api.db.test.ts` fails on a number. Every figure a page shows renders through the
  display formatter (`src/pages/figure.ts`, §9.5): a missing value is "— REASON", never 0.
- **G37.** The desk reads only its six `desk_*` views and the three account columns; none
  carries the broker account number. A new read is a column of a view, never a table grant.
- **G39, G40.** The desk writes one thing: an unsigned `{"kind":"HALT"}` row in
  `owner_command` for its account, from the header's HALT form, with a session and nothing
  more. It never signs, vouches for or carries a widening command in this phase; the
  Executor acts on an unsigned row only if it is HALT (`tests/halt.db.test.ts`).
- **G30, G12.** It listens on loopback only (the configuration refuses any other host), so
  Tailscale Serve on the same host is its one caller and the only one that can set
  `Tailscale-User-Login`. It admits exactly one login, read from the host file
  `session.allowed_login_file`; a missing file refuses every request. No login, address or
  account number is ever written into this repository.
- **G42.** A change here does not start a soak segment (§11), but it is still Significant:
  it is a network-facing surface and a security boundary.

## As built

- Step 1h: `src/server.ts` (node:http, no framework: the security headers, a per-response
  CSP nonce, `Referrer-Policy: same-origin` so the HALT form carries its Origin),
  `src/api/` (router, session, SSE tail, projections), `src/pages/` (layout with HALT,
  five pages), `src/contract.ts` and `src/openapi.ts`. The tests seed accounts `view-1` to
  `view-5`, one per test file.
