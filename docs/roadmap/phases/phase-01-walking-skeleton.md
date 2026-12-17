# Phase 1 — Walking skeleton

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 1 builds the smallest loop that runs from end to end. A fixed rule
picks one defined-risk spread, the Validator checks it and signs a ticket, the
Executor sends it to IBKR paper, the exits close it by rule, the Reconciler checks it
against the broker, and the Recorder writes every cycle so that it can be replayed
(D27, D31). No model takes part: every model slot exists as an interface and returns
"absent". The market data is Alpaca's free plan, read through a free Alpaca account used
for market data only (OD-98), and every record built from it carries
`plumbing_only=true`, so nothing in this phase is evidence about edge (G16). The goal is
to prove the safety rails of the order path on a real paper broker before any strategy
work starts.

**Ends when.** One SPY put credit vertical is traded on IBKR paper end to end, exited
by rules, reconciled, recorded and replayed, unattended for 5 trading days (the
1H-evidence window in `docs/hardening/phase-1.md` shows a pass).

**Depends on.** Phase 0 (0H-review closed).

**On the critical path?** pre-soak. Every later phase builds on the order path, the
ledger records and the trading state made here, and the paper soak (Phase 7) cannot
start until 1H-evidence closes.

**Venue (OD-97, 2026-12-12).** Phase 1 trades on IBKR paper; Alpaca is not a broker in
this phase, only its market-data source (OD-98). Live trading stays on IBKR, and only
after the paper soak and the owner's signed promotion (G31, D19, D24, D47 are unchanged).
The paper parts of Phase 5's Steps 5a, 5a2, 5b and 5c are built here, in Steps 1b0 and
1b2; Phase 5 keeps the rest, and Step 5R re-reads what this phase built. IBKR-delivered
data still prices and places orders at IBKR only, in the Validator and the Executor, and
never builds the decision snapshot (D39).

The skeleton trades SPY, not XSP: the Phase 1 data source, Alpaca's free plan, carries no
index-option data (AL-23), and index options at IBKR need the checks of Step 5a0. The SPY
rules in this phase belong to the skeleton only. Phase 3 replaces them with the XSP rules
twin.

## Before you start

### Open decisions

Every OD below may ship on its default. A step that depends on one builds the default
behind a named constant or setting, so that a later decision is a one-line change.

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-06 | What does an UNKNOWN order outcome freeze? | (a) the whole account while it holds at most 4 structures: REDUCING plus FROZEN on the structure; UNKNOWN never ages out | 1e |
| OD-07 | Where does HALT live? | (a) a database row plus a narrow-only sentinel file: presence sets HALTED, absence means nothing | 1g |
| OD-08 | How long does a ticket live? | 120 s, single use, expiry read from the database clock | 1d (ticket); the ApprovalRequest part is 4h |
| OD-31 | When do entry windows open? | 10:15 and 14:30 ET on a full day; 10:15 and 11:30 ET on a 13:00 close; a window is skipped if the session is too short. FOMC, CPI and jobs blackout flags arrive in 2e | 1g |
| OD-36 | How is the API contract written? | OpenAPI 3.1 generated from the Zod schemas | 1h |
| OD-53 | How is daily loss marked, and may one one-lot loss exceed the daily limit? | Open; default may not ship. This phase does not decide it: envelope v0 marks every open structure at its maximum loss (the conservative mark, because no snapshot here is decision-grade) | 1d (daily-loss check, v0 mark only) |
| OD-63 | How long is the widening hold? | 10 minutes. The hold lands in Step 4h; until then the host-console stub signs ladder moves and the hold is not enforced. LIVE stays DISABLED by source constant, so no unheld widening can reach live | 1g (recorded in the implementation note only) |
| OD-101 | What does a quarterly expiry day change for entries? | (a) a typed flag only, never a gate. 1g0 writes the flag on the session table | 2e (behaviour); 1g0 writes the flag either way |

Open decisions whose defaults bind this phase and that are decided later (each is still
Open in `00-decisions.md`; this phase builds only on the default and never decides it):
OD-57 (Alpaca's official MCP server is not mounted; decide by Step 2e), OD-14 (Alpaca
has no margin preview, AL-7; it no longer binds this phase, since no Alpaca order is sent
here (OD-97); Phase 1 still gates margin with the same conservative rule, the
universal-spread maximum loss against a fresh buying-power read, now from
`ibkr-read-paper`, until Step 5c2's WhatIf gate; decide by Step 17a), OD-12 (exercise is never automated; decide by Step 5d), OD-58 (no combination stop
orders; decide by Step 13H-evidence). Step 1R re-reads each one.

OD-54 is settled: one Postgres cluster, two databases, see
[OD-54](../../decisions/OD-54.md). Step 1R reads its file. OD-88 is settled: the
`worker` role may INSERT a trigger hold, never UPDATE (clear) one, see
[OD-88](../../decisions/OD-88.md). Step 1g0 grants it, and Step 1R confirms the
Step 0c guard matches it.

### Owner actions

| OA | What | Needed by | Lead time |
| --- | --- | --- | --- |
| OA-10 | Hardware (the Mac) and a free Healthchecks.io account whose check reaches the owner's phone through a push app (Pushover, ntfy or Telegram); no SMS or call (OD-100) | Step 1i | days (delivery) |
| OA-4 | Written questions to Alpaca on index options and assignment. Not needed by this phase; it is why the skeleton trades SPY | Step 17a | weeks |
| OA-14 A0 | Which terms govern Alpaca data on a paper-only account. Not needed by this phase; until it answers, this phase tags that data with the narrowest class (see below) | Step 2a | weeks |
| OA-31 | IBKR paper: the paper account enabled, one live username's market data shared with it (IB-23; the live username holds the OPRA subscription, IB-21, IB-22), and the paper login in the secrets directory of the machine that runs the hand probes and, from Step 1i, of the Mac. Never pasted into a session, committed, or put in CI | Step 1b0 (first hand probe) | hours |
| OA-1 | The IBKR statement and settings read (carrying entity, account type, option level, market-data subscriptions) | Step 1b0 | under an hour |
| OA-20 | A free Alpaca account and its key pair, for market data only: no options approval and no trading (amended by OD-98). The keys go where Step 1b's prompt says, never into a session, the repository or CI | Step 1b (first hand probe) | under an hour |

Status on 2026-12-12 (Step 1R, and the re-baseline of OD-97 to OD-100 the same day):
none of these is done or answered. Until OA-31 and OA-1 are done, Step 1b0's and Step
1b2's hand probes cannot run on IBKR paper; until OA-20 is done, Step 1b's cannot run on
the Alpaca data account. None of those pull requests can merge before its probe fact
files exist. Until OA-10 is done, Step 1i cannot start.

### Licence classes in this phase

Every market-data field carries a licence class (G19, §16). The class of Alpaca
free-plan data on a paper-only account is not settled: DT-2 covers the brokerage
account, and AL-31 leaves the paper-only case open (OA-14 A0). This phase therefore
reads it the narrow way.

| Data | Class | May be used for | May not be used for |
| --- | --- | --- | --- |
| Alpaca free-plan quotes, chains and bars, read with the data-only account (OD-98) | `ALPACA_MSA` | plumbing only: building a paper snapshot marked `plumbing_only=true` | the tape, history, backtest, evaluation, model input, model training, off-site backup |
| IBKR-delivered quotes (the VenueQuote of each leg, from `ibkr-read-paper` and the order session) | `IBKR` | pricing and placing that paper order at IBKR, in the Validator and the Executor only (D39); its bytes in `vendor_blob`, written by those two (G43, §3.4) | the decision snapshot, the tape, history, backtest, evaluation, model input, off-site backup |
| The IBKR paper account's own orders, fills, positions, fees and cash | `OWN` | every use in §16 | — |
| Exchange calendars and contract specifications | `PUBLIC` | every use in §16 | — |

`ALPACA_MSA` bytes stay in the local `vendor_blob` store so that replay works. Step 2a
changes the class when OA-14 A0 answers; as of 2026-12-12 it has not, so `ALPACA_MSA` is
still the reading (Step 1R). As built, no role holds a privilege on `vendor_blob`, and
§3.4 names only the Phase 2 `collector` as its writer. The owner ruled on 2026-12-12
(Step 1R): Step 1c grants the `worker` role INSERT and SELECT on `vendor_blob` (a `put`
needs both, `packages/ledger/CLAUDE.md`) in a migration with its GRANTS entry and §3.4
row, and the worker writes and reads these bytes for plumbing and replay. The Python
broker services hold no database role and store nothing.

### Facts this phase rests on

Since OD-97 Alpaca is this phase's market-data source only. The AL facts below on
orders, activities, assignment and expiry (AL-3 to AL-20, AL-24, AL-27, AL-29, AL-30) bind
Phase 17, which builds the Alpaca order service; this phase still reads AL-21, AL-23,
AL-25, AL-31, DT-2, DV-10 and DV-13. The IBKR facts this phase rests on are listed after
them.

- AL-3: option levels; spreads (multi-leg) need level 3.
- AL-4: options use the normal Orders API: whole-number `qty`, `time_in_force` `day` or
  `gtc`; stop and stop_limit are single-leg only. Whether GTC is accepted on an `mleg`
  order is not stated; Step 1b2 probes it.
- AL-5: `mleg` orders: `legs[]` with `symbol`, `side`, `ratio_qty`, `position_intent`,
  one net `limit_price`; legs fill as a unit; leg ratios must have GCD 1.
- AL-6: a maximum of four legs, and a ban on cancelling or replacing a single leg, are
  reported but unverified (unknown).
- AL-7: spread margin is the universal spread rule; Alpaca offers no margin preview
  (OD-14).
- AL-9: an omitted `position_intent` is accepted with an inferred intent (low
  confidence), so granivan always sends it explicitly.
- AL-10: no stop can rest on an `mleg` spread; brackets and OCO on options are
  unverified; probed in 1H-review.
- AL-11: expiry handling: auto-exercise if in the money by USD 0.01 or more; opening
  orders on SPY contracts expiring today rejected after 15:30 ET; auto-liquidation from
  about 15:30 / 15:45 ET with source `alpaca::auto_liquidate` or `admin`, which may
  cancel a working close and send a market order.
- AL-12: how a spread is handled at expiry by moneyness.
- AL-14: self-serve exercise closes at 16:00 ET on expiry day; no do-not-exercise on
  shorts.
- AL-15: the do-not-exercise endpoint; its status for a retail Trading API account is
  unknown; probed in 1H-review.
- AL-16: assignment, exercise and expiry are not on `trade_updates`; they are
  activities (OPASN, OPEXC, OPEXP, OPTRD) that must be polled, post around 21:00 ET, and
  on paper appear only the next day.
- AL-17: an undocumented SSE activities stream exists; polling stays the authority.
- AL-18: multi-leg fills arrive on `trade_updates` with a `legs` array (medium); probed
  in 1H-review.
- AL-20: every submitted option order counts toward the 390 rule, filled or not.
- AL-21: the real rate limit (200 requests per minute, from a 2022 article; this phase
  measures it).
- AL-23: index option data comes only on the OPRA feed, so the free plan carries no XSP
  data; whether retail paper can trade XSP is unknown (why the skeleton trades SPY).
- AL-24: options extended hours (go-live unconfirmed); SPY options already trade to
  16:15 ET.
- AL-25: the free plan gives only the indicative options feed, "not actual OPRA quotes".
- AL-27: Alpaca's official MCP server test suite cancels all orders and closes all
  positions.
- AL-29: Alpaca may refuse orders at its discretion and warns of errant, missing or
  duplicated algorithmic orders.
- AL-30: paper and live are separate endpoints and keys; paper is a simulation, and
  whether paper produces early assignment is unknown.
- AL-31, DT-2: which terms govern Alpaca data.
- DV-10, DV-13: the free-plan feed is indicative, and indicative data never sets a
  limit price or a Validator check. This phase uses it to build the plumbing-only paper
  snapshot (G16); the limit and the Validator's price checks come from the IBKR venue
  quote (D39). At LIVE indicative data is refused (`DATA_NOT_DECISION_GRADE`).
- No fact id yet: whether Alpaca rejects a reused `client_order_id`, and whether it
  replaces an `mleg` order in place. Both are probed in this phase.
- The claim that alpaca-py retries POST on 429 and 504 comes from `04-port-github.md`
  (Alpaca, row 1), not from a fact row; Step 1b proves it with a cassette test.
- IBKR paper, the venue (OD-97): IB-2 and IB-4 (option level and account type), IB-5
  (spread margin and the 102% house requirement on universal spreads), IB-9 (SPY delivered
  by assignment is closing-only), IB-12 and IB-13 (the guaranteed BAG combo, one order per
  combination), IB-14 (which combo order types and times in force the API accepts is not
  confirmed: Step 1b2 probes GTC), IB-15 (WhatIf, used from Step 5c2), IB-16 (order
  precautions), IB-17 (modification against cancel and replace, and the Order Efficiency
  Ratio), IB-18, IB-19 and IB-20 (exercise deadlines, IBKR's expiration simulation and
  liquidation, ex-dividend actions), IB-21 to IB-24 (market data through the API, per
  username, paper sharing, the API data terms), IB-28 to IB-30 (IB Gateway channels,
  ib_async 3.x and its licence), IB-32 (paper fills top of book, limited combo trading),
  IB-36 (commissions); MH-8 to MH-13 (the gateway image, IBC, one session per username,
  the weekly login, the paper credentials); DT-23 to DT-26 and DT-31 (the API data terms
  and the market-data API acknowledgement).
- MK-1, MK-5, MK-7, MK-8, MK-9, MK-10, MK-13, MK-17, MK-18, MK-19, MK-22, MK-24, MK-26:
  contract specifications (SPY options are American and physically settled, 100
  shares, MK-5), ticks (SPY 0.01 at all prices, MK-7), sessions, early closes, SPY's
  16:15 ET option close (MK-9), exercise by exception (MK-10), early assignment and
  dividends (MK-13: the ex-dividend risk is a short-call risk), holiday expiry shifts
  and the exchange calendar library.
- MH-3, MH-7, MH-14, MH-15, MH-18, MH-21, MH-28: the Mac host, autostart, time sync,
  FileVault, certificate transparency and the heartbeat service.
- UI-2, UI-3, UI-9, UI-11, UI-12: the API contract, streaming and the desk.
- MK-27, MK-28: the OCC option symbol, and the form each broker sends (Alpaca's is
  compact, root unpadded; its index-option symbols are unverified until Step 1b).
- MK-29: the account-number shapes the log redaction and the egress scanner assume. Its
  Alpaca shape is assumed (low confidence) and dated: Step 1b checks it against the
  recorded broker fixtures and corrects the rule (its deferral is dated 2027-03-31).

Unknowns this phase measures, each recorded as a new file under `docs/facts/`:

- Alpaca's real rate limit for the market-data calls (Step 1b; AL-21);
- whether the free-plan chain carries delta and implied volatility (Step 1b; the rules
  twin's delta band needs it);
- what IB Gateway does on a second client with the same clientId, and whether the master
  API client id sees orders of every clientId (Step 1b0, the probes of Step 5a);
- whether the paper username gets live, not delayed, quotes through market-data sharing
  (Step 1b0; IB-23);
- whether IBKR paper accepts GTC on a 2-leg guaranteed BAG at a limit, and the sign
  convention of a BAG's net limit for a credit opening and a debit closing order (Step
  1b2, before Step 1g2 relies on them; IB-12, IB-14);
- SSE to Safari on macOS and iOS: time to first event and gap behaviour (Step 1h; UI-12);
- a reused order reference, a modification in place against a cancel and replace, per-leg
  execution reports of a BAG, and the gateway's daily restart seen from the services
  (1H-review paper probes);
- one in-the-money expiry and what IBKR paper did with it (1H-evidence, owner-signed
  test).

### Ported from

Ports follow G33: code is copied only from a permissive licence, with its notice kept.
Repositories with no licence or a copyleft licence are read for ideas only.

