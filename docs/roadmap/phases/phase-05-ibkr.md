# Phase 5 — Interactive Brokers

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 5 makes IBKR paper the venue of the paper soak. It runs IB Gateway
on the Mac in separate paper and live containers, builds the IBKR read service and the
IBKR order service on `ib_async`, and adds the WhatIf gate, the IBKR reconciler, entry
and exit supervision, and the live and paper binding. The order path keeps every rule of
Phases 1 and 4: limit orders only, one sender, seal before send, UNKNOWN never retried,
exits never blocked by entry gates. IBKR-delivered data is used only to price and place
orders at IBKR (D39). The phase proves that the IBKR plumbing is safe on paper. It does
not prove that any strategy has an edge.

**Ends when.** 10 IBKR paper trading days with XSP put verticals (or SPX at its complex
ticks, if OD-60 is answered that way) show zero reconciliation breaks, and the order
meter, the Order Efficiency Ratio and the pacing gate stay inside budget (5H-evidence).

**Depends on.**

- 4H-review (Phase 4 closed): the Mandate hard caps (4c), the preview gate interface
  (4d), the meters and the reprice budget (4b2), the triggers (4e), the expiry calendar
  (4f) and the ticket hardening (4g).
- Step 5a0's recorded facts. 5a0 itself runs during Phase 2, once OA-1 and OA-2 are done.
- OA-1 and OA-2 for 5a0; OD-10 and OA-2 for 5a; OA-3 (or a signed reading) for 5b;
  OD-89 for 5f.

**On the critical path?** Yes, pre-soak. The paper soak (Phase 7) runs on IBKR paper, so
5H-evidence must close before 7H-evidence can start. Every step touches `py/broker_ibkr`
or `services/executor`, which are soak-frozen (G42), so no Phase 5 step may merge inside
the soak.

**Re-baseline note (OD-97, 2026-12-12).** Phase 1 now trades on IBKR paper, so the paper
parts of this phase are built there: Step 1b0 builds ibgw-paper (the paper parts of Steps
5a and 5a2: the pinned gateway, its health check, its clientIds, the daily restart window
and, if the paper username asks, the weekly login) and ibkr-read-paper (the account,
position, order, execution and venue-quote reads of Step 5b, for SPY); Step 1b2 builds
ibkr-orders-paper (the guaranteed limit BAG of Step 5c, for SPY). What stays here: the
live gateway and the read-only username (OD-10), XSP and SPX, the restart and login
triggers on the live username, the WhatIf gate (5c2), the IBKR reconciler (5d), entry and
exit supervision (5e, 5e2) and the live and paper binding (5f). Step 5R reads what Phase 1
built, cuts each step below to what is left, and records the cut in this file before any
Phase 5 step starts.

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-06 | What does an UNKNOWN order outcome block? | (a) the whole account while at most 4 structures are open: REDUCING, and the structure FROZEN. An UNKNOWN never ages out; one older than one Gateway restart is resolved from Flex or by the owner. May ship. | 5d (applies the rule at IBKR) |
| OD-09 | Which IB Gateway channel under ib_async 3.x? | (a) latest, pinned by digest; stable is below 10.51 (IB-29, MH-8). May ship. | 5a |
| OD-10 | A second IBKR username for the read-only session? | Yes, with the fee and waiver confirmed (OA-2). **May ship: no.** | 5a |
| OD-11 | Who answers the weekly IBKR two-factor prompt? | (a) the owner taps. One weekend slot, Sunday 18:00 owner-local; one alert per username; not answered by 19:45 ET Sunday sets REDUCING at that venue and pages again; the desk shows "IBKR login n of m done". May ship. | 5a2 |
| OD-12 | Automate option exercise? | Never. May ship. | 5d |
| OD-58 | Broker-side combination stops | (a) STP LMT only, limit at most the width, decided on live one-lot evidence in 13H-evidence. No stops until then. May ship. | none here; 5H-review records the probe only |
| OD-60 | Soak venue if IBKR paper refuses XSP combinations | (a) IBKR paper with SPX at its complex ticks as a plumbing proxy. **May ship: no.** Decided in 3a from the 5a0 result. | 5H-evidence (the instrument of the 10 days) |
| OD-89 | Is the live broker account number stored in `granivan_live`, and is the account hash in logs and records plain or keyed? | None yet: the owner answers before Step 5f writes the first live account. Phase 0 kept the `broker_account_number` column (Step 0c) and wrote no LIVE row. **May ship: no.** | 5f |
| OD-93 | Which live services mount the live broker account id file? | Settled: `executor-live`, `validator-live`, `ibkr-orders-live` and `ibkr-read-live`, see [OD-93](../../decisions/OD-93.md). | 5f |

Owner decisions that bind this phase: D38 (combination stops), D39 (IBKR data for
trading at IBKR only), D45 with G48 (the Executor takes no work from a queue), D46
(planned gateway or host restarts are the owner's, outside market hours; profit-takes
rest at the broker), D52 with G45 (an `origin=owner` order takes the same order path
and counts on the order meter). Open decisions settled elsewhere and read here: OD-05
and the reprice budget (Step 4b2), OD-06 (Step 1e; applied at IBKR in 5d), OD-14
(Alpaca has no preview; IBKR does; Step 17a). Step 5R re-reads each one.

### Owner actions

| OA | What | Needed by | Effect if not done |
| --- | --- | --- | --- |
| OA-1 | Read the IBKR statement and settings (permissions, data subscriptions, precautions); one question to IBKR, including whether an off-site backup counts as a third-party system | 5a0 | 5a0 cannot run; IBKR data stays off every backup that leaves the Mac |
| OA-2 | Create a second IBKR username for the read-only session; note the paper credentials and the paper account id (kept in an owner file outside the repo); confirm the market-data fee for the second username and whether the commission waiver covers it | 5a0, 5a | 5a0 cannot log in to paper; 5a cannot start (OD-10) |
| OA-3 | Written questions I1 to I6 to IBKR (I5 is the Order Efficiency Ratio window and threshold; I6 is a second two-factor method); certifications when asked (DT-31) | 5b; closed before 13a | 5b ships on a signed reading of DT-23 to DT-26 that the owner signs; the OER budget stays on the IB-17 reading |
| OA-12 | Stay a personal, non-professional subscriber | always | the 390-orders-a-day line (MK-20) and the data fees change |
| OA-17 | Register a second IBKR two-factor method for each username | 13a (register); 5a2 notes it | 5a2 runs on one method; the 2FA drill in 5H-review records a single point of failure |

### Facts this phase rests on

| Fact | What it says | Used in |
| --- | --- | --- |
| IB-12 | A combination is a BAG with ComboLegs; a guaranteed SMART combo fills all legs in ratio, but for a 2-leg US option combo IB may route the legs separately and take the ratio risk; non-guaranteed may fill out of ratio | 5a0, 5c, 5d |
| IB-13 | Price-per-leg combo limits exist; said to be for 2-leg non-guaranteed combos only (not read on the page) | 5a0, 5c |
| IB-14 | Which order types and times in force IBKR accepts for US option combos is not confirmed; whether a resting combo STOP works on XSP is unknown | 5H-review |
| IB-15 | `whatIf=true` returns margin impact and commission; for BAG combos it rests on one community report | 5a0, 5c2, 5H-review |
| IB-16 | Order precautions are overridable warnings, not hard limits; `bypassOrderPrecautions=true` bypasses all | 5a, 5c, 5c2 |
| IB-17 | A modify counts one action and cancel plus replace counts two toward the Order Efficiency Ratio; above 20 is "excessive" | 5e, 5e2, 5H-evidence |
| IB-18 | Exercise and lapse requests are irrevocable; US option exercise requests are due by 17:25 ET | 5d |
| IB-19 | IBKR simulates expiration, may liquidate or let options lapse, and expiration liquidations "generally" start about 2 hours before the close | 5d, 5e2 |
| IB-21 | API market data needs IBKR Pro, USD 500 equity, the subscription and the Market Data API acknowledgement | 5b |
| IB-22 | Market data subscriptions are per live username; extra usernames are free | 5a, 5b |
| IB-23 | A live username can share market data with one paper username on the same machine | 5a |
| IB-28 | IB Gateway has Latest and Stable channels; neither updates itself | 5a |
| IB-29 | ib_async 3.x needs IB Gateway 10.51 or later | 5a, 5b |
| IB-30 | ib_async is BSD-2; 3.x is new, needed value fixes in 3.1.0, and its tests never touch a real gateway | 5b, 5H-review |
| IB-31 | thetagang pins ib-async below 3 | 5b |
| IB-32 | IBKR paper fills at top of book, has "limited combo trading" and no penny trading for US options | 5a0, 5H-review, 5H-evidence |
| IB-36 | IBKR Pro option commissions and the USD 1.00 minimum per order | 5c, 5H-evidence |
| MK-1 | XSP: 1/10 SPX, multiplier USD 100, European, cash-settled, PM-settled; expiring XSP stops at 16:00 ET; curb to 17:00 ET; strike intervals not read | 5a0, 5a, 5c, 5d, 5e2 |
| MK-2 | SPX monthly: AM-settled, trading ends the prior business day, multiplier USD 100, strikes 5 points | 5H-review, 5H-evidence (only if OD-60 picks SPX) |
| MK-3 | SPXW: PM-settled on the official close, weekday expirations, expiring series trade to 16:00 (13:00 on half days) | 5H-review, 5H-evidence (only if OD-60 picks SPX) |
| MK-7 | Cboe Rule 5.4: XSP 0.01 at all prices; complex orders 0.01 or greater; SPX complex 0.05 or greater | 5a0, 5c, 5e, 5e2 |
| MK-8 | Cboe index GTH 20:15–09:25 ET (orders from 20:00) | 5a (restart time), 5a2 (OD-11 deadline) |
| MK-16 | In a Limit Up–Limit Down state a stop is held, not triggered; a broker-simulated stop may differ | 5H-review |
| MK-20 | More than 390 listed-option orders a day on average in a month makes a customer "Professional" | 5e, 5H-evidence |
| AL-20, DT-11 | At Alpaca every submitted option order counts toward the 390 line, filled or not; whether a replace counts is not stated (the meter is shared across venues) | 5e |
| RG-5 | Market-abuse rules bind the trader; IBKR makes the client liable for spoofing and layering; place-and-cancel patterns are forbidden in design | 5e |
| MH-8 | `gnzsnz/ib-gateway-docker` aarch64 images, cosign-signed; latest 10.53.1b, stable 10.50.1j | 5a |
| MH-9 | IBC was retired and archived on 2026-09-01 | 5a |
| MH-10 | Daily auto-restart needs no re-authentication; IBKR says the weekly cycle starts on Monday, the IBC guide says after 01:00 ET Sunday; treat Sunday 01:00 ET to Monday as the window | 5a, 5a2 |
| MH-11 | Every IBKR user needs 2FA; every method needs a human; a gateway without an answer has no session | 5a2, 5H-review |
| MH-12 | One username cannot log in to two trading applications at once | 5a, 5H-review |
| MH-13 | Paper has its own username; paper and live gateways can run on one machine | 5a, 5f |
| MH-25 | Compose secrets are files under `/run/secrets/<name>`, granted per service | 5a |
| DT-23 | IBKR API market data only for trading-related use with the owner's own IBKR account | 5b |
| DT-24 | AI use of IBKR data only through an IBKR-supported provider connection | 5b |
| DT-25 | No derived works from IBKR API data; training a model on it and distributing it is prohibited | 5b |
| DT-26 | Local storage for own trading use only; never into a system a third party can reach | 5b, 5c, 5d |
| DT-31 | The Market Data API Acknowledgement is required for every API data user | 5b |

**Unknowns this phase measures.** Each one is written as a fact file
(`docs/facts/<YYYY-MM-DD>-<slug>.md`) by the step named. None is measured in CI (G49).

- Whether IBKR paper accepts a one-lot XSP put vertical BAG at a 0.01 limit and at a
  0.05 limit, a GTC profit-take on it, and a WhatIf on it (5a0).
- Whether the paper username asks for two-factor authentication (5a0, 5a).
- How many two-factor prompts each username gets per week (5a2, 5H-evidence).
- What IB Gateway does when a second client connects with a clientId already in use (5a).
- The pacing limits the gateway enforces on chain, quote and historical requests (5b,
  5H-review).
- Which subscription carries the SPX and XSP index quote (5b, with OA-1).
- WhatIf on a BAG: what it returns, and how often it errors or returns empty (5c2, 5H-review).
- XSP and SPX complex tick acceptance and the error codes of a refused tick (5H-review).
- Observed leg skew between the legs of a filled combination (5H-review).
- Combination stop behaviour on paper, recorded and not decided (5H-review; OD-58).
- The sign convention IBKR uses for a combination limit (credit against debit), so a
  credit is never sent as a debit (5a0).
