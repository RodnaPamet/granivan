# Phase 4 — Validator, Mandate and owner signing

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 1 built a thin Validator and Executor that prove the order path works. This phase makes GATE (the Validator) the full rule engine of `02-architecture.md` §6.3: every limit, every refusal code, every check run on every Proposal. It adds the signed Mandate (§4.11), the full trading-state model with every trigger of §5.5, exit safety and the expiry calendar, hardened tickets (§4.12), and owner signing with passkeys and a widening hold (§15). It also builds the GATE model slots (validator-review), so that later model phases change only configuration. When this phase ends, the paper system refuses every trade the rules forbid, says why with a stable code, and lets exits through.

**Ends when.** Every limit and every refusal code in §6.3.1 is enforced and has a behaviour test. The Mandate is signed by the owner and verified by its consumers (G39). Passkey signing works, with the widening hold and one-tap cancel. Ten paper trading days have run, and every refusal reason was seen at least once in a forced-rejection suite with zero false approvals in the replay audit (4H-evidence).

**Depends on.** Phase 3 (structure arithmetic in 3b, the XSP rules twin in 3c) and 3H-review sitting 1. The Phase 1 order path as built: Validator v0 (1d), Executor v0 (1e), reconciler (1e2), session table (1g0), trading state v0 and sentinel (1g), exits v0 (1g2), `/api/v1` and desk v0 (1h). Phase 2 cost, settlement, tick and fee tables (2c, 2d). Owner action OA-16 before 4h.

**On the critical path?** Yes, pre-soak. The soak cannot start until GATE enforces the full rule set and the owner can sign the Mandate, because G42 freezes `services/validator`, `services/executor` and `packages/core` for the soak and a soak segment on a v0 Validator would prove nothing.

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-53 | How is daily loss marked, and may one one-lot loss exceed the 1.5% daily limit by design? | Realised since the session-labelled baseline + change in unrealised at combo mid from a decision-grade snapshot; a structure whose quote is not ok is marked at maximum loss; breach sets REDUCING; a one-lot may exceed the limit, and the limit then stops further entries that day. **The default may not ship.** | 4b (do not start until answered) |
| OD-05 | Do Greek limits join the envelope? | (b): shadow during paper, set later from observed values. May ship. | 4b2 |
| OD-08 | How long do approvals and tickets live? | ApprovalRequest: min(issue + 10 min, end of entry window). Ticket: 120 s, single use. Expiry on the database clock. May ship. | 4g, 4h |
| OD-63 | Widening hold length | 10 minutes for the widenings of §15 point 7 (a Mandate revision that widens, a ladder move upward, a slot move upward, a release promotion to live, a device enrolment); no hold for a trade approval or for the other widening commands (lifts, unfreeze, ADOPT_POSITION, exit cancel or replace), which take effect when verified. A Mandate policy key; the owner may set 0. May ship. | 4c (key), 4h (hold) |
| OD-14 | What gates an Alpaca order, given no margin preview (AL-7)? | (a) documented universal-spread maximum loss plus a fresh buying-power read; live only after a soak with zero buying-power mismatches. May ship. | 4d (interface only; the decision is due by 17a) |
| OD-12 | Automate option exercise? | Never. May ship. | 4f (states only; decided by 5d) |
| OD-58 | Broker-side combination stops | STP LMT only, decided on live one-lot evidence. No stops until decided. | 4f (records the stop field; places none) |
| OD-06 | What does an UNKNOWN block? | The whole account while at most 4 structures are open; REDUCING and the structure FROZEN. | 4e (re-check the trigger row) |
| OD-07 | Where does HALT live? | Database row read on every send (unreadable = HALTED) plus the read-only sentinel. | 4e (re-check) |
| OD-31 | Session windows and blackouts | Entry windows at open + 45 min and close − 90 min on the session table (10:15 and 14:30 ET on a full day; 10:15 and 11:30 ET on a 13:00 close). No entry from 30 minutes before to 90 minutes after a scheduled FOMC statement, CPI release or jobs report. May ship. | 4b2 (OUTSIDE_WINDOW, EVENT_BLACKOUT) |
| OD-41 | Exit rules for XSP credit spreads | Take profit at 50% of credit; close at the 21 → 7 DTE boundary; loss exit at 2× credit. | 4e drill, 4f |
| OD-47 | Smallest account value for stage 1 | No entry below the floor computed by the 2c cost report. **The default may not ship;** due by 3c. | 4R checks it is answered; 4b enforces the floor (ACCOUNT_BELOW_FLOOR) |

### Owner actions

| OA | What the owner does | Needed by |
| --- | --- | --- |
| OA-16 | Harden the Apple ID that syncs the passkeys; enrol a second signing device. | 4h |
| OA-14 | Written question A4 to Alpaca on data terms. Until answered, a replace counts as one order for the order meter. | 4b2 |
| OA-12 | Stay a personal, non-professional subscriber; answer questionnaires truthfully. | always (re-read in 4R) |
| (none) | Answer OD-53 in writing. | 4b |
| (none) | Sign the first Mandate at the host console (stub signer), then re-sign it with a passkey after 4h. | 4c, 4h |

### Facts this phase rests on