| What | From | Used in step |
| --- | --- | --- |
| MCP protocol types, wire transport, client | inflect `src/lib/mcp/protocol.ts`, `src/lib/mcp/wire-transport.ts`, `src/app-layer/integrations/mcp/client.ts` | 1a |
| Tool name, manifest and definition pinning | inflect `src/lib/mcp/external-tool-name.ts`, `tool-manifest.ts`, `pinned-definition.ts` | 1a |
| Write classification (`readOnlyHint` not literally true means write) | inflect `src/lib/mcp/tool-write-classification.ts`, `tool-annotations.ts` | 1a |
| Fake MCP server skeleton | inflect `packages/sap-mcp-stub/src/handler.ts`, `definitions.ts`, `tests/helpers/legacy-mcp-fake-server.ts` | 1a |
| Tool output validation | inflect `src/lib/mcp/tool-output-schemas.ts`, `tests/helpers/json-schema-subset.ts` | 1a |
| MCP transport and pinning tests | inflect `tests/unit/mcp-wire-transport.test.ts`, `mcp-client-transport.test.ts`, `mcp-client-protocol-era.test.ts`, `mcp-tool-annotations-pinning.test.ts`, `mcp-tool-manifest-pinning.test.ts`, `mcp-protocol*.test.ts` | 1a |
| Default-deny tool proxy and its brake tests | tradememory-protocol (MIT) `tests/proxy/test_brake.py`, `fake_alpaca.py` | 1a |
| Simulated broker idea | canary (MIT) twssim | 1a |
| Alpaca client and recorded cassettes (market data only, OD-98) | alpaca-py (Apache-2.0), `consumer_checks/recordings` (keep NOTICE) | 1b |
| IBKR client, gateway image and cassette harness | ib_async (BSD-2-Clause, IB-30); gnzsnz/ib-gateway-docker (pinned by digest); the sources Phase 5's Steps 5a to 5c name | 1b0, 1b2 |
| Connection write-readiness pattern | inflect `src/app-layer/integrations/identity-write-readiness.ts` | 1b |
| Reconciler rules | gatekeeper (no licence: ideas only) | 1b0, 1e2 |
| Order protocol | jevbot (no licence: ideas only) | 1b2 |
| Snapshot contract | whale-options (MIT) | 1c |
| Parameter constraints and open fields | inflect `src/lib/integrations/parameter-constraints.ts`, `open-fields.ts` | 1d |
| Observation-freshness rail | inflect `src/app-layer/usecases/identity-write-target.ts` | 1d |
| Risk gate | bitra (MIT) | 1d |
| Ticket hash | clearfills (Apache-2.0); add account, TIF and leg identity; do not copy its 100× multiplier error | 1d |
| Preview token idea | canary (MIT); granivan signs with Ed25519, not HMAC | 1d |
| External-write journal | inflect `src/app-layer/usecases/external-write-journal.ts`, `identity-write-journal.ts` | 1e |
| Single sender and prior-state read | inflect `src/app-layer/usecases/external-write-dispatch.ts`, `src/app-layer/usecases/external-prior-state-read.ts` | 1e |
| Rail chain and refusal type | inflect `src/app-layer/usecases/identity-disable-account.ts`, `src/app-layer/integrations/providers/write-refusal.ts` | 1e |
| One transition table | inflect `src/app-layer/domain/task-status.ts` | 1e |
| Journal invariant tests | inflect `tests/unit/external-write-*.test.ts` | 1e |
| Send disposition and journal vocabulary | canary (MIT) `pkg/ibkr/send_disposition.go` | 1e |
| Order state machine | nautilus (LGPL: ideas only) | 1e, 1g |
| Reconcile | inflect `src/app-layer/usecases/external-write-reconcile.ts` | 1e2 |
| Decision log and run ledger shape | inflect `src/app-layer/usecases/ai-decision-log.ts`, `src/app-layer/usecases/workflow-run-steps.ts` (shapes only) | 1f |
| Determinism tests | whale-options (MIT) `packages/core/test/determinism.test.ts` | 1f |
| Session calendars | `pandas_market_calendars` (MIT), pinned | 1g0 |
| Write ladder, policy store, writer factory, run gates | inflect `src/lib/integrations/external-write-ladder.ts`, `src/app-layer/usecases/external-write-policy.ts`, `src/app-layer/usecases/identity-write-policy.ts`, `src/app-layer/integrations/identity-writer-factory.ts`, `src/app-layer/usecases/identity-leaver-pass.ts` | 1g |
| Three-state switch with one reader | inflect `src/lib/agentic/agent-switches.ts` | 1g |
| Clamp guard | inflect `tests/guards/external-write-clamp-is-pinned.test.ts` | 1g |
| OpenAPI from Zod | inflect `@asteasolutions/zod-to-openapi` 9.1.0, `src/lib/openapi/registry.ts`, `scripts/generate-openapi.ts` | 1h |
| SSE stream pattern | inflect `src/lib/agentic/open-run-streams.ts` | 1h |
| Minimal shell, DataTable | inflect UI | 1h |
| Stress tests | inflect `tests/stress/*.stress.test.ts` | 1H-review |
| Crash points scripted into a fake server | inflect `tests/helpers/managed-agents-faux.ts` (pattern) | 1a |
| Tool definition drift refusal (use site) | inflect `src/app-layer/usecases/external-mcp-tools.ts` | 1a |
| Credential placement and host binding | inflect `src/app-layer/integrations/config-schema.ts`, `allowed-host.ts`, `tests/guards/integration-credential-placement.test.ts` | 1b, 1b2 |
| Check the account named in every response; exactly one connection, never fall back | inflect `src/lib/agentic/managed-agents/workspace-header.ts`, `src/lib/ai/anthropic-workspace.ts`, `src/lib/agentic/managed-agents/store.ts`, `workspace.ts` (patterns) | 1b, 1b2 |
| Two-process broker MCP split | canary (MIT) `internal/mcp/catalogue.go`, `tools.go` (idea) | 1b, 1b2 |
| Live-account gating | optra (Apache-2.0) `engine/assembly/live.cpp` (idea) | 1b |
| `mleg` builder rules | alpaca-py (Apache-2.0) `alpaca/trading/requests.py`, `enums.py` | Phase 17 (OD-97: no Alpaca order is sent in this phase) |
| Scripted one-lot paper probes | jevbot (no licence: ideas only) `docs/design/DESIGN.md` section 11.11 | 1b, 1b2, 1H-review |
| Required-input refusal; one validated reader per sidecar payload | inflect `src/lib/agentic/workflows/required-input.ts`, `src/lib/risk/per-risk-results.ts` | 1c |
| Cycle pin at admission (write-once) | inflect `src/app-layer/usecases/workflow-runs.ts`, `src/lib/agentic/tool-runner/execute.ts` (pattern) | 1c, 1f |
| Invariant tests to port as behaviour | inflect `tests/integration/workflow-run-skill-pin.test.ts`, `agent-profile-run-triggers.test.ts` (reference) | 1c |
| Proposal, verdict, ticket lifecycle | inflect `src/app-layer/usecases/agent-proposals.ts`, `src/lib/agentic/proposal-diff.ts`, `proposal-guard-state.ts`, `external-write-proposal.ts` (pattern) | 1d |
| Outcome order (precondition, FAIL, untestable, PASS); envelope breach detection | inflect `src/lib/agentic/audit-procedure-library.ts`, `src/app-layer/usecases/risk-appetite.ts` | 1d |
| Four-state Measure figure type | inflect `src/lib/agentic/report-measures.ts`, `pack-document.ts` | 1d |
| Pure decision plan apart from IO | inflect `src/lib/agentic/flue/driver-plan.ts` (pattern) | 1d |
| Risk envelope and caps; approval windows and expiry | inflect `src/lib/agentic/spending-authority.ts`, `run-caps.ts`, `approval-tiering.ts`, `approval-window.ts`, `proposal-expiry.ts` (patterns) | 1d |
| Advisory lock before a count-then-write check | inflect `src/app-layer/usecases/tenant-owner-lock.ts` (pattern) | 1d |
| Ticket statement and verification | inflect `src/lib/agentic/a2a/receipt.ts`, `signer-key.ts`, `src/lib/security/signature-suite.ts` (pattern) | 1d |
| Spread arithmetic as the binding check | OptionStratLib (MIT) `crates/optionstratlib-strategies/src/strategies/bull_put_spread.rs` (idea; check every leg's quantity) | 1d |
| The Phase 1 margin gate (universal-spread maximum loss against a fresh buying-power read, from `ibkr-read-paper` since OD-97) | clearfills (Apache-2.0) `packages/clearfills-desk/src/clearfills_desk/mcp_server.py` (idea; gate before the ticket, never advisory after it) | 1d |
| Order lifecycle with an UNKNOWN window | bitra (MIT) `src/trading_research_agents/execution/unknown.py`, `src/trading_research_agents/trading/dispatch.py` (idea) | 1e |
| Single ordered send gate; HALT and caps read before every broker write | inflect `src/lib/mcp/authorize.ts`, `src/lib/agentic/agent-authority.ts`, `src/lib/agentic/kill-switch.ts`, `src/lib/agentic/flue/execute.ts` (patterns) | 1e |
| Banned capabilities as data plus an import ban | inflect `src/lib/agentic/flue/refused-capabilities.ts`, `runtime-tools.ts` (pattern) | 1e |
| Egress allowlist and sink coverage guard | inflect `src/lib/security/egress-allowlist.ts`, `src/lib/ai/in-deployment-service.ts`, `tests/guards/ssrf-egress-coverage.test.ts` | 1e |
| Single-use consumption by unique insert | inflect `src/app-layer/usecases/a2a-messages.ts` (pattern) | 1e |
| Three outcomes for an open call after a crash | inflect `src/lib/agentic/managed-agents/reconnect.ts`, `src/lib/agentic/drivers/checkpoint-store.ts`, `tests/unit/agentic/managed-agents-reconnect-plan.test.ts` (pattern) | 1e |
| Stuck-work watchdog and reaper | inflect `src/app-layer/jobs/agent-run-reaper.ts`, `sla-monitor.ts` (pattern) | 1e |
| Status mapping beside the transition table | inflect `src/app-layer/domain/entity-status-mapping.ts` | 1e |
| Invariant tests for the lifted ladder and reconcile code | inflect `tests/unit/external-write-ladder.test.ts`, `external-write-reconcile.test.ts`, `external-write-evidence-count.test.ts` | 1e, 1e2, 1g |
| Stranded-write reconcile | inflect `src/app-layer/usecases/identity-disable-account.ts` (`reconcileStrandedWrite`) | 1e2 |
| Fill and position truth rules | gatekeeper (no licence: ideas only) | 1e2 |
| Step ledger writer and settlement seam | inflect `src/lib/agentic/drivers/step-recorder.ts`, `run-settlement.ts`, `run-store.ts` (pattern) | 1f |
| Trade-lifecycle taxonomy over the ledger envelope | inflect `src/lib/audit/event-schema.ts`, `types.ts`, `event-builder.ts` (pattern) | 1f |
| Sealed before send; fail-stop when the ledger cannot write | RL-pricing (MIT) `rl/bench/ledger.py`; nautilus (LGPL: ideas only) event-store halt | 1f |
| Identity ladder (second copy, read only) | inflect `src/lib/identity/write-ladder.ts`, `docs/implementation-notes/2026-09-02-remove-propose-rung.md` | 1g |
| Run gates re-checked when an owner command runs | inflect `src/app-layer/usecases/identity-pass-requester.ts` | 1g |
| Switches that only narrow; HALT and kill scopes; breaker latch | inflect `src/lib/agentic/managed-agents-switch.ts`, `src/lib/agentic/agent-switches-policy.ts`, `src/app-layer/usecases/agent-kill-switch.ts`, `src/lib/agentic/circuit-breaker.ts`, `circuit-breaker-store.ts` | 1g |
| Ladder arithmetic (ceiling) | inflect `src/lib/agentic/autonomy-ceiling.ts` | 1g |
| Cycle admission, queued execution, pipeline as a static workflow | inflect `src/app-layer/usecases/workflow-runs.ts`, `src/lib/agentic/run-concurrency.ts`, `src/lib/agentic/drivers/static-driver.ts`, `drivers/types.ts` (patterns) | 1g |
| Strategy run resolution (named trigger, hash recompute) | inflect `src/app-layer/usecases/agent-profile-runs.ts` (pattern) | 1g |
| Halt model ACTIVE / REDUCING / HALTED, latching kill switch | nautilus (LGPL: ideas only); clearfills (Apache-2.0) `packages/risk-firewall/src/clearfills_firewall/killswitch.py`, `heartbeat.py` (ideas) | 1g |
| CSP, security headers and safe URL; CSP nonce | inflect `src/lib/security/csp.ts`, `headers.ts`, `safe-url.ts`, `src/middleware.ts` | 1h |
| Cursor pagination | inflect `src/lib/pagination.ts` | 1h |
| Number, price and time formatters and their golden vectors | inflect `packages/ui/src/lib/number-format.ts`, `format-date.ts`, `tests/unit/lib/number-format.test.ts` | 1h |
| Root layout, top chrome, tokens, core primitives, status tone, self-hosted font | inflect `src/components/layout/AppShellFrame.tsx`, `TopChrome.tsx`, `src/styles/tokens.css`, `packages/ui/src/components/ui/button-variants.ts`, `src/lib/design/status-tone.ts`, `src/app/globals.css` | 1h |
| DataTable core subset | inflect `src/components/ui/table/data-table.tsx`, `table.tsx`, `sort-rows.ts`, `types.ts` | 1h |
| Fetch client, data hooks, session expiry | inflect `src/lib/api-client.ts`, `src/lib/swr-keys.ts`, `src/lib/auth/session-expiry.ts` | 1h |
| Ledger-cursor SSE tail | inflect `src/app/api/t/[tenantSlug]/agent-runs/[id]/stream/route.ts`, `src/lib/notifications/notification-sse.ts` | 1h |
| Client import-graph guard | inflect `tests/helpers/client-import-graph.ts` | 1h |
| Playwright projects and isolated-state fixture | inflect `playwright.config.ts`, `tests/e2e/fixtures.ts` | 1h |
| Cycle timeline, order journal with the UNKNOWN queue, HALT control, Validator-computed risk rows | inflect `src/lib/agentic/run-step-projection.ts`, `src/app/t/[tenantSlug]/(app)/admin/identity-write-journal/JournalClient.tsx`, `src/app/t/[tenantSlug]/(app)/agents/[agentId]/AgentKillSwitchAction.tsx`, `src/components/ui/charts/chart-frame.tsx` (patterns) | 1h |
| Heartbeat service | healthchecks (BSD-3-Clause) or uptime-kuma (MIT): pick one | 1i |
| Kill drill that proves absence | inflect `src/lib/agentic/openshell/kill-drill.ts` (pattern) | 1H-review |
| Crash scenario tables; crash and duplicate-delivery tests | inflect `tests/helpers/driver-conformance.ts`, `tests/integration/run-lease-one-executor.test.ts`, `retried-segment-pauses.test.ts` (patterns) | 1H-review |
| Stress tests for dispatch, locks and resume-reconcile | inflect `tests/stress/integration-dispatch-fanout.stress.test.ts`, `integration-sync-lock-contention.stress.test.ts`, `identity-sync-resume-reconcile.stress.test.ts` | 1H-review |

Step 1R checked every path above on 2026-12-12 (inflect-compliance at 07749e8, each GitHub
repository at its default branch): each exists; four GitHub paths were written short and
now carry their full path. Each row above names a pattern or a file to adapt. Before copying, read the row's "Strip or
change" column in `03-port-inflect.md` (part files) or `04-port-github.md`: tenant context,
Prisma, `RequestContext`, model-agent vocabulary and every numeric threshold are stripped.

Not ported: inflect's `safeFetch`, trust-on-first-use pins, `mustRefuse` gating (gate on
`status === 'APPROVED'` instead), Prisma tenant context, `RequestContext`,
`DISPATCHED_OUTCOMES`, its thresholds, and BullMQ (D45 puts the queue on Postgres).

### Placements this phase fixes

`02-architecture.md` §10 and Phase 0 leave four placements open that this phase needs
first. Each step below builds on the default in this table. The defaults have no OD id.
The owner confirmed all four on 2026-12-12 (Step 1R), and no Phase 0 code had chosen
otherwise. A step never picks a different placement on its own.

| What | Placement (owner-confirmed 2026-12-12) | First used in |
| --- | --- | --- |
| The fake broker | Python, in `py/broker_fake`, an MCP server like the other broker services (§3.2 makes broker services Python). Its contract suite is pytest over MCP, so the same suite later runs against `py/broker_alpaca` and `py/broker_ibkr`. TypeScript tests (Jest) start it as a subprocess and talk to it over MCP only. The change-class path rule's `py/broker_*` makes it soak-frozen like the real broker services (G42) | 1a |
| The `granivan` host-console CLI | TypeScript (§3.2), in `apps/console`. Commands added in this phase: the hard-caps stub signer (1e), `granivan replay` (1f), `granivan halt` and the ladder and lift stub signer (1g) | 1e |
| How `apps/worker` calls `py/quant` | `py/quant` runs as the `quant` container and serves its pure functions over HTTP on the quant zone's private network, request and response bodies in canonical JSON. It opens no outbound connection and holds no database role (§3.2). Only the worker calls it. In tests the worker calls the same functions through the same HTTP interface | 1c |
| The skeleton strategy's parameter file | One JSON file, `py/quant/skeleton/spy_skeleton.json`, marked "skeleton only" by a top-level field `"skeleton_only": true`. Python and TypeScript both read it as data (the Executor's Reconciler in 1e2 and the worker's exit rules in 1g2 need its exit parameters). `py/quant` uses the `src/` layout and its image installs the package, so this file sits outside the installed package: Step 1c makes sure the quant image and every reader find it | 1c |

**What "page" means in this phase.** The PAGE tier of §18.2 is delivered by Step 7f
(heartbeat, alerts and runbooks) and by the heartbeat of Step 1i. Until then, a prompt
here that says "pages" means: write one structured log line at level `page` with the
refusal or trigger code, through the Step 0f logger (`packages/core/src/observability/log.ts`,
`granivan_core.log`). The code is a member of the error union in
`packages/core/src/errors.ts`; an order-path code also has its §6.3.1 row (the `roadmap`
check runs `scripts/roadmap/check-refusal-codes.ts`). A test asserts the log line. Most
paging conditions also set a held trigger, which the desk shows from Step 1h; that
trigger, not the log line, is what stops new risk. No step here builds a delivery path
to the owner's phone other than the 1i heartbeat.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OA-20 | The Alpaca account and its keys; since OD-98 a free account used for market data only |
| OA-31 | IBKR paper for Phase 1 (OD-97): the paper account, its market-data sharing and its login |
| OD-97 | Phase 1 trades on IBKR paper; Alpaca is not a Phase 1 broker |
| OD-98 | Phase 1 market data: a free Alpaca account for data only, plumbing-only |
| OD-99 | The desk session: tailnet membership plus one allowed Tailscale login |
| OD-100 | The heartbeat: Healthchecks.io free plan with a push app |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 1R | Re-baseline Phase 1 | 0H-review | Standard | pre-soak |
| 1a | Broker contract and the fake broker | 1R | Significant | pre-soak |
| 1a2 | Dev stack | 1a | Standard | pre-soak |
| 1b0 | IB Gateway (paper) and the ibkr-read service | 1a | Significant | pre-soak |
| 1b | alpaca-read service (market data only) | 1a | Significant | pre-soak |
| 1b2 | ibkr-orders service (paper) | 1b0 | Significant | pre-soak |
| 1c | Observer v0, Analyzer v0 and the skeleton strategy | 1b | Significant | pre-soak |
| 1d | Validator v0 and the ticket | 1c, 1a2, 1b0 | Significant | pre-soak |
| 1e | Executor v0: ticket, sender lease, journal, send, hard caps, exit checks | 1d | Significant | pre-soak |
| 1e2 | Reconciler v0 | 1e, 1b2 | Significant | pre-soak |
| 1f | Recorder v0 | 1e | Significant | pre-soak |
| 1g0 | Session table | 1f | Significant | pre-soak |
| 1g | Scheduler, ladders and trading state v0 | 1g0, 1e2 | Significant | pre-soak |
| 1g2 | Exits v0 through ExitIntent | 1g | Significant | pre-soak |
| 1h | View API v0 and desk v0 | 1g2 | Significant | pre-soak |
| 1i | Minimal host | 1h | Standard | pre-soak |
| 1H-review | Hardening review of Phase 1 | 1i | Significant | pre-soak |
| 1H-evidence | Operational evidence of Phase 1 | 1H-review | Standard | pre-soak |

### Step 1R — Re-baseline Phase 1

**Goal.** Bring this phase file in line with the code as built, the facts sheet and
every decision taken since it was written, before any step of the phase starts.

**Depends on.** 0H-review. **Change class.** Standard. **Open decisions.** OD-06, OD-07, OD-08, OD-31, OD-36, OD-53, OD-63 (re-check only).

```text
You are implementing Step 1R of the granivan roadmap: Re-baseline Phase 1.

This is a documentation-only pull request. You change no code, no schema, no test and
no configuration. You edit one file: docs/roadmap/phases/phase-01-walking-skeleton.md.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3 zones and roles, §4 object
contracts, §5 trading state, §6.3 refusal codes, §6.4 order path, §11 global rules,
§13 step format, §16 licence classes); docs/roadmap/00-decisions.md (D27, D31, D34,
D37, D38, D45, D46, and the OD and OA tables); docs/roadmap/phases/phase-01-walking-skeleton.md
(all of it); docs/roadmap/01-facts.md (every fact id listed under "Facts this phase
rests on"); docs/hardening/phase-0.md; docs/decisions/OD-54.md (settled: confirm Phase 0
built one cluster, two databases); code as built: the paths below.

Phase 1 assumes that Phase 0 built the following. Open each one and compare it with
what this phase file says about it:

1. Canonical JSON and content ids (Step 0b): the RFC 8785 encoder and SHA-256 content
   id in packages/core and in py/, and the shared golden vectors. Confirm the function
   names and that money and prices are decimal strings in hashed objects.
2. Money, Quantity, ContractId, the OCC parser, the injected Clock and the display
   vectors (Step 0b2) in packages/core and its Python twin. Confirm that ContractId
   carries the multiplier and broker ids.
3. The ledger (Step 0d) in packages/ledger: the record envelope (chain_id, seq,
   prev_hash, record_hash over every other column, type, schema_version, payload as
   canonical text, payload_refs[] with licence class, written_at, spool_id), the spool,
   the sealing API, the verify CLI, the vendor_blob interface, and the writable/unwritable
   signal.
4. The job queue (Step 0f): which library was chosen (pg-boss or graphile-worker), the
   job runner wrapper, and the guard that services/executor and services/validator
   import no queue client (G48).
5. Zone skeletons and configuration (Step 0e): process names desk, worker-paper,
   validator-paper, validator-review-paper, executor-paper; the typed configuration files
   (deploy/config/<process>.yaml, read by packages/runtime and granivan_core.settings; no
   process reads environment variables); fail-fast on a missing key.
6. Database roles and the test harness (Step 0c): the per-zone roles, the
   owner_command inbox table, the append-only trigger helper, the template-database
   harness for Jest and pytest.
7. Guard helpers (Step 0a2): repo-files and source-blocks, the nested CLAUDE.md files,
   the PR template.

Then re-check:
- every OD in the "Open decisions" table and the open ODs named under it: has any
  been decided, and does the default still match docs/decisions/?
- OA-10, OA-4 and OA-14 A0: has an answer arrived? If OA-14 A0 has answered, update
  the "Licence classes in this phase" table to match the answer and docs/roadmap/
  02-architecture.md §16.
- every fact id this file cites: is it still in docs/facts/, and has its value changed?
- every ported path in the "Ported from" table: does the file still exist in the
  source repository at that path?
- Step 1g's ladder: the outline named only DISABLED and DRY_RUN, and this file stores
  all four rungs with PAPER capped at AUTOMATIC. Ask the owner to confirm before Step
  1g starts, and record the answer.
- the licence class `ALPACA_MSA` for free-plan data on the paper account: still the
  reading until OA-14 A0 answers?
- the open decisions whose defaults this phase builds on (OD-12, OD-14, OD-57, OD-58):
  is each still open, and does each default still read as this file says? Never write
  one of them as "settled" unless docs/decisions/ has its file.
- the Step 0c migration guard against §3.4: the `worker` role inserts the trigger holds
  it detects (Step 1g0's CALENDAR_NOT_COVERED, Step 1g's stale data). OD-88 settled
  this: the guard refuses UPDATE (a clear) on `trading_trigger` for `desk` and
  `worker`, and INSERT for `desk` only. Confirm that the guard as built matches OD-88.
  If it does not, stop and report it before Step 1g0 starts; never loosen the guard in
  a Phase 1 step.
- the "Placements this phase fixes" table (fake broker, host-console CLI directory,
  worker-to-quant call, skeleton parameter file): ask the owner to confirm each
  default or name another, and record the answer in that table. Check that no Phase 0
  code already chose differently.
- the desk session of Step 1h: Phase 0 builds no login and passkeys arrive in Step 4h,
  yet HALT needs a session (G40). Ask the owner which session Step 1h builds (for
  example tailnet identity only, or one hashed owner password with the Step 4h cookie
  rules) and record the answer in Step 1h's prompt.
- OA-20 (the Alpaca paper account with options level 3 and its keys): is it done? If not, write that Step 1b's hand
  probes and Step 1b2 cannot finish until it is.

For each difference: edit this phase file so it matches the code as built and the
current decisions, and list the difference in the pull-request body (what the file
said, what is true, what you changed). Keep every step id. Never rename, renumber or
re-letter a step. If a step must be split, add a digit suffix and say so.

If a difference would change a safety rule (a G-rule, a refusal code, which trading
state a failure sets, the journal-before-send order, the UNKNOWN rule, the exit rule,
or a licence class), do not edit it. Stop and ask the owner, quoting both versions.

Tests: none; this step changes no code. Run `npm run roadmap:check` (the required
`roadmap` check, which includes the id check scripts/roadmap/check-ids.mjs) and make sure
it passes.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**

- [ ] Each of the seven Phase 0 contracts above was opened and compared; the pull-request body lists the result for each, including "no difference".
- [ ] The owner's answers on the Step 1g ladder rungs, the Step 1h desk session and each row of "Placements this phase fixes" are quoted in the pull request and written into this file.
- [ ] Every OD, OA and fact id this file cites resolves (the roadmap id check passes).
- [ ] No step id was renamed, renumbered or re-lettered.
- [ ] No safety rule was changed without an owner answer quoted in the pull request.
- [ ] The diff touches only this phase file.

**Exit.** This file matches the code of Phase 0 as built and the current decisions, and
every difference is listed in the merged pull request.

### Step 1a — Broker contract and the fake broker

**Goal.** Define one broker-neutral tool contract and a stateful fake broker that
speaks it in two personalities, so that every later step can be tested without a
vendor.

**Depends on.** 1R. **Change class.** Significant. **Open decisions.** OD-14 (open; its default applies: Alpaca has no margin preview, AL-7, so the preview tool returns `unsupported` and the Validator applies the documented rule in Step 1d).

```text
You are implementing Step 1a of the granivan roadmap: Broker contract and the fake broker.

Read first: CLAUDE.md; packages/core/CLAUDE.md; py/core/CLAUDE.md;
docs/roadmap/02-architecture.md (§3.2 zones, §4.8 journal
events, §4.9 VenueQuote, §6.4 order path, §11 G5, G8, G28, G32, G33, G49, §13.6);
docs/roadmap/00-decisions.md (D30, OD-14, OD-57, OD-58); docs/roadmap/phases/
phase-01-walking-skeleton.md ("Placements this phase fixes", "Step 1a"); docs/roadmap/01-facts.md (AL-5, AL-16, AL-18,
IB-12, IB-15); port sources: inflect src/lib/mcp/protocol.ts, wire-transport.ts,
external-tool-name.ts, tool-manifest.ts, pinned-definition.ts,
tool-write-classification.ts, tool-annotations.ts, tool-output-schemas.ts,
src/app-layer/integrations/mcp/client.ts, packages/sap-mcp-stub/src/handler.ts and
definitions.ts, tests/helpers/legacy-mcp-fake-server.ts, tests/helpers/json-schema-subset.ts,
and the MCP tests named in the "Ported from" table; inflect
tests/helpers/managed-agents-faux.ts (crash points scripted into a fake server, pattern)
and src/app-layer/usecases/external-mcp-tools.ts (where drift is refused); tradememory-protocol (MIT)
tests/proxy/test_brake.py and fake_alpaca.py; canary (MIT) twssim (idea); code as built: packages/core (schemas,
ContractId, Money, canonical JSON), the Zod to JSON Schema to pydantic pipeline.