- Whether orders placed on one clientId are seen by `reqOpenOrders`,
  `reqCompletedOrders` and `reqExecutions` on the master API client id, and how far back
  `reqExecutions` reaches across a restart and midnight (5a, 5H-review).
- Whether IBKR accepts `whatIf=true` on a read-only API session (the live `ibgw-read`
  username). Paper cannot answer it: paper has one username (section 14). Until it is
  known, a refused live WhatIf is `PREVIEW_UNAVAILABLE` and the live entry is refused
  (5c2; recorded as a gap for Step 13a).
- Whether a one-lot exit at the FLATTEN price raises an order precaution warning with
  the presets 5a chooses (IB-16) (5H-review).

### Ported from

| What | From | Used in step |
| --- | --- | --- |
| IBKR client library, `*Async` methods only | `ib_async` 3.x (BSD-2; depend, pin, fork if needed) | 5a0, 5a, 5b, 5c, 5c2, 5d |
| Gateway container and its settings | `gnzsnz/ib-gateway-docker` (MIT scripts; bundles GPL-3.0 IBC and the proprietary gateway; run only, never ship in a product) | 5a |
| "Not started" is not "unhealthy"; a gateway that cannot start is a refusal, never a fallback | inflect-compliance `src/lib/sandbox-runtime/health-probe.ts`, `src/lib/sandbox-runtime/gateway-start.ts` (REFERENCE) | 5a |
| Third-party container hygiene (pinned digest, internal network only) | inflect-compliance `deploy/docker-compose.pipelock.yml`, `deploy/.env.pipelock.example`, `deploy/openshell/README.md` (PATTERN, P0) | 5a |
| Pacing gate: tiers, 1 s per-contract window, refusal before error 100/162 | psyb0t/ibkr-httpapi (WTFPL; copy, and fix the lock-before-semaphore leak) | 5b |
| Market-data hygiene: NaN, -1 and 0 become None; conId keys; delayed type refused | 04-port-github "Interactive Brokers" items (rebuild) | 5b |
| Bounded staleness of cached contract facts | inflect-compliance `src/lib/agentic/a2a/card-cache.ts` (PATTERN) | 5b |
| Error-code classification tables | `ib_async` error tables (BSD-2; copy, keep the licence); a status is final only from orderStatus, openOrder or completedOrder | 5c |
| Send disposition, journal vocabulary, two-process split | canary (MIT; rebuild) | 5c |
| Execution dedupe by execId root, corrections, async Flex with Decimal | 04-port-github reconciler idea (`_noteCorrection`, flexreport rewritten) | 5d |
| Drift check of what rests at the broker against what was sent | inflect-compliance `src/lib/agentic/managed-agents/definition.ts` (PATTERN; drift sets REDUCING, not a halt) | 5d |
| Cancel by recorded ids only; not-found may mean filled | inflect-compliance `src/lib/agentic/managed-agents/cleanup.ts`, `session-ledger.ts` (PATTERN) | 5d |
| Protected rows; an untracked item is never adopted | inflect-compliance `src/app-layer/usecases/identity-account-protection.ts` (PATTERN) | 5d |
| Read-after-write reconciliation and the expiry sweep (a read by client id moves a state; DAY orders and expiring legs proved gone, or escalated) | inflect-compliance `src/app-layer/usecases/external-write-reconcile.ts`, `src/app-layer/usecases/identity-disable-account.ts` (`reconcileStrandedWrite`) (PATTERN, P0; its "break sets HALT" is REDUCING here, G10) | 5d |
| Reconcile delta classes (matched, unknown fill, orphan order, ambiguous mid-order); its HALT is REDUCING and FROZEN here | HKUDS/Vibe-Trading `agent/src/live/runtime/reconcile.py` (MIT; rebuild the idea) | 5d |
| Booking edge cases as fixtures: out-of-order fill, duplicate execution, late fill after cancel, terminal status before fills; cumulative fills only grow; an unexplained position is never adopted | nautilus_trader reconciliation (LGPL; ideas only, copy nothing) | 5d |
| Flex XML parsing (trades, exercises and assignments, cash, FX) | csingley/ibflex (MIT; depend, pin) | 5d |
| Quote readiness: the ticker timestamp must change; a monotonic freshness clock; batch size from the market-data line budget | Hellek1/ib-mcp `ib_mcp/server.py` (BSD-3; rebuild the idea; invert its delayed-frozen default) | 5b |
| One BAG with conId legs and a signed net price, fills booked per leg; restart catch-up; live-account allow-file | DuFanYin/optra (Apache-2.0; read only: it sends before it journals and guesses outcomes) | 5c, 5d, 5f |
| Supervision invariants | thetagang (AGPL; study only, clean-room, no code) | 5e, 5e2 |
| Live and paper binding | optra (Apache-2.0; idea) | 5f |
| Writer factory with a positive allowlist | inflect-compliance `src/app-layer/integrations/identity-writer-factory.ts` (PATTERN) | 5f |
| Readiness where unknown is not "no" | inflect-compliance `src/app-layer/integrations/identity-write-readiness.ts` (PATTERN) | 5f |
| Session-start connection check (endpoint, account hash, rung) | inflect-compliance `src/lib/agentic/integration-passport.ts`, `integration-passport-drift.ts` (PATTERN; a mismatch sets REDUCING) | 5f |
| Freshness rail | inflect-compliance `src/app-layer/usecases/identity-write-target.ts` (PATTERN) | 5f |

Gotchas from the port notes that every Phase 5 prompt must respect: `readonly=True` in
ib_async is not a control; a WhatIf and a real order share one code path and differ by
one flag; ib_async infers "Cancelled" from error codes; ib_async keeps state in memory
only and does not resubscribe after a reconnect; IBKR does not deduplicate on `orderRef`,
so the journal, not the broker, prevents a duplicate send; an error code missing from
the classification table fails closed; in the gateway image `TRADING_MODE=both`
is unsafe, `BYPASS_WARNING` turns off all precautions, the image has no HEALTHCHECK, and
the API port has no authentication.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-66 | WhatIf on the read-only live username |
| OD-70 | What counts as a clean day in an evidence window |
| OD-84 | When to move off IBC |
| OA-3 | New questions I7 to I10 (WhatIf on a read-only username, expiration-day liquidation, the phone as a display device, the minimum commission) |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 5R | Re-baseline Phase 5 | 4H-review | Standard | pre-soak |
| 5a0 | IBKR paper XSP probe | 2R, OA-1, OA-2 | Standard | pre-soak |
| 5a | IB Gateway on the Mac | 5R, 1i | Significant | pre-soak |
| 5a2 | Gateway restart window and weekly login | 5a | Significant | pre-soak |
| 5b | IBKR read service | 5a2 | Significant | pre-soak |
| 5c | IBKR order service | 5b, 4d | Significant | pre-soak |
| 5c2 | IBKR WhatIf gate | 5c | Significant | pre-soak |
| 5d | IBKR reconciler | 5c2 | Significant | pre-soak |
| 5e | Entry supervision | 5d | Significant | pre-soak |
| 5e2 | Exit supervision | 5e | Significant | pre-soak |
| 5f | Live and paper binding | 5e2 | Significant | pre-soak |
| 5H-review | Hardening review of Phase 5 | 5f | Significant | pre-soak |
| 5H-evidence | Operational evidence of Phase 5 | 5H-review | Standard | pre-soak |

5a0 is listed second but runs first: during Phase 2, right after 2R, once OA-1 and OA-2
are done, because its result decides OD-60 in Step 3a. It is a script, not a service.
5e2 is a split of 5e: entry and exit supervision have opposite price rules and are
reviewed apart. 5a2 is a split of 5a: 5a is the gateway deployment (deploy/ and a
health check in py/broker_ibkr); 5a2 is the order-path and worker behaviour around
the gateway's daily restart and weekly login (services/executor, apps/worker). 5c2 is
a split of 5c: 5c is the order service the Executor sends through; 5c2 is the WhatIf
preview, which lives in the read service and is called by the Validator.

**Cassettes.** Every IBKR CI test in this phase replays a cassette: a recorded
sequence of TWS API messages fed into ib_async through a fake connection, with no
socket. Step 5a defines the format and the replay harness in
`py/broker_ibkr/tests/cassettes/`; later steps reuse them. A cassette is a tracked
file, and GitHub is a third party, so it never holds IBKR-delivered market data or an
account id (D39, DT-26): record the message shapes on paper, then replace every price,
size, Greek and account value with a hand-written value on the tick grid and every
account id with one of the fake ids the harness lists, before commit. A guard test
fails on a cassette whose account field is not one of the harness's fake ids, or
whose header lacks the line `values: synthetic`.

### Step 5R — Re-baseline Phase 5

**Goal.** Bring this file in line with Phase 4 as built and with the facts 5a0 recorded,
before any Phase 5 code is written.

**Depends on.** 4H-review. **Change class.** Standard. **Open decisions.** none (it
re-checks all of them).

```text
You are implementing Step 5R of the granivan roadmap: Re-baseline Phase 5.
This step is documentation only. You change no code, no schema, no test and no
roadmap file other than docs/roadmap/phases/phase-05-ibkr.md.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 3 (zones), 4.8
(journal entry), 4.9 (VenueQuote), 6.3.1 (refusal codes), 5.3 to 5.5 (trading states and triggers),
6.3 and 6.4.1 to 6.4.6 (Validator, Executor, exits, Reconciler), 11 (global rules),
13.4 to 13.6 (Definition of done and broker testing), 14, 16 (licences);
docs/roadmap/00-decisions.md; docs/roadmap/01-facts.md; docs/facts/ (the 5a0 fact
files); this whole file; the implementation notes of Steps 1a, 1e, 1e2, 1g, 1g2,
2d, 4b2, 4c, 4d, 4e, 4f and 4g.

Before you change anything, check that 4H-review is merged, that the 5a0 fact
files exist in docs/facts/, and that the implementation notes listed above exist.
If one differs, stop and report.

1. Find each of these in the code: the broker contract and the fake broker's ibkr
   personality (1a); the lease, the journal and the client order id (1e);
   Reconciler v0 (1e2); the trading state (1g); ExitIntent and the exit ladder
   (1g2); the tick table with paper_artifact (2d); the meters and the reprice
   budget (4b2); the Mandate hard caps (4c); the preview gate interface (4d); the
   triggers (4e); the expiry calendar (4f); the view API of 1h (5a2 publishes the
   weekly login count through it); ib_async's pinned version and the 5a0 probe
   script under py/broker_ibkr/probes/. For each, record its real path, its real
   name and every difference from what the Phase 5 prompts assume.
2. Read each 5a0 fact file. For each probe (0.01 limit, 0.05 limit, GTC
   profit-take, WhatIf, two-factor on paper, the combination limit's sign
   convention) record the outcome and the error codes.
   Rewrite the 5c, 5c2, 5e, 5e2, 5H-review and 5H-evidence prompts so they start from
   what 5a0 measured, not from what was expected.
3. Re-check every OD and OA in this file against 00-decisions.md: default, may
   ship, settled or not, step blocked. Record OD-60's answer if 3a has given one,
   and name the 5H-evidence instrument (XSP or SPX).
4. Re-read every fact id this file cites. Note any fact that changed or was
   withdrawn.
5. Update the prompts. Keep every step id, title, class, tag and dependency as
   written. If a step no longer fits one pull request, split it with a digit suffix
   and say so in the PR body.
6. List every difference in the PR body as a table: item, what this file assumed,
   what the code or the fact says, what you changed.
7. If a difference would change a safety rule (limit orders only, one sender, seal
   before send, UNKNOWN never retried, exits never blocked by entry gates, the
   IBKR licence class, who may set HALTED, or which session sends the WhatIf),
   stop. Do not edit around it. Write
   it in the PR body and ask the owner.

Tests: none. Run the docs lint and the roadmap link check if they exist.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**

- [ ] Every path named in a Phase 5 prompt exists, or the prompt says the step
      creates it.
- [ ] Every 5a0 probe result is reflected in the prompts that depend on it.
- [ ] Every OD, OA and fact id resolves in `00-decisions.md`, `01-facts.md` or
      `docs/facts/`.
- [ ] The PR body lists every difference found, including "none".
- [ ] No file outside this phase file is changed.
- [ ] A difference that touches a safety rule is raised to the owner, not resolved here.

**Exit.** This file names the real paths and the 5a0 results, every difference is in the
merged PR body, and no safety-rule question is open without an owner answer.

### Step 5a0 — IBKR paper XSP probe

**Goal.** Learn, by hand on IBKR paper, whether XSP put vertical combinations work there
at all, so that 3a can decide OD-60 on evidence.

**Depends on.** 2R, OA-1, OA-2. **Change class.** Standard. **Open decisions.** none
blocks it; it feeds OD-60 (decided in 3a).

```text
You are implementing Step 5a0 of the granivan roadmap: IBKR paper XSP probe.
This step runs during Phase 2, right after 2R. It is a probe script and its
recorded results. It adds no service, no order path code and no CI job.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 6.4 (Executor) and
16 (licences); docs/roadmap/01-facts.md IB-12, IB-13, IB-15, IB-32, MK-1, MK-7;
OA-1 and OA-2 in docs/roadmap/00-decisions.md section 3; Step 0b's uv workspace
and its pin guard; the ib_async 3.x documentation for BAG contracts, whatIf and
orderRef.