- Envelope and products: MK-1 (XSP multiplier USD 100; an expiring XSP series stops trading at 16:00 ET, a non-expiring one at 16:15 ET), MK-7 (Cboe tick sizes; XSP 0.01 at all prices), MK-10 to MK-13 (exercise, assignment and dividends at expiry), MK-15 (market-wide circuit breakers), MK-16 (limit up-limit down holds), MK-26 (public failure cases), DT-29 and IB-26 (IBKR AI trading supplement: the client is responsible for every AI trade and liable for spoofing, layering and wash trades; on its face it does not reach orders sent through the TWS API), DV-3 (OPRA non-display fee waived only at no more than 390 orders a day on average), RG-5 (market-abuse rules bind the trader), AL-8 (1,000-contract cap), IB-16 (IBKR presets are not hard limits).
- Orders and meters: IB-17 (a modify counts 1, a cancel plus replace counts 2 toward IBKR's order efficiency ratio; above 20 is excessive; whether a new submission counts is not stated), MK-20 (the Cboe 390-orders-a-day professional rule), AL-20 and DT-11 (Alpaca counts every submitted option order toward 390; whether a replace counts is unknown), IB-36 (USD 2.60 commission for one XSP vertical opened and closed, fees on top; an iron condor has twice the legs).
- Preview: IB-15 (WhatIf returns margin and commission impact; a BAG is unverified), IB-5 (IBKR may add a 102% house requirement on universal spreads), IB-6 (IBIE risk-based margin; the owner's account method is unknown), AL-7 (Alpaca has no margin preview; order cost basis = margin + net price × 100, a credit reducing it).
- Expiry and liquidation: IB-18 (an IBKR exercise or lapse request is irrevocable; US option exercise requests by 17:25 ET), IB-19 (IBKR liquidations "generally" start about 2 hours before the close; exposure is computed 3 days ahead), IB-20 (before an ex-dividend date IBKR may exercise long calls or close a call spread), AL-11 (Alpaca auto-liquidation from about 15:30 ET, may cancel a working close and send a market order; times are upper bounds not confirmed for a Trading API account), AL-12, AL-14, AL-15, AL-16 (Alpaca assignment, exercise and expiry are polled non-trade activities that post around 21:00 ET; paper ones the next day), AL-19 (an unfunded assignment locks option trading on that underlying until support is contacted; the Margin Team may close or exercise positions).
- Data use: DT-26 (IBKR data may be stored locally for own trading use only; it binds the `src=ibkr` partition rule of 4b2 and 4H-evidence).
- Order evidence: IB-14, IB-32 (paper fills at top of book; paper success does not prove live behaviour), IB-35 (negative combo prices).
- Clock: MH-18 (chrony works on macOS; Apple's own drift is unknown). MH-10 (the weekly IBKR authentication window, Sunday 01:00 ET to Monday) binds 4e's weekly-login hold.
- Signing: UI-20, UI-22, UI-28 (the passkey RP id can be at most `<tailnet>.ts.net`; a tailnet or machine rename orphans every credential). UI-11 (EventSource limits) binds the desk pages of 4h only.

Unknowns this phase measures or leaves open:

- Whether IBKR WhatIf works on a BAG combo. 4d builds the interface only; 5c and 5H answer it.
- Whether IBKR accepts and triggers a resting combo stop on XSP. 4f records the field; 5H-evidence and 13H-evidence answer it.
- The exact OER threshold IBKR applies to a small account. 4b2 uses 15 as a policy key and records the measured ratio every day.
- How often each refusal code fires on real paper data. 4H-evidence measures it.

### Ported from

Licence rules: GPL and AGPL sources are read only. LGPL sources give ideas only. MIT and Apache-2.0 sources may be adapted with the notice kept (G33).

| What | From | Used in step |
| --- | --- | --- |
| Strength by signal kind (ordered checks, a frozen classification table) | inflect `src/lib/identity/reconcile/engine.ts` (pattern) | 4a |
| Config in force vs committed: drift is not fallback | inflect `src/lib/agentic/openshell/policy-drift.ts`, `pinned-release.ts` (pattern) | 4a, 4c |
| Batch breaker | inflect `identity-write-breaker.ts` (adapt) | 4b |
| AUTOMATIC conjunction: check and reservation in one transaction under a per-account lock | inflect `external-write-automatic.ts` (adapt) | 4b, 4c |
| Advisory lock before count-then-write; count-then-compare as an anti-pattern | inflect `tenant-owner-lock.ts`; `a2a-inbound.ts` `countInboundTasksSince` (do not copy) | 4b |
| Risk envelope reservation | inflect `spending-authority.ts`, `run-caps.ts` (adapt) | 4b |
| End-of-day account snapshots (peak and previous-equity baselines, keyed by session date) | inflect `src/app-layer/usecases/risk-snapshot.ts`, `src/app-layer/jobs/risk-snapshot-jobs.ts` (pattern) | 4b |
| Options pre-trade limit catalogue with closed defaults (contracts counting working orders, band with a floor, quote age) | optra `engine/core/risk/risk_engine.cpp` (Apache-2.0, idea) | 4b, 4b2 |
| Market-data-fit-to-trade rule group (spread width, quote coverage, freshness) | OptionWorkstation `rust-backend/src/strategy.rs` (Apache-2.0, idea) | 4b2 |
| In-flight reservations, Greeks aggregation | nautilus_trader (LGPL, ideas only); ml4t live (MIT) | 4b, 4b2 |
| Value constraints and open fields | inflect `src/lib/integrations/parameter-constraints.ts`, `open-fields.ts` (lift) | 4c |
| Mandate as versioned policy card | inflect `src/lib/agentic/policy-card.ts`, `policy-card-evaluation.ts`, `policy-card-store.ts`, `policy-card-pin.ts` (adapt) | 4c |
| Mandate approval binding (a conditional write on the exact version shown; a change to the terms clears it) and limit parsing (ambiguous strings refused) | inflect `src/lib/risk-appetite-approval.ts`, `src/lib/risk-appetite-limit.ts`, `src/app-layer/usecases/risk-appetite.ts` (pattern) | 4c |
| Universe as a code-defined population | inflect `external-tool-target-populations.ts` (pattern) | 4c |
| Mandate model | Vibe-Trading `agent/src/live/mandate/model.py` (MIT, idea) | 4c |
| Permission decision, audited denial, owner-only acts | inflect `src/lib/security/assert-permission.ts` (adapt) | 4c, 4e |
| Pre-trade evaluator; WhatIf and Alpaca gate | clearfills evaluator (Apache-2.0) | 4a, 4d |
| HALT drill (daily) | inflect `src/app-layer/jobs/agent-kill-switch-drill.ts`, `src/lib/agentic/kill-switch.ts` (adapt) | 4e |
| HALT and kill scopes: latching and lift | inflect `src/lib/agentic/kill-switch.ts`, `src/app-layer/usecases/agent-kill-switch.ts` (adapt; the 1g port, completed here) | 4e |
| Kill drill that proves absence: a cancel response is a claim, only a broker read proves no order is working | inflect `src/lib/agentic/openshell/kill-drill.ts` (pattern) | 4e |
| Credential health flags | inflect `src/app-layer/integrations/connection-health.ts` (adapt) | 4e |
| Breaker latch with owner reset | inflect `circuit-breaker.ts` (adapt) | 4e |
| Halt model | nautilus_trader (LGPL, ideas only) | 4e |
| Brake tests | tradememory (MIT) | 4e |
| Undo and exit rules (compare-and-swap) | inflect `identity-restore-account.ts` (pattern) | 4e, 4f |
| Approval seam | inflect `external-write-approval.ts` (pattern) | 4g |
| Context integrity between layers | inflect `src/lib/agentic/context-integrity.ts` (adapt) | 4g |
| Ed25519 ticket attestation | clearfills `attestation.py` (Apache-2.0, idea) | 4g |
| Ticket statement and verification: verify against the configured public key, never one the ticket names; recompute the digest from exact bytes | inflect `src/lib/agentic/a2a/receipt.ts`, `src/lib/agentic/a2a/signer-key.ts` (pattern; the 1d port, hardened here) | 4g |
| Single-use ticket consumed in the journal transaction; approval bound to the Proposal and Snapshot hashes | osauer/canary `internal/daemon/order_token_redemption.go` (MIT, idea); OptionWorkstation `rust-backend/src/strategy.rs` (Apache-2.0, idea) | 4g |
| Margin pre-check that is never the authority | QuantConnect/Lean `Common/Securities/Option/OptionStrategyPositionGroupBuyingPowerModel.cs` (Apache-2.0, idea; keep NOTICE if translated) | 4d |
| Signature suite (Ed25519 now, a named P-256 suite later) | inflect `signature-suite.ts` (adapt) | 4g, 4h |
| WebAuthn verifier | clearfills `webauthn_verifier.py` (Apache-2.0, idea) | 4h |
| Device credentials | inflect `device-token-auth.ts` (pattern) | 4h |
| Auth security events | inflect `src/lib/auth/security-events.ts` (adapt) | 4h |
| Pre-trade gate | bitra (MIT, idea) | 4i |
| Adversarial Validator cases (missing, NaN, inf, wrong type; a self-declared defined-risk naked call) | mrnetwork0001/Deflow `tests/test_risk_gate.py` (MIT, idea) | 4H-review |

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-75 | Acknowledging and muting alerts; PUSH routing before the iOS app; UPS; paging credit |
| OA-26 | A second paper account for drills and probes |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 4R | Re-baseline Phase 4 | 3H-review | Standard | pre-soak |
| 4a | Rule engine | 4R | Significant | pre-soak |
| 4b | Envelope, counters and the stage budget | 4a | Significant | pre-soak |
| 4b2 | Market and order limits and the meters | 4b | Significant | pre-soak |
| 4c | Mandate | 4b2 | Significant | pre-soak |
| 4d | Preview gate interface | 4c | Standard | pre-soak |
| 4e | Trading state and triggers | 4c | Significant | pre-soak |
| 4f | Exit safety and the expiry calendar | 4e | Significant | pre-soak |
| 4g | Ticket hardening | 4c | Significant | pre-soak |
| 4h | Owner signing v0 | 4g, 1h | Significant | pre-soak |
| 4i | GATE model slots | 4a | Significant | pre-soak |
| 4H-review | Hardening review of Phase 4 | 4f, 4h, 4i | Significant | pre-soak |
| 4H-evidence | Operational evidence of Phase 4 | 4H-review | Standard | pre-soak (closes before the soak) |

Rules every build step in this phase follows. They are repeated inside each prompt because a prompt is read alone.

- Order path: limit orders only, combos as one order and never leg by leg (G5). One sender per binding: the Executor. The journal row is sealed before the send (G6). An UNKNOWN outcome is never retried (G7). Exits are never blocked by an entry gate (G11). A failure fails closed for new risk. Each failure names the trading state it sets: REDUCING, FROZEN (per structure) or SEND_BLOCKED. Only the owner sets HALTED.
- Every check runs, even after a refusal, and every refusal is recorded with its stable code (G13, G26).
- Money is in minor units with a currency (G1). The multiplier is in the type (G2). Time comes from the database clock and the session table (G3).
- No model is on the send path (G4). CI never calls a vendor (G49).
- "Page" before Step 7f. No PAGE path exists until Step 7f unless 4R records one as built. Where a prompt in this phase says "page", write the cause as a source row (a trigger hold, a refusal, a structure state or an escalation row) that names its §18.2 event class, in the same transaction as the cause. Step 7f's database triggers turn those rows into `alert_outbox` rows. Until then desk v0 lists them and the host console prints them. A test of a page asserts that source row, never a delivery.
- No live binding exists in this phase (the live key is made in Step 7c). A test "at live" runs a Validator or Executor configured for the live binding in the test harness with a test-only key, never a real live key.
- Port sources in inflect-compliance are under `/home/user/inflect-compliance` (read only). The usecase files named by file name alone live in `src/app-layer/usecases/` (`identity-write-breaker.ts`, `external-write-automatic.ts`, `tenant-owner-lock.ts`, `a2a-inbound.ts`, `external-tool-target-populations.ts`, `identity-restore-account.ts`, `external-write-approval.ts`); `spending-authority.ts`, `run-caps.ts`, `circuit-breaker.ts` and `openshell/pinned-release.ts` live in `src/lib/agentic/`; `signature-suite.ts` in `src/lib/security/`; `device-token-auth.ts` in `src/lib/auth/`. clearfills paths are those of `04-port-github.md` rows 1 to 4 and 14 (for example `packages/risk-firewall/src/clearfills_firewall/attestation.py`, `packages/clearfills-desk/src/clearfills_desk/webauthn_verifier.py`).

### Step 4R — Re-baseline Phase 4

**Goal.** Compare what Phases 1 to 3 actually built with what this phase file assumes, and fix the phase file before any code changes.

**Depends on.** 3H-review · **Change class.** Standard (documentation only) · **Open decisions.** re-checks all listed above

```text
You are implementing Step 4R of the granivan roadmap: Re-baseline Phase 4.

Read first:
- CLAUDE.md.
- docs/roadmap/02-architecture.md §4.9 to §4.12, §4.14, §5, §6.3, §6.3.1, §6.4, §9.3, §11 (G1 to G52), §13.5, §15.
- docs/roadmap/00-decisions.md: D25, D34, D37, D38, D41, D42, D43, D47, D48 and OD-05, OD-06, OD-07, OD-08, OD-12, OD-14, OD-31, OD-41, OD-47, OD-53, OD-58, OD-63; owner actions OA-12, OA-14, OA-16.
- docs/roadmap/01-facts.md: every fact id listed under "Facts this phase rests on" in this phase file.
- This phase file, docs/roadmap/phases/phase-04-validator-mandate.md.
- The code as built in services/validator, services/executor, packages/core, packages/ledger, py/quant, apps/worker and apps/desk.
- docs/hardening/phase-3.md (the 3H-review report).

You edit only this phase file. You change no code, no other roadmap file and no test.

1. Compare these contracts and paths with the code as built. For each, write "as assumed" or the exact difference:
   a. Validator v0 (1d): the check order, the refusal codes it already emits, the broker re-read and SNAPSHOT_DISAGREES_WITH_BROKER (NLV above 0.5%), the paper Ed25519 key, the 120 s ticket and the nonce table.
   b. Executor v0 (1e): the lease, the journal, the v0 hard-caps file signed at the host console, the exit checks (1) to (5) of §6.4.5.
   c. Trading state v0 (1g): the states ACTIVE, REDUCING, HALTED, FROZEN, SEND_BLOCKED; the triggers already wired; the host-console stub for signed lifts; the sentinel path.
   d. Exits v0 (1g2) and the reconciler (1e2).
   e. The Snapshot, CandidateSet and Proposal types: cost_round_trip, half_spread_at_entry, origin.
   f. Structure arithmetic (3b) and the XSP rules twin (3c): the function names that compute maximum loss, defined risk and the property test against py/quant (G14).
   g. /api/v1, the SSE stream and desk v0 (1h): the route list and how a command reaches GATE or VAULT.
   h. The session table (1g0) and the cost, tick and fee tables (2c, 2d).
   i. The database roles validator, executor, validator_review, registrar and their grants in granivan_authority.
   j. The heartbeat and notifier as built: whether a PAGE can be sent today (4f's expiry escalation and 4h's hold notice rely on it), and the 2d strike table (the D37 adjacency check in 4b reads it).
2. Re-check each open decision and owner action in the "Before you start" tables. Record its current status from 00-decisions.md. OD-47 must be answered (it was due by 3c). OD-53 must be answered before 4b starts. If either is not, say so at the top of the PR body.
3. Re-read each listed fact. If a fact changed or was withdrawn, name the step it affects.
4. Check the COST_DRAG formula. §6.3 defines it once: cost_round_trip + 2 × half_spread_at_entry > cost_drag_ratio × mid credit (D41). Write the form the code uses. If the code, Step 2c's cost report or Step 3c uses another form, list it for the owner; do not choose.
5. Check that every refusal code this file names exists in §6.3.1. List every code this file adds that §6.3.1 does not have yet.
6. Update this phase file where a path, a function name or a contract differs and the difference does not change a safety rule.
7. Record what an exit does when one of its policy keys (exit_step_s, exit_max_min, exit_recon_max_age_s, leg_skew_s) is missing. G12 refuses entries on a missing key and G11 says an exit is never blocked by an entry gate; if §6.4.5 and the code do not say how both hold, list it for the owner.
8. The 4e daily HALT drill writes HALTED on a dedicated paper drill account alias; §5.3 names this one exception to "only the owner sets HALTED". Record whether a second broker paper account for that alias exists in the account table (OA-26); if not, ask the owner to open one before 4e.
9. Record, for each §5.5 trigger, whether its detector exists as built (§5.5 has no heartbeat-gap row on purpose: when the host is down nothing can write a trigger, and the external service pages, §18.1), and for every prompt below that says "page", whether a PAGE path exists as built (see the "Page before Step 7f" rule above).

Stop and ask the owner, without editing the phase file for that item, where a difference would change a safety rule: the order of checks, a limit value, who verifies what (G39), what a failure sets, or whether exits pass.

Tests: none. This step is documentation only.

Deliver per the Definition of done. This step is Standard (documentation only; no runtime behaviour changes). List every difference in the PR body, one line each, with the file and line where you saw it.
```

**Hardening.**

- [ ] Every contract in instruction 1 has a line in the PR body, "as assumed" or a difference.
- [ ] OD-47 and OD-53 status is stated at the top of the PR body.
- [ ] The COST_DRAG formula difference, if any, is listed for the owner and not resolved in the file.
- [ ] Every refusal code named in this file is either in §6.3.1 or listed as new.
- [ ] No file other than this phase file changed.
- [ ] No safety-rule difference was edited without an owner answer.
- [ ] The exit behaviour on a missing exit policy key and the drill's HALTED write on the paper drill alias are put to the owner.
- [ ] Whether a PAGE path exists as built (for the 4h hold notice and the 4f expiry escalation) is stated.
- [ ] For each §5.5 trigger, whether its detector exists as built is stated; whether the drill alias's paper account exists is stated.

**Exit.** The phase file matches the code as built, or the PR body lists every open difference and the owner has answered those that touch a safety rule.

### Step 4a — Rule engine

**Goal.** Turn the Validator v0 into an ordered rule engine that runs every check on every Proposal, emits stable refusal codes with metrics, reads policy keys with closed defaults, and versions its policy.

**Depends on.** 4R · **Change class.** Significant (changes the GATE signer, a soak-frozen component) · **Open decisions.** none

```text
You are implementing Step 4a of the granivan roadmap: Rule engine.

Read first:
- CLAUDE.md, and services/validator/CLAUDE.md if it exists.
- docs/roadmap/02-architecture.md §4.6 (Verdict), §4.11 (Mandate, policy keys), §6.3 and §6.3.1 (order of checks, refusal codes), §11: G1, G2, G3, G4, G12, G13, G14, G16, G19, G26, G35, G36, G42, G48.
- docs/roadmap/00-decisions.md: D25, D41, D42.
- This phase file, Step 4a and the 4R PR body.
- Port sources: inflect src/lib/identity/reconcile/engine.ts (a frozen classification table keyed on a closed union, so a new kind without a class is a compile error); inflect src/lib/agentic/openshell/policy-drift.ts and pinned-release.ts (drift and fallback are separate alarms); clearfills evaluator (Apache-2.0, keep the notice).
- The code as built: services/validator, packages/core (Verdict and Proposal types, canonical JSON, hashing).

Before you change anything, check that the Validator v0 entry point, the Verdict type, the refusal codes already emitted, and the policy-key reader exist as the 4R PR body describes. If one differs, stop and report the difference. Do not build around it.

1. Create services/validator/src/rules/ with one module per check, in the §6.3 order: schema; licence; decision grade; broker re-read; arithmetic; defined risk; Mandate; envelope; market-data fitness; feed agreement; cost drag; leg overlap; meters; calendar and expiry; broker preview; review verdicts; trading state. Each module exports a pure function (input, context) -> CheckResult { code | null, detail }. Checks that need the database or the broker receive a read-only port, never a client. Move each v0 check of 1d (envelope v0, LEG_OVERLAP, QUOTE_STALE, SPREAD_TOO_WIDE, LIMIT_OUTSIDE_BAND, OUTSIDE_WINDOW, TRADING_STATE_FORBIDS, the 1d Alpaca preview rule) into its module with its behaviour unchanged. A check that a later step builds and that 1d does not have (Mandate: 4c; cost drag, feed agreement and meters: 4b2; review verdicts: 4i) gets a placeholder module that returns no code and is listed, with the step that fills it, in services/validator/src/rules/pending.ts. Each later step removes its entry; 4H-review requires the list to be empty.
2. The engine in services/validator/src/engine.ts runs every check every time, even after the first refusal (G13). The Verdict lists every failing code in check order. The result is SIGN only if the list is empty; ASK_OWNER only under APPROVE_EACH or origin=owner with an empty list; else REFUSE.
3. Refusal codes are a closed TypeScript union in packages/core/src/refusal-codes.ts, one entry per §6.3.1 row, each mapped to its raiser (validator, executor or both). A code is stable once written. Emitting a string outside the union fails tsc. Every refusal is written to the ledger with its codes (G26) and counted in a metric validator_refusals_total{code, binding}.
4. Policy keys. Every tunable value is read through one reader, packages/core/src/policy.ts. Until Step 4c builds the Mandate, the reader's source is the v0 envelope configuration of 1d and the v0 hard-caps file of 1e, as 4R records them; 4c switches the source to the Mandate's policy-key section without changing the reader's interface. Each key declares a type, a unit and a safe direction (up or down). A missing or unparseable key refuses every entry with the new code POLICY_KEY_MISSING and lets exits pass (G11, G12). Never fall back to a coded default.
5. Policy versioning. The Validator records the policy version and its hash on every Verdict. A loaded version must be higher than the last seen. The same version number with different content is drift: refuse entries with the new code POLICY_DRIFT, set REDUCING (account scope) and page. Drift and a missing key are two different alarms.
6. Tighten-only overlay. A runtime overlay may only tighten a key in its safe direction. The overlay is checked against the declared direction; a widening overlay is ignored, recorded and paged.
7. Out-of-process GATE. The engine runs only inside the validator-<b> process. Its input stays what 1d built: the Validator polls its own table of sealed Proposals (G48) and writes Verdicts to its own table. Add no HTTP endpoint that accepts work, and no queue client. The worker reaches GATE only by writing a sealed Proposal row; the desk reaches it only through /api/v1 (G44), which writes rows and never calls the Validator.
8. Add POLICY_KEY_MISSING and POLICY_DRIFT to §6.3.1 in the same PR as new stable codes, and to the refusal-code union.

Order-path rules this step must keep: the Validator never sends an order; the Executor is the one sender. Limit orders only. The seal-before-send journal rule is the Executor's and is unchanged. An UNKNOWN outcome is never retried. Exits are never blocked by an entry gate: a missing policy key refuses entries and lets exits pass. A failure fails closed for new risk. Policy drift sets REDUCING; the Validator never sets HALTED.

Tests (CI, on fakes and real Postgres):
- A case file per reason code the Validator raises after this step (the 1d codes plus POLICY_KEY_MISSING and POLICY_DRIFT) under services/validator/test/cases/ (G36): a Proposal that triggers exactly that code, and the Verdict that lists it. Each later step adds the case files of its own codes.
- Every check module throws in turn (inject a throwing port): each throw gives a refusal with that check's code, never SIGN.
- All-checks-run: a Proposal that fails three checks gets three codes, in order.
- Remove one policy key: every entry refuses POLICY_KEY_MISSING, an exit Proposal passes.
- Same version, changed content: POLICY_DRIFT, REDUCING, a page record.
- A widening overlay is ignored and recorded.
- A tsc test that a new check module without a code in the union does not compile.

Deliver per the Definition of done. This step is Significant (it changes the GATE signer, which G42 freezes during the soak). The PR includes a rollback plan (revert to the v0 engine; the v0 codes stay a subset) and a risk note (a check that throws must refuse, never pass; prove it with a test).
```

**Hardening.**

- [ ] A check that throws gives a refusal with its own code, never SIGN.
- [ ] Every code the Validator raises after this step has a case file.
- [ ] Every placeholder module is listed in rules/pending.ts with the step that fills it; no v0 check changed behaviour in the move.
- [ ] No HTTP endpoint accepts work into the Validator; it still polls its own table (G48).
- [ ] The Verdict lists every failing code, not just the first.
- [ ] A missing policy key refuses entries and passes exits.
- [ ] POLICY_DRIFT and POLICY_KEY_MISSING are separate metrics and separate pages.
- [ ] No coded default exists for any policy key (a guard test greps the reader).
- [ ] services/validator imports no queue client (G48).
- [ ] The Validator does not import py/quant or call it (G14).
- [ ] The refusal-code union and §6.3.1 list the same codes (a test compares them).

**Exit.** The engine runs every check in order, every refusal has a stable code and a case file, and policy keys fail closed.

### Step 4b — Envelope, counters and the stage budget

**Goal.** Enforce the D34 and D37 envelope with in-flight reservations, persisted counters, daily loss per OD-53, FX recorded on the Verdict, and the D42 measurement-stage loss budget.

**Depends on.** 4a · **Change class.** Significant (risk limits on the signer) · **Open decisions.** OD-53

```text
You are implementing Step 4b of the granivan roadmap: Envelope, counters and the stage budget.

Do not start until the owner has answered OD-53.

Where this prompt says "Mandate", the Mandate does not exist yet (Step 4c builds it). Every key and cap this step adds is a required key of the 4a policy reader, stored in the v0 envelope configuration (1d) or, for an Executor hard cap, in the v0 hard-caps file signed at the host console (1e). 4c moves each one into its Mandate section. List every key you add, with its section, in the PR body so 4c can move it.

Read first:
- CLAUDE.md and services/validator/CLAUDE.md.
- docs/roadmap/02-architecture.md §4.6 (Verdict, FX), §4.11 (Mandate envelope and loss budget), §5.5 (envelope and loss-budget triggers), §6.3, §6.3.1, §6.4.4 (Executor entry hard caps), §11: G1, G2, G3, G8, G9, G12, G13, G14, G15, G25, G26.
- docs/roadmap/00-decisions.md: D34, D37, D41, D42, OD-53 (the owner's answer), OD-47 (the owner's answer, docs/decisions/OD-47.md).
- docs/roadmap/01-facts.md: MK-1, IB-16, IB-26, IB-36, AL-8, DV-3, RG-5, DT-29.
- This phase file, Step 4b.
- Port sources: inflect src/app-layer/usecases/identity-write-breaker.ts (batch breaker); inflect src/app-layer/usecases/external-write-automatic.ts (check and reservation in one transaction under a per-account lock); inflect src/app-layer/usecases/tenant-owner-lock.ts (advisory lock before count-then-write); inflect src/lib/agentic/spending-authority.ts and src/lib/agentic/run-caps.ts (reserve, do not just check). Read countInboundTasksSince in inflect src/app-layer/usecases/a2a-inbound.ts as what not to copy: count-then-compare overshoots under concurrency. inflect src/app-layer/usecases/risk-snapshot.ts and src/app-layer/jobs/risk-snapshot-jobs.ts (one account snapshot per session date, idempotent on a unique key; it supplies the peak and previous-equity baselines; key by session date, never the UTC day, G3; a missing snapshot means the limit cannot be tested, so entries refuse). optra engine/core/risk/risk_engine.cpp (Apache-2.0, idea: contract caps counting working orders, closed defaults).
- The code as built: services/validator/src/rules/, the 3b structure arithmetic, the Executor hard-caps reader.

Before you change anything, check that the envelope check module from 4a, the structure maximum-loss function from 3b, the broker re-read values (NLV, buying power, positions, open orders) and the Executor hard-caps file exist as this prompt assumes. If one differs, stop and report the difference. Do not build around it.

1. Envelope limits. Account values (NLV, buying power, positions, open orders) come from the broker re-read, never from the snapshot. Money is in minor units with a currency (G1) and the multiplier is in the type (G2):
   - ENVELOPE_PER_TRADE: maximum loss above 0.5% of NLV, unless the D37 one-lot floor applies. The floor applies only when all of these hold: quantity 1; the structure is a vertical on adjacent listed strikes in one expiry, or a 1-wide XSP iron condor made of two such verticals (D37, D41), with adjacency read from the 2d strike table; and its maximum loss is strictly under 2% of NLV ("under", D37). A wider one-lot is never inside the floor, however small its loss.
   - ENVELOPE_DAILY_LOSS: per OD-53 as the owner answered it. Unrealised P&L is marked from the decision-grade snapshot as OD-53 says, never from an IBKR VenueQuote: IBKR-delivered data prices and places orders at IBKR only (§16, G19).
   - ENVELOPE_OPEN_RISK: total open maximum loss, in-flight reservations included, above 6% of NLV.
   - ENVELOPE_DRAWDOWN: 10% below the recorded peak equity.
   - ENVELOPE_STRUCTURE_COUNT: four structures already open or reserved.
   At USD 5k these are 25, 100 (floor), 75, 300 and 500. At USD 25k: 125, 500, 375, 1,500, 2,500. Put these two rows in a test table.
2. Contracts. Refuse with the new code CONTRACT_LIMIT when contracts per order or per position (working orders included) exceed the Mandate hard cap, and always above 1,000 per order on Alpaca (AL-8). IBKR presets are not hard limits (IB-16); do not rely on them.
3. Premium cap. Refuse with the new code PREMIUM_CAP when the premium paid or received on one order exceeds its policy key.
4. In-flight reservations. A Verdict of SIGN writes a reservation row (account, structure hash, maximum loss, contracts, ticket nonce, expires_at = ticket expiry) in the same transaction as the check, under a per-account advisory lock taken first. Never count and then compare without the lock. A reservation is released only when: (a) the ticket expired on the database clock and its nonce was never consumed (no journal entry exists for it); or (b) the Executor journals the order definitely_unsent; or (c) the order is reconciled as cancelled with no fill; or (d) the order is reconciled into an open structure, which then counts in its place. Once the nonce is consumed, ticket expiry releases nothing: a working, partly filled or UNKNOWN entry order keeps its full maximum loss and its structure slot until the reconciler resolves it.
5. Persisted counters. Daily realised P&L, peak equity and the session-labelled previous-equity baseline are rows, written once per session label from the session table (G3). A restart reads them; it never recomputes the baseline from the current NLV.
6. FX. When the account base currency is not the order currency, convert with the broker's own rate (fx.base_per_usd, G1) and record the rate, its source and its time on the Verdict. A missing rate, or one older than its policy key, refuses entries.
7. USD_CASH_SHORT. Refuse when USD cash does not cover the order's debit and fees; also page.
8. Measurement-stage loss budget (D42). While the strategy is in a measurement stage, refuse with LOSS_BUDGET_EXHAUSTED (the §6.3.1 code; the outline called it STAGE_BUDGET_EXHAUSTED, do not add that name) when realised net loss + open maximum loss (reserved and working entries included) + this entry's maximum loss exceeds the budget, or when the round-trip count, counting every entry opened in the stage (open, working and reserved ones included) plus this one, would exceed the limit. The budget is the money amount with currency signed in the Mandate (§4.11; template value 3% of the account at signing) and the count is the signed count (template value 30). The Mandate is built in 4c: until then the two values are two required keys in the v0 hard-caps file signed at the host console (1e), and 4c moves them into the Mandate's Loss budget section. The code never recomputes the budget from the current NLV and holds no coded default (G12). The Executor checks it too (G39): it reads the signed budget from its own verified hard-caps section and computes the amount used itself, from its journal and the reconciled positions; it never reads the Validator's figure, and it refuses LOSS_BUDGET_EXHAUSTED when the entry does not fit. When the budget is used up, the binding goes to PAPER (§5.5); 4e wires that drop, this step only refuses.
9. A limit breached by the account's actual state (the daily loss reached, the drawdown reached, open risk or structure count over the limit as reconciled) sets REDUCING at account scope through the trigger API from 1g (4e completes the table). A Proposal refused because it would breach a limit is a refusal only and sets no state (§5.5). The Validator never sets HALTED.
10. Account-value floor (OD-47). The floor the owner recorded in docs/decisions/OD-47.md is a Mandate policy key in money with currency (safe direction up). While NLV from the broker re-read, converted per item 6, is below it, every entry refuses with the new code ACCOUNT_BELOW_FLOOR. Step 13a's gate 9 checks that this check exists in the Validator as built. A missing key refuses entries (G12).
11. Add CONTRACT_LIMIT, PREMIUM_CAP and ACCOUNT_BELOW_FLOOR to §6.3.1 as new stable codes.

Order-path rules this step must keep: limit orders only; one sender (the Executor); the journal is sealed before the send; an UNKNOWN outcome is never retried and its structure counts at full maximum loss in open risk until reconciled; exits are never blocked by an envelope limit (an exit reduces risk and skips every check in this step); fail closed for new risk.

Tests (CI, real Postgres, fake broker):
- The two arithmetic rows above as a table test.
- A case file per code this step raises: each ENVELOPE_* code, CONTRACT_LIMIT (including 1,001 contracts on one Alpaca order with a higher cap), PREMIUM_CAP, USD_CASH_SHORT (and its page source row), ACCOUNT_BELOW_FLOOR, LOSS_BUDGET_EXHAUSTED.
- FX: a missing rate refuses entries; a rate older than its policy key refuses; a converted Verdict records rate, source and time.
- Concurrency: 20 parallel Proposals against an envelope with room for 1; exactly one SIGN.
- A reservation expires on the database clock, not the container clock.
- Restart mid-session: the baseline and peak survive.
- One-lot floor: a USD 85 one-lot 1-wide vertical at USD 5k passes ENVELOPE_PER_TRADE and, per OD-53, the daily limit then stops further entries. A one-lot at exactly 2% of NLV (USD 100 at USD 5k) refuses. A 5-wide one-lot at USD 25k with a maximum loss of USD 450 refuses ENVELOPE_PER_TRADE (not the narrowest spread). A quantity-2 1-wide vertical refuses.
- OD-47 floor: an entry at NLV one cent below the floor refuses ACCOUNT_BELOW_FLOOR; at the floor it passes this check; an exit below the floor passes.
- Reservation release: a ticket whose nonce was consumed and whose order is still working at ticket expiry keeps its reservation; a ticket that expired unused releases it.
- Daily-loss marking never reads an IBKR VenueQuote (a test with an IBKR-class quote present asserts the snapshot mark is used).
- Stage budget: a third structure that would push the sum over the signed budget refuses LOSS_BUDGET_EXHAUSTED; a validly signed ticket for the same entry (inject a Verdict computed with a forged, larger budget) is refused LOSS_BUDGET_EXHAUSTED by the Executor from its own computation; a 31st round trip refuses at a signed count of 30.
- A mutation test per limit (§13.6): change each comparison and a test fails.

Deliver per the Definition of done. This step is Significant (risk limits on the signer and the Executor). The PR includes a rollback plan (revert to 4a; reservations table stays, unused) and a risk note (a missing reservation would let two entries pass one slot; the concurrency test is the proof).
```

**Hardening.**

- [ ] Every envelope value is computed from the broker re-read.
- [ ] The D37 floor admits only quantity 1 of the narrowest spread, strictly under 2% of NLV (boundary and wide-one-lot tests).
- [ ] The 20-way concurrency test gives exactly one SIGN.
- [ ] Reservations expire by the database clock, and only for a ticket whose nonce was never consumed.
- [ ] Daily loss is never marked from an IBKR VenueQuote (G19).
- [ ] The stage budget is the signed money amount, never recomputed from NLV.
- [ ] An UNKNOWN structure counts at full maximum loss in open risk.
- [ ] The baseline is written once per session label and survives a restart.
- [ ] A missing FX rate refuses entries.
- [ ] The stage budget is checked by both the Validator and the Executor.
- [ ] Exits skip every envelope check (a test sends an exit at a breached envelope).
- [ ] A mutation test per limit fails when the comparison changes.
- [ ] OD-53 is recorded as docs/decisions/OD-53.md.
- [ ] Below the OD-47 floor every entry refuses ACCOUNT_BELOW_FLOOR; exits pass.

**Exit.** Every D34, D37 and D42 limit refuses with its code, reservations hold under concurrency, and exits pass a breached envelope.

### Step 4b2 — Market and order limits and the meters

**Goal.** Enforce the market-data and order-flow limits: cost drag, feed agreement, leg overlap, limit band, quote age, spread width, per-expiry concentration, correlation, the order meter, OER, the reprice budget, and Greek limits in shadow.

**Depends on.** 4b · **Change class.** Significant (limits on the signer) · **Open decisions.** OD-05, OD-31; owner action OA-14 (A4)

```text
You are implementing Step 4b2 of the granivan roadmap: Market and order limits and the meters.

Read first:
- CLAUDE.md and services/validator/CLAUDE.md.
- docs/roadmap/02-architecture.md §4.9 (VenueQuote), §6.3 threshold table and reprice rule, §6.3.1, §16 (licence classes), §11: G5, G12, G13, G16, G19, G26, G49.
- docs/roadmap/00-decisions.md: D41, OD-05, OD-31; OA-12, OA-14 (question A4).
- docs/roadmap/01-facts.md: IB-17, IB-26, IB-35, IB-36, AL-20, MK-7, MK-20, MK-26, DT-11, DT-26, DT-29, DV-3, RG-5.
- This phase file, Step 4b2, and the 4R PR body line on the COST_DRAG formula.
- Port sources: nautilus_trader Greeks aggregation (LGPL: read for ideas only, copy nothing); ml4t live (MIT) in-flight reservations idea, src/ml4t/live/safety.py; optra engine/core/risk/risk_engine.cpp (Apache-2.0, idea: limit band around net mid with a floor, quote-age gate); OptionWorkstation rust-backend/src/strategy.rs (Apache-2.0, idea: the market-data-fit rule group, thresholds in config).
- The code as built: the 2c cost report, the 2d tick and fee tables, the VenueQuote type, the session table reader.

Before you change anything, check that the VenueQuote type, the fee table, the tick table, the candidate fields cost_round_trip and half_spread_at_entry, and the journal's order and execution counts exist as this prompt assumes. If one differs, stop and report the difference. Do not build around it.

Data sources and licence classes (§16, G19). An IBKR VenueQuote (class IBKR) prices and places orders at IBKR and nothing else: the Validator may compare it, band the limit with it and store it only in the ledger partition tagged src=ibkr inside the order's journal and ledger record (§4.9, DT-26). It never enters the snapshot, the tape, a backtest, a model request, an evaluation, a dataset or an export, not even as a derived value, and no check in this step writes it anywhere else. An Alpaca VenueQuote and the snapshot quote are used under the register row of their class and use. A field whose class has no register row for the use refuses with LICENCE_NOT_CLEARED.

1. COST_DRAG (D41): refuse when cost_round_trip + 2 × half_spread_at_entry > cost_drag_ratio × mid credit, with cost_drag_ratio = 0.5 from the Mandate. If the 4R PR recorded a different form in §6.3 and the owner has not chosen, stop here and ask.
2. FEED_DISAGREE: |snapshot combo mid − VenueQuote combo mid| > max(2 ticks, 0.25 × VenueQuote natural width). Ticks come from the 2d tick table.
3. LEG_OVERLAP: any leg's contract appears in an open structure or a working order, in either direction.
4. LIMIT_OUTSIDE_BAND: the proposed limit is outside a band around the VenueQuote mid, with a floor of one tick (policy keys). A negative combo price is a valid value, not an error (IB-35).
5. QUOTE_STALE and SPREAD_TOO_WIDE from policy keys (quote age in ms; natural width in ticks and as a share of credit).
6. Per-expiry concentration and correlation: refuse with the new code CONCENTRATION_LIMIT when open maximum loss in one expiry, or in one correlation group, would exceed its policy key. Underlyings with no recorded correlation count as one group (unknown counts as correlated).
7. ORDER_METER_LIMIT: every submitted option order and every replace counts one, per venue and in total, exits and cancelled or unfilled orders included (AL-20, DT-11). The calendar-month daily average is the count so far this month, this order included, divided by the trading days of the month elapsed so far, today included (session table); never divide by trading days not yet traded. Refuse an entry when that average would reach the limit (policy key, starts at 100; the outside bounds are MK-20's 390 and DV-3's waiver). Until OA-14 question A4 is answered, a replace counts as one. An exit is counted and never refused.
8. OER_LIMIT: actions ÷ max(executions, 1), per day and rolling 20 days. A new submission counts 1, a modify counts 1 and a cancel plus replace counts 2 (IB-17; IB-17 does not say whether a submission counts, so count it, the reading that gives the higher ratio). Refuse an entry when the ratio would reach the limit (policy key, starts at 15; IB-17 calls above 20 excessive). Record the measured ratio every day as a metric.
9. Reprice budget and entry attempts: at most 3 reprices per window by modify and one entry attempt per window per strategy instance (policy keys). These two keys, with the meters, are the design control against place-and-cancel patterns, which market-abuse rules forbid and for which the client is liable (RG-5, IB-26, DT-29). The Validator refuses a second entry attempt in the same window for the same strategy instance with the new code ENTRY_ATTEMPT_LIMIT; an attempt is a signed ticket, read from the Validator's own ticket rows. It records the reprice budget on the Verdict, which the ticket binds through the Verdict hash (§4.12 has no separate field; do not add one here). The Executor enforces the reprice budget from the Verdict it re-reads when it supervises a resting entry (Step 5e) and never widens past the ticket.
10. OUTSIDE_WINDOW and EVENT_BLACKOUT from the session table and the blackout flags (OD-31).
11. Greek limits (OD-05 default b): aggregate delta, gamma, vega and theta per account after the entry, from the per-leg Greeks the decision-grade snapshot carries (the Validator does not price and never calls py/quant, G14; never from IBKR data, §16). Record them on the Verdict as shadow values and refuse nothing. A shadow breach is a metric, not a code.
12. Add CONCENTRATION_LIMIT and ENTRY_ATTEMPT_LIMIT to §6.3.1 as new stable codes. Remove the cost drag, feed agreement and meter entries from rules/pending.ts.

Order-path rules this step must keep: limit orders only, combos only, never legs (G5); one sender; seal before send; an UNKNOWN is never retried; exits are never blocked by any check in this step (an exit prices from the VenueQuote, G11); fail closed for new risk. A meter that cannot be read refuses entries. A feed outage sets REDUCING (account or venue scope) through the trigger API.

Tests (CI on recorded data and fakes; CI never calls a vendor, G49):
- A case file per code, including a negative-price combo that passes the band.
- The OER arithmetic on a recorded day: 1 submission, 10 modifies and 2 cancel-replaces with 1 execution give 15, and the next entry refuses OER_LIMIT at a limit of 15.
- A replace counts one on the meter, per venue and in total.
- Meter average on the 2nd trading day of a month: 150 orders so far gives 75, never 150 ÷ the month's 21 trading days.
- No VenueQuote of class IBKR is written outside the src=ibkr ledger partition by any check in this step (guard test on the writers).
- Unknown correlation merges two underlyings into one group.
- A shadow Greek breach writes a metric and still signs.
- An exit Proposal at an exhausted meter passes.
- A second signed entry for one strategy instance in one window refuses ENTRY_ATTEMPT_LIMIT; the reprice budget is on the Verdict.
- OD-31: an entry one minute before the first entry window opens on the session table refuses OUTSIDE_WINDOW (the window length is the one 1g built); an entry 29 minutes before a scheduled CPI release, inside a window, refuses EVENT_BLACKOUT; one 91 minutes after it passes this check.
- COST_DRAG at the boundary: equal to cost_drag_ratio × mid credit passes, one minor unit above refuses.

Deliver per the Definition of done. This step is Significant (it adds limits to the signer). The PR includes a rollback plan (each check can be reverted alone; codes stay in the union) and a risk note (a meter undercount would let the account breach broker order-flow rules; the recorded-day test is the proof).
```

**Hardening.**

- [ ] Each code has a case file.
- [ ] COST_DRAG uses the formula the owner confirmed.
- [ ] A negative combo price is handled as a value.
- [ ] Unknown correlation counts as correlated.
- [ ] A replace counts one until OA-14 A4 is answered; the counting rule is a policy key.
- [ ] OER counts a cancel plus replace as 2 and a new submission as 1.
- [ ] The meter average divides by trading days elapsed, never by the whole month.
- [ ] An IBKR VenueQuote is stored only in the src=ibkr partition (G19, §4.9).
- [ ] Shadow Greeks come from the snapshot; the Validator does not call py/quant (G14).
- [ ] An unreadable meter refuses entries.
- [ ] Greek limits never refuse while OD-05 is (b).
- [ ] Exits pass every check in this step.
- [ ] A mutation test per limit.
- [ ] A second entry attempt in one window refuses ENTRY_ATTEMPT_LIMIT; the reprice budget is recorded on the Verdict.
- [ ] rules/pending.ts no longer lists cost drag, feed agreement or the meters.

**Exit.** Every market and order limit refuses with its code, the meters count per IB-17, and Greek values are recorded in shadow.

### Step 4c — Mandate

**Goal.** Build the signed Mandate of §4.11: versioned, frozen, verified by each consumer for its own section, changed without a signature only through listed tighten operations.

**Depends on.** 4b2 · **Change class.** Significant (the authority object for every trade) · **Open decisions.** OD-63 (the hold is a Mandate key; may ship)

```text
You are implementing Step 4c of the granivan roadmap: Mandate.

Read first:
- CLAUDE.md, services/validator/CLAUDE.md, services/executor/CLAUDE.md.
- docs/roadmap/02-architecture.md §3 (zones and database roles, granivan_authority), §4.1 (canonical JSON), §4.11 (Mandate), §4.12 (Ticket: mandate version), §5.5 (Mandate expired, loss budget used), §6.3 (Mandate check), §6.4.4 (Executor entry hard caps), §15 (signing; until 4h the host-console stub signs), §11: G12, G25, G28, G37, G39, G40, G41, G42.
- docs/roadmap/00-decisions.md: D25, D34, D37, D41, D42, OD-63.
- This phase file, Step 4c.
- Port sources: inflect src/lib/integrations/parameter-constraints.ts and open-fields.ts (value constraints, lift); inflect src/lib/agentic/policy-card.ts, policy-card-evaluation.ts, policy-card-store.ts, policy-card-pin.ts (versioned policy card, adapt); inflect src/app-layer/usecases/external-tool-target-populations.ts (universe as a code-defined population); inflect src/lib/security/assert-permission.ts (one decision function, audited denial); inflect src/lib/risk-appetite-approval.ts, src/lib/risk-appetite-limit.ts and src/app-layer/usecases/risk-appetite.ts, function approvedTermsChanged (pattern: approval is a conditional write on the exact version shown, any change to the terms clears it; limit input refuses ambiguous strings such as "1,000,000"; limits are integer minor units, G1); Vibe-Trading (github.com/HKUDS/Vibe-Trading) agent/src/live/mandate/model.py (MIT, idea only).
- The code as built: the v0 hard-caps file from 1e and its host-console signer, the policy reader from 4a, the envelope from 4b.

Before you change anything, check that the v0 hard-caps file, its host-console signing command, the policy reader (packages/core/src/policy.ts) and the validator and executor database roles exist as this prompt assumes. If one differs, stop and report the difference. Do not build around it.

1. Schema. packages/core/src/mandate.ts defines the Mandate with the §4.11 sections: Scope (strategy versions, universe, structures, DTE band, venues, bindings, session windows); Envelope (D34, D37 numbers); Hard caps (per-trade maximum loss in money, maximum contracts per order, venues, accounts, bindings, universe, remaining loss budget); Loss budget (D42: a money amount with currency, template value 3% of the account at signing, and a round-trip count, template value 30; template values are in the JSON template the owner edits, never in code); Policy keys (each with type, unit and safe direction; includes cost_drag_ratio = 0.5 per D41 and the widening hold = 10 minutes per OD-63); Lifetime (expires_at, previous version hash, signature). Every field is required. A Mandate with any field missing is invalid; there is no default Mandate.
2. Storage. Table mandate in granivan_authority, one current version per account. Only the validator role writes it, and only after verifying the signature. The desk and worker roles cannot write it (G25). Versions are immutable; a new version must be one higher and name the previous hash.
3. Tighten operations, coded as a closed list in packages/core/src/mandate-tighten.ts: remove an element from a set; lower a numeric cap; shorten the expiry; narrow a DTE band or a window; move a policy key in its declared safe direction. A new version that is only tighten operations needs an authenticated session and one tap, no signature. The desk route for it is Phase 8; in this step the owner submits it with the host-console command granivan mandate tighten, which appends an unsigned owner_command row of kind MANDATE_TIGHTEN carrying the ordered operation list, and the Validator applies it only if every operation is on the list. The Validator checks the operation list, never a diff heuristic. Because a tighten version carries no owner signature, it is stored as the last owner-signed version plus its ordered list of tighten operations. Each consumer verifies the signed base itself and re-applies the operations itself (G39): the Executor rebuilds its hard-caps section from the base and the list, and a stored hard-caps section that differs refuses HARD_CAP_EXCEEDED. A tighten version can never be the base for a later signature check. Anything else is a widening and needs a fresh owner signature and the hold (the hold itself lands in 4h; until then the host-console stub signs and the hold is not enforced, which is recorded in the implementation note).
4. Verification (G39). The Validator verifies the signature and checks Scope, Envelope, Loss budget and Policy keys. The Executor verifies the signature itself and reads only the Hard caps section (§6.4.4). Neither trusts the other's read.
5. Refusals. A structural breach (strategy, underlying, structure, DTE, venue, binding or window outside Scope) refuses NOT_IN_MANDATE. A quantitative breach that a re-authorisation could fix refuses with the new code MANDATE_PAUSED and, under APPROVE_EACH, issues no ApprovalRequest. MANDATE_EXPIRED refuses entries and sets REDUCING for the affected strategy; exits continue under the expired Mandate's exit rules. EDGE_NEGATIVE refuses when the D42 verdict is NEGATIVE and the binding is LIVE; a missing or unreadable edge verdict at LIVE reads as NEGATIVE (G12). The edge verdict is the ledger record Step 3g writes, and 3g is built during the soak, after this phase: read it through a read-only port that returns "missing" when no record exists. At PAPER the edge check does not refuse. A NO_EVIDENCE verdict at LIVE is allowed only as a measurement stage with a signed loss budget (D42). A Mandate signed for another account or binding, or a paper-signed Mandate at a live consumer, refuses every entry (§15 point 5, G41).
6. Pinning. Every Proposal, Verdict and Ticket carries the Mandate version and hash. A ticket whose version is not current at the Executor refuses HARD_CAP_EXCEEDED, sets REDUCING and pages.
7. No agent write path. No model, worker job or desk route can write a Mandate row. The desk may submit a signed object; only the validator role writes it after verifying.
8. The editor UI is Phase 8. In this step the owner copies the template deploy/mandate/mandate.template.json (commit it with the template values of item 1 and no account number), edits the copy and signs it at the host console with the stub signer from 1e, renamed granivan mandate sign. The signed copy is never committed.
9. Drift: each cycle the Validator and the Executor hash the Mandate in force and compare it with the signed version. A difference refuses entries with POLICY_DRIFT and sets REDUCING (account scope).
10. Add MANDATE_PAUSED to §6.3.1 as a new stable code.
11. Move every key and cap that 4a, 4b and 4b2 put in the v0 envelope configuration and the v0 hard-caps file (their PR bodies list them) into its Mandate section, switch the 4a policy reader's source to the Mandate, and remove the Mandate entry from services/validator/src/rules/pending.ts. After this step no v0 configuration file is read for a limit; a test proves that deleting the v0 files changes no Verdict.

Order-path rules this step must keep: limit orders only; one sender; seal before send; an UNKNOWN is never retried; exits are never blocked by Mandate scope or expiry; fail closed for new risk (no current, verified Mandate means every entry refuses). Mandate expiry sets REDUCING; nothing in this step sets HALTED.

Tests (CI, real Postgres, fakes):
- Each tighten operation is accepted from an unsigned MANDATE_TIGHTEN owner_command row; each widening without a signature is refused.
- The edge port with no 3g record: at LIVE the entry refuses EDGE_NEGATIVE, at PAPER it passes this check.
- A diff that looks like a tightening but is not on the list (for example adding a venue while lowering a cap) is a widening.
- A Mandate row written with the desk or worker role is refused or ignored by GATE and VAULT (§13.6, authority row).
- Expiry on the database clock sets REDUCING; an exit passes after expiry.
- The Executor refuses a ticket whose quantity exceeds the hard cap even though the Validator signed it (inject a forged Verdict).
- No Mandate: every entry refuses; exits pass.
- A paper-signed Mandate at the live Validator and Executor, and a Mandate for another account alias, refuse every entry.
- A tighten version whose stored hard caps differ from the signed base with its operations re-applied refuses HARD_CAP_EXCEEDED at the Executor.
- A missing edge verdict at LIVE refuses EDGE_NEGATIVE.

Deliver per the Definition of done. This step is Significant (it is the authority object for every trade and changes both soak-frozen services). The PR includes a rollback plan (keep the v0 hard-caps file reader behind the same interface; revert to it) and a risk note (a tighten operation misclassified as narrowing would widen without a signature; the operation-list tests are the proof).
```

**Hardening.**

- [ ] There is no default Mandate and no coded fallback for any section.
- [ ] The tighten list is a closed list; anything else is a widening.
- [ ] The Validator and the Executor each verify the signature themselves (G39), and each re-applies a tighten version's operations to the signed base itself.
- [ ] A Mandate for another account or for paper is refused by a live consumer.
- [ ] The loss budget is a signed money amount; no Mandate value has a coded default.
- [ ] desk and worker roles cannot write the mandate table.
- [ ] Expiry is read from the database clock.
- [ ] Exits pass after Mandate expiry and outside Mandate scope.
- [ ] Every Ticket carries the Mandate version and hash.
- [ ] A mutation test per hard cap in the Executor.
- [ ] No model or job has a write path to the Mandate (a guard test lists the writers).
- [ ] Every v0 key of 4a, 4b and 4b2 is in its Mandate section; deleting the v0 files changes no Verdict.
- [ ] A missing 3g edge verdict refuses EDGE_NEGATIVE at LIVE.

**Exit.** Entries need a current, signed, verified Mandate; the Executor enforces the hard caps on its own reading; tighten operations work without a signature and nothing else does.

### Step 4d — Preview gate interface

**Goal.** Put a broker preview behind one interface that the Validator calls before every ticket, with a fake that both broker personalities implement. The real IBKR WhatIf gate lands in 5c.

**Depends on.** 4c · **Change class.** Standard (an interface and a fake; the real broker call is in 5c) · **Open decisions.** OD-14

```text
You are implementing Step 4d of the granivan roadmap: Preview gate interface.

Read first:
- CLAUDE.md, services/validator/CLAUDE.md.
- docs/roadmap/02-architecture.md §6.3 (broker preview in the check order), §6.3.1 (PREVIEW_REFUSED, PREVIEW_UNAVAILABLE), §11: G8, G9, G12, G13, G49.
- docs/roadmap/00-decisions.md: OD-14.
- docs/roadmap/01-facts.md: IB-5, IB-6, IB-15, AL-7.
- This phase file, Step 4d.
- Port sources: clearfills (Apache-2.0, github.com/clearfills/clearfills) packages/clearfills-desk/src/clearfills_desk/ibkr.py and mcp_server.py (the WhatIf and Alpaca gate idea); QuantConnect/Lean Common/Securities/Option/OptionStrategyPositionGroupBuyingPowerModel.cs (Apache-2.0, idea: a local margin pre-check that is never the authority, G9; keep the NOTICE if translated).
- The code as built: the broker contract and fake broker from 1a (its preview returns deltas or unsupported), and the 1d Alpaca rule in the preview slot (step 3a of the 1d prompt).

Before you change anything, check that the 1a broker contract has a preview method and that the fake broker returns deltas or unsupported in both the alpaca and ibkr personalities. If one differs, stop and report the difference. Do not build around it.

1. Interface packages/core/src/preview.ts: preview(order) -> { status: ok | refused | unsupported | error, initMarginDelta, maintMarginDelta, commission, currency, raw }. Money in minor units with currency (G1).
2. The Validator calls it in its §6.3 place: after the calendar and expiry rules, before the review verdicts and the trading-state check, and before SIGN. It runs for every entry, every time (G13).
3. Fail closed: error, empty, NaN, infinite, a missing field, or a timeout refuses PREVIEW_UNAVAILABLE. A broker rejection, or a margin or commission above the one the Validator computed, refuses PREVIEW_REFUSED. Margin is never local truth (G9): local margin arithmetic is a pre-filter only.
4. Store the deltas and the raw answer on the Verdict.
5. IBKR: until 5c proves WhatIf works on a BAG, the IBKR implementation returns unsupported, and unsupported refuses PREVIEW_UNAVAILABLE. Do not build the real call here.
6. Alpaca (no margin preview, AL-7): implement the OD-14 default rule as the Alpaca preview: the documented universal-spread maximum loss as the margin (the largest across expirations, AL-7), plus a fresh buying-power read that must cover the order cost basis. AL-7 gives cost basis = margin + net price × multiplier, a credit reducing it; do not subtract the credit (an unfilled credit is never received), so the read must cover the margin, plus the debit for a debit order. Buying power short of that refuses PREVIEW_REFUSED. A failed read refuses PREVIEW_UNAVAILABLE. This replaces two parts of the 1d rule: 1d let a credit reduce the requirement and refused a failed buying-power read with BROKER_READ_FAILED. The first change refuses more; the second changes only the code. List both in the PR body. Alpaca live stays off until the soak shows zero buying-power mismatches (OD-14).
7. Exits never call the preview. A preview failure never blocks an exit.

Order-path rules this step must keep: the Validator sends nothing; limit orders only; one sender; seal before send; an UNKNOWN is never retried; exits are never blocked by the preview; fail closed for new risk. A preview outage refuses entries only; it sets no trading state by itself (a broker read failure is handled by the 4e triggers).

Tests (CI, fake broker, both personalities; CI never calls a vendor, G49):
- Each failure shape (error, empty, NaN, Infinity, missing field, timeout, unsupported) refuses PREVIEW_UNAVAILABLE.
- A margin delta above the computed one refuses PREVIEW_REFUSED.
- The Alpaca rule refuses PREVIEW_REFUSED when buying power is short by one cent, for a credit spread (margin alone) and for a debit spread (margin plus debit); a failed buying-power read refuses PREVIEW_UNAVAILABLE.
- An exit at a broken preview passes.

Deliver per the Definition of done. This step is Standard (it adds an interface and a fake; no real broker call changes). It changes services/validator, so the PR still states what it changes there.
```

**Hardening.**

- [ ] Every non-ok preview shape refuses.
- [ ] NaN and Infinity are caught at parse, not in a comparison.
- [ ] IBKR returns unsupported until 5c.
- [ ] The Alpaca rule reads buying power fresh, never from the snapshot.
- [ ] Deltas and the raw answer are stored on the Verdict.
- [ ] Exits never call the preview.

**Exit.** Every entry passes through the preview interface, and every unclear answer refuses.

### Step 4e — Trading state and triggers

**Goal.** Complete the §5 trading-state model: every §5.5 trigger wired with its scope and lift rule, signed lifts verified by the Executor, FLATTEN with a second confirmation, and a daily HALT drill.

**Depends on.** 4c · **Change class.** Significant (the stop mechanism of the whole system) · **Open decisions.** OD-06, OD-07, OD-41 (re-check)

```text
You are implementing Step 4e of the granivan roadmap: Trading state and triggers.

Read first:
- CLAUDE.md, services/executor/CLAUDE.md, services/validator/CLAUDE.md.
- docs/roadmap/02-architecture.md §5.3, §5.4, §5.5, §5.6, §6.4.5 (exits, FLATTEN), §9.3 (commands by class), §15 (who verifies), §11: G7, G10, G11, G12, G22, G25, G39, G40, G46.
- docs/roadmap/00-decisions.md: D22, D36, D38, D42, D43, OD-06, OD-07, OD-41.
- docs/roadmap/01-facts.md: MK-15, MK-16, MH-10, MH-18.
- This phase file, Step 4e.
- Port sources: inflect src/app-layer/jobs/agent-kill-switch-drill.ts and src/lib/agentic/kill-switch.ts (daily drill: a refusal for the wrong reason fails; ERROR is kept apart from FAILED; the drill states what it does not prove); inflect src/app-layer/usecases/agent-kill-switch.ts (engaging is idempotent, a lift is a stamped update, nothing is deleted); inflect src/lib/agentic/openshell/kill-drill.ts (a cancel response is a claim; only a broker read proves no order is working; a broker that cannot be reached is "not exercised", neither pass nor fail); inflect src/app-layer/integrations/connection-health.ts (only a broker 401 or 403 marks a credential failed; a Test never sets it); inflect src/lib/agentic/circuit-breaker.ts (latch with owner reset); inflect src/app-layer/usecases/identity-restore-account.ts (compare-and-swap); nautilus_trader halt model (LGPL, ideas only); tradememory brake tests (MIT).
- The code as built: trading state v0 from 1g, the sentinel, the host-console lift stub, exits v0 from 1g2.

Before you change anything, check that the trading-state table, the trigger-hold rows, the sentinel mount and the host-console lift stub exist as the 4R PR body describes. If one differs, stop and report the difference. Do not build around it.

1. Trigger holds. Each trigger is a separate hold row (trigger, scope, detected_by, held_since, evidence). The state is the highest hold, ACTIVE < REDUCING < HALTED. A state that cannot be read reads as HALTED. FROZEN is per structure. SEND_BLOCKED is not stored: the Executor checks journal and state read and write before every send.
2. Wire every §5.5 row with its detector, state, scope and lift rule: envelope breach; stale data or feed outage; VETO or SELECT slot outage (self-lifts when the canary passes and no other trigger is held, D22, D43; a slot at SHADOW never sets a hold); reconciliation break (FROZEN on touched structures, every structure at the venue if attribution fails); UNKNOWN order (scope per OD-06, FROZEN on its structure, never retried); broker event (FROZEN, PAGE); ledger unwritable (REDUCING, exits spooled and sealed on recovery); journal or state unreadable (SEND_BLOCKED); clock skew above 1 s; IBKR session down outside the restart window; weekly login 30 minutes before Monday's open; session table not covering today (CALENDAR_NOT_COVERED); disk at 80%; Mandate expired; hard-cap disagreement (PAGE); AWAY(from, to); loss budget used up (binding to PAPER). Add a credential-failure trigger only on a broker 401 or 403 (REDUCING, PAGE). Some detectors do not exist yet: the IBKR session and weekly-login detectors come with the gateway in Phase 5, the disk detector with the heartbeat in Step 7f, the slot-outage detector with a slot at VETO in Phase 10. For each of those, build the hold kind, its scope and its lift rule now, test it by writing the hold through the trigger API (and, for IBKR, with the fake broker's ibkr personality), and list the missing detector with the step that connects it in the implementation note. The Phase 4 outline also names a heartbeat-gap trigger; §5.5 has no row for it and the heartbeat is Step 7f. Build no hold kind for it here; put it to the owner in the PR body (does §5.5 need a row, and with which scope and lift).
3. Entering REDUCING or HALTED cancels every working entry order in scope. Resting exits stay at the broker.
4. Only the owner sets HALTED: a session tap, the sentinel file, or granivan halt. No code path in the worker, Validator or Executor writes HALTED. HALT needs no reason, no confirmation and no signature.
5. Lifts. Lifting REDUCING or HALTED, unfreeze, leaving AWAY early and ADOPT_POSITION are signed owner commands with a reason, verified by the Executor (G39, G40). Until 4h the host-console stub signs them; the command format is final now so 4h changes only the signer. A lift is refused while any other hold at that scope is still held. The hold of an UNKNOWN order cannot be lifted, even with a valid signature, while that order is still UNKNOWN: it lifts only after the reconciler resolves it by the §4.8 evidence rule (G7).
6. FLATTEN: a signed command plus a second confirmation. Close every structure with the exit ladder at exit_max_min = 5; the second confirmation may allow natural + 2 ticks. Limit orders only, outsideRth=false. Allowed in every state except SEND_BLOCKED.
7. The §5.4 action table becomes one function allowed(action, state, structureState) in packages/core, used by both the Validator (TRADING_STATE_FORBIDS) and the Executor. A test enumerates every cell.
8. Measurement stage (D42, edge verdict NO_EVIDENCE): when the stage's loss budget or round-trip count is used up, the strategy's binding drops to PAPER through the same trigger path (§5.5). New entries stop. Open live structures keep their automatic exits, their resting profit-takes and their reconciliation on the live Executor until closed; the drop never moves an open live structure to the paper stack and never strands its exit.
9. Daily HALT drill (scheduled, paper binding only): engage a real HALT and drive the real send gate, and require a refusal that names HALTED. Trading state is stored per account and binding (§5.3), so the drill runs on a dedicated paper drill account alias (a second broker paper account the owner opens; if 4R did not find one in the account table, stop and ask the owner: no owner action covers it yet) with its own trading-state row and its own canary structure, never on the paper account that carries the 4H-evidence days or the soak. Assert the canary's resting profit-take survived, and that a far resting entry order placed before the HALT is gone, by a broker read of open orders, never by the cancel response alone; a broker that cannot be reached records the drill as ERROR ("not exercised"), never as passed. A refusal for another reason fails the drill. Record ERROR apart from FAILED. The drill record states that it does not prove the live binding. The drill's write of HALTED and its lift are an exception to "only the owner sets HALTED": confirm it with the owner in the PR before merge, and limit it by code to the drill alias on the paper binding (a test proves it refuses any other account and the live binding).

Order-path rules this step must keep: limit orders only; one sender; seal before send; an UNKNOWN is never retried and never ages out; exits are never blocked by an entry gate (automatic exits run in REDUCING; in HALTED only owner-signed closes and FLATTEN run); fail closed for new risk. Each trigger names its state: REDUCING, FROZEN or SEND_BLOCKED. Only the owner sets HALTED.

Tests (CI, real Postgres, fake broker):
- A drill test per trigger: with one open structure at its OD-41 loss exit, fire the trigger and assert the state, the scope, that entries refuse, and that the loss exit is still sent (or, for HALTED and SEND_BLOCKED, that it is not, per §5.4).
- An unreadable state row reads as HALTED.
- A self-lifting slot outage lifts only when no other hold exists.
- A forged lift written with the desk role is ignored.
- FLATTEN without the second confirmation sends nothing.
- A grep guard: no code outside the owner command handlers and the paper drill handler writes HALTED; the drill handler refuses any account but the drill alias and the live binding.
- A signed lift of an UNKNOWN hold while the order is still UNKNOWN is refused.
- Measurement-stage budget used up with one open live structure: the binding drops to PAPER, a new entry refuses, and the structure's loss exit is still sent by the live Executor.
- Market halt (MK-15) and limit up-limit down (MK-16) on a recorded day: entries refuse (QUOTE_STALE or the feed trigger); an exit with no fresh VenueQuote sends nothing, writes its page source row and leaves the profit-take resting (EXIT_NO_VENUE_QUOTE). The ladder restart after the halt is Step 4f's test.
- The drill handler refuses to write HALTED for any account but the drill alias, and for the live binding.

Deliver per the Definition of done. This step is Significant (it is the stop mechanism and changes soak-frozen services). The PR includes a rollback plan (revert to the v0 trigger set; the hold table stays) and a risk note (a missed trigger lets new risk through; a wrong cell in §5.4 could block an exit; the per-cell test and the per-trigger drill are the proof).
```

**Hardening.**

- [ ] Every §5.5 row has a drill test with an open structure at its loss exit.
- [ ] Every §5.4 cell is tested.
- [ ] Unreadable state reads as HALTED.
- [ ] No automatic path writes HALTED (grep guard).
- [ ] Entering REDUCING or HALTED cancels entry orders and leaves resting exits.
- [ ] A lift is refused while another hold at that scope is held.
- [ ] A slot at SHADOW never sets a hold.
- [ ] Credential failure is set only by a broker 401 or 403.
- [ ] FLATTEN uses limit prices and needs the second confirmation.
- [ ] The daily drill fails on a refusal for the wrong reason.
- [ ] The daily drill runs only on the paper drill alias; the owner confirmed its HALTED write in the PR.
- [ ] An UNKNOWN hold is never lifted while the order is UNKNOWN (G7).
- [ ] A binding drop to PAPER keeps the exits of open live structures running.
- [ ] Every trigger whose detector is built later has its hold kind, scope and lift rule now, and the implementation note names the step that connects its detector.
- [ ] The drill, run against the fake broker in CI, fails when the refusal names a code other than HALTED, and records ERROR apart from FAILED.
- [ ] The drill proves the cancelled entry order is gone by a broker read of open orders, not by the cancel response.
- [ ] The heartbeat-gap trigger named by the outline and missing from §5.5 is put to the owner in the PR body.

**Exit.** Every trigger sets its state with its scope, lifts are signed and verified by the Executor, and exits keep running in REDUCING.

### Step 4f — Exit safety and the expiry calendar

**Goal.** Make every exit path safe by construction: combination closes only, one working exit per structure, an expiry calendar per broker that closes before the earliest liquidation window, typed assignment and exercise states, and no automated exercise.

**Depends on.** 4e · **Change class.** Significant (changes how the Executor closes positions) · **Open decisions.** OD-12, OD-41, OD-58

```text
You are implementing Step 4f of the granivan roadmap: Exit safety and the expiry calendar.

Read first:
- CLAUDE.md, services/executor/CLAUDE.md, apps/worker/CLAUDE.md.
- docs/roadmap/02-architecture.md §4.7 (ExitIntent), §5.4, §6.3 (EXPIRY_TOO_NEAR), §6.4.5 (exits, one working exit, exit price ladder, FLATTEN, expiry), §6.4.6 (reconciler, broker events), §18 (heartbeat escalation), §11: G5, G7, G8, G10, G11, G38.
- docs/roadmap/00-decisions.md: D38, OD-12, OD-41, OD-58.
- docs/roadmap/01-facts.md: IB-18, IB-19, IB-20, IB-35, AL-11, AL-12, AL-14, AL-15, AL-16, AL-19, MK-1, MK-10, MK-11, MK-12, MK-13, MK-15, MK-16.
- This phase file, Step 4f.
- Port sources: inflect identity-restore-account.ts (compare-and-swap: act only if the state is still what you read).
- The code as built: exits v0 (1g2), the reconciler (1e2), the session table (1g0), the trigger API from 4e.

Before you change anything, check that the ExitIntent type, the §6.4.5 exit checks (1) to (5), the OCA group at IBKR, the reconciler's typed broker events and the session-table expiry dates exist as the 4R PR body describes. If one differs, stop and report the difference. Do not build around it.

1. Combination closes only (G5, G11). Every exit is one combination whose legs are exactly the reconciled open legs, ratio preserved, with close intent. No leg-by-leg close, ever, including in FLATTEN and in the reconciler's repair path.
2. One working exit per structure (G38). Keep the 1g2 behaviour and prove it: at IBKR modify the resting profit-take in place; where modify is unavailable, cancel and wait for the broker's cancel confirmation before sending; a cancel refused because the order filled ends the exit. Add the invariant check to the reconciler: every open structure has exactly one working exit or a recorded reason; otherwise EXIT_WORKING_EXIT_EXISTS or a repair through the same path.
3. EXPIRY_TOO_NEAR: the Validator refuses an XSP entry whose expiry is inside the next 7 trading days on the session table.
4. Expiry calendar per broker: a table of (venue, product, expiry date, last safe close time), built from the session table's close for that product on that day (an expiring XSP series stops trading at 16:00 ET, not 16:15, MK-1; an early close moves it). The last safe close time is before the earliest broker liquidation window, with a margin that is a policy key and may only move earlier: at IBKR at least 2 hours before that close, because liquidations "generally" start then (IB-19); at Alpaca before auto-liquidation, which starts about 15:30 ET on a 16:00 close and may cancel a working close and send a market order (AL-11, AL-12; the times are upper bounds not confirmed for a Trading API account). The worker's time exit (OD-41: close at the 21 → 7 DTE boundary) must fire before that time; a structure still open at it is closed by the exit ladder. A row missing for an open structure's expiry is CALENDAR_NOT_COVERED (REDUCING) and a PAGE.
5. Escalation: from the 2nd trading day before expiry, the worker writes an expiry-escalation source row every 30 minutes for each XSP structure still open, until it is closed or the owner acknowledges it (an owner_command row of kind ACKNOWLEDGE naming the structure; §9.3 classes it as acknowledging: a session and one tap, no signature, and it stops the repeat of that one page only, OD-75). Step 7f routes those rows as PAGE and adds the count to the heartbeat payload (§18.1, §18.2); until then they follow the "Page before Step 7f" rule.
6. Assignment and exercise states. Add typed structure states ASSIGNED, EXERCISED, EXPIRED_WORTHLESS and LIQUIDATED_BY_BROKER, set only by the reconciler from typed broker events (§6.4.6). Each sets REDUCING, FROZEN on the structure, and PAGE (§5.5). A position change with no event is a break, never adopted except by ADOPT_POSITION (G10). At Alpaca these events are non-trade activities that must be polled and post around 21:00 ET, on paper only the next day (AL-16): until the activity arrives the change is a break, and the arriving activity explains it; nothing is adopted by inference (G8). Record in the implementation note that an unfunded assignment at Alpaca locks option trading on that underlying until the account holder contacts support, and the Margin Team may close or exercise positions (AL-19): a position change it makes is a broker event (§5.5) like any other.
7. Exercise is never automated (OD-12). No code path sends an exercise or lapse instruction; at IBKR such a request is irrevocable (IB-18). Do-not-exercise (DNE): record whether the venue supports it (AL-14, AL-15) as a fact; send none. For later American-style products, add an ex-dividend check that refuses an entry with a short call whose ex-date falls before expiry (MK-13, IB-20); XSP is European and cash-settled, so the check is a no-op for it, with a test.
8. Broker combination stops (D38, OD-58): the ExitIntent has a stop field that is always empty until OD-58 is decided. The Executor refuses any ExitIntent with a stop set. Record that the field exists and why it is empty in the implementation note.
9. Exit price: the exit ladder from §6.4.5. Never pay more than the width to close a credit spread (for an iron condor, the wider wing's width), in money per contract × multiplier (G2); never accept less than zero to close a debit spread. The width cap also binds FLATTEN's natural + 2 ticks. A negative combo price is a valid value (IB-35). With no fresh VenueQuote: send nothing, PAGE, the profit-take stays (EXIT_NO_VENUE_QUOTE); when a fresh VenueQuote returns, the ladder restarts at the mid, never at the step its clock reached during the gap. The ladder's policy keys (exit_step_s, exit_max_min, exit_recon_max_age_s) are read like every other key; 4R confirms what an exit does when one is missing and asks the owner if §6.4.5 does not say (G11 and G12 must both hold).

Order-path rules this step must keep: limit orders only, never a market order, also for exits; one sender; the journal is sealed before every exit send; an UNKNOWN exit is never retried and its structure is FROZEN; exits are never blocked by an entry gate (no envelope, Mandate scope, meter or preview check runs on an exit); fail closed for new risk. A broker event sets REDUCING and FROZEN; an unreconciled structure gives EXIT_RECON_STALE; only the owner sets HALTED.

Tests (CI, real Postgres, fake broker in both personalities):
- A leg-by-leg exit attempt is refused (a test constructs one).
- Two exits on one structure: the second refuses EXIT_WORKING_EXIT_EXISTS or modifies the first.
- An XSP structure open on the 2nd trading day before expiry writes an escalation row every 30 minutes on a fake clock, and stops after a verified ACKNOWLEDGE or the close; an unsigned ACKNOWLEDGE row stops nothing.
- Market halt (MK-15) and limit up-limit down (MK-16) on a recorded day: when quotes return, the exit ladder restarts at the mid, never at the step it would have reached during the halt.
- The calendar closes a structure before 14:00 ET on expiry day at IBKR in a fake-clock test, and before 11:00 ET on a 13:00 early close.
- The calendar closes a structure at Alpaca before 15:30 ET on a 16:00 close.
- An iron condor exit never pays more than the wider wing's width, FLATTEN included.
- A quote gap mid-ladder: after the gap the ladder restarts at the mid.
- Each typed broker event sets its state, REDUCING, FROZEN and a PAGE.
- A grep guard: no exercise or lapse call exists.
- An ExitIntent with a stop set refuses.
- A credit-spread exit never pays more than the width; a debit-spread exit never accepts less than zero; a negative price passes.

Deliver per the Definition of done. This step is Significant (it changes how the Executor closes positions). The PR includes a rollback plan (revert to the 1g2 exit path; the calendar table stays, unread) and a risk note (an exit blocked by mistake leaves a live position at expiry; the per-broker calendar and the PAGE are the guards, and the fake-clock tests are the proof).
```

**Hardening.**

- [ ] No leg-by-leg close exists in any path, FLATTEN and repair included.
- [ ] The one-working-exit invariant is checked by the reconciler.
- [ ] EXPIRY_TOO_NEAR has a case file.
- [ ] The calendar's last safe close is before IBKR's liquidation window and Alpaca's auto-liquidation, read from the session table's close for that day (early closes and the 16:00 ET expiring-XSP close included).
- [ ] The 2nd-day PAGE repeats every 30 minutes until closed or acknowledged.
- [ ] Assignment, exercise, expiry and broker liquidation are typed states set only by the reconciler.
- [ ] No exercise or lapse call exists (grep guard).
- [ ] The stop field is refused while OD-58 is open.
- [ ] Exit price bounds hold for credit and debit spreads, negative prices included.
- [ ] Every exit path skips entry gates.

**Exit.** Every exit is a single combination limit order, there is at most one working exit per structure, and no XSP structure can reach a broker liquidation window without pages.

### Step 4g — Ticket hardening

**Goal.** Make the ticket the only thing the Executor trusts from GATE: an asymmetric signature bound to every input that decided the trade, checked against the database clock, single use, and recomputed by the Executor.

**Depends on.** 4c · **Change class.** Significant (the authority boundary between GATE and VAULT) · **Open decisions.** OD-08

```text
You are implementing Step 4g of the granivan roadmap: Ticket hardening.

Read first:
- CLAUDE.md, services/validator/CLAUDE.md, services/executor/CLAUDE.md.
- docs/roadmap/02-architecture.md §4.1 (canonical JSON), §4.10 (ApprovalRequest), §4.12 (Ticket), §6.4.1 (lease and epoch), §6.3.1 (TICKET_INVALID, TICKET_EXPIRED, NONCE_USED, APPROVAL_SIGNATURE_MISSING, HARD_CAP_EXCEEDED), §11: G3, G6, G7, G28, G39, G41.
- docs/roadmap/00-decisions.md: OD-08.
- docs/roadmap/01-facts.md: UI-20, MK-1.
- This phase file, Step 4g.
- Port sources: inflect src/app-layer/usecases/external-write-approval.ts (approval seam pattern); inflect src/lib/agentic/context-integrity.ts (sealed, hash-linked hand-off; chain head stored outside the blob; asOf freshness per layer; a size cap halts and never truncates); inflect src/lib/security/signature-suite.ts (a named suite: Ed25519 now, P-256 added later as its own suite); clearfills packages/risk-firewall/src/clearfills_firewall/attestation.py (Apache-2.0, idea); inflect src/lib/agentic/a2a/receipt.ts and src/lib/agentic/a2a/signer-key.ts (pattern, the 1d port: the Executor verifies against its configured public key, never one the ticket names, and recomputes the digest from the exact stored bytes before it believes any field; retired public halves are kept); osauer/canary internal/daemon/order_token_redemption.go (MIT, idea: single use, consumed in the same transaction as the journal entry); OptionWorkstation rust-backend/src/strategy.rs (Apache-2.0, idea: approval bound to the Proposal and Snapshot hashes, the Executor recomputes and refuses on any difference).
- The code as built: the v0 ticket from 1d, the nonce table, the Executor's journal reservation.

Before you change anything, check that the v0 ticket signer, the paper Ed25519 key, the nonce table and the journal reservation transaction exist as the 4R PR body describes. If one differs, stop and report the difference. Do not build around it.

1. Ticket schema packages/core/src/ticket.ts with every §4.12 field: account, venue, binding; every leg's contract identity, ratio, side and position intent; quantity, net limit, worst acceptable price; time in force; strategy instance, Proposal hash, Snapshot hash, Verdict hash, Mandate version and hash; under APPROVE_EACH and origin=owner, the ApprovalRequest hash and the signing credential id; expires_at and nonce; the signature suite name. The signed bytes are the RFC 8785 canonical JSON of everything but the signature.
2. Signature suite: ed25519-v1 by name, so a later suite is added beside it, never in place. Each binding has its own key; the paper key is never accepted by the live Executor and the reverse (G41). The Executor verifies against the public key configured for its binding, never a key or key id the ticket supplies for itself. The private key is mounted only into its validator container (G28).
3. Expiry: 120 s (OD-08), compared with the database clock in the same transaction that consumes the nonce, reserves the journal entry and checks the sender epoch (§6.4.1). A container clock is never read.
4. Recompute and compare. The Executor re-reads the Proposal, Verdict, Snapshot and Mandate by hash, recomputes the structure's maximum loss, defined risk and quantity from the legs, and refuses on any difference: TICKET_INVALID for a hash or signature difference, HARD_CAP_EXCEEDED (with REDUCING and PAGE) for a hard-cap difference.
5. Owner binding. Under APPROVE_EACH and origin=owner, the Executor refuses a ticket without the bound owner assertion (APPROVAL_SIGNATURE_MISSING), and re-verifies the assertion with the verifier library (stubbed at the host console until 4h; the field shapes are final now).
6. Replay: a nonce is consumed once; a second use refuses NONCE_USED. A ticket for another binding refuses TICKET_INVALID.
7. Context integrity: the Snapshot hash a ticket names must be a sealed Snapshot for its account whose as-of time is within its policy age at the Executor's check, on the database clock; an older one refuses QUOTE_STALE. A newer Snapshot sealed in between does not refuse the ticket: the Executor's fresh VenueQuote and the ticket's worst acceptable price bound the send (§6.4). The chain head is stored apart from the blob.
8. Key rotation is Step 13d. Record the key id on every ticket now so rotation needs no schema change.

Order-path rules this step must keep: limit orders only; one sender; the journal is sealed before the send, in the same transaction that consumes the nonce; an UNKNOWN is never retried; exits do not need a GATE ticket and are never blocked by ticket checks (they pass the §6.4.5 checks instead); fail closed for new risk. A ticket refusal sends nothing; a hard-cap difference sets REDUCING and pages; a journal that cannot be written gives SEND_BLOCKED.

Tests (CI, real Postgres):
- Flip one byte of each signed field in turn: every flip refuses.
- A ticket replayed after use: NONCE_USED.
- A ticket at 121 s by the database clock with the container clock set back: TICKET_EXPIRED.
- A paper ticket at the live Executor: TICKET_INVALID.
- A ticket signed with a fresh key whose key id names that key: TICKET_INVALID (the Executor uses only its configured key).
- A ticket for another account alias at the same binding: TICKET_INVALID or HARD_CAP_EXCEEDED, and nothing is sent (G37, §6.4.4).
- A ticket whose legs carry a multiplier other than the contract's (for XSP, USD 100, MK-1): the recomputed maximum loss differs and the ticket refuses.
- A ticket whose quantity disagrees with the recomputed hard cap: HARD_CAP_EXCEEDED, REDUCING, PAGE.
- An APPROVE_EACH ticket without the owner assertion: APPROVAL_SIGNATURE_MISSING.
- Concurrency: two Executors (one stale epoch) consume one ticket; one sends, one refuses LEASE_NOT_HELD.

Deliver per the Definition of done. This step is Significant (it is the authority boundary between GATE and VAULT). The PR includes a rollback plan (accept v0 and v1 tickets for one release, then v1 only; recorded in the implementation note) and a risk note (a field left out of the signed bytes can be changed in transit; the byte-flip test over every field is the proof).
```

**Hardening.**

- [ ] Every §4.12 field is inside the signed bytes (byte-flip test per field).
- [ ] Expiry is read from the database clock.
- [ ] The nonce is consumed in the journal reservation transaction.
- [ ] Paper and live keys are not interchangeable.
- [ ] The Executor recomputes maximum loss, defined risk and quantity itself.
- [ ] A missing owner assertion refuses under APPROVE_EACH and origin=owner.
- [ ] The suite name and key id are on every ticket.
- [ ] Exits are not routed through ticket checks.

**Exit.** The Executor sends an entry only on a fresh, single-use, binding-specific ticket whose every input it has recomputed.

### Step 4h — Owner signing v0

**Goal.** Replace the host-console stub signer with owner passkeys: a device registry, enrolment at the console, one verifier library, narrowing versus widening, the widening hold with one-tap cancel, and the first desk pages that collect signatures.

**Depends on.** 4g, 1h · **Change class.** Significant (owner authority and a security boundary) · **Open decisions.** OD-08, OD-63; owner action OA-16

```text
You are implementing Step 4h of the granivan roadmap: Owner signing v0.

Read first:
- CLAUDE.md, packages/core/CLAUDE.md, services/executor/CLAUDE.md, services/validator/CLAUDE.md, apps/desk/CLAUDE.md.
- docs/roadmap/02-architecture.md §3 (granivan_authority, the registrar role), §4.10 (ApprovalRequest), §4.14 (device registry), §4.16 (owner command), §9.3 (commands by class), §14 (known weaknesses), §15 (owner authority and signatures, all points), §11: G25, G28, G30, G39, G40, G41, G44.
- docs/roadmap/00-decisions.md: D19, D48, OD-08, OD-63; OA-16.
- docs/roadmap/01-facts.md: UI-11, UI-20, UI-22, UI-28.
- This phase file, Step 4h.
- Port sources: clearfills packages/clearfills-desk/src/clearfills_desk/webauthn_verifier.py (Apache-2.0, idea only); inflect src/lib/security/signature-suite.ts (add a named P-256 suite later; here WebAuthn ES256); inflect src/lib/auth/device-token-auth.ts (pattern); inflect src/lib/auth/security-events.ts (adapt: failed assertions, enrolment and revocation become ledger records with no credential material).
- The code as built: the host-console stub signer and every command that uses it (Mandate, lifts, unfreeze, ADOPT_POSITION, AWAY early, ladder moves), /api/v1 and desk v0 from 1h, the TLS terminator.

Before you change anything, check that OA-16 is done (the owner confirms in writing), that the desk is served on the tailnet HTTPS host name, and that every command signed by the stub has the canonical command shape this prompt assumes. If one differs, stop and report the difference. Do not build around it.

1. Device registry (§4.14) in granivan_authority, hash-chained, written only by the registrar role: credential_id, kind (passkey now; secure_enclave_p256 in Phase 9), public_key, rp_id, enrolled_by, enrolled_at, effective_at, revoked_at, prev_hash, entry_hash. Every change is a ledger record and a notice to every other enrolled credential.
2. RP id: the tailnet HTTPS host name the desk is served on. UI-28: it can be at most <tailnet>.ts.net, and renaming the tailnet or the machine orphans every credential. Record the RP id on each registry entry and add a runbook line that names this risk.
3. Enrolment. granivan enrol, run at the host console as the operator account, prints a one-time code that the new device echoes; that enrols the first credential. A later credential is added by an enrolled, unrevoked credential's signature after the hold, or by granivan enrol. effective_at is after the hold.
4. Verifier library, one only, in packages/core/src/owner-signature/: challenge = SHA-256 of the RFC 8785 canonical JSON of the object; user verification required (an assertion without the UV flag refuses); origin and RP id checked; sign count recorded (when the stored and the presented count are both non-zero, a count that does not increase refuses; a count of 0 is accepted and recorded). That a synced passkey reports 0 is not a fact in 01-facts.md: the paper probe below records what the owner's devices report, as a fact file. Every signed payload carries a nonce, an expiry (5 minutes; an ApprovalRequest uses its own §4.10 expiry) and the target binding; a paper payload is refused by live. A verifier that cannot read the registry refuses. Revocation is immediate. Synced passkeys may sign every command, widenings included (D48): do not refuse a credential for its backup-eligible or backed-up flag at enrolment or at assertion; record both flags on the registry entry only. The library is built so that the iOS Secure Enclave P-256 format (Phase 9) is added later as its own named suite beside WebAuthn, never in place of it; it is used by GATE, VAULT and, later, the updater.
5. Who verifies (§15 table): GATE (validator) for trade approvals, owner orders, Mandate revisions and slot moves; VAULT (executor) for lifts, leaving AWAY early, unfreeze, ADOPT_POSITION, exit cancel or replace, close, FLATTEN, execution-ladder moves, alert mutes, and device enrolment and revocation (writing through registrar); the native updater for releases (later). DESK only carries bytes (§4.16) and never verifies.
6. Narrowing versus widening (§9.3, G40). Narrowing needs a session and one tap and takes effect at once: HALT, REDUCING, AWAY, cancel an entry order, lower a rung, demote a slot, deny an approval, a Mandate tighten operation, revoke a credential, cancel a pending widening. Cancelling an exit order, ADOPT_POSITION and leaving AWAY early are widening (G40). Widening needs a fresh signature. No keyboard shortcut or command palette may trigger a widening.
7. The widening hold (OD-63, default 10 minutes, a Mandate policy key the owner may set to 0) applies to: a Mandate revision that raises a limit or widens scope, a ladder move upward, a slot move upward, a release promotion to live, a device enrolment. At the start of the hold a notice goes to every enrolled device. Until Step 7f routes PUSH or PAGE, show the notice on every desk session and write it to the host console; where a PAGE path exists as built (4R records it), send it as a PAGE too (§15 point 7, §18.2). Every device-registry change gets the same notice. One tap from any session cancels, with no signature. A trade approval has no hold.
8. ApprovalRequest (§4.10, OD-08): expires at min(issue + 10 minutes, end of the entry window). The client renders the card from the canonical bytes and computes the hash itself; it never signs a hash supplied alone. After a valid signature GATE re-validates on a fresh snapshot and signs a 120 s ticket only if the candidate_id is unchanged and the fresh VenueQuote price is inside the request's price bound; else APPROVAL_STALE. An expiry records NO_TRADE: OWNER_ABSENT. A signature for an expired request is recorded and ignored.
9. Store every signed object with its assertion. The acting zone writes what it verified to the ledger; the desk shows the read-back from the acting zone, never its own copy.
10. Desk v0 pages, through /api/v1 only (G44): enrolment, the ApprovalRequest card, signed lifts, and a command inbox showing pending holds with a cancel button. The session cookie is HttpOnly, Secure, SameSite=Strict, 30 minutes idle, 12 hours absolute. HALT stays one tap with no reason. Failed assertions, enrolments and revocations are ledger records and log lines with no credential material.
11. Retire the host-console stub for every command except granivan enrol and granivan halt.

Order-path rules this step must keep: this step adds no send path. Limit orders only; one sender; seal before send; an UNKNOWN is never retried; exits are never blocked by a signing failure (automatic exits need no owner signature; an owner close or FLATTEN that fails verification sends nothing and the resting profit-take stays); fail closed for new risk (an unverifiable signature refuses APPROVAL_SIGNATURE_INVALID). Only the owner sets HALTED, and HALT never needs a signature.

Tests (CI, with a software WebAuthn authenticator; no vendor call). In unit tests, build assertions from a test P-256 key pair in the WebAuthn authenticator-data and client-data layout, with the UV flag and the sign count set per case. In Playwright, use Chromium's virtual authenticator (the WebAuthn domain of the Chrome DevTools Protocol). Any WebAuthn server library you add passes the licence allowlist of 0a2 and is pinned exactly (G33).
- A replayed assertion refuses; a wrong origin refuses; a wrong RP id refuses; an assertion without UV refuses.
- A paper-bound payload at live refuses.
- A command presented more than 5 minutes after issue (database clock) refuses; a reused command nonce refuses.
- A widening cancelled inside the hold never takes effect; a narrowing takes effect at once.
- A revoked credential refuses at once.
- A registry that cannot be read refuses every signed command.
- A registry row written with the desk role is ignored by GATE and VAULT.
- ApprovalRequest: expiry gives NO_TRADE: OWNER_ABSENT; a changed candidate gives APPROVAL_STALE.
- A sign count that does not increase, with both counts non-zero, refuses; a count of 0 is accepted and recorded.
- An assertion from a credential with the backup-eligible flag set verifies and may sign a widening (D48); the flag is recorded on the registry entry.
- A narrowing command (HALT, cancel a pending widening) needs no assertion; a widening command without one refuses.
- Playwright on the dev stack: enrol, sign a lift, cancel a hold.

Paper probe run by hand (not CI): enrol the owner's two devices, sign one Mandate revision, cancel one widening inside the hold. Record the result as a fact file, with the sign count and the user-verified flag each device reports.

Deliver per the Definition of done. This step is Significant (owner authority and a security boundary). The PR includes a rollback plan (re-enable the host-console stub for every command behind a source constant; credentials stay enrolled) and a risk note (D48 accepts that a compromised desk can show one object and ask the passkey to sign another, and that a stolen Apple ID can add a passkey; the hold, the notice to every device and OA-16 are the controls; name them).
```

**Hardening.**

- [ ] One verifier library; no zone has its own copy.
- [ ] Synced passkeys sign widenings (D48); no check refuses a credential for its backup flags.
- [ ] DESK verifies nothing; every verify happens in the acting zone.
- [ ] UV is required on every assertion.
- [ ] The challenge is computed by the client from canonical bytes.
- [ ] The hold applies to every §15 point 7 widening and to none of the narrowings.
- [ ] Cancel works from any session, with no signature.
- [ ] Until 7f the hold notice reaches every desk session and the host console, and a PAGE where one exists as built.
- [ ] A signed command older than 5 minutes, or with a used nonce, refuses.
- [ ] The sign-count rule never refuses a 0 count, and the observed counts are a fact file.
- [ ] The RP-id rename risk is in the runbook.
- [ ] No keyboard shortcut triggers a widening.
- [ ] OA-16 is confirmed done before merge.
- [ ] The host-console stub signs nothing but enrol and halt.

**Exit.** The owner signs Mandates, approvals and lifts with a passkey; widenings wait out the hold and can be cancelled with one tap.

### Step 4i — GATE model slots

**Goal.** Build validator-review, the GATE model slots (System 1 and System 2), so that Steps 10e and 11d change only configuration. Every slot starts at SHADOW and, in this step, answers "absent".

**Depends on.** 4a · **Change class.** Significant (a new process in GATE whose output the signer reads) · **Open decisions.** none

```text
You are implementing Step 4i of the granivan roadmap: GATE model slots.

Read first:
- CLAUDE.md, services/validator/CLAUDE.md.
- docs/roadmap/phases/phase-07-operations.md, Step 7b item on the egress proxy (the allowlist file format only).
- docs/roadmap/02-architecture.md §2 and §3 (zones, the validator-review-<b> process, the validator_review role, egress proxy), §5.2 (model authority), §6.3 (review verdicts in the check order), §6.3.1 (MODEL_VETO, REVIEW_ABSENT), §7 (models), §16 (licence classes), §11: G4, G19, G20, G21, G22, G24, G27, G29, G35, G37, G42, G46, G47, G49.
- docs/roadmap/00-decisions.md: D9, D22, D43.
- This phase file, Step 4i.
- Port sources: bitra (MIT, idea; github.com/BijectiveLabs/bitra) src/trading_research_agents/risk/gate.py and src/trading_research_agents/llm/providers/typesafe.py (a failed answer is absent, never a "no").
- The code as built: the 4a rule engine and its review-verdict placeholder (listed in services/validator/src/rules/pending.ts), the database roles of 0c, and deploy/compose.paper.yml from 1i (add the validator-review-paper service there). There is no egress proxy yet; Step 7b builds it.

Before you change anything, check that the 4a engine has a review-verdict placeholder, and that the validator_review database role exists with write access to review_verdict only. If one differs, stop and report the difference. Do not build around it. The egress proxy does not exist yet (Step 7b builds it); do not build it here.

1. Create services/validator-review as its own container per binding (validator-review-paper, validator-review-live). It holds its own model keys (none in this step) and no signing key. It writes only review_verdict, through the validator_review role.
2. Slots: one per (layer = GATE, system = S1 or S2, question). A slot has an authority rung (OFF, SHADOW, VETO; the Validator's reviewer stops at VETO). No slot is created above SHADOW (G46). A slot's rung is its slot_authority row. Promotion is a widening owner command verified by the signer and held (4h); this step builds no promotion path, so a slot stays at the rung it was created with until 4h and Step 10e.
3. Input: the sealed Proposal and the model view of the Snapshot only. Every request field must be on the model-view allowlist (G20, built in 10a0); until then the allowlist is empty and the request builder refuses any field, so no request can be built. No field of licence class IBKR, raw or derived, ever enters a request (§16, G19), and no quantity, NLV, P&L, account number or raw vendor price does (G20, G37); validator-review reads the account alias only. Untrusted text reaches a model only inside the fenced envelope (G21).
4. Output: a typed verdict, validated against a JSON schema (veto: boolean, reason_code from a closed list, slot id, model id and pinned version, prompt hash, request hash, latency). Output that fails the schema is an absent answer.
5. Tools: the model has no tool. It cannot send an order, read a broker service or write anything but its verdict row. A guard test lists the MCP clients of ibkr-read and alpaca-read and fails if validator-review is among them.
6. Egress: write validator-review's own allowlist block, empty, in deploy/egress/gate.yaml (the per-service file format Step 7b reads; one block per service; an empty block refuses everything). Step 7b builds the proxy that enforces it; Steps 10e and 11d add the vendor hosts. Until 7b, validator-review holds no model key and its request builder refuses every request (item 3), so nothing can leave; a test proves it.
7. Absent answers (G22): a timeout, an error, a schema failure or a missing row is an incident with its own state, never "no veto". At SHADOW it changes nothing. At VETO it refuses entries with REVIEW_ABSENT. A VETO slot outage is the §5.5 self-lifting trigger (4e).
8. Signer side: the signer reads review_verdict rows for the Proposal hash. A verdict can only add a veto, and only at the slot's authority: at SHADOW it changes nothing; at VETO a veto refuses MODEL_VETO naming the slot. A verdict can never cause a SIGN. The signer itself makes no model call and has no internet egress (G4). This replaces the review-verdict placeholder; remove its entry from services/validator/src/rules/pending.ts.
9. Replay record: every call stores the request hash, the exact request bytes, the response bytes, model id and version, prompt hash, latency and the verdict. Replays read the store, never the vendor. A review_verdict row carries origin model_output and is never a training label, feature or example for another model (G24).
10. In this step S1 and S2 return absent at SHADOW for every Proposal, with the reason no_model_configured. That is the expected result.
11. G42: validator-review with all slots at SHADOW does not start a soak segment. Record this in the implementation note.

Model-step rules this step must keep: output is validated against a schema; the model has no tool that sends an order or reads a broker; every slot starts at SHADOW; only allowlisted model-view fields leave, through the egress guard; every call is recorded for replay; a missing answer is not a "no". Order-path rules: the Validator still sends nothing, and an exit never waits for a review verdict.

Tests (CI on recorded answers only; CI never calls a vendor, G49):
- A slot created above SHADOW fails to start.
- A SHADOW veto does not change the Verdict; a VETO veto refuses MODEL_VETO.
- A VETO slot with no row refuses REVIEW_ABSENT; a SHADOW slot with no row signs.
- A schema-invalid answer is absent.
- A request with a field not on the allowlist is refused before it leaves.
- validator-review cannot write any table but review_verdict.
- Guard test: validator-review is not an MCP client of a broker read service.
- An exit Proposal is never sent to validator-review.

Deliver per the Definition of done. This step is Significant (a new GATE process whose rows the signer reads). The PR includes a rollback plan (stop the container; every slot reads as absent, which at SHADOW changes nothing) and a risk note (a verdict that could cause a SIGN, or a slot above SHADOW, would put a model on the authority path; the tests above are the proof).
```

**Hardening.**

- [ ] No slot starts above SHADOW.
- [ ] A verdict can only add a veto; no code path turns a verdict into SIGN.
- [ ] Absent at VETO refuses; absent at SHADOW changes nothing.
- [ ] Output is schema-validated; invalid output is absent.
- [ ] The model has no tool; the broker-MCP guard passes.
- [ ] The egress allowlist block for validator-review is its own and empty, and until 7b the request builder refuses every request.
- [ ] Every call is stored for replay.
- [ ] The signer makes no model call and has no egress.
- [ ] validator_review writes only review_verdict.
- [ ] No IBKR-class field and no account number can enter a request (G19, G37); verdict rows are origin model_output (G24).

**Exit.** validator-review runs, every slot is at SHADOW and returns absent, and the signer's review check is proven at SHADOW and VETO on recorded answers.

### Step 4H-review — Hardening review of Phase 4

**Goal.** Attack what this phase built before it carries paper trades: adversarial inputs, property and mutation tests on every limit and hard cap, authority rows written by the wrong roles, and signing drills.

**Depends on.** 4f, 4h, 4i · **Change class.** Significant (it may change soak-frozen services to fix what it finds) · **Blocks.** 4H-evidence and the soak

```text
You are implementing Step 4H-review of the granivan roadmap: Hardening review of Phase 4.

Read first:
- CLAUDE.md and the CLAUDE.md of services/validator, services/validator-review, services/executor, packages/core.
- docs/roadmap/02-architecture.md §4.10 to §4.12, §4.14, §5, §6.3, §6.3.1, §6.4, §9.3, §13.5, §13.6, §14, §15, §11 (all G rules).
- docs/roadmap/00-decisions.md: every decision and OD this phase file lists.
- docs/roadmap/01-facts.md: IB-35 and every fact this phase file lists.
- This phase file, and every Phase 4 PR body and implementation note.
- docs/hardening/phase-3.md.

Before you change anything, check that every Phase 4 step is merged and that its hardening checklist is fully ticked with proof. If one is not, stop and report which. Do not review around it.

Part 1. Adversarial review. For each item, write a test that fails before a fix if the system is weak, then fix the weakness in the step's own module:
1. Every field of Proposal, Verdict, Ticket, Mandate, ApprovalRequest and owner command: missing, null, NaN, Infinity, negative zero, wrong type, an extra field, a string where a number belongs. Each refuses SCHEMA_INVALID, at the Validator and again at the Executor.
2. A Proposal that declares itself defined-risk but is a naked call; inverted strikes; a ratio that leaves a short leg uncovered; a multiplier changed from 100. Each refuses NOT_DEFINED_RISK or ARITHMETIC_MISMATCH at the Validator, and the Executor refuses a forged ticket for it.
3. Negative and zero combo prices (IB-35) through the band, the exit ladder and the arithmetic: never assume a price is positive or bounded.
4. Property tests (fast-check) on the envelope arithmetic, the tighten-operation classifier, the §5.4 allowed function and the meters; the arithmetic property test against py/quant (G14) on the same random structures.
5. Mutation tests on every Validator limit and every Executor hard cap (§13.6). A surviving mutant is a finding.
6. Authority rows: write each authority row (mandate, trading_state and trigger-hold clears and lifts, slot authority, device registry, review_verdict, reservations, counters) with the desk role and with the worker role (the outline's DESK and BRAIN roles). Prove GATE and VAULT refuse or ignore each one (§13.6). A trigger hold written by the worker is not in this list: §3.4 lets the worker write the holds it detects, because a hold only narrows.
7. Concurrency: parallel Proposals against every counter and reservation; parallel tickets against one nonce; two Executors with different epochs.
8. Wrong account and wrong binding: a ticket, a Mandate and a signed owner command made for paper are presented to live, and ones made for another account alias to the right binding. Each refuses at the zone that acts, and nothing is sent (G37, G41, §15 point 5).
9. Reservation crash window: kill the Validator after the reservation commits and before the ticket is handed on, and kill the Executor after the nonce is consumed and before the send. In both cases open risk and the structure count still include the entry until the ticket expires unused or the reconciler resolves the order; no slot is released early.
10. The D37 floor: a one-lot that is not the narrowest spread, a quantity-2 narrowest spread and a one-lot at exactly 2% of NLV each refuse ENVELOPE_PER_TRADE.
11. Licence class: no IBKR-class value is reachable from the daily-loss mark, the Greeks, a review request or any table outside the src=ibkr ledger partition (G19).
12. Placeholders: services/validator/src/rules/pending.ts is empty, and every check module of §6.3 has real behaviour and a case file for each code it raises.

Part 2. Drills, run on the paper stack and recorded:
1. Remove one policy key: entries refuse POLICY_KEY_MISSING, a loss exit passes.
2. Fire each §5.5 trigger with an open structure at its loss exit; record the state, the scope, and whether the exit was sent per §5.4.
3. Signing: replay a captured assertion; present an assertion from the wrong origin; sign a widening and cancel it inside the hold from another session; revoke a credential and sign with it at once.
4. HALT by session tap, by sentinel and by granivan halt; confirm the resting profit-take survives each.
5. Kill the Executor at each journal state with a ticket in flight; confirm no send is retried after UNKNOWN, and that a signed lift of the UNKNOWN hold is refused until the reconciler resolves the order.
6. Expiry calendar on a fake clock: an XSP structure left open into the 2nd trading day before expiry pages every 30 minutes and is closed by the ladder before the last safe close, on a full day and on a 13:00 early close.

Part 3. Report at docs/hardening/phase-4.md: each item, the test or drill that proves it, the finding, the fix and its PR, and what the review does not prove (live binding behaviour, IBKR WhatIf on a BAG, combo stops). Every finding that changes a safety rule is put to the owner before the fix is merged.

Order-path rules every fix in this step must keep: limit orders only; one sender; seal before send; an UNKNOWN is never retried; exits are never blocked by entry gates; fail closed for new risk; each failure names its state (REDUCING, FROZEN, SEND_BLOCKED); only the owner sets HALTED. Model rules: the GATE slots stay at SHADOW, output is schema-validated, no model tool reaches a broker, a missing answer is not a "no".

Deliver per the Definition of done. This step is Significant (its fixes may change soak-frozen services). Each fixing PR includes a rollback plan and a risk note.
```

**Drills.**

- [ ] A removed policy key refuses entries and passes exits.
- [ ] Every §5.5 trigger fired with an open structure at its loss exit, result recorded.
- [ ] A replayed assertion is refused.
- [ ] A wrong-origin assertion is refused.
- [ ] A widening cancelled inside the hold never takes effect.
- [ ] A revoked credential is refused at once.
- [ ] HALT by tap, sentinel and console each leaves the profit-take resting.
- [ ] A kill at each journal state never leads to a retried send, and the UNKNOWN hold cannot be lifted before reconciliation.
- [ ] A paper or wrong-account ticket, Mandate and command each refuse at live.
- [ ] A crash between reservation and send never releases a slot early.
- [ ] The expiry drill closes before the last safe close on a full day and an early close.
- [ ] Every authority row written by desk or worker is refused or ignored.
- [ ] No surviving mutant on any limit or hard cap.
- [ ] services/validator/src/rules/pending.ts is empty.

**Exit.** docs/hardening/phase-4.md lists every item with its proof, every finding is fixed or accepted in writing by the owner, and no mutant survives.

### Step 4H-evidence — Operational evidence of Phase 4

**Goal.** Show on ten paper trading days that the full rule set works on real paper data: every refusal reason seen at least once, zero false approvals in the replay audit.

**Depends on.** 4H-review · **Change class.** Standard (runs and records; no code change unless a finding needs one, which is its own PR) · **Must close before.** the soak start

```text
You are implementing Step 4H-evidence of the granivan roadmap: Operational evidence of Phase 4.

Read first:
- CLAUDE.md.
- docs/roadmap/02-architecture.md §6.3, §6.3.1, §5.5, §11: G13, G26, G42, G49.
- This phase file, docs/hardening/phase-4.md.
- The paper ledger and the replay tool as built.

Before you change anything, check that 4H-review is merged with no open finding, that the paper binding runs the code this phase merged, and that the replay tool can re-run a day's Verdicts from the ledger. If one differs, stop and report the difference. Do not build around it.

Part 1. Run ten paper trading days on the paper binding with the full rule set, the signed Mandate and passkey signing. Do not change soak-frozen code during the ten days; a fix restarts the count.

Part 2. Forced-rejection suite. On the paper stack (not in CI, which never calls a vendor), run a scripted suite that makes every Validator and Executor refusal code in §6.3.1 fire at least once, including the codes this phase added. For each code record the date, the Proposal hash and the Verdict. A code that cannot be forced on paper is listed with the reason and the CI case file that covers it instead.

Part 3. Replay audit and report. Replay every Verdict of the ten days from the ledger and compare: every SIGN must still sign and every REFUSE must still refuse with the same codes. A SIGN that replays as REFUSE is a false approval; the target is zero. A REFUSE that replays as SIGN, or with other codes, is a replay mismatch; the target is also zero. A Verdict priced from an IBKR VenueQuote is replayed only inside the replay tool from the src=ibkr partition, and the report carries counts and codes only, never a quote (G19, §4.9).

Run-only criteria for the ten days, each read from the ledger and the metrics: zero sends without a valid ticket; zero exits refused by an entry check; zero structures with two working exits (G38); zero envelope breaches past a SIGN (open risk, structure count and daily loss recomputed from the ledger never exceed the Mandate at any SIGN); the daily meter average and the daily OER recorded on every day, with no day above its limit (reaching a limit must show as refusals, never as an overshoot); ten daily HALT drill records with zero FAILED; at least one entry signed under APPROVE_EACH with a passkey; every ApprovalRequest that expired recorded as NO_TRADE: OWNER_ABSENT. Write the result into docs/hardening/phase-4.md under "Operational evidence": days run, entries proposed, signed, refused per code, exits sent, triggers fired, false approvals, and what the ten days do not prove (live fills, IBKR combo behaviour, OD-58).

Order-path rules: nothing in this step changes the order path. Limit orders only; one sender; seal before send; an UNKNOWN is never retried; exits are never blocked by entry gates; fail closed for new risk; only the owner sets HALTED.

Deliver per the Definition of done. This step is Standard (it runs and records; any fix is a separate Significant PR, and the ten-day count restarts after it).
```

**Operational evidence.**

- [ ] Ten paper trading days run with no change to soak-frozen code.
- [ ] Every §6.3.1 refusal code seen at least once, or covered by a named CI case file with the reason.
- [ ] Zero false approvals and zero replay mismatches in the replay audit.
- [ ] Zero sends without a valid ticket, zero exits refused by an entry check, zero structures with two working exits.
- [ ] No SIGN put open risk, the structure count or daily loss past the Mandate (recomputed from the ledger).
- [ ] Meter average and OER recorded on all ten days, none above its limit.
- [ ] Ten daily HALT drill records, zero FAILED.
- [ ] At least one APPROVE_EACH entry signed with a passkey.
- [ ] Every trigger that fired is recorded with its state and its lift.
- [ ] Exits were sent in REDUCING when due.
- [ ] The report is written in docs/hardening/phase-4.md.

**Exit.** Ten paper days, every refusal reason seen, zero false approvals, and the report merged before the soak starts.