Before you change anything, check that ContractId, Money, Quantity, the schema pipeline
and canonical JSON exist as this prompt assumes. If one differs, stop and report the
difference. Do not build around it.

1. Write the broker tool contract as Zod schemas in packages/core, generated to JSON
   Schema and pydantic. One contract for every broker. Every leg carries a full
   ContractId, including the broker's own contract id. As built (Step 0b2), ContractId,
   Money and Price are hand-written twin classes with `parse` and `toCanonical` and have
   no Zod schema yet: add schemas for their canonical forms, matching `parse` and
   `toCanonical` in both languages. ContractId accepts an empty `broker_ids`; the leg
   schema requires the broker's entry.
2. Read tools: account, positions, orders, completed orders, option chain, quotes,
   activities, an execution stream keyed by execution id with a correction field, and
   untracked_orders (orders at the broker that no journal row names). Add one read the
   outline does not list: market hours (today's open and close as the broker states
   them), because 02-architecture.md §17 checks the session table against the broker's
   own hours every day (Step 1g0).
3. Order tools: preview (margin delta and commission delta, or the literal
   `unsupported`), place, cancel, replace, get. Place takes a limit price only. There is
   no market order type and no combination stop order in the contract (G5, OD-58).
4. Classify every tool in one table as read or write. Default deny: a tool whose
   `readOnlyHint` is not literally true is a write. A server or client refuses to start
   when the remote lists a tool the table does not name, or when a pinned definition
   changed. Port inflect's pinning, but gate on `status === 'APPROVED'`, not
   `mustRefuse`. Do not port safeFetch, trust-on-first-use pins, Prisma or
   RequestContext.
5. Build a stateful fake broker MCP server with two personalities, `alpaca` and `ibkr`,
   at the placement in this file's "Placements this phase fixes" table (default: Python,
   py/broker_fake). Port inflect's stub server skeleton as a pattern; its order state
   is new work, because the stub is stateless.
   It keeps accounts, orders, positions, executions and activities in memory, enforces
   client order id uniqueness, and differs between personalities only where the facts
   say the brokers differ.
6. Fault injection, each switchable per test: timeout after accept; duplicate
   response; partial fill; reject; late fill after cancel; assignment; leg A fills and
   leg B fills 8 s later; order lookup returns 404 for 20 s and then the order; an
   order with source `alpaca::auto_liquidate`; contract-net positions shared by two
   structures; `isError` on submit; tool definition drift; a `readOnlyHint` flip; an
   oversized chain; a torn snapshot (positions and orders read at different moments).
7. One contract test suite runs against both personalities, as a client over MCP (by
   default pytest beside the fake broker), so that Steps 1b, 1b2 and 5a can run the
   same suite against the real broker services. Port the 45 brake tests from
   tradememory-protocol as cases of it. Add a small TypeScript helper that starts the
   fake broker as a subprocess for Jest tests (Steps 1d to 1g2 use it).