Before you change anything, ask the owner to confirm in this session that OA-1 and
OA-2 are done (write the date of the answer, never an account id, in the
implementation note); check that py/broker_ibkr exists as a uv workspace member
(Step 0b), that the owner has written a probe configuration file outside the repo
(gateway host and port, the probe clientId, and the path of the file that holds
the paper account id), and that the owner runs IB Gateway 10.51 or later (IB-29)
logged in to the paper username, by hand, with its API on loopback only. Step 5a
does not exist yet: this step needs no container. The paper password is typed by
the owner into the gateway; it never reaches this script, the repo or a prompt. If
one differs, stop and report.

Order-path rules even for a probe: limit orders only (never market); one sender
(this script is the only client on its clientId, read from the configuration
file); quantity is one lot; the script refuses to run unless the connected account is the paper account: managedAccounts
must contain exactly one account and it must equal the paper account id the owner
recorded under OA-2, read from a file outside the repo. Do not rely on an account-id
prefix rule; no fact in 01-facts.md backs one. It never runs against a live account.
Prices are decimal.Decimal on the 0.01 grid; a float reaches ib_async only at the
last call, and the script refuses a limit whose float does not convert back to the
same Decimal (G1). A probe result is a fact, not a test.

Licence: quotes the probe reads are class IBKR. They may be used only to set the
probe's limits. Do not write a quote, a chain or a fill price to any file the
repo tracks, to a model, or to a backup that leaves the Mac. The fact files
record outcomes, codes and tick sizes only.

1. Add ib_async 3.x to py/broker_ibkr/pyproject.toml at one exact version, and
   update uv.lock (the Step 0b pin guard must stay green). Put the pure checks (the
   paper-account check, the order builder and its LMT-only and one-lot checks, the
   Decimal-to-float round trip) in py/broker_ibkr/probes/probe_guards.py, which
   opens no socket. Put the run in py/broker_ibkr/probes/ibkr_paper_xsp.py, which
   takes the configuration path as its only argument, uses ib_async *Async methods
   only, imports probe_guards, connects to the paper gateway, checks the account is
   paper, and stops otherwise. Each probe below is a sub-command, so the owner runs
   them one at a time.
2. Build a one-lot XSP put vertical BAG with conId legs (short the higher strike,
   long the lower, on adjacent listed strikes, 7 to 21 days to expiry). Before
   building, read each leg's contract details and stop unless the multiplier is 100
   (MK-1), the currency is USD and the expiry, strike and right are the ones chosen.
   Use guaranteed routing. Record which sign of the BAG limit IBKR reads as a credit
   and which as a debit, from the order IBKR echoes back on openOrder, before any
   marketable order is sent.
3. Probe A: send it at a limit with a 0.01 increment that is not a multiple of
   0.05 (for example x.x3), far from the market so it rests (an unmarketable credit).
   Record accept or reject, the error code and text, the order status, and the price
   IBKR echoes back (paper may round it, IB-32). Cancel it and record the cancel
   outcome from a status, never from an error code.
4. Probe B: the same at a 0.05 increment.
5. Probe C: a WhatIf on the same BAG (whatIf=true). Record what OrderState returns:
   margin, commission, warnings, or empty, NaN or error.
6. Probe D: fill the vertical at a marketable limit, then place a GTC profit-take
   on it as a closing BAG with openClose=C. Ask the owner to restart the gateway by
   hand; reconnect, and record whether the profit-take is still listed by
   reqOpenOrders with the same orderRef. Then cancel it (confirmed by a status),
   close the position at a limit and record the result.
7. Record whether the paper username asked for two-factor at login.
8. Set orderRef on every order to a probe id, and record that it comes back on
   openOrder and on the execution.
9. Write one fact file per probe in docs/facts/<YYYY-MM-DD>-ibkr-paper-xsp-<probe>.md
   (<probe> is a, b, c, d, sign and 2fa) with the date, the gateway version, the
   ib_async version, the outcome and the codes. If a probe was refused, say so; a
   refusal is a result.
10. Write the implementation note and name, for OD-60, what each result means.

Tests, in py/broker_ibkr/tests/test_probe_guards.py, importing probe_guards only:
the paper check (a live account id refuses; an account list with more than one
account refuses; an empty list refuses); no order the builder makes has a type
other than LMT, and every quantity is 1; a limit whose float does not convert back
to the same Decimal refuses. No test imports ibkr_paper_xsp.py or opens a socket
(G49).

Deliver per the Definition of done. This step is Standard (a hand-run probe script
and fact files; no order path, service or schema change).
```

**Hardening.**

- [ ] The script refuses any non-paper account before it sends anything, proved by a
      unit test.
- [ ] Every order is a limit order of one lot with orderRef set.
- [ ] The paper check compares managedAccounts with the owner-recorded paper id, not
      with a prefix.
- [ ] Probe A's price is on 0.01 and off 0.05, so a pass really shows a 0.01 tick.
- [ ] The combination limit's sign convention is recorded before any marketable order.
- [ ] Each leg's multiplier (100), currency and expiry were checked before the build.
- [ ] Each of the four probes, the sign convention and the two-factor answer has a
      fact file, including refused ones.
- [ ] No quote, chain or fill price appears in a tracked file or a backup (D39, DT-26).
- [ ] No CI job imports `ibkr_paper_xsp.py` or reaches IBKR (G49); the tests import
      `probe_guards.py` only.
- [ ] The paper two-factor answer is recorded.
- [ ] The paper position is flat at the end and the fact file says so.
- [ ] The implementation note states what each result means for OD-60.

**Exit.** Four probe fact files, the sign-convention fact and the two-factor fact exist,
the paper account is flat, and 3a can decide OD-60 from them.

### Step 5a — IB Gateway on the Mac

**Goal.** Run IB Gateway for paper and for live as separate, pinned, private containers,
each with a health check, a pinned clientId and its market-data subscription recorded.

**Depends on.** 5R, 1i. **Change class.** Significant. **Open decisions.** OD-09
(default), OD-10 (must be answered), OD-11 (default; here only to keep the restart time
out of its slot, the slot itself is 5a2). Owner actions OA-2, OA-17 (noted only).

```text
Do not start until the owner has answered OD-10.

You are implementing Step 5a of the granivan roadmap: IB Gateway on the Mac.
This step is the gateway deployment and its health check. The restart window and
the weekly login are Step 5a2; do not build them here.

Read first: CLAUDE.md; deploy/CLAUDE.md; py/broker_ibkr/CLAUDE.md;
docs/roadmap/02-architecture.md sections 3 (zones and bindings: ibgw-paper,
ibgw-live, ibgw-read; 3.3 keys), 6.4.1 (sender lease, clientId) and 6.4.3
(Gateway restart window: only to choose the restart time), 14 (paper login
weakness); 01-facts.md IB-16, IB-21, IB-22, IB-23, IB-28, IB-29, MK-1, MK-8,
MH-8 to MH-13, MH-25; OD-09, OD-10, OD-11 in 00-decisions.md; the 5a0 fact
files and the 5a0 probe script (py/broker_ibkr/probes/); the "Cassettes"
paragraph of this phase file; the 1i host notes and the 1i production compose
file; the 1g0 session table; inflect-compliance
src/lib/sandbox-runtime/health-probe.ts and gateway-start.ts, and
deploy/docker-compose.pipelock.yml, deploy/.env.pipelock.example and
deploy/openshell/README.md (read only).

Before you change anything, check that the 1i host runs Compose with secrets as
files under /run/secrets, that the 1g0 session table can be read from
configuration, and that ib_async is pinned in py/broker_ibkr (5a0). If one
differs, stop and report.

Rules: one sender per binding; the order gateway is reachable only from that
binding's order service; a gateway that cannot start is a refusal and never a
fallback to another gateway or venue; fail closed for new risk. No IBKR price or
account id goes into a tracked file (D39, DT-26).

1. Pin gnzsnz/ib-gateway-docker by digest on the OD-09 channel (latest; check it
   is 10.51 or later, IB-29). Verify its cosign signature in the deploy script
   against the publisher's signing identity, recorded in deploy/ with the page you
   read it from, and refuse to start on a mismatch. Record the digest in deploy/.
2. Run separate containers in the 1i production compose file: ibgw-paper,
   ibgw-live (the order username) and, per OD-10, ibgw-read (the read-only
   username, live only). Never TRADING_MODE=both. Each on a private network, no
   published ports, reachable only by the services section 3.2 lists for it (the
   order and read services come in 5b and 5c; declare their network names now).
3. Choose each setting one by one and record why: AcceptIncomingConnectionAction=
   reject, CommandServerPort=0, read-only API on ibgw-read, precautions on (no
   BYPASS_WARNING, no bypassOrderPrecautions), credentials as _FILE secrets,
   AUTO_RESTART_TIME outside every entry and exit window of the session table and
   outside the OD-11 slot. XSP trades in RTH 09:30-16:15 ET, curb to 17:00 ET and
   GTH from 20:15 ET with orders from 20:00 (MK-1, MK-8); the gap 17:00-20:00 ET is
   the place to look. Read the time from configuration through the 1g0 session
   table, never from a local clock (G3). Record each precaution preset value: an
   exit must never wait on a precaution warning (G11; IB-16 says they are
   overridable warnings). Remove the NOPASSWD sudo and the plaintext password from
   the image's config at start.
4. Pin one clientId per binding in configuration, and set the gateway's master API
   client id so that the reconciler of 5d sees orders of every clientId; record both.
   An API order can be modified only by the clientId that placed it, so the order
   clientId never changes. Add two sub-commands to the 5a0 probe script, run by hand
   on paper: what the gateway does when a second client uses the same clientId, and
   whether an order placed on another clientId is seen on the master client id.
   Record each as a fact file.
5. Market data per username (IB-21, IB-22, IB-23): the live order username needs
   its own subscription (exits price from the order session); the read-only
   username needs its own; the paper username gets data only by sharing with ONE
   live username on this machine. Record which live username shares with paper.
   If paper gets no live data, its quotes are delayed and 5b refuses them; that is
   a refusal, never a reason to accept delayed data.
6. Add a health check the image lacks: TCP, reqCurrentTime, and the account
   matches the binding. Write it as a module in py/broker_ibkr that takes an open
   ib_async connection, so that 5b and 5c run the same checks inside their own
   sessions at start and on every reconnect. In this step the deploy script runs
   it once after start, on a health clientId from configuration that is never an
   order clientId, and then disconnects. Report "not started" apart from
   "unhealthy"; both are a refusal to start the services that depend on it.
7. The cassette harness. Create py/broker_ibkr/tests/cassettes/ with the format
   and the replay harness the "Cassettes" paragraph of this phase file describes,
   the list of fake account ids, and the guard test on them. Record the health
   check's cassettes on paper by hand and replace every value before commit.
8. Write the IBC migration plan (IBC is archived, MH-9) in the implementation
   note: what breaks, the trigger to move, and to what. Do not migrate.
9. Note in the implementation note whether OA-17 is done for each username; this
   step runs on one two-factor method if it is not. Write in deploy/CLAUDE.md and the
   implementation note that no gateway username is ever logged in to Client Portal or
   a second trading application: one username cannot hold two sessions, and a Client
   Portal login breaks the gateway's reconnect after the server reset (MH-12).

Tests: cassette tests for the health check (healthy, not started, wrong account,
reqCurrentTime timeout); a test over the compose file that TRADING_MODE=both,
BYPASS_WARNING and bypassOrderPrecautions are absent and that no gateway port is
published; a test over the configuration that the restart time lies outside every
session-table entry and exit window and outside the OD-11 slot; the cassette guard
test. No test reaches a real gateway (G49).

Deliver per the Definition of done. This step is Significant (it adds the live
broker connection and its credentials). The PR carries a rollback plan and a risk
assessment.
```

**Hardening.**

- [ ] The deploy refuses an image whose digest or cosign signature does not match.
- [ ] No gateway port is published; only the services in section 3 reach each gateway.
- [ ] `TRADING_MODE=both`, `BYPASS_WARNING` and `bypassOrderPrecautions` are absent,
      checked by a test over the compose file.
- [ ] Each binding has one pinned clientId; the duplicate-clientId probe is a fact file.
- [ ] The master API client id is set, and the cross-clientId visibility probe is a
      fact file.
- [ ] The health check uses its own clientId, never an order clientId.
- [ ] The configured restart time lies outside every session-table entry and exit
      window and outside the OD-11 slot, checked by a test over the configuration.
- [ ] The paper market-data sharing (IB-23) and each live username's subscription are
      recorded; no service accepts delayed data to work around a missing one.
- [ ] Secrets are files under `/run/secrets`; no password is in the image, the repo or
      a log.
- [ ] Every committed cassette carries `values: synthetic` and only fake account ids,
      checked by the guard test.
- [ ] The IBC migration plan is in the implementation note.
- [ ] `deploy/CLAUDE.md` says no gateway username is logged in to Client Portal or a
      second trading application (MH-12).

**Exit.** Paper and live gateways run pinned and private, each passes its health check,
and the cassette harness exists for the steps that follow.

### Step 5a2 — Gateway restart window and weekly login

**Goal.** Make the daily gateway restart a planned outage in which nothing is sent, and
make the weekly two-factor login a scheduled owner task with a deadline that sets
REDUCING.

**Depends on.** 5a. **Change class.** Significant. **Open decisions.** OD-11 (default
may ship). Owner action OA-17 (noted only).

```text
You are implementing Step 5a2 of the granivan roadmap: Gateway restart window and
weekly login.

Read first: CLAUDE.md; services/executor/CLAUDE.md; apps/worker/CLAUDE.md if it
exists; docs/roadmap/02-architecture.md sections 5.3 to 5.5 (trading states and
triggers), 6.3.1 (GATEWAY_RESTART_WINDOW), 6.4.3 (Gateway restart window), 9.1
(view API), 11 (G3, G7, G11), 17 (time), 18 (alerts); 01-facts.md MH-10, MH-11,
MK-8; OD-11 in 00-decisions.md; the 5a implementation note (restart time, health
check) and the 5a0 two-factor fact; the 1g trading state, the 4e trigger table,
the 1h view API.

Before you change anything, check that the trading state of 1g has a venue scope,
that the 4e trigger table can take new triggers, that the Executor reads time from
the injected Clock, and that a PAGE alert path exists. If one differs, stop and
report.

Rules: exits are never blocked by an entry gate (G11); the restart window is not
an entry gate but a send window: it holds every send, and an exit due inside it
pages. Only the owner sets HALTED. Every time is read through the injected Clock
(G3); the restart time and the OD-11 slot are configuration.

1. In services/executor, refuse every send in the 10 minutes before the configured
   daily restart with GATEWAY_RESTART_WINDOW. An exit that falls due inside it is
   not sent; it pages and waits for the restart to end. No entry is queued across
   the restart: an entry refused in the window is never sent later and needs a new
   ticket; a due exit is re-priced from a fresh VenueQuote after the restart, never
   sent at the price it had before. After the restart nothing is sent until the 5a health check passes in the
   order session, every stream is resubscribed (ib_async does not do it), and the
   reconciler has run once (5d adds the IBKR reads; until it merges, Reconciler v0
   of 1e2). A decode failure or an unknown message from the gateway sets REDUCING
   at the venue and pages. The Executor polls its own tables and takes no work from
   the job queue (G48, D45); the weekly-login job below lives in apps/worker.
2. Outside the window, a username without a session or a gateway down (the 5a
   health check fails) sets REDUCING at the venue, as the 4e trigger row says.
3. Weekly two-factor (OD-11), in apps/worker: one slot, Sunday 18:00 owner-local;
   one alert per username (live, read-only, and paper only if the 5a0 two-factor
   fact says paper asks) with a deadline; a login not answered by 19:45 ET Sunday
   sets REDUCING at that venue and pages again. Section 5.5's trigger row says "30
   minutes before Monday's open"; OD-11 says 19:45 ET Sunday. Build OD-11's time
   and name the difference in the PR body.
4. Publish "IBKR login n of m done" through the 1h view API as one read endpoint
   field. Do not build a new desk page.
5. Count two-factor prompts per username per week from a source you name in the
   implementation note (a gateway log line or the owner's confirmation on the
   desk). If neither gives a count, stop and report. A weekly job writes the count
   as a fact file.

Tests: clock tests with the replay Clock: a send at restart minus 10 minutes is
refused GATEWAY_RESTART_WINDOW and one at minus 11 minutes is not; an exit due
inside the window is not sent and pages; a gateway down outside the window sets
REDUCING at the venue and never HALTED; after a restart no send leaves before the
health check, the resubscription and one reconciler run, and an entry refused in the
window is not sent later; a login not done at 19:44 ET Sunday sets
nothing and at 19:45 ET sets REDUCING and pages again; a username done clears its
alert. Executor tests use real Postgres and the fake broker's ibkr personality
(section 13.6). Money-path, never quarantined (G51). No test reaches a real gateway
(G49).

Deliver per the Definition of done. This step is Significant (it changes the
Executor). The PR carries a rollback plan and a risk assessment.
```

**Hardening.**

- [ ] A send inside `GATEWAY_RESTART_WINDOW` is refused with that code; an exit due
      inside it pages and is not sent.
- [ ] A gateway down outside the window sets REDUCING at the venue, never HALTED.
- [ ] No entry is queued across a restart; after it, nothing is sent before the health
      check, the resubscription and one reconciler run.
- [ ] The 19:45 ET deadline sets REDUCING and pages again, proved by a clock test.
- [ ] "IBKR login n of m done" is served by the view API.
- [ ] Two-factor prompts per week are counted and written as a fact.
- [ ] The section 5.5 / OD-11 deadline difference is named in the PR body.

**Exit.** The restart window and the two-factor deadline set the named states on the
replay clock, and the owner can see the weekly login count on the desk.

### Step 5b — IBKR read service

**Goal.** Give the Validator fresh, licence-tagged IBKR quotes, chains, account and
positions, under a pacing gate, and give nothing to any model. The Executor prices from
its own order session (5c).

**Depends on.** 5a2. **Change class.** Significant. **Open decisions.** none; needs OA-3's
answer or a signed reading of DT-23 to DT-26.

```text
You are implementing Step 5b of the granivan roadmap: IBKR read service.

Read first: CLAUDE.md; py/broker_ibkr/CLAUDE.md if it exists;
docs/roadmap/02-architecture.md sections 3 (ibkr-read-<b>, VENUE zone; 3.2 and
3.5 on its clients), 4.9 (VenueQuote), 6.3 (the Validator re-read), 6.3.1
(BROKER_READ_FAILED, QUOTE_STALE, LICENCE_NOT_CLEARED), 11 (G1, G2, G3, G16, G17, G18, G19, G43, G49) and 16
(licences);
01-facts.md IB-21, IB-22, IB-29, IB-30, IB-31, DT-23 to DT-26, DT-31; D39;
deploy/licences.yaml; the 1a broker contract, its contract test suite and the
1d Validator re-read; the 1b0 ibkr-read-paper service, which this step extends (OD-97);
the 5a implementation note, the 5a health check and the cassette harness in
py/broker_ibkr/tests/cassettes/; the "Cassettes" paragraph of this phase file;
psyb0t/ibkr-httpapi's pacing module (WTFPL); Hellek1/ib-mcp ib_mcp/server.py
(_ticker_ready; BSD-3, rebuild the idea, never its delayed-frozen default);
inflect-compliance src/lib/agentic/a2a/card-cache.ts (read only).

Before you change anything, check that the broker contract of 1a has the read
calls this step implements, that the Validator re-read of 1d calls through that
contract, that deploy/licences.yaml has an IBKR row, and that OA-3 is answered or
the owner has signed a reading of DT-23 to DT-26. If one differs, stop and report.

Licence: every value this service returns is class IBKR. Class IBKR is cleared
only for pricing and placing orders at IBKR: the Validator re-read (VenueQuote),
the Executor limit, exit repricing and WhatIf. It is stored only in the src=ibkr
partition, inside the journal and ledger record of the order it priced; the bytes
live in vendor_blob under licence IBKR and the ledger holds their hash (G43), so the
class can be purged. It may never enter the snapshot, the tape, a backtest, a model
request, an evaluation, a training set or an export, not even derived (D39, G19).
It stays off every backup that leaves the Mac until IBKR answers the OA-1 question;
after a yes, only client-side encrypted (OD-50 table). A use outside the cleared
list is refused with LICENCE_NOT_CLEARED.

Money: every price and amount leaves this service as an exact decimal string with
its ISO currency (G1). ib_async returns floats: convert each with
Decimal(str(value)), and refuse a price that is not on the 2d tick grid of its
contract rather than round it. Account values carry the currency IBKR reports for
them; a value with no currency is BROKER_READ_FAILED, never assumed USD (the base
currency is recorded under OA-1). Every option leg carries its multiplier from the
contract details, and a multiplier that differs from the 2d table (100 for XSP,
MK-1) refuses the read.

1. In py/broker_ibkr, build the read service as an MCP server bound to ibgw-read
   (live) or ibgw-paper (paper), implementing the read tools of the 1a broker
   contract. Use ib_async 3.x at the exact version 5a0 pinned, *Async methods
   only; vendor a fork if a fix is needed and record why. Run the 5a health check
   in its session at start and on every reconnect. Add ibkr-read-paper and
   ibkr-read-live to the 1i production compose file on the zone networks of
   section 3.2, with a fixed clientId each from configuration.
2. Accept only the clients section 3 lets reach it. Section 3.5 lists three read
   clients (the collector, the Validator, the Executor), but the collector is for
   alpaca-read only, and the section 3.2 zone table lets the Executor reach only its
   order services. So ibkr-read-<b> accepts the Validator of its binding and drops
   every other client. The Executor gets its VenueQuote from its order service
   (5c). If the code as built has the Executor as a client here, stop and report
   the section 3.2 / 3.5 difference. No model tool reaches this service.
3. Chains via reqSecDefOptParams, keyed by conId, cached with a bounded age.
4. Quotes with readiness rules: request the live data type only and refuse a
   delayed or frozen type; NaN, -1 and 0 become None; a quote is ready only with
   bid, ask and a timestamp within the freshness bound, else QUOTE_STALE. The
   ticker's timestamp must have changed since the request, freshness is measured on
   a monotonic clock injected like the Clock (G3), and every field carries its
   receipt time (G17). Implied volatility is never summed across legs. Size each
   request batch by the market-data line budget, counted in the pacing gate.
5. Account summary and positions; a failed read is BROKER_READ_FAILED, never an
   empty list. Resubscribe after every reconnect (ib_async does not).
6. A pacing gate copied from psyb0t/ibkr-httpapi: tiers, a 1 s per-contract
   window, refusal before IBKR errors 100 or 162, and the lock-before-semaphore
   leak fixed. Budget numbers are constants named PACING_*. No fact id in
   01-facts.md gives IBKR's limits (the port notes say three pacing breaches end
   the session; that is not a fact here), so start them low, mark them unmeasured,
   and let 5H-review measure them. Order and cancel traffic never waits behind a
   chain or quote request in the same queue.
7. Write the src=ibkr partition and a guard test that every other table, the
   snapshot builder, the tape, the backtester and every model request path cannot
   read it.
8. Record which subscription carries the SPX and XSP index quote, by a paper
   probe run by hand, as a fact.

Tests: the 1a contract suite against this service on cassettes (5a's harness,
values synthetic), and cassette tests for every call, including stale, NaN,
delayed type, a ticker whose timestamp did not change, pacing refusal, a float price off the tick, an amount without a
currency, a wrong multiplier, and any client other than the Validator dropped. The licence guard test.
No test calls IBKR (G49). This is a money-path test file: never quarantined (G51).