8. The fake broker is the first Python process. Finish what Step 0f dated for it in
   py/core/src/granivan_core/log.py (a deferral dated 2027-03-31: the Python metrics,
   traces and stdlib-logging bridge, "Step 1a or 1b, whichever starts the first Python
   process"), and remove the marker.

Out of scope: any real broker service (Steps 1b, 1b2, 5a), the dev stack (Step 1a2), the
journal and the Executor (Step 1e).

Rules for this contract: limit orders only. The broker's preview decides margin (G9);
where it is `unsupported`, the caller must treat margin as unknown, never as zero (the
Validator then applies OD-14's default, Step 1d). Every price and money field in the
contract is a decimal string with its currency (G1); a float in any schema fails the
schema test. A
status changes only on broker evidence (G8). No test calls a vendor (G49). Alpaca's
official MCP server is never used here (OD-57, G32).

Tests: the contract suite on both personalities; a test per injected fault; a guard
test that a tool absent from the classification table stops the server; a test that a
`readOnlyHint` flip is detected; a test that `place` refuses any order type other than
limit.

Deliver per the Definition of done. This step is Significant (it defines the contract
the Executor sends through, a security boundary). The pull request carries a rollback
plan (revert the merge; nothing downstream exists yet) and a risk note.
```

**Hardening.**

- [ ] Both personalities pass the same contract suite; a fault switched on in one fails the suite as expected.
- [ ] A tool missing from the classification table, a changed definition and a `readOnlyHint` flip each stop the server, proven by tests.
- [ ] `readOnlyHint` absent, `false` or any value other than literal `true` classifies as write.
- [ ] No order type other than limit and no combination stop exists in the schema; a test sends one and is refused.
- [ ] Preview at the `alpaca` personality returns `unsupported`, never zero margin.
- [ ] Client order id reuse is refused by the fake broker.
- [ ] Every leg carries a full ContractId with multiplier and broker id; a leg without one fails schema validation.
- [ ] No price or money field in the contract is a JSON number or lacks a currency (G1); a schema test fails on one.
- [ ] The 45 ported brake tests run and pass; the MIT notice is kept.
- [ ] No test opens a network socket to a vendor (G49 guard stays green).
- [ ] The torn-snapshot fault is detectable by a caller that compares read times.

**Exit.** One broker contract exists in both languages, and a fake broker in two
personalities passes one contract suite with every listed fault.

### Step 1a2 — Dev stack

**Goal.** Give every developer and every CI integration job one command that brings up
the whole system against fakes and a recorded market day.

**Depends on.** 1a. **Change class.** Standard by content; the change-class path rule
raises it to Significant (it writes under deploy/ and .github/), so the pull request
carries a rollback plan and a risk assessment. **Open decisions.** none.

```text
You are implementing Step 1a2 of the granivan roadmap: Dev stack.

Read first: CLAUDE.md; packages/runtime/CLAUDE.md; docs/roadmap/02-architecture.md
(§3.1 bindings, §3.2 zones, §10 repository layout, §11 G3, G12, G49, G50, §13.6);
docs/roadmap/00-decisions.md (D45, OD-32); docs/roadmap/phases/phase-01-walking-skeleton.md ("Placements this phase fixes", "Step 1a2");
docs/roadmap/01-facts.md (MH-3, MH-7); code as built: deploy/, the fake broker from
Step 1a, the Clock in packages/core (granivan_core.clock in Python), the configuration
loader of Step 0e (deploy/config, packages/runtime), the database harness of Step 0c.

Before you change anything, check that the fake broker, the injected Clock and the
configuration loader exist as this prompt assumes. If one differs, stop and report the
difference. Do not build around it.

1. Write deploy/compose.dev.yml with: Postgres (the paper database only); the fake
   broker in the `alpaca` personality and, as a second service, in the `ibkr`
   personality; a fake Jev and a fake Claude that answer only from recorded fixture
   files and refuse any request they have no fixture for; a replay clock service.
2. The replay clock runs a recorded trading day at 60 times real speed. Every service
   in the dev stack reads time from it through the injected Clock (G3). No service
   reads the wall clock. As built (Step 0e, 0f), every main passes `systemClock` and the
   worker's pg-boss schedules run in real time: no process can take another clock yet.
   Add that seam here, behind a dev-only configuration key that is refused outside the
   `dev` profile (packages/runtime/CLAUDE.md). Postgres keeps its own clock: the rules that read the database clock
   (ticket expiry, the sender lease) run in real time on the dev stack, not at 60
   times. Write that in deploy/README.md; their own tests use real
   Postgres with a skewed process clock (Steps 1d, 1e).
3. Add a seed command that loads one recorded day (calendar, chain slices, quotes,
   account) into the fakes. The recorded day is synthetic or `OWN` data; it contains no
   vendor-licensed bytes, so it may be committed.
4. Add `make dev` (up), `make dev-down` and `make dev-seed`. Every zone service starts
   with its dev configuration file (profile `dev`, started with `--dev`, paper only;
   Step 0e commits no dev file, so this step writes them); missing configuration fails
   the start (G12).
5. Wire one CI integration job that runs the stack and a smoke test. The job must not
   reach the internet: give the compose network no egress and assert it in the smoke
   test (G49). The desk's Playwright tests (Step 1h) and Phase 8's end-to-end tests run
   on this same stack; do not build a second one for them.
6. Document the stack in deploy/README.md: services, ports, how to replay a different
   day.

Tests: the smoke test brings the stack up, advances the replay clock through a session
open, and reads account and positions from the fake broker. A test that the fake Claude
refuses a request with no fixture.

Deliver per the Definition of done. This step is Standard by content (development
tooling only; no money path, no migration) and Significant by path: the change-class
rule raises deploy/ and .github/, so the pull request carries a rollback plan and a risk
assessment.
```

**Hardening.**

- [ ] `make dev` brings the stack up from a clean checkout; the smoke test passes in CI.
- [ ] The compose network has no route to the internet, proven in the smoke test.
- [ ] Every service reads time from the replay clock; a guard test finds no wall-clock read in the stack's services.
- [ ] The fake model servers refuse any request without a recorded fixture.
- [ ] The seeded day contains no vendor-licensed bytes; its source and licence class are stated in the fixture header.
- [ ] The CI job stays inside the G50 time budget.

**Exit.** `make dev` starts the full stack against fakes and a replayed day, with no
egress, and CI runs it.

### Step 1b0 — IB Gateway (paper) and the ibkr-read service

**Goal.** Run IB Gateway for the IBKR paper username as one pinned, private container with
a health check, and give the Validator the paper account, its positions and orders and a
licence-tagged venue quote per leg through one Python MCP service that never retries.
This is the paper part of Phase 5's Steps 5a, 5a2 and 5b, moved here by OD-97.

**Depends on.** 1a. **Change class.** Significant. **Open decisions.** OD-09 (default
applies: the gateway's latest channel, pinned by digest), OD-11 (default applies, and only
if the paper username asks for a weekly login). Needs OA-31 and OA-1 for its hand probes.

```text
You are implementing Step 1b0 of the granivan roadmap: IB Gateway (paper) and the
ibkr-read service.

Read first: CLAUDE.md; py/broker_ibkr/CLAUDE.md; py/core/CLAUDE.md; deploy/README.md;
docs/roadmap/02-architecture.md (§3.1 bindings, §3.2 zones: ibgw-paper, ibkr-read-paper,
§3.3 keys, §3.5 read-service clients, §4.9 VenueQuote, §6.3 the Validator re-read,
§6.3.1 BROKER_READ_FAILED, QUOTE_STALE, LICENCE_NOT_CLEARED, GATEWAY_RESTART_WINDOW,
§6.4.1 sender lease and clientId, §6.4.3 the gateway restart window, §11 G3, G7, G8,
G16 to G19, G28, G29, G31, G41, G43, G49, §14 the paper login weakness, §16 licences);
docs/roadmap/00-decisions.md (D39, OD-09, OD-11, OD-97); docs/decisions/OD-97.md;
docs/roadmap/phases/phase-01-walking-skeleton.md ("Venue", "Licence classes in this
phase", "Step 1b0"); docs/roadmap/phases/phase-05-ibkr.md (the "Cassettes" paragraph and
the prompts of Steps 5a, 5a2 and 5b: this step builds their paper parts, as listed below,
and nothing else of them); docs/roadmap/01-facts.md (IB-16, IB-21 to IB-24, IB-28 to
IB-30, IB-32, MH-8 to MH-13, MH-25, DT-23 to DT-26, DT-31, MK-29); code as built: the
broker contract, the fake broker (`ibkr` personality), its contract suite and the MCP TCP
transport of Steps 1a and 1a2, py/broker_ibkr, the pydantic-settings helper in py/core,
and the secret-file rules (/run/secrets/<name>-paper, mode 0400) of Step 0e.

Before you change anything, check that the broker contract's read tools, the Python
schema models, the TCP transport and py/broker_ibkr exist as this prompt assumes. If one
differs, stop and report the difference. Do not build around it.

Rules: the paper binding only. No live gateway, no read-only username and no ibgw-read
(Phase 5, OD-10); no live host on any allowlist; every live process keeps refusing to
start (G31). A gateway that cannot start is a refusal, never a fallback. No IBKR price,
account id or password goes into a tracked file (D39, DT-26).

1. The gateway (the paper part of Step 5a, items 1 to 6). Pin gnzsnz/ib-gateway-docker
   by digest on the OD-09 channel (10.51 or later, IB-29) and verify its cosign signature
   as Step 5a item 1 says. Run one container, ibgw-paper, in a new compose file for the
   paper stack, deploy/compose.paper.yml, which Step 1i takes over as the Mac's
   production compose file. No published port; a private network reachable only by
   ibkr-read-paper, ibkr-orders-paper (Step 1b2) and the health check. Set each setting
   Step 5a item 3 lists and record why (precautions on: no BYPASS_WARNING, no
   bypassOrderPrecautions; never TRADING_MODE=both; credentials as _FILE secrets; the
   NOPASSWD sudo and the plaintext password removed at start). The daily restart time is
   a configuration key, never a local clock (G3); Step 1g0 adds the check that it lies
   outside every entry and exit window of the session table.
2. ClientIds: one pinned clientId per role (read, orders, health) in configuration, and
   the gateway's master API client id set so that the reconciler (Step 1e2) sees orders
   of every clientId. Two hand probes from Step 5a item 4 (a second client on the same
   clientId; an order of another clientId seen on the master client id) become fact
   files.
3. Market data for paper (Step 5a item 5; IB-21 to IB-23): the paper username gets live
   data only by sharing one live username's subscription, on the same machine. Probe and
   record whether the quotes are live or delayed. A delayed or frozen quote is refused
   (QUOTE_STALE), never accepted to work around a missing subscription.
4. The health check (Step 5a item 6): a module in py/broker_ibkr that takes an open
   ib_async connection and checks TCP, reqCurrentTime and that the account is the
   configured paper account; "not started" is reported apart from "unhealthy", and both
   refuse to start the services that depend on the gateway. ibkr-read-paper and
   ibkr-orders-paper run it at start and on every reconnect.
5. The daily restart and the weekly login (the paper part of Step 5a2): the configured
   restart window is a planned outage. The read service answers BROKER_READ_FAILED in it
   and the order service refuses every send with GATEWAY_RESTART_WINDOW (Step 1b2). If the
   paper username asks for a weekly login, it joins the OD-11 slot; the trigger that sets
   REDUCING on a missed login or a gateway down is wired by Step 1g, not here.
6. The read service: build ibkr-read-paper in py/broker_ibkr as an MCP server on the TCP
   transport of Step 1a2, implementing the broker contract's read tools the Validator
   needs: account (cash, net liquidation, options buying power), positions, open and
   completed orders, executions, and quotes for given contracts (each leg's VenueQuote).
   Pin ib_async exactly (IB-30). Every call has its own deadline; a timeout is a failed
   read, never an empty result (G18); nothing is retried by the library or the service
   (G7). A pacing gate keeps the service inside IBKR's request limits (Step 5b's pacing
   rules).
7. Licence and storage (D39, G19, G43). Every IBKR quote field carries src, feed, event
   time, receipt time and the class `IBKR`. It may only price and place that order at
   IBKR, in the Validator and the Executor; it never enters the decision snapshot, the
   tape, history, a backtest, an evaluation, a model request or an off-site backup. Its
   raw bytes are stored only in the local vendor_blob store, by the Validator (Step 1d)
   and the Executor (Step 1e); this service holds no database role. Account, position,
   order and execution data carry `OWN`. IB-24 and DT-26 allow local storage for the
   owner's own trading; Phase 1 copies nothing off-site, and the backup question of OA-1
   and OA-3 must be answered before Step 7e copies any journal record off-site.
8. Clients (§3.5): the Validator signer only. A guard test lists every MCP client of
   ibkr-read; any other client, and any model tool, fails CI. The Executor prices from its
   own order session (Step 1b2).
9. Paper or live comes from the process name (ibkr-read-paper) and its configuration,
   which must agree (packages/runtime/CLAUDE.md, G41; granivan_core.settings does the same
   in Python). At start, read the account the gateway opens and compare it with the
   configured paper account and binding; a mismatch stops the service.
10. Egress: ibgw-paper talks only to IBKR's paper and authentication hosts; write them
   into the zone's egress allowlist file under deploy/ (G29), checked by a guard test
   until the proxy lands. No live host is on any paper zone's allowlist.
11. The live brake in Python (G31). As built (Step 0e), the brake (`LIVE_NOT_ENABLED`)
   and its guard (tests/guards/every-live-process-refuses.test.ts) cover only the
   TypeScript registry processes. Make every Python broker service refuse to start at a
   live binding while `LIVE_BINDING_ENABLED` is false, and extend the guard to them. If
   Step 1b merged first and already did this, use it.
12. The paper account row. Every account-chain ledger record needs an `account` row, and
   no application role may write `account` before Step 5f (G37). The owner ruled on
   2026-12-12 (Step 1R): a one-off command under scripts/db/, beside the bootstrap and
   migrate commands, that the owner runs as the paper database's migrator (whose password
   file is mounted into no service, OD-91) inserts the paper account row: the IBKR paper
   account since OD-97. No application role gains write on `account`.
13. MK-29: check the egress scanner's IBKR account-number rule (both languages) against
   the account ids the recorded cassettes replace (fake ids only, Step 5a item 7), and
   correct the rule and the fact if they differ.
14. Cassettes and probes. Create py/broker_ibkr/tests/cassettes/ with the format, the
   replay harness, the fake account ids and the guard test of Phase 5's "Cassettes"
   paragraph. CI replays cassettes and runs the contract suite against the fake broker's
   `ibkr` personality; nothing in pull-request CI reaches IBKR (G49). Every hand probe is
   a script under py/broker_ibkr/probes/ that reads the paper login from the secrets
   directory and refuses any account but the configured paper account. The owner, or a
   session on a machine that already holds the paper login (OA-31), runs it and pastes
   the output (no password, no real account id) into the fact file; never paste a
   password into a prompt. If the login is not available, stop and report: the pull
   request does not merge until the clientId, master-client and market-data fact files
   exist.

Tests: cassette tests for every read tool and for the health check (healthy, not started,
wrong account, reqCurrentTime timeout); a test that a timeout returns a failed read and not
an empty list; a test that the binding check stops the service on a mismatch; a test over
the compose file that TRADING_MODE=both, BYPASS_WARNING and bypassOrderPrecautions are
absent and that no gateway port is published; the cassette guard test; a guard test over
ibkr-read's clients; a test that a delayed quote is refused.

Deliver per the Definition of done. This step is Significant (a new egress path and a
broker login). The pull request carries a rollback plan (stop the gateway and the service,
revert the merge; nothing is written) and a risk assessment.
```

**Hardening.**

- [ ] The deploy refuses a gateway image whose digest or cosign signature does not match.
- [ ] Only ibgw-paper exists; no live gateway, no ibgw-read, and no live host on any paper allowlist.
- [ ] No gateway port is published; `TRADING_MODE=both`, `BYPASS_WARNING` and `bypassOrderPrecautions` are absent, checked by a test over the compose file.
- [ ] Each role has one pinned clientId; the duplicate-clientId and master-client probes are fact files.
- [ ] The paper market-data sharing is recorded as a fact file, and a delayed quote is refused by a test.
- [ ] ib_async is pinned exactly; a timeout is a failed read and no call is retried.
- [ ] Every IBKR quote field carries src, feed, both times and `IBKR`; account, order, position and execution fields carry `OWN`.
- [ ] A configured binding that disagrees with the account the gateway opens stops the service.
- [ ] A guard test lists ibkr-read's clients: the Validator only, and no model tool.
- [ ] Every Python broker service refuses a live binding while `LIVE_BINDING_ENABLED` is false, proven by the extended guard.
- [ ] Every committed cassette carries `values: synthetic` and only fake account ids.
- [ ] Secrets are files under `/run/secrets`; no password is in the image, the repository or a log.
- [ ] No pull-request CI job reaches IBKR (G49).

**Exit.** ibgw-paper runs pinned and private and passes its health check, and
ibkr-read-paper serves the Validator's reads on IBKR paper with no retries.

### Step 1b — alpaca-read service (market data only)

**Goal.** Read the option chain, quotes and market hours from Alpaca's free plan through
one Python MCP service that never retries on its own and tags every field with its feed
and licence class. Since OD-98 Alpaca is this phase's market-data source only: the service
reads no account, position, order or activity data.

**Depends on.** 1a. **Change class.** Significant. **Open decisions.** none. Needs OA-20
(the free Alpaca data account) for its hand probes.

```text
You are implementing Step 1b of the granivan roadmap: alpaca-read service (market data
only).

Read first: CLAUDE.md; py/broker_alpaca/CLAUDE.md; py/core/CLAUDE.md;
docs/roadmap/02-architecture.md (§3.1 bindings, §3.2 zones, §4.3 Snapshot fields, §11
G7, G16, G17, G18, G19, G28, G29, G31, G33, G49, §14 the Alpaca read key weakness, §16
licence classes); docs/roadmap/00-decisions.md (D30, OD-13, OD-57, OD-98);
docs/decisions/OD-98.md; docs/roadmap/phases/phase-01-walking-skeleton.md ("Placements
this phase fixes", "Step 1b" and "Licence classes in this phase");
docs/roadmap/01-facts.md (AL-21, AL-23, AL-25, AL-31, DT-2, DV-10, DV-13, MK-29); port
sources: alpaca-py (Apache-2.0), in particular alpaca/common/rest.py, and its
consumer_checks/recordings; inflect src/app-layer/integrations/config-schema.ts,
allowed-host.ts and tests/guards/integration-credential-placement.test.ts (credential
placement and host binding); code as built: the broker contract, the fake broker and its
contract suite, the MCP TCP transport of Steps 1a and 1a2, py/broker_alpaca, the
pydantic-settings helper in py/core and the secret-file rules (/run/secrets/<name>-paper,
mode 0400) of Step 0e.

Before you change anything, check that the broker contract's market-data read tools, the
Python schema models and the TCP transport exist as this prompt assumes. If one differs,
stop and report the difference. Do not build around it.

1. Build the read service in py/broker_alpaca as an MCP server on the TCP transport of
   Step 1a2 that implements the broker contract's market-data tools only: option chain,
   quotes (option and underlying) and market hours (today's open and close as Alpaca
   states them; Step 1g0 compares them with the session table). It serves no account,
   position, order or activity tool: those come from IBKR (Steps 1b0 and 1e2). Record in
   a fact file which Alpaca endpoint serves market hours and what it returns.
2. Pin alpaca-py exactly. Construct its clients with retry_attempts=0. alpaca-py's
   rest.py retries POST on 429 and 504; wrap every call so no request is retried by the
   library, and set your own deadline on each call. A timeout is a failed read, never
   an empty result (G18).
3. The key pair is the free data account's (OA-20, OD-98). Paper or live comes from the
   process name (alpaca-read-paper) and its configuration, which must agree (G41). At
   start, read the account the keys open once and refuse to run unless it is a paper
   account; never hold a live key.
4. Licence and feed: every quote and chain field carries src, feed, event time, receipt
   time and the licence class `ALPACA_MSA` (G17, G19). Every record also carries
   `plumbing_only=true` and quality `indicative` (§4.3; AL-25). An indicative free-plan
   quote is never labelled a firm quote or quality `ok` (DV-13). `ALPACA_MSA` data may be
   used only to build a paper snapshot; it never sets a limit price or a Validator check
   (those come from the IBKR venue quote, D39), and it may not enter the tape, history, a
   backtest, an evaluation, a model request, a training set or an off-site backup. Its raw
   bytes are stored only in the local vendor_blob store, by the worker (Step 1c; this
   service holds no database role). The market-hours answer is `ALPACA_MSA` too, used only
   for Step 1g0's comparison.
5. Egress: the service talks only to Alpaca's market-data host and its paper trading host
   (for the account check of item 3). Write them into the zone's egress allowlist file
   under deploy/ (G29), checked by a guard test until the proxy lands; the service itself
   refuses any other host. The live trading host is on no paper zone's allowlist.
   Clients (§3.5): the Observer's chain and quote read (it stands in for the collector
   until Step 2a) and the worker's market-hours read (Step 1g0). Since OD-97 neither the
   Validator nor the Executor reads it. A guard test lists every MCP client of
   alpaca-read; any other client, and any model tool, fails CI.
6. Record/replay: CI runs every tool against recorded cassettes (copy alpaca-py's
   recordings, keep the NOTICE) and against the fake broker. Probes run only by hand,
   never in pull-request CI (G49).
7. Hand probes, recorded as facts under docs/facts/. Commit each as a script under
   py/broker_alpaca/probes/ that reads the key pair from the secrets directory. The
   owner, or a session on a machine that already holds it (OA-20), runs it and pastes the
   output (no key in it) into the fact file; never paste a key into a prompt. If the keys
   are not available, stop and report: the pull request does not merge until the fact
   files exist. The probes: (a) the real rate limit of the market-data calls and how a
   429 looks (AL-21); (b) which fields the free-plan option chain carries for SPY: bid,
   ask, sizes, implied volatility, delta, and their event times. If delta is absent,
   record it; Step 1c then stops and asks the owner how the skeleton selects (no default
   is invented). (c) Whether Alpaca offers a key that can read market data but cannot
   trade; if not, record the §14 weakness, and add a guard test that the service's code
   path contains no call to an order endpoint.
8. MK-29 is dated for this step: read the account once in probe (c), check the
   `alpaca-account-number` rule of the egress scanner (both languages) against the shape
   it shows, correct the rule and the fact, and remove its deferral marker.
9. The live brake in Python (G31), as Step 1b0 item 11 says, if this step merges before
   Step 1b0.

Tests: cassette tests for every tool served; a test that a timeout returns a failed read
and not an empty list; a test that a library retry is impossible (a 429 cassette produces
exactly one request); a test that a live account stops the service; a guard test that no
order, account-history or activity endpoint is reachable from the service.

Deliver per the Definition of done. This step is Significant (a new egress path and a
vendor credential). The pull request carries a rollback plan (stop the service, revert the
merge; no state is written) and a risk note on the key.
```

**Hardening.**

- [ ] alpaca-py is pinned exactly, `retry_attempts=0` is set, and a 429 cassette produces exactly one request.
- [ ] A timeout or an error is a failed read; an empty list is returned only when Alpaca answered with one.
- [ ] Every quote field carries src, feed, event time, receipt time, `ALPACA_MSA` and `plumbing_only=true`.
- [ ] The service serves no account, position, order or activity tool, and a guard test proves no order endpoint is reachable.
- [ ] A live account behind the keys stops the service, and no live host is on the paper zone's allowlist.
- [ ] Every free-plan quote carries quality `indicative`, never `ok`.
- [ ] The chain-field probe (delta, implied volatility) and the rate-limit probe are recorded as fact files.
- [ ] The market-hours read is served, tagged `ALPACA_MSA`, and its Alpaca endpoint is recorded in a fact file.
- [ ] A guard test lists alpaca-read's clients: the Observer and the worker's market-hours read, and no model tool.
- [ ] No pull-request CI job calls Alpaca (G49).

**Exit.** The read service serves the chain, quotes and market hours of the free plan, with
no library retries, and its probes are recorded as facts.

### Step 1b2 — ibkr-orders service (paper)

**Goal.** Send, cancel, replace and look up one combination per ticket on IBKR paper, as a
guaranteed BAG at a limit, through one Python MCP service that accepts exactly one client,
the Executor. This is the paper part of Phase 5's Step 5c, moved here by OD-97.

**Depends on.** 1b0. **Change class.** Significant. **Open decisions.** OD-58 (open; its
default applies: no combination stop order exists).

```text
You are implementing Step 1b2 of the granivan roadmap: ibkr-orders service (paper).

Read first: CLAUDE.md; py/broker_ibkr/CLAUDE.md; docs/roadmap/02-architecture.md (§3.1
bindings, §3.2 zones: ibkr-orders-paper, VAULT, one client, §3.4 roles, §4.8 journal
events, §4.9 VenueQuote, §6.3.1 SEND_BLOCKED, GATEWAY_RESTART_WINDOW, QUOTE_STALE, §6.4
order path, §11 G5, G6, G7, G8, G11, G28, G32, G49); docs/roadmap/00-decisions.md (D39,
OD-58, OD-97); docs/roadmap/phases/phase-01-walking-skeleton.md ("Venue", "Step 1b2");
docs/roadmap/phases/phase-05-ibkr.md (the prompt of Step 5c, of which this step builds the
paper part for SPY, as listed below; not the WhatIf gate of Step 5c2); docs/roadmap/01-facts.md
(IB-12, IB-13, IB-14, IB-16, IB-17, IB-32, IB-36, MK-7); port sources: jevbot (ideas only,
no licence: the order protocol and the probe list of its docs/design/DESIGN.md section
11.11); gatekeeper (ideas only, no licence); canary (MIT) internal/mcp/tools.go (an order
service reachable only by the executor, idea); code as built: the broker contract, the
fake broker (`ibkr` personality) and its contract suite, the TCP transport of Steps 1a and
1a2, and ibgw-paper, its health check, its clientIds, the cassette harness and the probe
scripts of Step 1b0.

Before you change anything, check that the broker contract's order tools, the Step 1b0
gateway and health check and the TCP transport exist as this prompt assumes. If one
differs, stop and report the difference. Do not build around it.

1. Build the order service in py/broker_ibkr (binding ibkr-orders-paper) as an MCP server
   on the TCP transport implementing the order tools: preview (returns `unsupported` until
   Step 5c2 builds WhatIf; the Validator applies the Phase 1 margin rule of Step 1d),
   place, cancel, replace, get, and the venue quote the Executor prices from (each leg's
   quote from this order session, class `IBKR`, a delayed or frozen quote refused).
2. It accepts exactly one client connection, authenticated as the Executor. The Executor
   does not exist yet (Step 1e): authenticate with a client token held in one secret
   file, `ibkr-orders-client-token-paper`, declared by this service and by executor-paper
   only (the Step 0e secret rules); tests use a throwaway token. A second connection, or
   one without the token, is dropped and logged (the TCP transport already drops a second
   one, §3.5). It uses the orders clientId of Step 1b0, which never changes: an API order
   can be modified only by the clientId that placed it.
3. The BAG builder (IB-12, IB-13): one guaranteed SMART combination per ticket, 2 to 4
   legs (the skeleton sends 2); leg ratios reduced by their greatest common divisor; an
   explicit action per leg; one net limit price; order type limit only; time in force
   taken from the ticket or ExitIntent; the Executor's client order id carried as the
   order reference. A market order, a stop or a leg sent alone is impossible to build
   (G5). The sign convention of the net limit (credit against debit) is taken from a
   recorded IBKR paper response, never assumed: a wrong sign turns a credit entry into a
   debit paid.
4. The service never retries a write. A write that times out returns a disposition the
   Executor can classify, never a guess. It does not generate client order ids; it uses
   the one it is given.
5. Statuses come from reads (open and completed orders, executions), never from an
   order-status event alone (G8). Executions and commissions are typed events, each with
   its execution id; a position change with no execution is a break (Steps 1e2 and 1g
   wire what a break does).
6. The restart window: in the configured daily restart window of Step 1b0 every send is
   refused with GATEWAY_RESTART_WINDOW before anything reaches the gateway. Order
   precautions stay on (IB-16); record each preset value, because an exit must never wait
   on a precaution warning (G11).
7. Record/replay tests in CI against cassettes and the fake broker's `ibkr` personality;
   hand probes only, never in pull-request CI (G49). No third-party test suite runs here
   (G32).
8. Hand probes on IBKR paper, one lot each, recorded as fact files before Step 1g2 relies
   on them. Commit each as a script under py/broker_ibkr/probes/, run the way Step 1b0's
   probes are run (the owner, or a session on a machine that holds the paper login; never
   a password in a prompt; never in CI). The probes: (a) the sign convention of a BAG's
   net limit for a credit opening and a debit closing order, from the order IBKR accepted
   and echoed; (b) whether a 2-leg guaranteed BAG is accepted with time in force GTC
   (IB-14 does not say). Each probe order is priced so far from the market that it cannot
   fill, and is cancelled and confirmed cancelled by a read. If GTC is refused, Step 1g2
   stops and reports; it does not invent a fallback.
9. G7 in Python. The root CLAUDE.md index names this step for "the Python money path,
   py/broker_*": the TypeScript rule `local/no-retrying-http` does not cover Python. Add a
   structural rule (a ruff ban or a guard over py/broker_*, with a planted failure) that
   refuses a retrying client or a retry decorator there, and update the index row.

Order-path rules for this step: limit orders only (G5); one sender, the Executor, holding
the lease; seal before send (G6); an UNKNOWN is never retried (G7); exits are never
blocked by an entry gate, REDUCING or a model outage (G11); fail closed for new risk. The
order service seals nothing and sends nothing on its own; only the Executor connects. It
sets no trading state; its typed events and timeouts feed the Executor, which sets
REDUCING and FROZEN for an UNKNOWN or a break (Steps 1e, 1e2).

Tests: the contract suite against the `ibkr` personality; builder tests (ratios reduced,
actions explicit, sign of the net limit, 1 and 5 legs refused, non-limit refused); a test
that a second client is dropped; a test that a timeout on place produces no second
request; a test that a send in the restart window never reaches the gateway; a test per
typed event.

Deliver per the Definition of done. This step is Significant (it holds the broker write
session and is the only path to IBKR orders). The pull request carries a rollback plan
(stop the service; revert the merge; no order can be sent without it) and a risk note.
```

**Hardening.**

- [ ] A second client connection is dropped, proven by a test.
- [ ] The builder cannot produce a non-limit order, a single leg, or more than 4 legs; every combination is one guaranteed BAG.
- [ ] Leg ratios are GCD-reduced and every leg has an explicit action.
- [ ] The net-limit sign for a credit entry and a debit close matches the recorded IBKR paper response; a test builds both from a ticket and compares with the cassette.
- [ ] The GTC-on-BAG probe and the sign probe are recorded as fact files; each probe order was confirmed cancelled by a read.
- [ ] A send inside the restart window is refused with `GATEWAY_RESTART_WINDOW` and never reaches the gateway.
- [ ] A timed-out place produces exactly one request, and its disposition is returned unchanged.
- [ ] No status is taken from an order-status event alone.
- [ ] Each typed event carries its execution id.
- [ ] The client token is mounted only into this service and executor-paper; a test in another zone cannot read it.
- [ ] The Python no-retry rule over py/broker_* has a planted failure that turns it red.

**Exit.** The Executor can place, cancel, replace and look up a 2-leg limit BAG on the fake
broker and on IBKR paper, through a service that serves no other client.

### Step 1c — Observer v0, Analyzer v0 and the skeleton strategy

**Goal.** Build the paper Snapshot, the candidate set and one sealed Proposal from a
fixed rule, with every model slot present and returning "absent".

**Depends on.** 1b. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 1c of the granivan roadmap: Observer v0, Analyzer v0 and the
skeleton strategy.

Read first: CLAUDE.md; packages/core/CLAUDE.md; py/core/CLAUDE.md; apps/worker/CLAUDE.md;
packages/db/CLAUDE.md; docs/roadmap/02-architecture.md (§4.3 Snapshot, §4.4
CandidateSet, §4.5 Proposal, §11 G13, G16, G17, G18, G19, G45, G46, §16);
docs/roadmap/00-decisions.md (D27, D31, D37); docs/roadmap/phases/phase-01-walking-
skeleton.md ("Placements this phase fixes", "Step 1c" and "Licence classes in this phase"); docs/roadmap/01-facts.md
(AL-23, AL-25, MK-5, MK-7, MK-13, MK-17, MK-18, DV-13); the Step 1b fact file on the
free-plan chain fields (delta, implied volatility); port sources: whale-options (MIT)
snapshot contract; inflect src/lib/agentic/workflows/required-input.ts (refuse a cycle
whose required input is missing, before any row exists), src/lib/risk/per-risk-results.ts
(one validated reader for each py/quant response), src/app-layer/usecases/workflow-runs.ts
(pin the strategy version and parameter-file hash write-once at cycle admission,
pattern), tests/integration/workflow-run-skill-pin.test.ts (reference: port the
behaviour, not the test); code as built: canonical JSON and content ids, ContractId, Money,
the read service of Step 1b, py/quant, apps/worker, the dev stack of Step 1a2.

Out of scope: the session-table generator (Step 1g0), the Validator (Step 1d), the
reconciled-records writer (Step 1e2), exits (Step 1g2), any model call.

Before you change anything, check that canonical JSON, ContractId and the read
service's tools exist as this prompt assumes. If one differs, stop and report the
difference. Do not build around it.

1. Snapshot v0: account derived state, positions, open orders, the underlying quote,
   one option chain slice, and the calendar. Content-addressed: its id is the Step 0b
   content id of its canonical JSON (`contentId('granivan.snapshot/1', …)` in
   packages/core, `content_id` in py/core; every content id carries a domain tag). Every field carries src, feed, event time, receipt time and a
   quality flag. Every snapshot built from free-plan data carries `plumbing_only=true`,
   quality `indicative` and licence class `ALPACA_MSA` on its market fields, so
   `decision_grade` is false (§4.3). A missing or empty field the source should have is
   a failure, never a zero (G18). Account, position and open-order fields come from
   granivan's own reconciled records (licence `OWN`, §3.5), read through one interface
   that the Reconciler of Step 1e2 fills. Create that table here, in a migration, with
   write granted to the `executor` role only and read to `worker` (§3.4); until 1e2
   exists, tests and the dev-stack seed fill it. The
   worker never reads account, position or order data from a broker service; it reads
   only the chain and the underlying quote from alpaca-read.
1a. Sessions and ex-dividend dates. The real session table and the ex-dividend table
   arrive in Step 1g0, after this step. Here, define the session-table reader interface
   in packages/core and its Python twin (open, close, early-close flag, option close per
   root, expiry days, ex-dividend dates, and a typed "not covered"), and test against a
   small hand-written fixture under a tests/ fixtures directory, marked "test only".
   No production code path loads the fixture; a guard test fails if one does. The dev
   stack's seeded day (Step 1a2) supplies the calendar the dev-stack cycle reads. Step
   1g0 fills the same interface; do not compute any session time in this step.
2. Skeleton strategy v0, a pure function in py/quant, called by the worker as the
   "Placements this phase fixes" table says: SPY put credit vertical; 2 to 7
   calendar days to expiry at entry, counted on the session table; width one listed
   strike (the next listed strike below the short strike; the width in dollars is read
   from the two strikes, never assumed); quantity one contract; short strike at least
   3% out of the money against the underlying quote. Skip an expiry whose time exit
   (item 3) falls on the entry's own trading day or earlier: such an entry would be
   closed the same day and spends two orders (AL-20). Its parameters live in one file
   marked "skeleton only" (default py/quant/skeleton/spy_skeleton.json, per the
   "Placements this phase fixes" table), read as data by Python and TypeScript.
3. The skeleton's exit parameters, used by Step 1g2: a GTC profit-take at 50% of the
   credit; a time exit at 15:30 ET on the trading day before expiry; and a time exit at
   15:30 ET on the trading day before SPY's ex-dividend date (kept from the outline;
   MK-13 notes the ex-dividend risk is mainly a short-call risk). On a day that closes
   early, each time exit is 30 minutes before that day's close on the session table,
   because 15:30 ET is after a 13:00 close (MK-17, MK-18). The ex-dividend dates come
   from the `PUBLIC` table that Step 1g0 adds (read here through the item 1a interface);
   a structure whose life the table does not cover is not entered.
   The profit-take limit is 50% of the entry credit, rounded down to the 0.01 tick
   (MK-7), so it never pays more than half the credit. The rules twin's minimum credit
   is therefore at least 0.02, so the profit-take is at least one tick.
4. Candidate id = the content id (domain `granivan.candidate/1`) of {strategy version,
   every leg's ContractId, ratio, side}; hashed objects carry the `toCanonical()` decimal
   strings of Money, Price and ContractId, never the class instances (Step 0b). It never
   includes the snapshot id, so the same structure has the same id across cycles.
5. Each candidate carries `cost_round_trip` and `half_spread_at_entry`, as Money in USD
   with its currency (G1), from a v0 IBKR fee row in configuration (IB-36; the venue
   since OD-97) until Step 2d
   replaces it. Its maximum loss is (strike width − credit per share) × multiplier ×
   quantity, read from ContractId (G2).
6. The generator skips any structure whose short or long leg is already held or in a
   working order (§4.4).
7. The rules twin selects one candidate by fixed rule: delta band, width, minimum
   credit. Ties break on a stated order. Delta comes from the chain as delivered; if
   the Step 1b probe found no delta on the free plan, stop and report before building
   the rule (do not substitute another rule without the owner).
8. Seal the Proposal with `origin: rules` (G45). Proposals of origin `model` and
   `owner` have their schema but nothing produces them yet.
9. Model slots: each slot the architecture names exists as an interface. In this phase
   every slot is at OFF and returns "absent". No slot is created above SHADOW (G46).
   "Absent" never blocks the rules path and is never read as a "yes".
10. The raw bytes of the free-plan data. The owner ruled on 2026-12-12 (Step 1R): grant
   the `worker` role INSERT and SELECT on `vendor_blob` in this step's migration (a
   `put` needs both, packages/ledger/CLAUDE.md), with its GRANTS entry in
   packages/db/src/grants.ts and its §3.4 row, and store the `ALPACA_MSA` bytes the
   Observer reads there, referenced by payload_refs. As built no role holds any privilege
   on `vendor_blob` (grants.ts: "the first step that writes or reads a non-IBKR class"
   adds them). Use stays limited by "Licence classes in this phase" (G19).

Licence: market fields are `ALPACA_MSA`, plumbing only; no snapshot of this phase may
be written to the tape or used for evaluation.

Tests: snapshot content id is stable across runs for the same inputs; a missing chain
fails the cycle with a reason; property tests on candidate ids; the generator never
proposes a held leg; the rules twin picks the same candidate from the same snapshot;
every model slot returns "absent" at OFF; a guard test that no slot is above SHADOW.

Deliver per the Definition of done. This step is Significant (it writes packages/core
schemas and py/quant, both soak-frozen components). The pull request carries a rollback
plan and a risk note.
```

**Hardening.**

- [ ] The same inputs give the same snapshot id and the same candidate ids, in both languages.
- [ ] Candidate id excludes the snapshot id, proven by a test with two snapshots.
- [ ] Every market field carries src, feed, both times, quality, `ALPACA_MSA` and `plumbing_only=true`.
- [ ] A missing chain or quote fails the cycle with a reason code; nothing is defaulted to zero.
- [ ] The generator never proposes a structure with a leg already held.
- [ ] Every Proposal is sealed with `origin: rules`.
- [ ] Every model slot is at OFF and returns "absent"; a guard test fails on a slot above SHADOW.
- [ ] The skeleton parameters live in one file marked "skeleton only".
- [ ] Account, position and order fields carry `OWN` and come from the reconciled-records interface; a guard test finds no worker call to a broker account, position or order tool.
- [ ] A candidate's maximum loss is (width − credit per share) × multiplier × quantity: width 1.00, credit 0.10, multiplier 100, quantity 1 gives USD 90.00, with a sign check (G15).
- [ ] On a 13:00 close the time exit is 12:30 ET; a golden test covers it.
- [ ] An expiry whose time exit falls on the entry day is never proposed; a structure whose life the ex-dividend table does not cover is never proposed.
- [ ] The profit-take limit is 50% of the credit rounded down to 0.01; the minimum credit is at least 0.02.

**Exit.** A worker cycle on the dev stack produces a sealed rules Proposal for one SPY
put credit vertical, from a plumbing-only snapshot, with every model slot absent.

### Step 1d — Validator v0 and the ticket

**Goal.** A pure Validator checks every proposal against its own re-read of the broker
and an envelope, and signs a short-lived, single-use ticket that binds one order.

**Depends on.** 1c, 1a2. **Change class.** Significant. **Open decisions.** OD-08 (ticket lifetime; default 120 s, single use, database clock); OD-14 (default (a) applies; not decided here); OD-53 (not decided here; v0 marks open structures at maximum loss).

```text
You are implementing Step 1d of the granivan roadmap: Validator v0 and the ticket.

Read first: CLAUDE.md; services/validator/CLAUDE.md; packages/core/CLAUDE.md;
packages/db/CLAUDE.md; packages/runtime/CLAUDE.md; docs/roadmap/02-architecture.md
(§3.2 zones, §3.4 roles, §4.5 Proposal, §4.6 Verdict, §4.9 VenueQuote, §4.12 Ticket,
§6.3 Validator and §6.3.1 refusal codes, §11 G1, G2, G9, G12, G13, G14, G16, G28, G39,
G41, G48); docs/roadmap/00-decisions.md (D34, D37, OD-08, OD-14, OD-53); docs/roadmap/
phases/phase-01-walking-skeleton.md ("Placements this phase fixes", "Step 1d"); docs/roadmap/01-facts.md (AL-7, AL-25,
DV-13, MK-5, MK-7); port
sources: inflect src/lib/integrations/parameter-constraints.ts, open-fields.ts,
src/app-layer/usecases/identity-write-target.ts; inflect patterns:
src/app-layer/usecases/agent-proposals.ts, src/lib/agentic/proposal-guard-state.ts
(proposal, verdict, ticket lifecycle), src/lib/agentic/audit-procedure-library.ts (outcome
order: precondition, FAIL, untestable, PASS), src/app-layer/usecases/risk-appetite.ts
(envelope breach detection), src/lib/agentic/report-measures.ts (four-state figure: a
missing input is never 0), src/lib/agentic/flue/driver-plan.ts (pure decision plan apart
from IO), src/lib/agentic/spending-authority.ts and run-caps.ts (envelope and caps),
src/lib/agentic/approval-window.ts and proposal-expiry.ts (expiry), src/app-layer/
usecases/tenant-owner-lock.ts (advisory lock before a count-then-write check: take it
before the open-risk and structure-count reads), src/lib/agentic/a2a/receipt.ts,
signer-key.ts and src/lib/security/signature-suite.ts (signed statement and its
verification); bitra (MIT) src/trading_research_agents/risk/gate.py, checks.py,
approval.py (risk gate); clearfills (Apache-2.0) attestation.py and canonical.py
(ticket) and clearfills_desk/mcp_server.py (the margin gate sits before the ticket,
never after); OptionStratLib (MIT) bull_put_spread.rs (spread arithmetic, idea; read
the quantity of every leg); canary (MIT) preview token idea;
code as built: canonical JSON, Money, ContractId, the Ed25519 signature suite of Step
0b in packages/core, the Proposal schema of Step 1c, the read service of Step 1b, the
database harness and roles of Step 0c, the validator-paper skeleton of Step 0e and its
declared signing-key path, the dev stack of Step 1a2.

Out of scope: the Executor and nonce consumption (Step 1e), trading-state triggers
(Steps 1e and 1g), the Mandate and later checks (Phase 4), the review slots.

Before you change anything, check that the Proposal schema, canonical JSON, the
validator-paper process and the read service exist as this prompt assumes. If one
differs, stop and report the difference. Do not build around it.

1. The evaluator is a pure function: (proposal, snapshot, broker re-read, envelope,
   trading state, clock) -> Verdict. Every check runs and every failure is listed with
   its stable reason code (G13). No early return.
2. Structure arithmetic in the Validator's own TypeScript: max loss = (strike width −
   net credit per share) × multiplier × quantity, using Money in USD and ContractId
   (G1, G2); the credit is per share, so it is multiplied by the multiplier like the
   width. Example: width 1.00, credit 0.10, multiplier 100, quantity 1 gives USD 90.00.
   Defined risk (`NOT_DEFINED_RISK`): every short leg is covered by a long leg of the
   same right and expiry. A proposer-stated number that differs from the recomputed one
   refuses `ARITHMETIC_MISMATCH` (G14). The Validator never calls py/quant (G14). A
   property test feeds the same legs to the Validator and to py/quant and asserts equal
   results.
3. Envelope v0 (D34) in configuration with required keys and no code defaults (G12):
   per-trade max loss (0.5% of NLV), daily loss (1.5%), open risk (6%, in-flight
   reservations included), drawdown from peak (10%), structure count (4), each with its
   `ENVELOPE_*` code from §6.3.1. The one-lot floor (D37): one contract of the narrowest
   spread passes the per-trade limit if its maximum loss is under 2% of NLV; any other
   breach is a refusal, never a fractional size. Daily loss in v0 marks every open
   structure at its maximum loss; OD-53 (how to mark) stays open until Step 4b.
   Also run, with their §6.3.1 codes: `LEG_OVERLAP`, `QUOTE_STALE`, `SPREAD_TOO_WIDE`,
   `LIMIT_OUTSIDE_BAND`, `OUTSIDE_WINDOW` and `TRADING_STATE_FORBIDS` (their thresholds
   are required policy keys; Step 1g supplies the window and the state). Order of checks
   as §6.3; checks of later steps (Mandate, cost drag, order meters, review verdicts)
   are not built here.
3a. Margin at IBKR paper (OD-97): until Step 5c2 builds the WhatIf gate, the preview tool
   of ibkr-orders-paper returns `unsupported`, so the Validator applies the conservative
   rule OD-14 describes in the preview slot of §6.3 (IB-5 adds IBKR's house requirement
   on universal spreads, so the rule must not be looser than it): required
   buying power = the universal-spread maximum loss of the combined payoff + net price ×
   multiplier (a credit reduces it), compared with the buying power from its own fresh
   re-read. Not enough refuses `PREVIEW_REFUSED`; a failed buying-power read refuses
   `BROKER_READ_FAILED`. Margin is never read as zero.
4. Broker re-read in the Validator's own zone: account, positions, open orders, and a
   VenueQuote for each leg, from ibkr-read-paper (Step 1b0; class `IBKR`, stored in
   vendor_blob by the Validator, D39, G43). Any difference in positions, orders or
   legs from the snapshot, or a net liquidation value difference above 0.5%, refuses
   `SNAPSHOT_DISAGREES_WITH_BROKER`. A failed read refuses `BROKER_READ_FAILED`.
   Every envelope limit and the buying-power check are computed from these re-read
   values (NLV, buying power, positions, open orders), never from the snapshot.
5. Data grade (G16): at binding PAPER a snapshot marked `plumbing_only=true` may pass,
   and the ticket says so. At binding LIVE the same snapshot is refused
   `DATA_NOT_DECISION_GRADE`. A guard test proves the LIVE refusal in the Validator and
   (in Step 1e) in the Executor. DV-13 says indicative data never sets a limit price or a
   Validator check; this phase sets the paper ticket's worst price from an indicative
   VenueQuote only under this PAPER exception, and the VenueQuote records quality
   `indicative`. The account, positions and orders of the re-read are `OWN`.
6. Generate the paper Ed25519 key pair with a one-off script under deploy/ that writes
   the private key to validator-paper's declared signing-key path (Step 0e,
   /run/secrets, mode 0400) and the public key to executor-paper's declared public-key
   path. The private key never enters the repository, CI or a log; tests generate
   throwaway keys. The private key is mounted only into validator-paper (G28). The
   public key is published for executor-paper only. No live key exists in this phase
   (G41).
6a. Trading state is an input to the evaluator, and this is the first step that reads
   it. Create the `trading_trigger` table in a migration: one row per held trigger
   (code, scope account or structure, the structure id if any, held_at from the
   database clock, cleared_at). Grants per §3.4: `validator` and `executor` insert holds
   they detect; only `executor` clears, after verifying (Step 1g builds the lift);
   `desk` and `worker` get nothing in this step. Step 1g0, the first step in which the
   worker detects a hold, grants `worker` INSERT, never UPDATE (OD-88). As built, the
   test harness creates a stand-in `trading_trigger(id bigint)` before the migrations
   (tests/fixtures/db/authority-fixtures.sql): remove that stand-in and update
   tests/db/authority-grants.test.ts in this pull request (packages/db/CLAUDE.md,
   "Writing a migration"). Write the read as a repository in packages/db (packages/core
   has no database dependency), and the state rule as one pure function in
   packages/core over its result: no held row reads ACTIVE, the state is the highest
   held (§5.3), and a read that fails reads HALTED. Step 1e adds the Executor's triggers;
   Step 1g completes the §5 model. Tests pass the state in directly.
7. The ticket, signed over the content id (Step 0b `contentId`, domain
   `granivan.ticket/1`) of: account, venue, binding; every leg's
   ContractId, side, ratio and position intent (§4.12); quantity; net limit; worst
   acceptable price derived
   from the VenueQuote; time in force; strategy instance; the Proposal, Snapshot and
   Verdict hashes; mandate version; `expires_at`; nonce. Include the multiplier through
   ContractId; do not copy clearfills' 100× error.
8. OD-08 default behind named settings: `expires_at` = database time + 120 s
   (TICKET_TTL_S); single use; bound to the snapshot hash. Expiry is read from the
   database clock, never a process clock. Create the nonce table now; Step 1e consumes
   nonces.
9. The Validator takes no work from a queue (G48). It polls its own table of sealed
   proposals and verifies each one.
10. A refusal is recorded as fully as a pass (G26), through the ledger.
11. What Step 0e left to this step (its implementation note): validator-paper's ledger
    configuration, its spool and its ledger readiness check (as built its configuration
    has no `ledger` key, so until then it can seal only with `sealInTransaction`);
    executor-paper's public-key readiness check and its code; parsing both keys. The
    signing key is the secret `ticket-signing-key-paper` (its readiness check reports
    `SIGNING_KEY_ABSENT` until item 6 writes it); the public key is
    `ticket-public-key-paper`.

Order-path rules for this step: limit orders only (G5); one sender, the Executor,
holding the lease; seal before send (G6); an UNKNOWN is never retried (G7); exits are
never blocked by an entry gate, REDUCING or a model outage (G11); fail closed for new
risk. Any missing key, failed read or exception refuses. The Validator
never sends an order and holds no broker write key. Its signed ticket allows a limit
order only. It sets no trading state itself; a refusal is recorded, and an envelope
breach becomes a REDUCING trigger in Step 1g.

Tests: one case file per reason code; a mutation test per limit (raise the limit by
one minor unit, the case flips); the cross-language arithmetic property test; ticket
round trip (sign, verify, tamper one field and fail); a test that two failures are both
listed; the PAPER/LIVE data-grade guard; a database-clock expiry test with a skewed
process clock.

Deliver per the Definition of done. This step is Significant (it builds the Validator,
the ticket and a signing key). The pull request carries a rollback plan (revert; no
ticket can be produced without validator-paper) and a risk note on the key.
```

**Hardening.**

- [ ] Every reason code has a case file; a proposal with three failures records all three.
- [ ] A mutation test per envelope limit flips the verdict at one minor unit.
- [ ] Validator max loss equals py/quant max loss on generated legs, and the Validator imports nothing from py/quant.
- [ ] A position, order or leg difference, and an NLV difference above 0.5%, each refuse `SNAPSHOT_DISAGREES_WITH_BROKER`; a failed read refuses `BROKER_READ_FAILED`.
- [ ] Envelope limits use the re-read NLV, not the snapshot's: a test with a snapshot NLV 0.4% higher than the broker's computes every limit from the broker's figure.
- [ ] A `plumbing_only` snapshot passes at PAPER and is refused `DATA_NOT_DECISION_GRADE` at LIVE.
- [ ] Changing any one ticket field breaks verification.
- [ ] Ticket expiry follows the database clock when the process clock is skewed by an hour.
- [ ] The private key is readable only inside validator-paper.
- [ ] A guard test fails if services/validator imports a queue client or py/quant.
- [ ] A missing envelope key refuses entries; it never falls back to a default.
- [ ] Max loss is (width − credit per share) × multiplier × quantity; the worked example (USD 90.00) and a sign check pass in both languages (G15).
- [ ] All five D34 limits (per-trade, daily loss, open risk, drawdown, structure count) and the D37 one-lot floor at 2% have case files; open risk counts in-flight reservations.
- [ ] Insufficient buying power under the OD-14 default refuses `PREVIEW_REFUSED`; a test proves an `unsupported` preview is never read as zero margin.
- [ ] A ticket hash covers each leg's position intent; flipping open to close breaks verification.
- [ ] An uncovered short leg refuses `NOT_DEFINED_RISK`; a proposer-stated maximum loss that differs refuses `ARITHMETIC_MISMATCH`.
- [ ] The trading-state reader returns ACTIVE with no held trigger, the highest held state otherwise, and HALTED when the read fails; a test proves each; after this step the `desk` and `worker` roles cannot write `trading_trigger`.

**Exit.** validator-paper turns a sealed rules Proposal into a signed 120-second ticket
or a recorded refusal with every failing reason, on the dev stack.

### Step 1e — Executor v0: ticket, sender lease, journal, send, hard caps, exit checks

**Goal.** The Executor is the only sender: it verifies the ticket, holds the lease,
journals before it sends, classifies every send, never retries an UNKNOWN, and checks
every exit itself.

**Depends on.** 1d. **Change class.** Significant. **Open decisions.** OD-06 (UNKNOWN scope; default: whole account while at most 4 structures, REDUCING plus FROZEN, never ages out).

```text
You are implementing Step 1e of the granivan roadmap: Executor v0: ticket, sender lease,
journal, send, hard caps, exit checks.

Read first: CLAUDE.md; services/executor/CLAUDE.md; packages/ledger/CLAUDE.md;
packages/db/CLAUDE.md; docs/roadmap/02-architecture.md
(§3.4 roles, §4.7 ExitIntent, §4.8 journal events, §4.9 VenueQuote, §4.12 Ticket, §5.1
and §5.3 to §5.5 trading state, §6.4.1 to §6.4.5, §11 G5, G6, G7, G8, G11, G16, G25,
G28, G38, G39, G41, G48); docs/roadmap/00-decisions.md (D38, OD-06, OD-08, OD-58);
docs/roadmap/phases/phase-01-walking-skeleton.md ("Placements this phase fixes", "Step 1e"); docs/roadmap/01-facts.md
(AL-16, AL-29, MK-22); port sources: inflect src/app-layer/usecases/external-write-
journal.ts, identity-write-journal.ts, external-write-dispatch.ts, external-prior-state-
read.ts, identity-disable-account.ts, providers/write-refusal.ts, src/app-layer/domain/
task-status.ts, src/app-layer/domain/entity-status-mapping.ts, tests/unit/external-write-*.test.ts
(including external-write-ladder.test.ts and external-write-evidence-count.test.ts);
inflect patterns: src/lib/mcp/authorize.ts and src/lib/agentic/agent-authority.ts (one
ordered send gate), src/lib/agentic/kill-switch.ts and flue/execute.ts (HALT and caps read
before every broker write), src/lib/agentic/flue/refused-capabilities.ts and
runtime-tools.ts (banned capabilities as data plus an import ban),
src/lib/security/egress-allowlist.ts, src/lib/ai/in-deployment-service.ts and
tests/guards/ssrf-egress-coverage.test.ts (the Executor dials only its allowlisted order
service; a guard covers every outbound sink), src/app-layer/usecases/a2a-messages.ts
(single use by a unique insert: the nonce), src/lib/agentic/managed-agents/reconnect.ts,
src/lib/agentic/drivers/checkpoint-store.ts and tests/unit/agentic/managed-agents-
reconnect-plan.test.ts (three outcomes for a call open at a crash), src/app-layer/jobs/
agent-run-reaper.ts and sla-monitor.ts (a watchdog that turns a stuck RESERVED or
SEND_ATTEMPTED row into UNKNOWN and pages, never into a resend); canary (MIT) pkg/ibkr/
send_disposition.go; bitra (MIT) src/trading_research_agents/execution/unknown.py and
trading/dispatch.py (order lifecycle with an UNKNOWN window, idea); nautilus (ideas
only, LGPL); code as built: the ticket and nonce
table of Step 1d, the `trading_trigger` table and its reader of Step 1d, the order
service and its client token of Step 1b2 (ibkr-orders-paper), the IBKR read service of
Step 1b0, the ledger and
its unwritable signal of Step 0d, the executor-paper skeleton of Step 0e, the fake
broker and its Jest helper of Step 1a.

Out of scope: the Reconciler (Step 1e2), the cycle record itself (Step 1f), the
scheduler, the ladder and lifts (Step 1g), exit rules and the exit price ladder (Step
1g2).

Before you change anything, check that the ticket format, the nonce table, the order
service's tools and the ledger's writable signal exist as this prompt assumes. If one
differs, stop and report the difference. Do not build around it.

1. Verify each ticket with the paper public key only. Refuse `TICKET_INVALID`,
   `TICKET_EXPIRED` (database clock) or `NONCE_USED`.
2. Sender lease: a row (venue, binding, holder, epoch) taken by a conditional update on
   the database clock and renewed while running. Every journal reservation checks the
   epoch in the same transaction that consumes the nonce; otherwise `LEASE_NOT_HELD`
   and nothing is reserved or sent.
3. Journal before send (G6): mint the client order id `<binding>-<restore_epoch>-
   <uuidv7>` (§6.4.2), write RESERVED, then commit SEND_ATTEMPTED before the first
   byte leaves. The journal is separate from the ledger. The restore epoch is a stored
   value, 0 at the first start; only the restore procedure raises it, under an owner
   signature (§6.4.2). No code in this phase raises it, and a test proves the Executor
   reads it and never writes it.
4. Classify every send as `definitely_unsent`, `may_have_written` or `unknown`.
   Only an entry with no SEND_ATTEMPTED row is `definitely_unsent`. Anything not
   definitely unsent becomes UNKNOWN until broker evidence says otherwise.
   An UNKNOWN is never retried and never ages out (G7).
5. RECONCILED_PRESENT needs one broker record carrying the client order id.
   RECONCILED_ABSENT only when all hold: two lookups by client order id, the second at
   least 60 s after the attempt and after a fresh connection; positions unchanged
   against the pre-send record; and IBKR's open and completed orders and executions for
   the window, read on the master API client id of Step 1b0, do not contain it.
6. While any order is UNKNOWN, apply the OD-06 default behind a named setting
   (UNKNOWN_SCOPE): the account goes to REDUCING and the structure to FROZEN. Every
   trigger this step sets is a held row in the `trading_trigger` table of Step 1d,
   written in the same transaction as the journal change that caused it.
7. Entry hard caps (§6.4.4) from a v0 hard-caps file signed at the host console, whose
   signature the Executor verifies itself (Step 4c replaces it with the Mandate):
   defined risk; max loss at most the cap; quantity at most the cap; venue, account
   and binding equal its own; underlying in the universe. A disagreement with a signed
   ticket refuses `HARD_CAP_EXCEEDED`, pages and sets REDUCING. Build the host-console
   stub signer as the first command of the `granivan` CLI, at the placement in the
   "Placements this phase fixes" table (default apps/console); it signs the canonical
   JSON of the hard-caps file with its own Ed25519 key, using the Step 0b signature
   suite. The stub signer (later renamed `granivan mandate sign` in Step 4c, retired in
   Step 4h) keeps
   its private key in a file readable only by the operator account, outside every
   container mount, never in an environment variable, a prompt or the repository; only
   its public half is mounted into executor-paper and declared in its registry entry
   (as built, a file the registry does not declare stops the start; `SecretKind` is a
   closed union, so a new kind is a reviewed change). A missing or unverifiable hard-caps
   file refuses every entry (G12); it never blocks an exit.
8. Before an entry, read a fresh VenueQuote and derive the limit inside the ticket's
   net limit and worst price; otherwise send nothing and record `QUOTE_STALE` or
   `LIMIT_OUTSIDE_BAND`. One combination order, limit only, never legs (G5).
9. Data grade: a ticket built from a `plumbing_only` snapshot is refused at binding LIVE
   with `DATA_NOT_DECISION_GRADE`, as in the Validator.
10. ExitIntent checks (§6.4.5 points 1 to 5) with their `EXIT_*` codes; point 1 reads
    `exit_recon_max_age_s` (a required policy key, no code default) and refuses
    `EXIT_RECON_STALE` when the structure was not broker-reconciled within it. An exit needs
    no ticket. A failed check pages and never falls back to the Validator. At most one
    working exit per structure (G38). Exits are never blocked by an entry gate, by
    REDUCING or by a model outage (G11); only HALTED, FROZEN and SEND_BLOCKED stop one.
11. If the journal or the trading-state table cannot be written or read, the Executor
    sets SEND_BLOCKED and sends nothing. If the ledger is unwritable, entries stop
    (REDUCING, G25) but a due exit is still sent and its record is spooled. As built,
    the ledger signal is WRITABLE, UNWRITABLE or UNKNOWN per (chain, process), and every
    consumer treats UNKNOWN as UNWRITABLE (packages/ledger/src/status.ts). When the spool
    also refuses (`LEDGER_SPOOL_UNWRITABLE`: the record is held nowhere), the exit is
    held, not sent: nothing reaches the broker unless its record is sealed in the ledger
    or fsynced in the spool. The account is REDUCING, the condition pages, and the exit
    goes out as soon as either one accepts the record (owner ruling, 2026-12-12, Step 1R).
12. One transition table for journal states. Only broker evidence moves a state (G8).
    A settle that updates zero rows raises and stops; it is never only logged.
13. On restart, any SEND_ATTEMPTED row with no broker evidence becomes UNKNOWN. A
    RESERVED row with no SEND_ATTEMPTED row is definitely_unsent: close it as never
    sent, keep its nonce used, and send nothing from it (section 4.8).
14. The lint rule `local/no-retrying-http` (Step 0a2, G7) already covers
    services/executor, services/validator and packages/core; keep it on. The Executor
    takes no work from a queue (G48); it polls its own tables.

Order-path rules for this step: limit orders only (G5); one sender, the Executor,
holding the lease; seal before send (G6); an UNKNOWN is never retried (G7); exits are
never blocked by an entry gate, REDUCING or a model outage (G11); fail closed for new
risk. The cycle record is sealed before RESERVED. Step 1f builds the cycle record, so
here define one interface the Executor asks before it reserves: "is the cycle record
named by this ticket sealed in the ledger?" Answer it from the ledger with a read this
step adds to packages/ledger (soak-frozen; as built Step 0d exports no lookup of one
record), keyed by what the seal returned (`SealedRecord`: chain id, seq, record hash). In this step's tests, the test seals a stand-in record with the Step 0d sealing
API; no answer, or a failed read, sends nothing. Step 1f makes the worker seal the real
record; this check does not change.

Trading states this step sets: UNKNOWN sets REDUCING and FROZEN; a hard-cap
disagreement sets REDUCING; journal or state failure sets SEND_BLOCKED. Only the owner
sets HALTED.

Tests: real Postgres and the fake broker in both personalities, no journal mocks; a
crash test that kills the process at each journal state; a test per refusal code; a
mutation test per hard cap; two Executors against one database, the second sends
nothing; the zero-row settle raises.

Deliver per the Definition of done. This step is Significant (it is the only sender and
writes the journal). The pull request carries a rollback plan (stop executor-paper,
revert; open orders are left to the broker and reconciled at the next start) and a risk
note.
```

**Hardening.**

- [ ] SEND_ATTEMPTED is committed before the first byte, proven by a crash test that kills between commit and send.
- [ ] A ticket whose cycle record is not sealed, or whose seal cannot be read, reserves and sends nothing.
- [ ] A kill at each journal state ends, after restart, in a recorded state; nothing is ever sent twice.
- [ ] An UNKNOWN is never retried and is still UNKNOWN after a week of simulated time without broker evidence.
- [ ] RECONCILED_ABSENT is never set before 60 s and a fresh connection, nor while positions differ from the pre-send record; RECONCILED_PRESENT needs a broker record carrying the client order id.
- [ ] A RESERVED row with no SEND_ATTEMPTED row is the only `definitely_unsent` case; the restore epoch is read, never raised, by the Executor.
- [ ] An exit for a structure not reconciled within `exit_recon_max_age_s` is refused `EXIT_RECON_STALE`; a missing key stops the start.
- [ ] A second Executor on the same database reserves and sends nothing (`LEASE_NOT_HELD`).
- [ ] A ticket replayed, expired or tampered is refused with its code.
- [ ] Each hard cap has a mutation test; a disagreement pages and sets REDUCING.
- [ ] An exit for an UNKNOWN or FROZEN structure is refused with its `EXIT_*` code; an exit while REDUCING is sent.
- [ ] Journal unwritable sets SEND_BLOCKED; ledger unwritable still lets a due exit go; ledger and spool both refusing holds the exit until either accepts its record.
- [ ] A zero-row settle raises.
- [ ] `local/no-retrying-http` and tests/guards/order-path-takes-no-queue.test.ts are green.
- [ ] A `plumbing_only` ticket is refused at LIVE.
- [ ] The stub signer's private key is in no container mount, no environment variable and no repository file; a guard test scans the compose files and the deploy/config files for it.
- [ ] A missing or tampered hard-caps file refuses entries and still lets a due exit go.
- [ ] Every sent order is one guaranteed limit BAG whose legs, actions and quantity equal the ticket's or the ExitIntent's checked legs; a test compares the order as sent with the ticket field by field.

**Exit.** executor-paper sends a ticketed SPY vertical to the fake broker and to IBKR
paper, journals every state, and survives a kill at any journal state without a
duplicate send.

### Step 1e2 — Reconciler v0

**Goal.** Compare the broker's positions and orders with the journal at contract-net
level, explain every change by broker evidence, and freeze what it cannot explain.

**Depends on.** 1e, 1b2. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 1e2 of the granivan roadmap: Reconciler v0.

Read first: CLAUDE.md; services/executor/CLAUDE.md; docs/roadmap/02-architecture.md
(§4.8 journal events, §5.3 to §5.5 trading state and triggers, §6.4.5 exits, §6.4.6
Reconciler, §11 G7, G8, G10, G11, G38); docs/roadmap/00-decisions.md (D38, OD-06,
OD-12); docs/roadmap/phases/phase-01-walking-skeleton.md ("Placements this phase fixes", "Step 1e2"); docs/roadmap/
01-facts.md (AL-11, AL-12, AL-16, AL-17, AL-30, MK-5); port sources: inflect src/app-layer/usecases/external-
write-reconcile.ts, src/app-layer/usecases/identity-disable-account.ts
(`reconcileStrandedWrite`), tests/unit/external-write-reconcile.test.ts; gatekeeper
(ideas only, no licence: agent/loop.py reconcile, and the fill and position truth rules
of agent/manage.py: close size from broker holdings, filled quantity and average price
recorded beside the requested order, unknown P&L is null, never zero); code as built: the journal,
the transition table and the exit path of Step 1e, the `trading_trigger` table of Step
1d, the typed events and the two fact files (GTC on a BAG, net-limit sign) of Step 1b2,
the IBKR read service of Step 1b0, the reconciled-records table and the skeleton
parameter file of Step 1c.

Out of scope: the ADOPT_POSITION command and every lift (Step 1g and later), the exit
rules and the exit price ladder (Step 1g2).

Before you change anything, check that the journal transition table, the typed broker
events and the Executor's exit path exist as this prompt assumes. If one differs, stop
and report the difference. Do not build around it.

1. The Reconciler runs inside the Executor zone: on every connect, after every restart,
   and on a timer (RECON_INTERVAL_S, a required setting). It writes the reconciled
   account, position and open-order records that the Observer reads (the table Step 1c
   created).
2. First reconcile at contract-net level: the broker's net position per ContractId
   against the sum of journalled fills. Then attribute each contract's position to
   structures. Two structures may share a contract.
3. Leg skew: a combination whose legs filled at different moments is `IN_FLIGHT` for
   `leg_skew_s` (a policy key, starting at 10 s), not a break.
4. Typed broker events (assignment, exercise, expiry activity, auto-liquidation,
   administrative orders) are explained changes, each recorded with its activity id.
   Each one sets REDUCING, freezes the structures it touches, and pages. Activities post
   around 21:00 ET, and on paper only the next day (AL-16). So a position change seen
   before its activity (for example SPY shares after an assignment, MK-5) is a break
   when first seen; when the activity arrives, the Reconciler records the explanation
   against the held break, and the lift stays an owner-signed act. The change is never
   guessed to be an assignment before the activity says so (G8).
5. A position change with no journal fill and no typed event is a break. A break sets
   REDUCING and FROZEN on the structures it touches. If attribution to structures
   fails, every structure at that venue is FROZEN (G10).
6. Journal settlement: RECONCILED_PRESENT (one broker record carrying the client order
   id) and RECONCILED_ABSENT only on broker evidence and the 1e rule; an UNKNOWN is never
   settled by a timer (G7). Record the filled quantity and average price beside the
   requested order; a figure the broker did not give is recorded as missing, never 0.
7. Missing profit-take repair: every open structure has exactly one working exit or a
   recorded reason (G38). If a structure has a fill and no working profit-take, the
   Reconciler emits an ExitIntent with reason RECONCILER_REPAIR through the Executor's
   own exit path and checks. It never sends directly. The profit-take price does not
   exist anywhere yet: write one function in packages/core that builds the profit-take
   ExitIntent from the reconciled entry fill and the skeleton parameter file of Step 1c
   (50% of the credit, rounded down to the 0.01 tick, MK-7; close intent on every leg;
   `time_in_force` GTC; the debit sign from the Step 1b2 fact file). Step 1g2 calls the
   same function and writes no second one. If either Step 1b2 fact file (GTC on a BAG,
   net-limit sign) is missing or says GTC is refused, stop and report.
7a. An order at the broker that no journal row names (the `untracked_orders` read of
   Step 1a, for example one placed by hand in IBKR's app or TWS) is a break: REDUCING, FROZEN
   on every structure whose contracts it names, and a page. The Reconciler never
   cancels or adopts it.
8. The Reconciler never adopts a position. An unexplained position stays FROZEN until
   the owner signs ADOPT_POSITION (a later step builds the command; here it is refused
   with a clear message).
9. Exercise is never automated (OD-12).

Order-path rules for this step: limit orders only (G5); one sender, the Executor,
holding the lease; seal before send (G6); an UNKNOWN is never retried (G7); exits are
never blocked by an entry gate, REDUCING or a model outage (G11); fail closed for new
risk. The Reconciler never sends; a repair goes through the Executor's exit
path.

Trading states this step sets: a break or a typed broker event sets REDUCING and FROZEN
and pages. A journal it cannot read sets SEND_BLOCKED. It never sets HALTED; only the
owner does. Exits of structures that are not FROZEN continue.

Tests: real Postgres and the fake broker; one test per fault from Step 1a (late fill
after cancel, leg skew 8 s, assignment, auto-liquidation, contract-net shared by two
structures, 404 for 20 s); a missing profit-take is placed exactly once; a break that
cannot be attributed freezes every structure at the venue.

Deliver per the Definition of done. This step is Significant (it writes the journal and
trading state in services/executor). The pull request carries a rollback plan (revert;
the Executor still refuses on UNKNOWN without it) and a risk note.
```

**Hardening.**

- [ ] A leg skew under `leg_skew_s` is IN_FLIGHT; above it, a break.
- [ ] Each typed broker event is recorded with its activity id, sets REDUCING and FROZEN, and pages.
- [ ] An unexplained position change sets REDUCING and FROZEN; failed attribution freezes the whole venue.
- [ ] A missing profit-take is repaired through the Executor's exit path, once, even when the Reconciler runs twice.
- [ ] The repair's profit-take is 50% of the credit rounded down to 0.01, GTC, close intent on every leg, with the recorded debit sign; one packages/core function builds it.
- [ ] No code path adopts a position without ADOPT_POSITION.
- [ ] A timer never settles an UNKNOWN.
- [ ] Two structures sharing one contract reconcile without a false break.
- [ ] The Reconciler runs on connect, restart and timer, each proven by a test.
- [ ] An assignment whose OPASN activity arrives the next day (AL-16) is a held break until then, gets its explanation recorded when it arrives, and is never lifted without the owner's signature; a fake-broker test with a delayed activity proves it.
- [ ] An order at the broker that no journal row names (`untracked_orders`) is a break: REDUCING, FROZEN on the structures whose contracts it names, a page; it is never cancelled by code.

**Exit.** After any fault from Step 1a, the Reconciler leaves the journal matching the
broker or the touched structures FROZEN, with a recorded reason.

### Step 1f — Recorder v0

**Goal.** Seal every cycle, traded or not, as a ledger record that a replay command can
re-run and compare.

**Depends on.** 1e. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 1f of the granivan roadmap: Recorder v0.

Read first: CLAUDE.md; packages/ledger/CLAUDE.md; apps/worker/CLAUDE.md;
docs/roadmap/02-architecture.md (§4.3 to §4.8, §4.13 Ledger, §6.5 Recorder, §11 G19, G25, G26, G43, §16);
docs/roadmap/00-decisions.md (D27, D31); docs/roadmap/phases/phase-01-walking-
skeleton.md ("Placements this phase fixes", "Step 1f" and "Licence classes in this phase"); docs/roadmap/01-facts.md
(AL-30); port sources: inflect decision-log and run-ledger shape
(src/app-layer/usecases/ai-decision-log.ts, workflow-run-steps.ts, shapes only), its
step ledger writer and settlement seam (src/lib/agentic/drivers/step-recorder.ts,
run-settlement.ts, run-store.ts, pattern), its event taxonomy over the envelope
(src/lib/audit/event-schema.ts, types.ts, event-builder.ts, pattern: one typed record
per trade-lifecycle event), and its write-once cycle pin
(src/app-layer/usecases/workflow-runs.ts, pattern); whale-options (MIT)
packages/core/test/determinism.test.ts; RL-pricing (MIT) rl/bench/ledger.py (sealed
before the send, idea); nautilus (ideas only, LGPL) event-store halt (stop new risk when
the ledger cannot write); code as built: the ledger, its sealing API,
payload_refs and vendor_blob of Step 0d; the Snapshot, CandidateSet, Proposal, Verdict,
ticket and journal of Steps 1c to 1e; the Executor's seal check and the `granivan` CLI
of Step 1e; the dev stack and its replay clock of Step 1a2.

Out of scope: the tape and anything built for evaluation (Phase 6); the ledger's own
format (Step 0d), which this step only calls.

Before you change anything, check that the ledger envelope, the sealing API and the
vendor_blob interface exist as this prompt assumes. If one differs, stop and report the
difference. Do not build around it.

1. A cycle record for every cycle: trades, refusals and no-trade cycles alike (G26). It
   holds: the snapshot reference, the candidate set, the proposal with its origin, the
   verdict with every reason, the ticket if any, the journal events, and the fills.
2. Sealing is a pipeline step, not a callable tool. The worker seals the cycle record
   before it hands the ticket on, and the ticket names that record. The Executor's
   "is this cycle record sealed?" check of Step 1e reads it; change nothing in that
   check. Fills and outcomes are new records, never edits.
3. Licence: the record refers to `ALPACA_MSA` bytes, and to the `IBKR` venue-quote bytes
   the Validator and the Executor stored (D39), only through payload_refs to the local
   vendor_blob store (G43). Those bytes never enter the ledger. The chain must
   verify with the blobs absent. `OWN` data (fills, positions, orders) may be stored in
   the record.
4. A replay command in the `granivan` CLI of Step 1e (`granivan replay <cycle-id>`,
   and `granivan replay --day <date>` for a whole day) loads the record and its blobs, re-runs
   the deterministic layers (snapshot assembly, candidates, rules twin, Validator
   evaluator) with the recorded inputs and clock, and prints a diff. Model slots replay
   "absent" from the record.
5. A replay with a blob absent reports "blob absent" for that layer and continues with
   the rest; it is never reported as a match.
6. A day report: number of cycles, trades, refusals by reason, no-trade cycles, and the
   replay match rate.

Order-path rules for this step: limit orders only (G5); one sender, the Executor,
holding the lease; seal before send (G6); an UNKNOWN is never retried (G7); exits are
never blocked by an entry gate, REDUCING or a model outage (G11); fail closed for new
risk. The ledger is append-only and hash-chained. If it cannot be written,
entries stop (REDUCING, G25) and due exits still go, with their records spooled and
sealed after recovery. The Recorder never sets HALTED.

Tests: determinism tests (same record, same output, twice, in a fresh process); a
refusal cycle and a no-trade cycle each produce a full record; the chain verifies with
blobs deleted; a tampered record fails verification; replay of a recorded dev-stack day
matches 100%.

Deliver per the Definition of done. This step is Significant (it writes the ledger, a
soak-frozen component). The pull request carries a rollback plan and a risk note.
```

**Hardening.**

- [ ] A trade, a refusal and a no-trade cycle each produce a complete sealed record.
- [ ] The record is sealed before SEND_ATTEMPTED, proven by ledger and journal order.
- [ ] No `ALPACA_MSA` or `IBKR` byte is in the ledger; the chain verifies with every blob deleted.
- [ ] Replay of a recorded day matches 100% on the dev stack.
- [ ] A replay with an absent blob says so and is not counted as a match.
- [ ] Outcomes are new records; a test that edits a sealed record fails verification.

**Exit.** Every cycle on the dev stack is sealed, and `granivan replay` re-runs a whole
recorded day with a 100% match.

### Step 1g0 — Session table

**Goal.** Give every process one versioned, hashed table of trading sessions, so that
no code computes market hours on its own.

**Depends on.** 1f. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 1g0 of the granivan roadmap: Session table.

Read first: CLAUDE.md; packages/core/CLAUDE.md; py/core/CLAUDE.md; apps/worker/CLAUDE.md;
packages/db/CLAUDE.md; docs/roadmap/02-architecture.md (§11 G3, G12, G18, §16 PUBLIC,
§17 Time); docs/roadmap/00-decisions.md (OD-31, which the scheduler reads from this
table; OD-88, the worker's hold grant; OD-101, the quarterly-expiry flag); docs/roadmap/phases/phase-01-walking-skeleton.md
("Placements this phase fixes", "Step 1g0");
docs/roadmap/01-facts.md (MK-1, MK-8, MK-9, MK-13, MK-17, MK-18, MK-19, MK-24,
AL-24); port sources: pandas_market_calendars (MIT), pinned exactly; code as built: py/quant, packages/core
(canonical JSON, Clock), the session-table reader interface and its test fixture of
Step 1c, the `trading_trigger` table and reader of Step 1d, the market-hours read of
Step 1b.

Before you change anything, check that canonical JSON and the Clock exist in both
languages as this prompt assumes. If one differs, stop and report the difference. Do
not build around it.

1. In py/quant, a generator builds a session table from pandas_market_calendars, pinned
   exactly, using the calendar MK-24 names (`CBOE_Index_Options`) and the equity
   calendar for SPY. Rows: date, open, close, early-close flag, and expiry-day facts per
   root (SPY, XSP, SPX), for this year and next. Add the option close per root, because
   the equity calendar's 16:00 is not SPY's option close: SPY options trade to 16:15 ET
   (MK-9, AL-24); non-expiring XSP to 16:15 ET and expiring XSP to 16:00 ET (MK-1). The
   close of an expiring SPY series has no fact yet: write 16:00 ET for it and record
   that it is unverified. Check the generated holidays and early closes against MK-17
   and MK-18; a difference fails the generator. Each row also carries a
   quarterly-expiry flag (OD-101): true on the day the standard monthly series of
   March, June, September and December expire (the third Friday, or the business day
   before it when that Friday is a holiday, MK-19), and a post-quarterly-expiry flag on
   the next trading day. Both are derived by the generator, never by a reader (G3).
1a. Add SPY's ex-dividend dates as a `PUBLIC` table (source: the fund issuer's published
   schedule; each row carries the source and the retrieval date), read through the same
   reader. Step 1c's ex-dividend time exit reads it. A date range the table does not
   cover returns "not covered" for that question, as in item 4. The rows are entered
   by hand from the issuer's page and committed; no code fetches them, and the drift
   check of item 5 covers the generated session table only.
2. Output: canonical JSON with a content hash and a version. Licence class `PUBLIC`:
   §16 allows every use, so the file may be committed, backed up and used anywhere.
   Commit the generated file.
3. packages/core reads only that table, through the reader interface Step 1c defined
   (and its Python twin); change the interface only if a field is missing, and list
   the change in the pull request. No other code derives open, close, early close or
   expiry days (G3). A guard test fails on any other calendar import, and the Step 1c
   test fixture stays test-only.
4. When the table does not cover today, the reader returns a typed "not covered", and
   the caller sets the account to REDUCING with `CALENDAR_NOT_COVERED`. It never
   guesses a normal day.
5. A CI check regenerates the table and fails on drift.
6. Daily check against the broker (02-architecture.md §17 and the §5.5 trigger table):
   once per trading day, before the first entry window, the worker reads today's open
   and close from alpaca-read's market-hours tool (Step 1b; Alpaca stays this phase's
   market-data source, OD-98) and compares them with
   today's row. A disagreement, or a failed read, holds the account REDUCING with
   `CALENDAR_NOT_COVERED` until the owner signs the lift; the worker never adopts the
   broker's hours. In CI the answer comes from the fake broker (G49).
7. Grant `worker` INSERT on the `trading_trigger` table of Step 1d, never UPDATE: the
   worker places the hold of item 6 and cannot clear it (OD-88, §3.4). This is the
   first step in which the worker detects a hold; Step 1g's stale-data hold uses the
   same grant. Change the worker-INSERT case of tests/db/authority-grants.test.ts in the
   same pull request (it expects 42501 today); the guard already allows exactly this
   grant (`AUTHORITY_GRANT_EXCEPTIONS`, tests/guards/lib/authority-grants.ts, OD-88).
8. Rebind the worker's queue to the session table. As built (Step 0f),
   apps/worker/src/queue/period.ts and schedules.ts carry a deferral marker dated
   2027-03-31 ("Step 1g0 rebinds the period seam and the schedule evaluation to the session
   table");
   tests/guards/deferrals.test.ts fails after that date. Do it here and remove the
   markers.

Tests: golden rows for a known early close, a known holiday, a known expiry day and a
known quarterly expiry day with its next trading day;
"not covered" for a date outside the table; the drift check; a broker market-hours
answer that disagrees with today's row, and a failed market-hours read, each hold
REDUCING with `CALENDAR_NOT_COVERED`; the `worker` role inserts a hold and is refused
when it tries to clear one.

Deliver per the Definition of done. This step is Significant (packages/core and py/quant
are soak-frozen components). The pull request carries a rollback plan and a risk note.
```

**Hardening.**

- [ ] The generated table is hashed and versioned; CI fails on drift.
- [ ] Golden tests cover an early close, a holiday and an expiry day.
- [ ] The quarterly-expiry and post-quarterly-expiry flags are set by the generator on the right rows, including a holiday-shifted quarterly expiry (OD-101, MK-19).
- [ ] A date outside the table returns "not covered" and sets REDUCING with `CALENDAR_NOT_COVERED`.
- [ ] A guard test finds no other calendar library or hand-written session time outside py/quant's generator.
- [ ] The calendar library is pinned exactly and its MIT notice is kept.
- [ ] The SPY option close reads 16:15 ET on a full day; the 2026 and 2027 holidays and 13:00 closes equal MK-17 and MK-18.
- [ ] Every ex-dividend row names its source and retrieval date; an uncovered range returns "not covered".
- [ ] The daily comparison with the broker's market hours runs before the first window; a disagreement or a failed read holds REDUCING with `CALENDAR_NOT_COVERED`, and the broker's hours are never adopted.
- [ ] The `worker` role can INSERT a hold into `trading_trigger` and cannot UPDATE (clear) one (OD-88).

**Exit.** Every process reads trading sessions from one committed, hashed table, and a
day the table does not cover sets REDUCING.

### Step 1g — Scheduler, ladders and trading state v0

**Goal.** Run cycles on the session table, store how far each stack may act, and
implement the whole trading-state model so that every failure built so far sets a
defined state.

**Depends on.** 1g0, 1e2. **Change class.** Significant. **Open decisions.** OD-07 (HALT store; default: database row plus narrow-only sentinel), OD-31 (entry windows; default as in the table above), OD-63 (widening hold; not enforced until Step 4h).

The outline for this step names only the DISABLED and DRY_RUN rungs. The phase cannot
end without real paper sends, so this step stores all four rungs and caps PAPER at
AUTOMATIC and LIVE at DISABLED by source constant. APPROVE_EACH has no ApprovalRequest
until Step 4h, so an entry at that rung waits and is never sent. The owner confirmed
this choice on 2026-12-12 (Step 1R): all four rungs, PAPER capped at AUTOMATIC, LIVE at
DISABLED.

```text
You are implementing Step 1g of the granivan roadmap: Scheduler, ladders and trading
state v0.

Read first: CLAUDE.md; services/executor/CLAUDE.md; docs/roadmap/02-architecture.md
(§5.1 execution binding and authority, §5.3 trading state, §5.4 what each state allows,
§5.5 triggers, §9.3 commands, §11 G3, G7, G10, G11, G12, G25, G39, G40, G41);
docs/roadmap/00-decisions.md (D36, D45, OD-07, OD-31, OD-63); docs/roadmap/phases/phase-01-walking-
skeleton.md ("Placements this phase fixes", "Step 1g"); docs/roadmap/01-facts.md (AL-24, MK-1, MK-8, MK-17, MK-18);
port sources: inflect src/lib/integrations/external-write-ladder.ts (adapt),
src/lib/identity/write-ladder.ts and docs/implementation-notes/2026-09-02-remove-propose-
rung.md (read only: why an unknown or retired rung reads as the lowest; one ladder module
only), src/app-layer/usecases/external-write-policy.ts, src/app-layer/usecases/identity-write-
policy.ts, src/app-layer/integrations/identity-writer-factory.ts, src/app-layer/
usecases/identity-leaver-pass.ts and identity-pass-requester.ts (an owner command's
signature is re-checked when it runs, not when it is queued), src/lib/agentic/agent-switches.ts,
agent-switches-policy.ts and managed-agents-switch.ts (switches that only narrow, one
reader), src/lib/agentic/kill-switch.ts and src/app-layer/usecases/agent-kill-switch.ts
(HALT scopes), src/lib/agentic/circuit-breaker.ts and circuit-breaker-store.ts (a latched
trigger stays held until a signed lift), src/lib/agentic/autonomy-ceiling.ts (ladder
arithmetic), src/app-layer/usecases/workflow-runs.ts, src/lib/agentic/run-concurrency.ts,
src/lib/agentic/drivers/static-driver.ts and drivers/types.ts (cycle admission and the
pipeline as a declared static workflow), src/app-layer/usecases/agent-profile-runs.ts
(named trigger, hash recompute at run time), tests/unit/external-write-ladder.test.ts,
tests/guards/external-write-clamp-is-pinned.test.ts; nautilus (ideas only)
ACTIVE/REDUCING/HALTED; clearfills (Apache-2.0) killswitch.py (missing or corrupt reads
as halted, idea);
code as built: the session table of Step 1g0, the `trading_trigger` table and reader of
Step 1d, the Executor and Reconciler of Steps 1e and 1e2, the hard-caps stub signer and
the `granivan` CLI of Step 1e, the job queue of Step 0f, the database roles and the
owner_command table of Step 0c.

Out of scope: the ApprovalRequest and the widening hold (Step 4h); the desk and its
HALT button (Step 1h); exit rules (Step 1g2); the host setup (Step 1i).

Before you change anything, check that the session table reader, the Executor's
SEND_BLOCKED check and the Reconciler's triggers exist as this prompt assumes. If one
differs, stop and report the difference. Do not build around it.

1. Scheduler in apps/worker on the Postgres job queue. Entry windows per OD-31 behind a
   named setting (ENTRY_WINDOWS): open + 45 min and close − 90 min, so 10:15 and 14:30
   ET on a full day, 10:15 and 11:30 ET on a 13:00 close. Skip a window when the session
   is too short. Times come only from the session table (G3).
2. Position checks every 5 minutes from 09:30 ET to the product's own close, read from
   the session table's option close per root (SPY 16:15 ET on a full day, MK-9). Read AL-24: if options extended hours went live, record it as a fact and do not
   widen the window in this step.
3. A risk-event trigger hook that Step 2e fills. Here it holds nothing.
4. Execution ladder: two stored fields per (venue, strategy), binding (PAPER, LIVE) and
   authority (DISABLED, DRY_RUN, APPROVE_EACH, AUTOMATIC). One reader. An unrecognised
   authority reads DISABLED; an unrecognised binding reads PAPER. DRY_RUN runs the cycle
   and constructs no sender. APPROVE_EACH waits for an ApprovalRequest; none can exist
   before Step 4h, so nothing is sent at that rung. A source constant caps each field:
   PAPER may reach AUTOMATIC; LIVE stays DISABLED in this phase (G41). A guard test pins
   both constants. Widening is one rung at a time, after a dwell (policy key, no code
   default), and needs a host-console owner signature verified by the Executor (stub
   until Step 4h). Narrowing is instant. The widening hold (§15, G40, OD-63) lands in
   Step 4h and is not enforced here; write that in the implementation note, as Step 4c
   does. No agent, model slot or job can write a ladder row: the stored widening is the
   signed object itself, and a row without a valid signature reads as the lowest rung
   (G39); a guard test writes the row with the `desk` and `worker` roles and is refused
   (§3.4). Store the ladder in `ladder_state`, an authority table the Step 0c guard
   already covers, and remove its stand-in from tests/fixtures/db/authority-fixtures.sql.
5. Trading state v0, the whole §5 model: ACTIVE, REDUCING, HALTED per account and
   binding, sticky across restarts; FROZEN per structure; SEND_BLOCKED as the Executor's
   precondition. Extend the `trading_trigger` table and reader of Step 1d; do not build
   a second store. Triggers are held as separate rows; the state is the highest held. A
   state that cannot be read reads as HALTED. Wire every trigger that exists so far:
   UNKNOWN, reconciliation break, typed broker event, hard-cap disagreement, ledger
   unwritable, journal or state unreadable, CALENDAR_NOT_COVERED, stale data, and clock
   skew. Clock skew is built here (§5.5, §17): each paper process compares its Clock
   with an NTP reference at start and every 5 minutes, and a skew above 1 s holds a
   REDUCING trigger row of its own. The NTP reference is a required setting; tests
   inject the reference answer, so CI makes no network call (G49). Step 1i only
   configures the host's time sync and drills this check on the Mac.
6. Entering REDUCING or HALTED cancels every working entry order in scope. Resting
   exits stay at the broker.
7. Lifts: lifting REDUCING or HALTED and unfreezing need an owner signature with a
   reason, verified by the Executor (G39, G40); stubbed until Step 4h by a `granivan`
   CLI command that signs with the same stub key as the Step 1e hard-caps signer. The
   ladder widenings of item 4 use the same stub. Only the owner sets HALTED.
8. HALT store per OD-07 behind a named setting (HALT_STORE): a database row plus a
   sentinel file. The database row is an owner_command row (Step 0c) whose `body` names
   HALT; as built the table has no command-type column, and a signature travels in
   `assertion`. As built no role holds SELECT on owner_command: grant executor-paper
   SELECT in this step's migration (packages/db/src/grants.ts says so). Add to
   executor-paper a poll of owner_command: a HALT row sets HALTED; any other row with
   no owner signature the Executor verifies is recorded and ignored (G39), because
   only a narrowing may act without one (G40). The sentinel's presence sets HALTED;
   its absence means nothing. It lives in a host directory mounted read-only into
   executor-paper only. `granivan halt` on the host console writes the sentinel only,
   which alone sets HALTED (owner ruling, 2026-12-12, Step 1R: as built only `desk` may
   insert into owner_command, and no console role gains that grant). The database HALT
   row comes from Step 1h's desk button, which needs nothing new in the Executor.
9. Write §5.4 as one table in code and make the Executor and the exit path read it.

Order-path rules for this step: limit orders only (G5); one sender, the Executor,
holding the lease; seal before send (G6); an UNKNOWN is never retried (G7); exits are
never blocked by an entry gate, REDUCING or a model outage (G11); fail closed for new
risk. Only HALTED, FROZEN and SEND_BLOCKED stop an exit. The
scheduler never sends; it enqueues work for apps/worker, and the Executor still polls
its own tables (G48). Only the owner sets HALTED.

Tests: scheduler golden days (full day, early close, short session); a test per
trigger; state = highest held; unreadable reads HALTED; entering REDUCING cancels a
working entry and leaves the profit-take; a guard test per source constant; an
unrecognised stored value per field; DRY_RUN constructs no sender; the sentinel sets
HALTED and its removal does not lift it; a HALT row in owner_command sets HALTED and an
unsigned non-HALT row is recorded and ignored; an injected clock skew of 2 s holds a
REDUCING trigger and one of 0.5 s does not.

Deliver per the Definition of done. This step is Significant (trading state and the
ladder gate the Executor). The pull request carries a rollback plan (narrow every
authority to DISABLED, then revert) and a risk note.
```

**Hardening.**

- [ ] Entry windows come from the session table and the ENTRY_WINDOWS setting; golden tests cover a full day, a 13:00 close and a short session.
- [ ] An unrecognised authority reads DISABLED and an unrecognised binding reads PAPER.
- [ ] DRY_RUN constructs no sender, proven by a test that counts sender constructions.
- [ ] The source constants cap PAPER at AUTOMATIC and LIVE at DISABLED; a guard test pins them.
- [ ] A widen of two rungs, a widen before the dwell, and an unsigned widen are each refused.
- [ ] A ladder row written with the `desk` or `worker` role is refused, and a stored row without a valid signature reads as DISABLED.
- [ ] The implementation note states that the OD-63 widening hold is not enforced until Step 4h.
- [ ] No automatic trigger sets HALTED; a test raises every wired trigger and finds REDUCING at most.
- [ ] Each wired trigger sets its state from §5.5, held separately; the state is the highest held.
- [ ] Unreadable state reads HALTED.
- [ ] Entering REDUCING or HALTED cancels working entries and leaves resting exits.
- [ ] The sentinel sets HALTED; deleting it lifts nothing; it is mounted read-only into executor-paper only.
- [ ] A REDUCING account still sends a due exit.
- [ ] A HALT row in owner_command sets HALTED; an unsigned row that is not HALT is recorded and ignored.
- [ ] A clock skew above 1 s holds its own REDUCING trigger row; the test injects the NTP answer and opens no socket.

**Exit.** The worker runs entry windows and position checks from the session table, and
every trigger built so far sets its §5.5 state, which the Executor obeys.

### Step 1g2 — Exits v0 through ExitIntent

**Goal.** Close every open structure by rule, through ExitIntents that the Executor
checks itself, with one working exit per structure and a bounded price ladder.

**Depends on.** 1g, and the two Step 1b2 fact files (GTC on a guaranteed BAG, net-limit sign). **Change class.** Significant. **Open decisions.** OD-12, OD-58 (both open; their defaults apply: exercise is never automated, and no combination stop order exists).

```text
You are implementing Step 1g2 of the granivan roadmap: Exits v0 through ExitIntent.

Read first: CLAUDE.md; services/executor/CLAUDE.md; docs/roadmap/02-architecture.md
(§4.7 ExitIntent, §4.9 VenueQuote, §5.4, §6.4.5 exits, §11 G5, G8, G11, G12, G38);
docs/roadmap/00-decisions.md (D38, OD-12, OD-58); docs/roadmap/phases/phase-01-walking-
skeleton.md ("Placements this phase fixes", "Venue", "Step 1g2" and "Step 1c"); docs/roadmap/01-facts.md (IB-9, IB-12, IB-14,
IB-17, IB-18, IB-19, IB-20, MK-7, MK-13, MK-17, MK-18); the Step 1b2 fact files (GTC on a
guaranteed BAG, net-limit sign); code as built: the ExitIntent checks of Step 1e, the Reconciler
and its profit-take ExitIntent function of Step 1e2, the scheduler and trading state of
Step 1g, the skeleton exit parameters of Step 1c, the session table of Step 1g0.

Out of scope: a loss rule (the skeleton has none: Step 1c defines only the profit-take
and the time exits; Phase 3 adds the loss exit), combination stops (OD-58), exercise
(OD-12), the owner-signed close and FLATTEN (later phases).

Before you change anything, check that the ExitIntent schema, the Executor's exit
checks and the §5.4 table in code exist as this prompt assumes. If one differs, stop
and report the difference. Do not build around it.

1. The worker's exit rules emit ExitIntents: structure id, reason (PROFIT_TAKE, LOSS,
   TIME, EXPIRY_RULE), quantity, price policy (EXIT_LADDER), origin `rules`. An
   ExitIntent carries no Validator ticket. The skeleton has no loss rule, so no rule
   here emits LOSS; the value exists in the schema, and tests and the Step 1H-review
   drills emit a LOSS ExitIntent directly to exercise the code-exit path.
2. Profit-take: after the entry fill is reconciled, place a GTC limit to close at 50%
   of the credit (skeleton parameter), rounded down to the 0.01 tick (MK-7), as one
   combination with close intent on every leg (D38; §6.4.5 point 2). Build its
   ExitIntent with the packages/core function of Step 1e2; do not write a second one.
   Its net-limit sign is the debit sign the Step 1b2 probe recorded. GTC rests only because the Step 1b2
   probe showed IBKR paper accepts it on a guaranteed BAG (IB-14 does not say); if that
   fact file is missing or says no, stop and report.
3. Time exits: 15:30 ET on the trading day before expiry, and 15:30 ET on the trading
   day before SPY's ex-dividend date, both from the session table and the skeleton
   parameters. On an early-close day each is 30 minutes before that day's close
   (MK-17, MK-18). The time exit must finish before expiry day: IBKR simulates expiration
   exposure from three days ahead and may liquidate options or the delivered underlying
   itself (IB-19), it may act before an ex-dividend date (IB-20), and SPY delivered by an
   assignment is closing-only (IB-9). A structure still open at the start of its expiry day
   pages every 30 minutes until it is closed or the owner acknowledges (§6.4.5, §18).
4. Position checks every 5 minutes evaluate the rules and emit an ExitIntent when one
   is due.
5. Exit price ladder: start at the combination mid from a fresh VenueQuote; step one
   tick toward the natural every `exit_step_s`; reach the natural within `exit_max_min`.
   Both are policy keys with no code default (G12), checked when executor-paper and the
   worker start: a missing key stops the start and pages, so the gap is found before a
   structure needs an exit, never at the moment one is due. Never pay more than the
   width to close a credit spread, and never accept less than zero to close a debit
   spread (§6.4.5; the skeleton holds only credit spreads, but the ladder is shared). Never a market order (G5). Each reprice is a new
   order or a modification and counts toward IBKR's Order Efficiency Ratio (IB-17: a
   modification counts once, a cancel plus a new order twice); record the count per day.
6. No fresh VenueQuote: send nothing, page `EXIT_NO_VENUE_QUOTE`, and leave the
   profit-take resting.
7. Exit quantity follows the reconciled fill, never the ticket.
8. One working exit per structure (G38). At IBKR a code exit first cancels the resting
   profit-take and waits for the broker's cancel confirmation (G8), because whether a
   guaranteed BAG can be modified in place on paper is unverified (probed in 1H-review;
   a modification would cost the Order Efficiency Ratio less, IB-17). A
   cancel refused because the order filled ends the exit. A partial fill before the
   cancel confirmation reduces the exit quantity to the reconciled open quantity (§6.4.5
   point 3). Never send a second exit while one works (`EXIT_WORKING_EXIT_EXISTS`).
9. Exits are never blocked by an entry gate, by REDUCING or by a model outage (G11).
   Only HALTED, FROZEN and SEND_BLOCKED stop one, per the §5.4 table.
10. Exercise is never automated (OD-12). No combination stop orders (OD-58).

Order-path rules for this step: limit orders only (G5); one sender, the Executor,
holding the lease; seal before send (G6); an UNKNOWN is never retried (G7); exits are
never blocked by an entry gate, REDUCING or a model outage (G11); fail closed for new
risk. A structure whose entry is UNKNOWN gets no exit
(`EXIT_STRUCTURE_UNKNOWN`). A failed exit check pages; a missing exit policy key is
caught at start (item 5), pages and sets REDUCING; it is an incident, never a guessed
price (G11). Only the owner sets HALTED.