Deliver per the Definition of done. This step is Significant (it adds a licensed
data source to the order path and a new zone service). The PR carries a rollback
plan and a risk assessment.
```

**Hardening.**

- [ ] Any client other than the binding's Validator is dropped, and no model tool lists
      this service.
- [ ] Delayed or frozen data types are refused; NaN, -1 and 0 never reach a caller as
      numbers.
- [ ] No float leaves the service; every price is a decimal string on its tick and every
      amount carries a currency; an amount without a currency is `BROKER_READ_FAILED`.
- [ ] A leg whose multiplier differs from the 2d table refuses, proved on a cassette.
- [ ] IBKR bytes are stored in `vendor_blob` under licence IBKR and are excluded from
      every backup that leaves the Mac until the OA-1 question is answered.
- [ ] A failed read returns `BROKER_READ_FAILED`, never an empty result.
- [ ] The pacing gate refuses before IBKR does, proved on a cassette.
- [ ] A guard test proves that no snapshot, tape, backtest, model or export path reads
      the `src=ibkr` partition.
- [ ] Every IBKR value carries its licence class; an uncleared use is `LICENCE_NOT_CLEARED`.
- [ ] Subscriptions are re-made after a reconnect, proved on a cassette.
- [ ] `ib_async` is pinned to one exact version.
- [ ] The index-quote subscription fact is recorded.

**Exit.** The Validator re-read gets fresh IBKR quotes, as decimals with currency, under
the pacing gate, and a guard test keeps IBKR data inside its partition.

### Step 5c — IBKR order service

**Goal.** Send one combination per ticket to IBKR as a guaranteed BAG at a limit, with
every outcome classified. The WhatIf gate of this step's title is built in Step 5c2;
until 5c2 merges, the 4d interface refuses every IBKR entry with `PREVIEW_UNAVAILABLE`.

**Depends on.** 5b, 4d. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 5c of the granivan roadmap: IBKR order service and
WhatIf gate. This step builds the order service and the BAG builder only. The
WhatIf preview is Step 5c2; do not build it here.

Read first: CLAUDE.md; py/broker_ibkr/CLAUDE.md; services/executor/CLAUDE.md;
docs/roadmap/02-architecture.md sections 3 (ibkr-orders-<b>, VAULT zone; one
client), 4.5 and 4.7 (`origin`), 4.8 (journal entry), 4.9 (VenueQuote), 6.3.1 (PREVIEW_UNAVAILABLE,
LIMIT_OUTSIDE_BAND, QUOTE_STALE, SEND_BLOCKED, LEASE_NOT_HELD), 6.4.1 to 6.4.5,
11 (G1 to G9, G38, G45, G49, G51), 14; 01-facts.md IB-12, IB-13, IB-16, IB-32, IB-36,
MK-1, MK-7; the 5a0 fact files; the 4d preview gate interface; the 1a broker
contract and its contract suite; the 1b2 ibkr-orders-paper service (OD-97), which this
step extends, as the model of an
order service; the 1e journal and send disposition; the 5a health check and the
cassette harness; the "Cassettes" paragraph of this phase file.

Before you change anything, check that the 4d interface treats an error, an empty
answer, a NaN or an unimplemented preview as a veto, that the 1e journal commits
SEND_ATTEMPTED before the first byte, that the client order id is
<binding>-<restore_epoch>-<uuidv7>, that the 2d tick table carries XSP and SPX
complex ticks, that a 5a0 fact file records the combination limit's sign
convention, and that the Executor sends through the 1a broker contract by the
ticket's venue. If one differs, stop and report.

Order-path rules: limit orders only, never market. One sender: the order service
accepts exactly one client, its Executor, and drops a second. Seal before send:
the ticket is sealed and SEND_ATTEMPTED committed before any byte. An UNKNOWN is
never retried; it sets REDUCING and FROZEN on the structure. Exits are never
blocked by entry gates. Fail closed for new risk: a broker error, a timeout or a
missing preview refuses the entry. A gateway down sets REDUCING (venue); a broker
event sets REDUCING, FROZEN and a page; only the owner sets HALTED.

Licence: every price used here is class IBKR, stored only in the src=ibkr
partition inside this order's journal and ledger record.

Money: prices and amounts are Decimal with a currency in this service (G1). A float
is made only in the last call into ib_async, and the service refuses a limit whose
float does not convert back to the same Decimal. Every leg's multiplier comes from
the contract details and must equal the 2d table (G2).

1. In py/broker_ibkr, build the order service as an MCP server implementing the
   order tools of the 1a broker contract (place, cancel, replace, get) and the
   read tools the Executor needs, with a default-deny read/write tool table; it
   refuses to start if a tool is not listed. It offers no generic request tool and
   no global-cancel tool (reqGlobalCancel is never called); a cancel names one
   recorded order id. It offers no preview tool (5c2 puts
   the preview in the read service). Its read tools include the combination quote
   the Executor needs for its VenueQuote (section 4.9) for entries and exits; the
   Executor reaches no other IBKR service (section 3.2). Run the 5a health check
   in its session at start and on every reconnect. Add ibkr-orders-paper and
   ibkr-orders-live to the 1i production compose file in the VAULT zone network.
2. Build the BAG from conId legs in one module that 5c2 will reuse, guaranteed
   routing only (refuse NonGuaranteed), limit only, quantity from the sealed
   ticket, openClose set on every leg, outsideRth=false on every exit, whatIf
   always false in this service. Before the send, re-read each leg's contract
   details and refuse, with a page, if the symbol, expiry, strike, right,
   multiplier or currency differs from the ticket's leg identity.
3. Limit sign and tick. Use the sign convention the 5a0 fact file recorded, and
   test that a credit ticket can never leave as a debit order and the reverse. The
   limit must lie on the 2d tick for the venue and binding (XSP complex 0.01; SPX
   complex 0.05, MK-7). A ticket limit off the tick refuses; the service never
   rounds a limit toward the market or past the ticket's net limit or worst
   acceptable price. A paper rounding is recorded as paper_artifact (2d).
4. Set orderRef to the journal's client order id and add the origin tag: the
   journal entry and the order record carry the `origin` of the Proposal (rules,
   model or owner, section 4.5; an owner order is D52's, same path, G45) or of the
   ExitIntent (rules, reconciler or owner, section 4.7). Use the fixed clientId of
   the binding. IBKR does not deduplicate on orderRef: the journal's reservation
   and SEND_ATTEMPTED are what prevent a second send, never the broker.
5. Never auto-confirm a warning. Precautions stay on.
6. Copy ib_async's error-code tables, keep the licence, and classify every code
   as REJECTED, retry-safe read error, or UNKNOWN. "Retry-safe" applies to reads
   only: no order, modify or cancel is ever re-sent after its first byte (G7). A
   code missing from the table fails closed: a read error for a read, UNKNOWN for
   anything after a first byte. A status is final only from orderStatus, openOrder
   or completedOrder, never inferred from an error code.
7. Map send disposition: no connection before the first byte is not sent; any
   doubt after it is UNKNOWN.
8. In services/executor, route a ticket whose venue is ibkr to ibkr-orders-<b> of
   its own binding. The Executor's existing pre-send checks (1e: the 4c hard caps,
   QUOTE_STALE, LIMIT_OUTSIDE_BAND) run on a fresh VenueQuote read through this
   service's quote tool, never on a snapshot price.

Tests: the 1a contract suite against this service on cassettes (5a's harness,
values synthetic); cassette tests for accept, each reject class, timeout after
send (UNKNOWN), an error code missing from the table after send (UNKNOWN), a
second client dropped, an unlisted tool at start, the origin tag on an entry and on an
exit; Executor tests
with real Postgres and the fake broker's ibkr personality faults (section 13.6),
including a crash after SEND_ATTEMPTED. Money-path tests, never quarantined (G51).
No test calls IBKR (G49).

Deliver per the Definition of done. This step is Significant (it adds a new broker
order path). The PR carries a rollback plan and a risk assessment.
```

**Hardening.**

- [ ] Only limit orders can be built; a market type fails a unit test at build time.
- [ ] A credit ticket can never be sent as a debit order and the reverse, proved by a
      test that uses the 5a0 sign fact.
- [ ] A limit off the 2d tick is refused, never rounded toward the market or past the
      ticket.
- [ ] No float is stored or compared; the float made for ib_async converts back to the
      same Decimal or the send is refused.
- [ ] A leg whose contract details differ from the ticket (multiplier, expiry, strike,
      right, currency) refuses and pages.
- [ ] The order service never sends `whatIf=true` and offers no preview tool.
- [ ] No order, modify or cancel is re-sent after its first byte.
- [ ] A second client is dropped by the order service.
- [ ] `SEND_ATTEMPTED` is committed before the first byte, proved by a fault test.
- [ ] A timeout after send is UNKNOWN, is never retried, and sets REDUCING plus FROZEN.
- [ ] Non-guaranteed routing is refused.
- [ ] `outsideRth=false` on every exit, and orderRef equals the client order id.
- [ ] No status is inferred from an error code.
- [ ] The service refuses to start with an unlisted tool; it has no generic request
      tool and no global-cancel tool.
- [ ] An error code missing from the table fails closed (UNKNOWN after a first byte).
- [ ] Every journal entry carries its `origin`.
- [ ] Every price this service uses stays in the `src=ibkr` partition.

**Exit.** A sealed ticket reaches IBKR paper (on cassettes and the fake broker) as one
guaranteed BAG at a limit, and every outcome lands in a classified journal state.

### Step 5c2 — IBKR WhatIf gate

**Goal.** Run IBKR's WhatIf on the whole combination before the Validator signs an
entry, in the read service, so that an error, an empty answer or a warning refuses the
entry.

**Depends on.** 5c. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 5c2 of the granivan roadmap: IBKR WhatIf gate.

Read first: CLAUDE.md; py/broker_ibkr/CLAUDE.md; services/validator/CLAUDE.md;
docs/roadmap/02-architecture.md sections 3.2 (the Validator reaches only
ibkr-read-<b>), 3.5, 6.3 (the preview, and its place in the order of checks),
6.3.1 (PREVIEW_REFUSED, PREVIEW_UNAVAILABLE), 11 (G9, G11, G49, G51), 14 (paper
login weakness), 16; 01-facts.md IB-5, IB-6, IB-15, IB-16, IB-32; the 5a0 WhatIf fact file
(probe c); the 4d preview gate interface; the 5b read service; the 5c BAG builder
and implementation note.

Before you change anything, check that the 4d interface treats an error, an empty
answer or a NaN as a veto and calls the preview of the ticket's venue, that the 5c
BAG builder is one module the read service can import, and that the Validator
reaches the broker only through ibkr-read-<b>. If one differs, stop and report.

Rules: the WhatIf gate applies to entries only; no exit calls it, and its
failure never blocks an exit (G11). Fail closed for new risk: an error, an empty
answer, a NaN or a warning refuses the entry. The broker's preview decides margin
(G9). Licence: the WhatIf answer is class IBKR, stored only in the src=ibkr
partition inside the record of the order it previewed.

1. The Validator signer runs the preview before it signs (section 6.3), and it
   reaches only ibkr-read-<b> (section 3.2); ibkr-orders accepts only its
   Executor. So the WhatIf tool lives in ibkr-read-<b> and the Validator calls it
   through 4d's interface. If the code as built puts the preview elsewhere, stop
   and report.
2. The tool uses the 5c BAG builder. In the read service, the last line before
   encoding sets whatIf=true, and a guard in the read service refuses any
   placeOrder call without whatIf=true. On paper the read session can place orders
   (section 14), so this guard is the only barrier against a second sender there.
3. An error, empty answer, NaN or warning refuses with PREVIEW_REFUSED or
   PREVIEW_UNAVAILABLE (the 6.3.1 meanings): a reject, a warning, or a margin or
   commission above the one the Validator computed is PREVIEW_REFUSED; no answer, a
   timeout, an error, an empty OrderState or a NaN is PREVIEW_UNAVAILABLE. The
   comparison uses the margin rules 4d computes (IB-5; the account's margin method
   is not published, IB-6), and the broker's figure decides (G9). Every margin and
   commission figure leaves the tool as a Decimal string with its currency (G1).
4. On live, ibgw-read is a read-only API session; whether IBKR accepts whatIf there
   is unknown. If it refuses (ib_async's error table names code 321 for a request
   refused on a read-only API), every live entry refuses PREVIEW_UNAVAILABLE. Never
   turn read-only off and never route the WhatIf through ibkr-orders to work around
   it; record it as a gap for Step 13a in the implementation note.
5. The WhatIf tool counts against the 5b pacing gate like any other read.