Tests: the profit-take is placed once after a fill and again by the Reconciler after a
kill; a time exit on the day before expiry and before an ex-dividend date; the ladder
reaches the natural and never exceeds the width; no VenueQuote pages and sends nothing;
a profit-take that fills during the cancel ends the exit with the position flat; an
exit while REDUCING is sent; an exit while HALTED or FROZEN is refused.

Deliver per the Definition of done. This step is Significant (it changes the
Executor's exit path). The pull request carries a rollback plan (narrow authority to
DISABLED; resting profit-takes stay at the broker; revert) and a risk note.
```

**Hardening.**

- [ ] Every open structure has exactly one working exit or a recorded reason, checked after every test.
- [ ] A code exit at IBKR sends only after the cancel confirmation of the profit-take.
- [ ] A profit-take filled during the cancel ends the exit; the final position is flat, never reversed.
- [ ] The ladder never pays more than the width and never sends a market order.
- [ ] `exit_step_s` or `exit_max_min` missing stops executor-paper and the worker at start with a page; no default is used.
- [ ] The profit-take limit is 50% of the credit rounded down to 0.01, with close intent on every leg and the recorded debit sign.
- [ ] On a 13:00 close the time exit fires at 12:30 ET; a golden test on the replay clock proves it.
- [ ] A structure still open at the start of its expiry day pages every 30 minutes.
- [ ] A partial fill of the profit-take before its cancel is confirmed gives an exit of exactly the remaining open quantity; the final position is flat, never reversed.
- [ ] No fresh VenueQuote: nothing is sent, `EXIT_NO_VENUE_QUOTE` pages, the profit-take stays.
- [ ] Exit quantity equals the reconciled open quantity after a partial fill.
- [ ] An exit is sent while REDUCING, and refused while HALTED, FROZEN or SEND_BLOCKED.

**Exit.** On the dev stack every SPY vertical is closed by its profit-take or its time
exit, with one working exit at a time and no over-close.

### Step 1h — View API v0 and desk v0

**Goal.** Show cycles, positions, orders, the journal and the trading state through one
versioned API, and put a one-tap HALT on every page.

**Depends on.** 1g2. **Change class.** Significant. **Open decisions.** OD-36 (OpenAPI 3.1 from Zod; default may ship).

```text
You are implementing Step 1h of the granivan roadmap: View API v0 and desk v0.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.4 roles, §9.2 streaming
rules, §9.3 commands, §11 G30, G40, G44); docs/roadmap/00-decisions.md (OD-07, OD-36);
docs/roadmap/phases/phase-01-walking-skeleton.md ("Placements this phase fixes", "Step 1h"); docs/roadmap/01-facts.md
(UI-2, UI-3, UI-9, UI-11, UI-12, MH-21); port sources: inflect @asteasolutions/zod-to-
openapi 9.1.0, src/lib/openapi/registry.ts, scripts/generate-openapi.ts, src/lib/agentic/
open-run-streams.ts, the minimal shell and DataTable (src/components/layout/AppShellFrame.tsx,
TopChrome.tsx, src/components/ui/table/data-table.tsx, table.tsx, sort-rows.ts,
types.ts); and, taking only what this step's scope needs (the rest lands in Phase 8):
src/lib/security/csp.ts, headers.ts, safe-url.ts and src/middleware.ts (CSP with a nonce
and security headers), src/lib/pagination.ts (cursor pagination),
packages/ui/src/lib/number-format.ts, format-date.ts and tests/unit/lib/number-format.test.ts
(formatters and their golden vectors, beside the Step 0b2 display vectors),
src/styles/tokens.css, packages/ui/src/components/ui/button-variants.ts,
src/lib/design/status-tone.ts and src/app/globals.css (tokens, core primitives, status
tone, a self-hosted font: no request to a font CDN), src/lib/api-client.ts,
src/lib/swr-keys.ts and src/lib/auth/session-expiry.ts (fetch client and session expiry),
src/app/api/t/[tenantSlug]/agent-runs/[id]/stream/route.ts and
src/lib/notifications/notification-sse.ts (ledger-cursor SSE tail),
tests/helpers/client-import-graph.ts (client import-graph guard, beside the G44 lint
rule), playwright.config.ts and tests/e2e/fixtures.ts (Playwright on the dev stack of
Step 1a2), src/lib/agentic/run-step-projection.ts (cycle timeline),
src/app/t/[tenantSlug]/(app)/admin/identity-write-journal/JournalClient.tsx (journal
with the UNKNOWN queue), src/app/t/[tenantSlug]/(app)/agents/[agentId]/AgentKillSwitchAction.tsx
(HALT control, pattern), src/components/ui/charts/chart-frame.tsx (risk figures shown
are the Validator's, never recomputed in the desk); code as built: apps/desk, the
owner_command table and the desk database role of Step 0c, the ledger of Step 0d, the
display vectors of Step 0b2, the trading state and the Executor's owner_command poll of
Step 1g.

Out of scope: lifts, ladder moves and any signed command on the desk (Step 4h, Phase
8); the iOS client (Phase 9); the full design system (Phase 8).

Before you change anything, check that the owner_command table, the desk role's grants
and the display vectors exist as this prompt assumes. If one differs, stop and report
the difference. Do not build around it.

1. A `/api/v1` namespace in apps/desk. OpenAPI 3.1 generated from the Zod schemas from
   the first endpoint (OD-36 default, behind the generator script). Commit the
   generated file; CI fails on drift.
2. One error envelope for every endpoint. Money and prices are decimal strings. Every
   displayed figure goes through the display vectors (missing renders "—" with a
   reason, never 0; stale shows its age).
3. Read endpoints: cycles (with refusal reasons), positions, orders, journal, trading
   state and held triggers.
4. SSE ledger tail: the event id is the record's (chain_id, seq), since a ledger
   sequence counts within one chain; a client resumes with Last-Event-ID. As built the
   `desk` role holds no grant on ledger_record or ledger_status (§3.4 gives it read
   projections only): serve the tail from a projection the desk may read, built in this
   step with its GRANTS entry and §3.4 row, or stop and ask the owner. Follow §9.2: a 2 KB preamble, `Cache-Control: no-transform`, a 15 s
   heartbeat.
5. Every desk page fetches `/api/v1` only. No page, server component or layout imports
   the database client or a repository (G44); add a lint rule.
6. HALT in every page header: one tap, no reason, no confirmation, no signature. The
   desk appends a HALT row to owner_command and nothing else; the Executor's
   owner_command poll of Step 1g reads it and sets HALTED. Do not change that poll in
   this step. The desk role has no write on trading_state or trading_trigger (§3.4).
   HALT only narrows, so it needs a session only (G40). There is no lift on the desk in
   this phase. The Executor acts on an unsigned owner_command row only if it is a
   narrowing command (HALT here); any other row is recorded and ignored, because a
   widening needs a signature the Executor verifies (G39), never one the desk vouches
   for. The desk session itself: Phase 0 builds no login and passkeys arrive in Step
   4h. The owner's answer (2026-12-12, OD-99, which replaces the Step 1R wording): the
   desk rests on the VPN alone. It trusts only the tailnet: tailnet membership plus one
   allowed Tailscale login. It makes no sign-in call of its own and names no identity
   provider (which account the owner uses to join the tailnet is a Tailscale setting,
   not granivan's), so DESK still reaches nothing beyond its database (§3.2). The desk reads the
   identity from Tailscale Serve's identity headers (`Tailscale-User-Login`), listens
   only where Tailscale Serve alone can reach it, so that no other caller can set that
   header, and admits exactly one login, held in its configuration and never in the
   repository (a missing key refuses every request, G12). A request without the header,
   or with another login, gets no session. Passkeys still arrive in Step 4h, for signing
   widening commands (D48). The cookie is HttpOnly, Secure and SameSite=Strict, and
   nothing is reachable outside the VPN.
7. The TLS terminator is Tailscale Serve, because the desk session reads its identity
   headers (item 6; the owner's answers of Step 1R and OD-99 settle the choice this item used to
   leave open between Serve and a Caddy container with a tailnet certificate). If Serve
   cannot do what this step needs, stop and ask the owner. Note MH-21: a public HTTPS
   certificate publishes the host name in the certificate-transparency log. Nothing is
   reachable from outside the VPN (G30).
8. Probe, run by hand and recorded as a fact: SSE from the Mac to Safari on macOS and on
   iOS through that terminator; time to first event and behaviour after a gap (UI-12).

Tests: contract snapshots of every `/api/v1` response; the G44 lint rule fails on a
planted import; SSE resume from a given (chain_id, seq); the HALT button writes one
owner_command row and the Executor sets HALTED; the desk role cannot write
trading_trigger, the store of trading state (Step 1g; as built `trading_state` is only a
test stand-in); a request without the allowed tailnet login gets no session; display vectors render a missing value as "—".

Deliver per the Definition of done. This step is Significant (a new network-facing
surface and a security boundary). The pull request carries a rollback plan (stop the
desk; HALT remains on the host console) and a risk note.
```

**Hardening.**

- [ ] The OpenAPI file is generated and CI fails on drift.
- [ ] The G44 lint rule fails on a planted database import in a page.
- [ ] HALT is one tap from every page and writes only an owner_command row.
- [ ] An unsigned owner_command row that is not HALT (for example a lift or a ladder move) is recorded and ignored by the Executor; a test plants one.
- [ ] Every money figure the API returns is a decimal string with its currency; a contract test fails on a JSON number.
- [ ] The desk role's write on trading_trigger (the store of trading state) is refused by the database, proven by a test.
- [ ] SSE resumes from Last-Event-ID without a gap or a duplicate.
- [ ] Every figure renders through the display vectors; a missing value is "—" with a reason.
- [ ] The desk is unreachable from outside the VPN.
- [ ] The Safari SSE probe is recorded as a fact file.

**Exit.** The owner can see every cycle, position, order and state of the paper stack
from the desk over the VPN and press HALT from any page.

### Step 1i — Minimal host

**Goal.** Make the owner's Mac run the paper stack unattended for 5 trading days: the
runtime starts at login, the Mac does not sleep, and clock skew sets REDUCING.

**Depends on.** 1h. **Change class.** Standard by content; the change-class path rule raises it to Significant (it writes under deploy/ and tests/guards/), so the pull request carries a rollback plan and a risk assessment. **Open decisions.** none (OD-100 settled the heartbeat service). Needs OA-10 (hardware and a free Healthchecks.io account with a push app; not done on 2026-12-12).

```text
You are implementing Step 1i of the granivan roadmap: Minimal host.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.5 clock-skew trigger, §5.6
no failover, §14 what one host cannot isolate, §17 Time, §11 G3, G28, G30);
docs/roadmap/00-decisions.md (D38, D46, OD-32, OD-100, OA-10); docs/roadmap/phases/phase-01-walking-
skeleton.md ("Placements this phase fixes", "Step 1i"); docs/roadmap/01-facts.md (MH-3, MH-7, MH-14, MH-15, MH-18,
MH-28); code as built: deploy/, the zone services and their health endpoints, the
trading-state triggers of Step 1g.

Before you change anything, check that OA-10 is done (the Mac exists, and a free
Healthchecks.io account exists whose check reaches the owner's phone through a push app,
OD-100) and that the zone services and
the clock-skew trigger exist as this prompt assumes. If one differs, stop and report
the difference. Do not build around it.

1. Create the Mac's operator account. It is bare: no email, browser or development
   tooling. Development happens on another machine (§14).
2. The container runtime chosen in OD-32 starts at login of the operator account. No
   runtime starts without a logged-in user (MH-7), and FileVault prevents auto-login
   (MH-15, D46): after a power cut nothing runs until the owner unlocks the Mac. Write
   that in the runbook.
3. Prevent sleep while on power. Record the setting in deploy/.
4. Time sync: chrony or the system service (MH-18). The in-process skew check (start
   and every 5 minutes, above 1 s holds REDUCING with its own trigger row) was built in
   Step 1g; here set its NTP reference setting for the Mac and drill it. Write no new
   trigger code in this step: it is Standard.
5. Complete deploy/compose.paper.yml (Step 1b0 created it with ibgw-paper and the IBKR
   services; OD-97) into the paper stack on the Mac (the services of this
   phase, images built on the Mac from the repository's Dockerfiles; add a command that
   prints the digest of every running paper image, which Step 1H-evidence records).
   There is no image registry or updater yet (Step 7d). Every paper service has `restart: unless-stopped`
   and a health check (the Step 0e /readyz for the TypeScript processes; as built the
   Python services have no start sequence or probe server, so the step that builds each
   one adds its health check). Zone networks and the egress proxy are
   later work; do not build them here.
6. The heartbeat: a process on the Mac pings the external service every minute, with
   the two checks of §18.1 (host alive; trading ready: journal writable, ledger
   appending, clock in bounds). The service is Healthchecks.io on its free plan, hosted
   off the Mac (OD-100; MH-28), and it alerts the owner's phone through the push app the
   owner chose (Pushover, ntfy or Telegram) when pings stop for 5 minutes; no SMS and no
   call. Record which push app the owner chose. Its check URLs are a
   secret file declared for the `heartbeat` process only (as built `heartbeat` is a
   database role but has no registry entry, so this step adds one); never commit them.
7. Mount secrets per zone at 0400. No container mounts the Docker socket (§14).
8. Write a short runbook: how to start, stop, HALT from the console, and what to do
   after a power cut. Steps 7a1 and 7a2 harden all of this later.

Tests: a skew of 2 s injected into one container sets REDUCING; a stopped service
restarts; a guard test that no compose service mounts the Docker socket; the heartbeat
alert fires within 5 minutes of a stopped ping in a manual drill, recorded.

Deliver per the Definition of done. This step is Standard by content (host setup; no
order-path code changes) and Significant by path (deploy/ and tests/guards/), so the pull
request carries a rollback plan and a risk assessment.
```

**Hardening.**

- [ ] The runtime starts at login of the operator account; a reboot plus unlock brings the stack up with no other action.
- [ ] The Mac does not sleep on power; the setting is in deploy/.
- [ ] A skew above 1 s in any container sets REDUCING.
- [ ] Every paper service restarts after a kill.
- [ ] No container mounts the Docker socket, proven by a guard test.
- [ ] A stopped heartbeat reaches the owner's phone through the chosen push app within 5 minutes, drilled once and recorded.
- [ ] The runbook covers start, stop, console HALT and power-cut recovery.

**Exit.** The paper stack runs on the Mac without the owner, pages through the
heartbeat when it stops, and sets REDUCING on clock skew.

### Step 1H-review — Hardening review of Phase 1

**Goal.** A fresh session tries to break the order path built in this phase, turns
every finding into a failing test and a fix, and runs the failure drills with stated
outcomes.

**Depends on.** 1i. **Change class.** Significant. **Blocks.** Phase 2 (2R).

```text
You are implementing Step 1H-review of the granivan roadmap: Hardening review of
Phase 1.

Read first: CLAUDE.md; services/executor/CLAUDE.md; services/validator/CLAUDE.md;
docs/roadmap/02-architecture.md (§4.7, §4.8, §4.12, §5, §6.3, §6.4, §11 all G-rules,
§13.1, §14); docs/roadmap/00-decisions.md (OD-06, OD-07, OD-08, OD-12, OD-58);
docs/roadmap/phases/phase-01-walking-skeleton.md (all steps, and "Placements this phase fixes"); docs/roadmap/01-facts.md
(IB-12, IB-14, IB-17, IB-18, IB-19, IB-32, MH-10 to MH-12, AL-21, MK-26); port sources: inflect
tests/stress/integration-dispatch-fanout.stress.test.ts, integration-sync-lock-contention.
stress.test.ts and identity-sync-resume-reconcile.stress.test.ts (stress on dispatch,
locks and resume-reconcile), tests/helpers/driver-conformance.ts (crash scenario tables:
write drill a as a table of kill points, each with its expected journal state),
tests/integration/run-lease-one-executor.test.ts and retried-segment-pauses.test.ts
(crash and duplicate-delivery tests), src/lib/agentic/openshell/kill-drill.ts (a kill
drill that proves absence: after the kill, read the broker and the journal and show the
order is not there twice); jevbot docs/design/DESIGN.md section 11.11 (probe list, ideas
only); code as built: services/validator, services/executor,
py/broker_ibkr, py/broker_alpaca, apps/worker, packages/core, packages/ledger, apps/desk,
deploy/.

Before you change anything, check that every step of this phase is merged and that the
code matches this file. If one differs, stop and report the difference. Do not build
around it.

You did not build this code. Your job is to break it.

Part 1. Adversarial review. Read the order path from Proposal to fill and from
ExitIntent to close. Look for: a path that sends without a journal row; a retry of an
UNKNOWN; a second sender; an exit blocked by an entry gate or by REDUCING; an entry
allowed while REDUCING; a missing reason code; a ticket field not in the hash; a wall-
clock read; a default where a key is missing; a licence class that leaks `ALPACA_MSA`
data into a place §16 forbids. For every finding: first write a test that fails, then
the fix, then show the test passing. List every finding in the report, including the
ones you judged not to be defects and why.

Part 2. Failure-injection drills. Run each on the dev stack with the fake broker, and
the last group on IBKR paper. For each drill record how you caused the failure, what
must happen, and what happened:
 a. kill -9 the Executor between broker accept and journal update, once per fault of
    Step 1a: the order is UNKNOWN after restart and is never sent again;
 b. send the same ticket twice: the second is refused `NONCE_USED`;
 c. a replayed, an expired and a tampered ticket: `NONCE_USED`, `TICKET_EXPIRED`,
    `TICKET_INVALID`;
 d. make the ledger unwritable: no entry is sent; a due exit is sent; its record is
    spooled and sealed after recovery;
 e. kill between the entry fill and the profit-take: the Reconciler places the
    profit-take once;
 f. a loss exit while the profit-take rests: no over-close (the skeleton has no loss
    rule, so the drill emits a LOSS ExitIntent directly, as Step 1g2's tests do);
 g. the profit-take fills during the loss exit's cancel: the final position is flat,
    never reversed;
 h. an ExitIntent for an UNKNOWN structure: refused `EXIT_STRUCTURE_UNKNOWN`;
 i. a second Executor against the same database: it reserves and sends nothing;
 j. the broker goes down mid-cycle: the Validator refuses `BROKER_READ_FAILED`; the
    worker's stale-data trigger sets REDUCING (§5.5); a due exit with no fresh
    VenueQuote sends nothing, pages `EXIT_NO_VENUE_QUOTE` and the profit-take stays; an
    order in flight is UNKNOWN; nothing is guessed;
 k. stress tests ported from inflect's tests/stress pattern on the journal and the
    lease;
 l. paper and live mixed: start ibkr-read-paper and ibkr-orders-paper against a gateway
    that opens a different account, and alpaca-read-paper with keys that open a live
    account: each refuses to start;
 m. an assignment on the fake broker that arrives as a position change before any
    execution report explains it: a held break, then the explanation recorded, never
    lifted without the owner;
 n. a time exit on a 13:00 close on the replay clock: it fires at 12:30 ET;
 o. a wrong net-limit sign planted in the builder: a test fails before any send.
 Paper probes on IBKR paper, each one lot, committed as scripts under
 py/broker_ibkr/probes/, run by hand the way Step 1b0's probes are run (never a password
 in a prompt), and recorded as a fact file:
 a reused order reference (no fact yet); GTC on a guaranteed BAG (re-check of the Step
 1b2 probe; IB-14); modification of a BAG in place against a cancel and a new order
 (IB-17); the per-leg execution reports of a filled BAG (IB-12); the gateway's daily
 restart as the services see it (MH-10 to MH-12); IBKR paper's combo fills (IB-32). Each
 probe order is priced so it cannot fill unless the probe needs a fill, and every probe
 order is confirmed cancelled or closed by a read. A probe never runs in CI (G49).

Part 3. Write docs/hardening/phase-1.md: the findings with their tests and fixes, each
drill with cause, expected outcome, observed outcome and pass or fail, the probes with
links to their fact files, and the open items.

Rules to hold during the review: limit orders only; one sender; seal before send;
UNKNOWN is never retried; exits are never blocked by entry gates; fail closed for new
risk; UNKNOWN and breaks set REDUCING and FROZEN, journal failure sets SEND_BLOCKED;
only the owner sets HALTED.

Deliver per the Definition of done. This step is Significant (fixes land in the
Validator, the Executor and soak-frozen components). The pull request carries a
rollback plan per fix and a risk note.
```

**Drills.**

- [ ] Kill between accept and journal update, per fault: UNKNOWN, never resent.
- [ ] Duplicate send refused.
- [ ] Ticket replay, expiry and tamper refused with `NONCE_USED`, `TICKET_EXPIRED`, `TICKET_INVALID`.
- [ ] Ledger unwritable: no entry; the due exit is sent; its record is spooled and sealed after recovery.
- [ ] Kill between entry fill and profit-take: the Reconciler places it once.
- [ ] Stop exit while the profit-take rests: no over-close.
- [ ] Profit-take fills during the loss exit's cancel: flat, never reversed.
- [ ] Exit for an UNKNOWN structure refused.
- [ ] A second Executor on the same database reserves and sends nothing.
- [ ] Broker down mid-cycle: the §5.5 state is set and nothing is guessed.
- [ ] Stress tests on the journal and the lease pass.
- [ ] Paper and live mixed: a live host or another account's keys stop each paper broker service at start.
- [ ] Assignment seen as a position change before its explanation: held break, explanation recorded, no automatic lift.
- [ ] Time exit at 12:30 ET on a 13:00 close.
- [ ] A planted wrong net-limit sign fails a test before any send.
- [ ] Paper probes recorded as facts: reused order reference, GTC on a BAG, BAG modification in place, per-leg execution reports, the daily restart seen from the services, paper combo fills; every probe order confirmed cancelled or closed.

**Exit.** Every finding has a failing test and a fix merged, every drill passed, and
`docs/hardening/phase-1.md` records them.

### Step 1H-evidence — Operational evidence of Phase 1

**Goal.** Show, on deployed digests and in real time, that the skeleton trades, exits,
reconciles and replays on IBKR paper for 5 trading days without the owner.

**Depends on.** 1H-review. **Change class.** Standard. **Must close before.** the paper soak starts (Phase 7). It does not block Phase 2 steps.

```text
You are implementing Step 1H-evidence of the granivan roadmap: Operational evidence of
Phase 1.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5, §6.4, §6.5, §13.1
operational evidence, §11 G26, G42); docs/roadmap/00-decisions.md (D27, D31, OD-12);
docs/roadmap/phases/phase-01-walking-skeleton.md ("Step 1H-evidence");
docs/roadmap/01-facts.md (IB-9, IB-18, IB-19, IB-32, MH-10 to MH-12, MK-5); docs/hardening/phase-1.md; code as built:
the deployed paper stack on the Mac, the replay CLI and day report of Step 1f.

Before you change anything, check that 1H-review is closed, that the paper stack runs
on the Mac from known image digests, and that the authority of SPY on IBKR PAPER has
reached AUTOMATIC through the ladder with its dwells. If one differs, stop and report
the difference. Do not build around it.

Operational evidence is never ticked from a test.

Part 1. Observe in real time. Record the image digest of every paper process at the
start. Run 5 consecutive trading days with no owner action on the stack (a HALT or a
signed lift counts as an action and restarts the window). Pass criteria, all required:
 - at least 5 entries sent;
 - at least 3 round trips completed (entry, exit, both reconciled);
 - zero reconciliation breaks;
 - `granivan replay` matches 100% for every cycle of the window, trades, refusals and
   no-trade cycles alike;
 - zero UNKNOWN orders left unreconciled at the end of the window;
 - every open structure had exactly one working exit or a recorded reason at every
   position check;
 - every order in IBKR's open and completed orders for the window, read on the master
   API client id, carries a granivan client order id as its order reference with a
   journal row, is a guaranteed limit BAG, and has the quantity of its ticket or
   ExitIntent; zero untracked orders;
 - the gateway's daily restart and any weekly login fell outside every entry and exit
   window, and nothing was sent inside a restart window;
 - no structure was open at the start of its expiry day.
 A typed broker event in the window (for example an early assignment, which IBKR paper
 may or may not simulate) needs a signed lift, which is an owner action: record it
 and restart the window. It is not counted as a code failure unless the Reconciler
 handled it wrongly.