Tests: cassette tests (5a's harness, values synthetic) for a WhatIf with margin and
commission, margin above the computed one, commission above the computed one, empty,
NaN, error, timeout, error 321 and warning; a test that a placeOrder without
whatIf=true is refused by the read service; a test that the order service (5c)
never sends whatIf=true and the read service never sends whatIf=false; a
Validator test that each refusal reaches the Verdict as PREVIEW_REFUSED or
PREVIEW_UNAVAILABLE, and that an exit path never calls the tool. Money-path, never
quarantined (G51). No test calls IBKR (G49).

Deliver per the Definition of done. This step is Significant (it changes the
Validator's checks and adds a write-capable call to a read service). The PR carries
a rollback plan and a risk assessment.
```

**Hardening.**

- [ ] The read service refuses any placeOrder without `whatIf=true`, proved by a test;
      the WhatIf never goes through `ibkr-orders`.
- [ ] WhatIf error, empty, NaN or warning refuses the entry; exits never call it.
- [ ] A margin or commission above the computed one is `PREVIEW_REFUSED`; no answer is
      `PREVIEW_UNAVAILABLE`.
- [ ] `whatIf=true` and a real order cannot be confused, proved both ways.
- [ ] A refused live WhatIf on the read-only session leaves live entries refused
      `PREVIEW_UNAVAILABLE`, recorded as a gap for Step 13a.
- [ ] WhatIf answers stay in the `src=ibkr` partition.

**Exit.** A paper entry is signed only after a WhatIf on the whole combination answered
on the read service, and every WhatIf failure refuses the entry and never an exit.

### Step 5d — IBKR reconciler

**Goal.** Compare the journal and the ledger with what IBKR holds, on connect, after
each restart and on a timer, and stop new risk the moment they disagree.

**Depends on.** 5c2. **Change class.** Significant. **Open decisions.** OD-12 (default:
never exercise), OD-06 (default, applied at IBKR).

```text
You are implementing Step 5d of the granivan roadmap: IBKR reconciler.

Read first: CLAUDE.md; services/executor/CLAUDE.md; py/broker_ibkr/CLAUDE.md;
docs/roadmap/02-architecture.md sections 4.8 (RECONCILED_PRESENT,
RECONCILED_ABSENT, UNKNOWN), 5.3 to 5.5, 6.4.5 (one working exit per structure),
6.4.6 (Reconciler), 11 (G1, G7, G8, G10, G11, G29, G38); 01-facts.md IB-12,
IB-18, IB-19, MK-1, MH-25; OD-06, OD-12; the
1e2 Reconciler v0 and the fake broker faults of 1a; inflect-compliance
src/lib/agentic/managed-agents/definition.ts, cleanup.ts, session-ledger.ts,
src/app-layer/usecases/identity-account-protection.ts,
external-write-reconcile.ts and identity-disable-account.ts (reconcileStrandedWrite)
(read only); HKUDS/Vibe-Trading agent/src/live/runtime/reconcile.py (MIT, idea);
nautilus_trader's reconciliation fixture list (LGPL, ideas only, copy nothing);
csingley/ibflex (MIT) for Flex XML.

Before you change anything, check that Reconciler v0 does contract-net first and
structure attribution second, that the journal has RECONCILED_PRESENT and
RECONCILED_ABSENT, that ADOPT_POSITION is an owner-signed command, and that the
4f expiry calendar is readable. If one differs, stop and report.

Order-path rules: the reconciler sends no new order. Its only writes are a cancel
of an order it can name by a recorded id, and the repair of a missing
profit-take, which is an exit: limit only, one sender (the Executor's lease),
sealed before send, and never blocked by entry gates. An UNKNOWN is never retried
and never aged out. A break sets REDUCING and FROZEN on the structure; a typed
broker event sets REDUCING, FROZEN and a page; only the owner sets HALTED, and
only the owner's signed ADOPT_POSITION adopts a position (G10).

Licence: positions and executions are the owner's account records; any price in
them used to repair an exit is class IBKR and stays in the src=ibkr partition.

1. Extend the 1e2 Reconciler v0 in services/executor. Its broker reads go through
   ibkr-orders-<b> (section 3.2: the Executor reaches no other IBKR service); add
   the read tools there. Run on connect, after every gateway restart and on a
   timer: positions, open orders (reqOpenOrders), completed orders
   (reqCompletedOrders), executions (reqExecutions), all on the master API client
   id 5a configured, so orders of every client are seen. If 5a set the order
   clientId equal to the master client id, read on that session. If 5a set them
   apart, ibkr-orders-<b> holds a second session on the master client id, and a
   guard in the service refuses any placeOrder, modify or cancel on it. If the 5a
   fact file shows the master client id does not see another clientId's orders,
   stop and report.
2. Deduplicate executions by execId root and apply corrections. Process fills
   before orders. Book a BAG execution per leg. Match a commission report that
   arrives after its execution by execId. Cumulative filled quantity may only grow;
   a report that would shrink it is a break.
3. Keep an untracked broker orders list. An order with no orderRef in the
   journal is never adopted and never cancelled by guess; it pages.
4. Contract-net first, then structure attribution. A leg imbalance inside
   leg_skew_s (policy key, start 10 s) is IN_FLIGHT, not a break. A break sets
   REDUCING and FROZEN on the structures it touches; if attribution to structures
   fails, every structure at that venue is FROZEN (section 5.5).
5. RECONCILED_ABSENT only by the rule of section 4.8: two lookups by orderRef
   across open, completed and executions; the second at least 60 s after the send
   attempt and after a fresh connect; positions unchanged. Otherwise the order
   stays UNKNOWN. An UNKNOWN older than one gateway restart is resolved from the
   Flex statement or by the owner (OD-06), never by time.
6. One working exit per structure (G38): more than one is a break. A structure
   with no resting profit-take gets it repaired, through the Executor.
7. Compare resting exits with what was sent (price, quantity, legs, OCA group). A
   drift sets REDUCING and FROZEN, never a halt.
8. Flex as a slow cross-check, async, with Decimal amounts, each with the currency
   the statement gives (G1). Parse the XML with csingley/ibflex pinned to one exact
   version, or a rewrite of it; no float survives the parse. The Flex query runs in ibkr-orders-<b> (VAULT; it
   reaches the broker only, through its egress allowlist, G29), never in the
   Executor, which has no internet egress. The Flex token is a secret file of that
   service only (MH-25), never an environment variable, a log or a prompt.
9. No automated exercise or lapse (OD-12). Typed broker events (assignment,
   exercise, expiry activity, auto-liquidation, an administrative order) are
   explained changes with their activity id and a trigger: REDUCING, FROZEN on that
   structure and a PAGE (section 5.5). A position change with no such event is a
   break.
10. The expiry sweep (the reconcileStrandedWrite pattern): after an expiry, prove
   that every DAY order and every expiring leg of the structure is gone, by broker
   evidence; otherwise escalate as a break. Never adopt a broker position.

Tests: cassette tests (5a's harness, values synthetic) and Executor tests with
real Postgres and the fake broker's ibkr personality faults: leg B 8 s after leg A
is IN_FLIGHT; an
order not found for 20 s never reaches ABSENT; a duplicate execution counts once; a
correction replaces; two structures sharing a contract; an untracked order pages;
the final position is flat and never reversed; leg B 12 s after leg A is a
break; a typed expiry or liquidation event (IB-19) sets REDUCING, FROZEN and a
page; a position change with no typed event is a break; a failed attribution freezes
every structure at the venue; an out-of-order fill, a late fill after a cancel, a
terminal status before its fills and a late commission report each book once; a BAG
execution books per leg; an expired leg still listed after expiry escalates; an
UNKNOWN 7 days old is still UNKNOWN. Money-path, never quarantined
(G51). No test calls IBKR (G49).

Deliver per the Definition of done. This step is Significant (it decides when the
system believes an order is gone). The PR carries a rollback plan and a risk
assessment.
```

**Hardening.**

- [ ] All reads run on the master API client id.
- [ ] A duplicate or corrected execution changes the position once, proved on a cassette.
- [ ] Leg skew inside `leg_skew_s` is IN_FLIGHT; outside it, a break.
- [ ] RECONCILED_ABSENT needs both lookups, 60 s, a fresh connect and unchanged
      positions; an order not found for 20 s stays UNKNOWN.
- [ ] No UNKNOWN changes state by age alone.
- [ ] An untracked order is listed and paged, never adopted or cancelled.
- [ ] A missing profit-take is repaired through the Executor as an exit.
- [ ] A second working exit on a structure is a break.
- [ ] No code path exercises or lapses an option.
- [ ] The Flex query runs in the order service, its token is a secret file of that
      service only, and every Flex amount is a Decimal with its currency.
- [ ] A typed broker event (assignment, expiry, liquidation) sets REDUCING, FROZEN and a
      page, and is recorded as an explained change.
- [ ] A break sets REDUCING and FROZEN; nothing in this step sets HALTED.
- [ ] A position change with no typed broker event is a break; a failed attribution
      freezes every structure at the venue.
- [ ] Out-of-order fills, late fills after a cancel, terminal status before fills and
      late commission reports each book once, proved on fixtures.
- [ ] The expiry sweep proves every DAY order and expiring leg gone, or escalates.

**Exit.** The reconciler runs on connect, restart and timer on IBKR paper, every fault of
the fake broker's ibkr personality ends in the named state, and no position is adopted
without the owner.

### Step 5e — Entry supervision

**Goal.** Keep a resting entry inside its ticket and its budgets while it works: modify
it in place within the reprice budget, and never chase.

**Depends on.** 5d. **Change class.** Significant. **Open decisions.** none (OD-05 and
the reprice budget come from 4b2).

```text
You are implementing Step 5e of the granivan roadmap: Entry supervision.

Read first: CLAUDE.md; services/executor/CLAUDE.md; docs/roadmap/02-architecture.md
sections 6.3 (the meters), 6.3.1 (ORDER_METER_LIMIT, OER_LIMIT, HARD_CAP_EXCEEDED, LIMIT_OUTSIDE_BAND,
GATEWAY_RESTART_WINDOW, QUOTE_STALE, OUTSIDE_WINDOW), 4.12 (ticket), 6.4.1 to 6.4.4,
11; 01-facts.md IB-17, MK-7, MK-20, AL-20, DT-11, RG-5; the 4b2 meters and
reprice budget; the 4c hard caps; the 5c and 5d notes.

Before you change anything, check that 4b2 keeps two meters: the order meter,
which counts every submitted option order and every replace as one, across all
venues (section 6.3; a modify at IBKR is a replace), and the OER meter, which
counts a modify as one action and a cancel plus replace as two (IB-17); that both
limits are policy keys (order meter starting at 100 a day on the calendar-month
average, OER starting at 15 per day and rolling 20 days); that the reprice budget
is 3 per window, that one entry
attempt per window per strategy instance is enforced, and that 5c can modify a
resting BAG. If one differs, stop and report.

Order-path rules: limit orders only, never market. One sender (the Executor's
lease). Every modify is sealed and journalled (MODIFY_ATTEMPTED) before it is
sent. An UNKNOWN is never retried. Exits are never blocked by any entry rule in
this step. Fail closed for new risk: when in doubt, cancel the entry, never
widen it. A meter or OER breach refuses further entry work; a gateway down sets
REDUCING; only the owner sets HALTED.

Licence: the quotes used to reprice are class IBKR, used only for this order and
stored in its record in the src=ibkr partition.

1. In services/executor, reprice a resting entry by modify at IBKR, through the
   replace tool of ibkr-orders-<b> (5c). Use cancel plus replace only where
   modify is unavailable, and only after the cancel is confirmed by a status
   (never by an error code) and the filled quantity is read as valid; send at most
   one replacement per cancel; count it as two.
2. Spend at most the reprice budget of 4b2 (3 per window) and make one entry
   attempt per window per strategy instance. When the budget is spent, cancel.
3. Never widen past the ticket's net limit or worst acceptable price. Never flip a
   credit to a debit. Never go below the ticket's minimum-credit floor. Never send
   a market order. Every new price comes from a fresh VenueQuote on the order
   session (QUOTE_STALE, LIMIT_OUTSIDE_BAND otherwise) and lies on the 2d tick.
4. Refuse an entry modify with ORDER_METER_LIMIT or OER_LIMIT at their policy
   keys (IBKR calls an OER above 20 excessive, IB-17; the meter keeps far under the
   390 line of MK-20, counted across Alpaca and IBKR). Orders with `origin=owner`
   (D52) and exits count on both meters like every other order (G45). Section 6.3.1 lists only the
   validator as raiser of these two codes; raise them in the Executor too and name
   the difference in the PR body.
5. An entry never rests past its entry window: at the end of the window on the
   session table, a working entry is cancelled (cancel by recorded id, confirmed by
   a status). An entry is never sent as GTC. No pattern of place-and-cancel is
   used to probe the book (RG-5).
6. Refuse any entry modify inside GATEWAY_RESTART_WINDOW; cancel instead if the
   window would be crossed.
7. A fill during a modify is reconciled by 5d, not inferred here.

Tests: Executor tests with real Postgres and the fake broker's ibkr personality,
and cassette tests (5a's harness), for each "never" rule, the budget, the meter, OER
counting (modify 1, cancel plus replace 2), order-meter counting (every
submission and replace 1, across venues), end-of-window cancel, restart-window
cancel, a modify whose
outcome is unknown (UNKNOWN, no retry). Money-path, never quarantined (G51). No
test calls IBKR (G49).

Deliver per the Definition of done. This step is Significant (it changes live order
prices on the order path). The PR carries a rollback plan and a risk assessment.
```

**Hardening.**

- [ ] Modify is used where available; cancel plus replace only after a confirmed cancel.
- [ ] No modify widens past the ticket, flips credit to debit, or goes under the floor.
- [ ] The reprice budget and one attempt per window are enforced, then the entry is
      cancelled.
- [ ] OER counts modify as 1 and cancel plus replace as 2; the order meter counts every
      submission and every replace as 1, across venues.
- [ ] Every reprice comes from a fresh VenueQuote and lies on the tick, inside the
      ticket's net limit and worst acceptable price.
- [ ] A working entry is cancelled at the end of its entry window; no entry is GTC.
- [ ] `ORDER_METER_LIMIT` and `OER_LIMIT` refuse entry work and never refuse an exit.
- [ ] No entry modify is sent inside `GATEWAY_RESTART_WINDOW`.
- [ ] A modify with an unknown outcome is UNKNOWN and is not retried.

**Exit.** A resting entry on IBKR paper is repriced only by modify inside its budget and
ticket, and is cancelled rather than chased.

### Step 5e2 — Exit supervision

**Goal.** Close a structure at IBKR by walking the exit price ladder, with one working
exit per structure, and never let an entry rule or a meter stop an exit.

**Depends on.** 5e. **Change class.** Significant. **Open decisions.** OD-58 (default: no
combination stops; this step places none).

```text
You are implementing Step 5e2 of the granivan roadmap: Exit supervision.

Read first: CLAUDE.md; services/executor/CLAUDE.md; docs/roadmap/02-architecture.md
sections 4.7 (ExitIntent), 4.9 (VenueQuote), 6.3.1 (EXIT_* codes, EXIT_NO_VENUE_QUOTE, TRADING_STATE_FORBIDS), 6.4.5 (exits), 6.4.3 (restart
window), 11 (G5, G7, G8, G11, G38); 01-facts.md IB-17, IB-19, MK-1, MK-7, MK-16;
OD-58, OD-12; the 1g2 ExitIntent and exit ladder; the 4f expiry calendar; the
5c, 5d and 5e notes.

Before you change anything, check that ExitIntent carries the structure, the
reason and the FLATTEN flag; that exit_step_s and exit_max_min are policy keys;
that 5d keeps one working exit per structure; and that the profit-take rests in
an OCA group. If one differs, stop and report.

Order-path rules: limit orders only, never market (G5). One sender. Every exit
order and modify is sealed and journalled before it is sent. An UNKNOWN is never
retried. Exits are never blocked by entry gates: the reprice budget, the minimum
credit floor, "never flip credit to debit", the WhatIf gate, the order meter and
OER never refuse an exit (exits still count on the meter). Fail closed for new
risk only: an exit is reduced risk. No fresh VenueQuote means no send, a PAGE
(EXIT_NO_VENUE_QUOTE), and the profit-take stays. A failed exit sets REDUCING and
FROZEN on the structure; only the owner sets HALTED.

Licence: VenueQuote values are class IBKR, used only to price this exit, stored
in its record in the src=ibkr partition.

Extend the 1g2 exit ladder and the Executor's exit checks where 1g2 put them, and
name each file you change in the PR body. Exits reach IBKR through ibkr-orders-<b>
(5c); this step adds no new broker tool.

1. Check before any exit (section 6.4.5), each failure refused with its code and a
   PAGE, never falling back to the Validator: reconciled within
   exit_recon_max_age_s (EXIT_RECON_STALE); the structure not FROZEN
   (EXIT_STRUCTURE_FROZEN) and neither it nor its entry UNKNOWN
   (EXIT_STRUCTURE_UNKNOWN); legs exactly the reconciled open legs, ratio kept, with
   openClose=C (EXIT_LEGS_MISMATCH); quantity at most reconciled open minus every
   working close (EXIT_QUANTITY_EXCEEDS_OPEN); a limit inside the exit price policy
   (EXIT_PRICE_OUTSIDE_POLICY); section 5.4 allows it (TRADING_STATE_FORBIDS).
   Exit quantity follows the reconciled fill, never the ticket.
2. One working exit per structure (G38). A code exit modifies the resting
   profit-take in place; all exits of a structure share one OCA group. Where modify
   is unavailable, cancel and wait for the cancel to be confirmed by a status
   before sending; a cancel refused because the order filled ends the exit. Another
   working exit that can be neither modified nor confirmed cancelled refuses
   EXIT_WORKING_EXIT_EXISTS and pages.
3. The ladder: start at the combination mid from a fresh VenueQuote, step one
   tick toward the natural every exit_step_s, reach the natural by exit_max_min.
   Never pay more than the width for a credit spread; never accept below zero for
   a debit spread.
4. A ladder that reaches the natural without a fill rests there (FLATTEN: at
   most natural plus 2 ticks) and pages; it never goes further and never becomes
   a market order.
5. Expiry day: the 4f calendar gives the last time an expiring XSP series trades
   (16:00 ET, MK-1; earlier on a half day per 2d). A loss or time exit on an
   expiring structure starts early enough to reach the natural before IB-19's
   expiration liquidations (about 2 hours before the close) and before that last
   time; if it cannot, it pages. Nothing exercises or lapses an option (OD-12).
   Section 6.4.5 also has the heartbeat PAGE every 30 minutes from the second
   trading day before expiry while an XSP structure is open (section 18); check it
   reads IBKR structures, and if the heartbeat of the code as built does not, name
   it in the PR body as a gap for Phase 7.
6. FLATTEN: exit_max_min=5, and natural plus 2 ticks on the second confirmation.
7. outsideRth=false on every exit.
8. Inside GATEWAY_RESTART_WINDOW: send nothing, keep the profit-take, page if a
   step was due, resume after the restart once 5d has reconciled.
9. Place no combination stop (OD-58). Record nothing about stops here.
10. A profit-take that fills during a loss exit's modify, or during its cancel
   where modify is unavailable, is reconciled by 5d; the ladder stops on the first
   fill status, and no replacement is sent after a cancel refused for a fill.

Tests, on the replay Clock with real Postgres and the fake broker's ibkr
personality: ladder steps by tick and time; caps at width and zero; FLATTEN; no
VenueQuote pages and keeps the profit-take; meter at its limit still sends the
exit; one OCA group; quantity never above open minus working; profit-take fill
mid-exit ends flat, never reversed, both during a modify and during a cancel; each
EXIT_* refusal with its page; a ladder at the natural with no fill rests and
pages; an expiring structure's exit starts before the 4f deadline; every ladder
price is on the 2d tick and never past the width or zero. Money-path, never
quarantined (G51). No test calls IBKR (G49).

Deliver per the Definition of done. This step is Significant (it closes real
positions at IBKR). The PR carries a rollback plan and a risk assessment.
```

**Hardening.**

- [ ] No entry rule, meter, OER or WhatIf refuses an exit; a test proves each one.
- [ ] Exactly one working exit per structure, modified in place, in one OCA group.
- [ ] The ladder never pays more than the width (credit) and never accepts below zero
      (debit).
- [ ] FLATTEN reaches the natural in 5 minutes and natural plus 2 ticks on the second
      confirmation.
- [ ] A ladder at its end rests and pages; it never steps past the natural (FLATTEN:
      plus 2 ticks) and never becomes a market order.
- [ ] An exit on an expiring structure starts before the 4f deadline, or pages.
- [ ] No VenueQuote: no send, `EXIT_NO_VENUE_QUOTE` page, profit-take kept.
- [ ] Exit quantity never exceeds reconciled open minus working closes.
- [ ] `outsideRth=false` on every exit.
- [ ] No combination stop is placed.
- [ ] A profit-take fill during a loss exit's modify or cancel ends flat, never
      reversed; no replacement follows a cancel refused for a fill.
- [ ] Each failed exit check refuses with its `EXIT_*` code and pages, and never falls
      back to the Validator.

**Exit.** On IBKR paper an exit walks the ladder to a fill with one working exit per
structure, and no entry gate or meter has refused it.

### Step 5f — Live and paper binding

**Goal.** Make it impossible for a paper binding to reach the live account, or the live
binding to send a request type that has not first succeeded on paper.

**Depends on.** 5e2. **Change class.** Significant. **Open decisions.** OD-89 (default
may ship: no).

```text
Do not start until the owner has answered OD-89.

You are implementing Step 5f of the granivan roadmap: Live and paper binding.

Read first: CLAUDE.md; services/executor/CLAUDE.md; py/broker_ibkr/CLAUDE.md;
docs/roadmap/02-architecture.md sections 3 (bindings, keys), 5.1, 5.3 to 5.5, 6.4.1, 11 (G11, G37, G39, G40, G41),
14 (paper login weakness), 15, 4.16 (owner command); 01-facts.md MH-13, MH-25; OD-54,
OD-63, OD-89 and the owner's answer; the 5a note; the 4h owner-signature library and
owner_command flow; inflect-compliance
src/app-layer/integrations/identity-writer-factory.ts,
identity-write-readiness.ts, src/lib/agentic/integration-passport.ts,
integration-passport-drift.ts and src/app-layer/usecases/identity-write-target.ts
(read only).

Before you change anything, check that each service reads its binding from
configuration, that the 5a health check reports the account id, and that the
trading state has a per-account scope. If one differs, stop and report.

Order-path rules: limit orders only; one sender per binding; seal before send;
UNKNOWN never retried; exits never blocked by entry gates, including the live
gate below, which applies to request types never sent before, not to exits of a
type already proved. Fail closed for new risk: an unknown binding answer is
"no". A binding mismatch sets REDUCING on the account and pages; only the owner
sets HALTED. A session connected to the wrong account refuses EVERY send on that
session, exits included: an exit sent to the wrong account opens a position, it
does not close one. That is a session check, not an entry gate (G11 is not
broken). Section 6.3.1 has no code for it; add one (a new refusal gets a new
code) and name it in the PR body.

1. Build the order service through a factory with a positive allowlist of
   bindings: paper and live. Anything else does not construct.
2. At session start and on every reconnect, check: the configured account is in
   managedAccounts; managedAccounts holds only that account; the endpoint, the
   account id hash, the binding and the Mandate version match what was
   recorded. A mismatch sets REDUCING and pages.
3. The live account id is kept in an owner-only file outside the repo: a
   Compose secret file (MH-25, mode 0400, section 3.3) mounted only into the live
   services that must compare it (executor-live, validator-live,
   ibkr-orders-live, ibkr-read-live; OD-93). The paper stack never holds it (G41).
   Outside that file it appears only where the owner's OD-89 answer puts it (in
   `granivan_live` under (a), as a keyed hash under (b), nowhere under (c)). Logs
   and records carry its hash, never the id, plain or keyed as OD-89 says; every
   other role sees the alias (G37). Build to the owner's answer. Phase 0 kept the
   `broker_account_number` column of Step 0c and wrote no LIVE account row.
4. Paper detection: each binding compares managedAccounts with its own configured
   account id; the paper binding refuses any account other than its paper id, and
   the live binding refuses any account other than its live id. Do not detect
   paper by an account-id prefix unless a fact file records that rule.
5. The live gate: a request type (entry, modify, cancel, exit modify, profit-take,
   WhatIf) is locked on live until the same type has succeeded on paper. The live
   stack cannot read the paper database (G41, OD-54), so the proof reaches live as
   a signed object: the list of proved request types with the paper ledger
   references, signed by the owner and verified by the live Executor (G39).
   Opening a type is a widening: a fresh owner signature and the widening hold
   (G40, OD-63). No agent and no code path opens a type by itself. Unknown
   readiness is locked, never open. Closing a type is a narrowing and needs only a
   session. No earlier step builds this object. Build it here as a new owner
   command type on the 4h owner-signature library in packages/core and the
   section 4.16 flow: the desk shows the proved types with their paper
   ledger references, the owner signs the canonical JSON for binding live, the
   desk carries the bytes, executor-live verifies them and writes what it verified
   to its ledger. Until 4h's verifier and the flow carry it, every type stays
   locked. If the 4h library cannot take a new command type without a change to
   how it verifies a signature, stop and report. Never read the paper database
   from live.
6. The paper weakness of section 14 stays written: paper uses one username for
   read and write. Do not claim read-only separation on paper.
7. Write the binding rules into py/broker_ibkr/CLAUDE.md.
8. Which strategy the paper cycle runs. Until now the worker's paper cycle ran the
   Step 1c SPY skeleton at Alpaca. Make the worker run every strategy version that
   the signed paper Mandate's scope names, at the venue the scope names (Step 4c
   holds the list). The XSP rules twin of Step 3c at IBKR paper runs once the owner
   signs a paper Mandate that names it; that signature is the owner's widening, not
   this step's. The skeleton keeps running only while a Mandate names it. A strategy
   version the scope does not name produces no Proposal, and a test proves it. No
   other step makes this change: 3c built the twin without wiring it, and
   5H-evidence trades it.

Tests: a wrong account, a second account in managedAccounts, a paper id on live,
a live id on paper, an unlisted binding, a request type never seen on paper, an
unknown readiness answer, an exit refused on a wrong-account session, a proof
list without a valid owner signature (reads as all locked), a live process that
tries to open the paper database (refused). Money-path, never quarantined (G51). No test calls IBKR
(G49).

Deliver per the Definition of done. This step is Significant (it guards the live
account). The PR carries a rollback plan and a risk assessment.
```

**Hardening.**

- [ ] An unlisted binding does not construct.
- [ ] The account must be the only entry in `managedAccounts`.
- [ ] Paper and live cross-sends are refused both ways, exits included.
- [ ] The live account id is in an owner-only secret file mounted only into the live
      services that compare it, and appears elsewhere only where the OD-89 answer puts
      it; the paper stack never holds it.
- [ ] A request type unproved on paper is refused on live; unknown is refused.
- [ ] Opening a request type on live needs a verified owner signature and the hold;
      the live stack never reads the paper database.
- [ ] A mismatch at session start sets REDUCING and pages; nothing sets HALTED.
- [ ] The paper one-username weakness is stated in `CLAUDE.md`.

**Exit.** Paper cannot reach live, live accepts only request types proved on paper, and
the binding rules are written where the next agent reads them.

### Step 5H-review — Hardening review of Phase 5

**Goal.** Measure on IBKR paper what Phase 5 assumed, and break the IBKR path on purpose
to show that each failure ends in the named state.

**Depends on.** 5f. **Change class.** Significant. **Blocks.** 5H-evidence, 6R, and the
paper soak (Phase 7).

```text
You are implementing Step 5H-review of the granivan roadmap: Hardening review of
Phase 5.

Read first: CLAUDE.md; every Phase 5 implementation note; docs/roadmap/02-architecture.md
sections 4.8, 4.9, 5.3 to 5.5, 6.3.1, 6.4.1 to 6.4.6, 11, 13.6, 14, 16; 01-facts.md IB-14,
IB-15, IB-16, IB-17, IB-19, IB-30, IB-32, MK-1, MK-2, MK-3, MK-7, MK-16; OD-58,
OD-60; the 5a0 fact files.

Before you change anything, check that 5a to 5f (5a2 and 5c2 included) are merged, that the paper
binding is healthy, that the paper account is flat, and that the probe scripts
refuse a non-paper account. If one differs, stop and report.

Rules for every probe and drill: paper only; one lot; limit orders only; one
sender; seal before send; an UNKNOWN is never retried; exits are never blocked
by entry gates. Every probe is run by hand or by a scheduled paper job, never in
CI (G49), and every result is a fact file. IBKR quotes are class IBKR and stay in
the src=ibkr partition; fact files carry outcomes, codes and counts only.

Part 1 — Probes. Record each as docs/facts/<YYYY-MM-DD>-<slug>.md:
1. Combination acceptance for XSP (and SPX if OD-60 points there), with codes. If
   SPX: use the PM-settled weekday series (SPXW, MK-3), never the AM-settled
   monthly (MK-2), whose trading ends the business day before expiry.
2. Tick increments accepted and refused, with codes.
3. WhatIf on combinations: what it returns, how often it is empty or errors.
4. GTC profit-take: it rests overnight and across a restart.
5. Expiry behaviour of an XSP spread held to the last day: which typed broker
   event arrives, when, and with what cash amount and currency. No exercise or
   lapse request is sent (OD-12).
6. Combination stop behaviour: record what paper does. STP LMT only, with the
   limit at most the width; never a plain STP, which becomes a market order on
   trigger (G5). Cancel it at the end of the probe. Do not decide; OD-58 is
   decided on live one-lot evidence in 13H-evidence. The production code places
   no stop (5e2).
7. An order sent, then the gateway restarted: resolved by orderRef.
8. An order sent before 23:59 ET, resolved after midnight.
9. Observed leg skew of filled combinations; compare with leg_skew_s.
10. A restart with a resting profit-take, then a modify of it.
11. Measured pacing limits; replace the PACING_* constants marked unmeasured.
    Approach each limit in steps and stop at the first IBKR pacing error; never
    run this probe while a paper order is working.
12. Order precautions (IB-16): with the presets 5a chose, a one-lot exit at the
    FLATTEN price (natural plus 2 ticks) raises no precaution warning. If it does,
    that is a fix (change the preset) or a named blocker, because an exit must
    never wait on a warning.

Part 2 — Drills. For each: the trigger, the expected state, the observed state.
1. Gateway restart mid-order: an order whose SEND_ATTEMPTED was committed ends
   UNKNOWN until 5d's evidence rule resolves it; one without it is refused and
   never sent; never a retry.
2. Two-factor not answered by 19:45 ET Sunday: REDUCING at the venue, page. If
   the 5a0 fact says the paper username asks no two-factor, run it on the replay
   Clock with the fake broker's ibkr personality and say so in the report; a
   live username is never left unanswered on purpose.
3. Pacing violation: refused before IBKR errors; no session loss.
4. Duplicate execution reports: the position changes once.
5. The read-only username logged out while the order username is live. Paper has
   one username (section 14), so run it on the fake broker's ibkr personality
   wired as the live binding (separate read and order sessions), and by hand on
   the live gateways with no order sent. Expected: the read side fails closed:
   REDUCING at the venue (section 5.5); the Validator's re-read refuses entries with
   BROKER_READ_FAILED; exits
   still price from the order session. The Observer reads no IBKR data (D39), so
   its snapshot is not affected.
6. A profit-take fills during a loss exit's modify, and (on the fake broker's ibkr
   personality with modify switched off) during its cancel: flat, never reversed,
   and no replacement is sent after a cancel refused for a fill.
7. The live account id placed in the paper binding's configuration (and a
   second account in managedAccounts): every send on that session is refused,
   exits included, REDUCING and a page.
8. A second Executor started against the same binding: LEASE_NOT_HELD, the order
   service drops the second client, nothing is sent twice.
9. An exit step falls due inside GATEWAY_RESTART_WINDOW: nothing is sent, the
   profit-take rests, a page; the ladder resumes after 5d reconciles.
10. A WhatIf call whose whatIf flag is cleared by a fault injection: the read
    service refuses it; no order reaches paper.

Part 3 — Review. Write docs/hardening/phase-5.md: each hardening item of 5a to
5f (5a2 and 5c2 included) with its proof, each probe fact, each drill result, every gap with an owner
and a step. A drill that ends in the wrong state is a fix in this PR or a named
blocker, never a note.

Tests: the regression tests each drill adds, as cassettes (5a's harness, values
synthetic) or fake-broker tests. The probe sub-commands are added to the 5a0 probe
script and run by hand; no test imports them. Money-path, never quarantined (G51).
No test calls IBKR (G49).

Deliver per the Definition of done. This step is Significant (it may change
order-path code to fix what the drills find). The PR carries a rollback plan and
a risk assessment.
```

**Drills.**

- [ ] Gateway restart mid-order ends in UNKNOWN (send attempted) or a refusal with no
      send, never a second send.
- [ ] Two-factor not answered sets REDUCING at the venue and pages again.
- [ ] A pacing breach is refused locally before IBKR answers 100 or 162.
- [ ] Duplicate execution reports change the position once.
- [ ] Read-only username logged out: REDUCING at the venue, entries refused with
      `BROKER_READ_FAILED`; exits still price from the order session.
- [ ] Profit-take fill during a loss exit's modify or cancel ends flat, never
      reversed.
- [ ] A wrong account on a session refuses every send, exits included.
- [ ] A second Executor sends nothing (`LEASE_NOT_HELD`).
- [ ] An exit due inside the restart window pages and sends nothing.
- [ ] A cleared whatIf flag never reaches paper as an order.
- [ ] Each of the 12 probes has a fact file; the combination stop probe used STP LMT
      only and is recorded, not decided.
- [ ] No precaution warning stops a one-lot FLATTEN exit, or a blocker is named.
- [ ] The `PACING_*` constants carry measured values.

**Exit.** Every probe is a fact, every drill ended in its named state (or the fix is
merged), and `docs/hardening/phase-5.md` lists every gap with an owner.

### Step 5H-evidence — Operational evidence of Phase 5

**Goal.** Show 10 trading days of IBKR paper trading inside every budget with zero
reconciliation breaks, before the soak starts.

**Depends on.** 5H-review. **Change class.** Standard. **Must close before.** the paper
soak starts (7H-evidence).

```text
Do not start until the owner has answered OD-60.

You are implementing Step 5H-evidence of the granivan roadmap: Operational
evidence of Phase 5.

Read first: CLAUDE.md; docs/hardening/phase-5.md; docs/roadmap/02-architecture.md
sections 4.9, 5.3 to 5.5, 6.3, 6.3.1, 6.4, 13.5; 01-facts.md IB-17, IB-32, IB-36, MK-20; the
OD-60 answer in docs/decisions/OD-60.md.

Before you change anything, check that 5H-review is merged with no open blocker,
that the instrument named by OD-60 (XSP, or SPX at its complex ticks) is the one
the strategy version trades, that the paper Mandate in force lists venue ibkr,
binding paper and that instrument (if it does not, stop and ask the owner for a
signed Mandate revision; never edit it), that you can record the paper image
digests at the start of the count (a change restarts it, G42), and that the order
meter, OER and pacing
counters are written daily. If one differs, stop and report.

Rules: paper only, one-lot structures under the Mandate, limit orders only, one
sender, seal before send, UNKNOWN never retried, exits never blocked by entry
gates. No code change in this step. A merge that changes a soak-frozen component
(G42), the gateway image digest or the gateway configuration restarts the 10-day
count. The paper binding's authority is moved only by the owner's signed ladder
commands, one rung at a time with the dwell and the hold (section 5.1, OD-63);
this step never moves it and never edits the Mandate. If OD-60 picks SPX, it
trades the PM-settled SPXW series (MK-3) under the same signed Mandate: if its
hard caps refuse a one-lot SPX structure, that is a refusal to report, and any
change to the paper Mandate is the owner's signed widening, never this step's.
The states stay as built: a reconciliation break or an UNKNOWN sets REDUCING and
FROZEN on the structure; a gateway down or a missed weekly login sets REDUCING at
the venue; a broker event sets REDUCING, FROZEN and a page. Only the owner sets
HALTED, and only the owner adopts a position. You never clear a state to keep the
count going.

Licence: IBKR quotes stay class IBKR in the src=ibkr partition. The daily table
and the fact files carry counts, codes and states only, never a price.

Part 1 — Run. Trade the rules twin on IBKR paper for 10 trading days on the
OD-60 instrument, unattended except for the weekly login.

Part 2 — Measure, each day: reconciliation breaks (target zero); UNKNOWN orders
and how each was resolved; order meter against its policy key (starting at 100 a
day, calendar-month average, both venues) and the 390 line (MK-20); OER per day
and on the rolling 20 days against its policy key (starting at 15); pacing
refusals and any IBKR pacing error; two-factor prompts; restart-window refusals;
commissions against IB-36 (paper commissions may be simulated: record the
difference, do not tune the fee table from paper); entries cancelled at the end
of their window; exits that reached the end of their ladder without a fill.

Part 3 — Report. Write the 10 days into docs/hardening/phase-5.md with the
daily table, and each measured number as a fact file. A break, an IBKR pacing
error or a budget breach resets the count to zero. A day the system spent in
REDUCING counts only if the cause is recorded and was a planned outage (the
daily restart, the weekly login slot). If the 10 days do not come, report the
reason and the blocking step; do not shorten the window.

Tests: none new. Run the full suite before starting the count.

Deliver per the Definition of done. This step is Standard (it records evidence and
changes no code).
```

**Operational evidence.**

- [ ] 10 consecutive IBKR paper trading days on the OD-60 instrument.
- [ ] Zero reconciliation breaks.
- [ ] Every UNKNOWN resolved by the section 4.8 rule, Flex or the owner, never by age.
- [ ] Order meter within 100 a day monthly average and far under 390 (MK-20).
- [ ] OER within its policy key (starting at 15) every day and on the rolling 20 days.
- [ ] No IBKR pacing error; local pacing refusals counted.
- [ ] Two-factor prompts per week recorded as a fact.
- [ ] No merge into any soak-frozen component (G42), and no change of the gateway image
      digest or configuration, during the 10 days.
- [ ] The paper authority rung and the Mandate were changed only by signed owner
      commands, each recorded in the ledger.
- [ ] Every UNKNOWN in the window is listed with its resolution; none was cleared to keep
      the count.

**Exit.** The 10-day table in `docs/hardening/phase-5.md` shows zero breaks and every
budget met, and the soak may start on IBKR paper.