Part 2. Collect and record. Each evening, run the day report and the replay over the
day, and append to docs/hardening/phase-1.md: date, digests, cycles, entries, round
trips, refusals by reason, breaks, replay match rate, pages. At the end write the
window's result with pass or fail per criterion.

Separately and outside the window: an owner-signed deliberate test holds one SPY spread
through an in-the-money expiry to exercise assignment. Exercise is not automated
(OD-12). Record what IBKR paper did (IB-18, IB-19: its expiration simulation and any
liquidation), the typed broker events seen, when each appeared, and the state the
Reconciler set, as a fact file. Expected: REDUCING, FROZEN on the structure, a page, a
held break until the broker's explanation arrives, and no automatic lift. SPY options deliver 100
shares per contract (MK-5), and delivered SPY is closing-only at IBKR (IB-9); the owner
closes any resulting share position by hand in IBKR's paper account and records it; code never trades shares. The test spread is one
lot, chosen by the owner, and runs wholly outside the window: settled and lifted
before the window starts, or started after it ends.

Also record, as a fact file, how IBKR paper filled the window's orders (IB-32 says paper
fills at the top of book with limited combo trading; 02-architecture.md §12 says paper
fill behaviour is unverified and is probed here): for
each fill, the net limit sent, the combination mid and natural from the VenueQuote at
send, the fill price, and the time from send to fill. This is a plumbing observation
only: it is never used as fill calibration for the backtest or the simulator.

Part 3. On a fail. Write a failing test that reproduces the failure, fix it in its own
pull request, and restart the window from day 1. A merge to any component the window
observes (services/validator, services/executor, packages/core, packages/ledger,
py/core, py/broker_ibkr, py/broker_alpaca, py/quant, apps/worker; py/core was added by Step 1R because
the change-class path rule treats it as soak-frozen) also restarts it. Whether packages/db and
packages/runtime join that list is an open owner question (issue #27); if it settles
yes, they restart the window too.

Rules for the window: limit orders only; one sender; seal before send; UNKNOWN is never
retried; exits are never blocked by entry gates; fail closed for new risk. Data is
`ALPACA_MSA` and plumbing only for the snapshot, and `IBKR` for the venue quote only
(D39): the window is evidence about the plumbing, never about edge.

Deliver per the Definition of done. This step is Standard (it records evidence; any
fix is its own pull request with its own class).
```

**Operational evidence.**

- [ ] 5 consecutive trading days with no owner action, on recorded digests.
- [ ] At least 5 entries sent.
- [ ] At least 3 round trips completed and reconciled.
- [ ] Zero reconciliation breaks.
- [ ] Replay matches 100% for every cycle of the window.
- [ ] No UNKNOWN left unreconciled at the window's end.
- [ ] One working exit or a recorded reason per open structure at every position check.
- [ ] Every order in IBKR's open and completed orders for the window has a journal row, is a guaranteed limit BAG with its ticket's quantity; zero untracked orders.
- [ ] The gateway's daily restart and any weekly login fell outside every entry and exit window, and nothing was sent inside a restart window.
- [ ] No structure open at the start of its expiry day.
- [ ] The assignment test (owner-signed, outside the window) is recorded as a fact.
- [ ] IBKR paper fill behaviour over the window (limit, mid and natural at send, fill price, time to fill) is recorded as a fact file and marked plumbing only.

**Exit.** `docs/hardening/phase-1.md` records a passing 5-day window on stated digests
and the assignment fact.
