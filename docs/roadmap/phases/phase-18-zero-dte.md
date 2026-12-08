# Phase 18 — 0DTE index

> **Status: living design** — no step in this phase has started.

**Purpose.** Add a small 0DTE stage: one-lot, defined-risk XSP spreads that open and
expire on the same trading day, at IBKR, under APPROVE_EACH. D10 says models choose and
code manages exits. In this phase the rules twin chooses (D33): no model slot gets
authority over a 0DTE choice here. The new part is the exit. A 1-wide 0DTE XSP spread
can lose its whole maximum between two 5-minute position checks (OD-55, MK-22), so
0DTE exits run on a quote-driven code loop with a measured latency budget. That needs
the owner to amend D11 for this phase only (OD-55). The phase sits after live stage 1
because it reuses every live-path part that Phase 13 proved with real fills, and
because a mistake here costs money in minutes, not days.

**Ends when.** A one-lot 0DTE stage has run live under APPROVE_EACH, its first five live
round trips are reconciled to the cent, and the live trigger-to-acknowledgment p99 stayed
inside the signed latency budget on every one of them.

**Depends on.** 13H-review (all of Phase 13 merged and its live drills done) and the
owner's answer to OD-55. If the owner answers OD-55 with (b), "no 0DTE", the phase ends
at Step 18a with the decision recorded and nothing else is built.

**On the critical path?** After live. Nothing on the path to live stage 1 waits on this
phase; Phases 16, 17 and 18 are independent of each other (README).

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-55 | 0DTE exits | (a) amend D11 for Phase 18 only: 0DTE exits run on a quote-driven code loop (no model) with a latency budget measured in Step 18a; no 0DTE entry after 14:00 ET. Default may not ship. | 18a (the whole phase) |
| OD-31 | Session windows | (a) entry windows at 10:15 and 14:30 ET on a full day; blackouts around FOMC, CPI and jobs reports. Default may ship. The 14:30 window is after the 0DTE cutoff, so the 0DTE strategy uses only windows that end by 14:00 ET. | none: default ships |
| OD-53 | Daily-loss marking and the one-lot floor | Decide by Step 4b, so answered before this phase; Step 18R checks the answer. Under the default a one-lot 0DTE loss can exceed the 1.5% daily limit by design; the limit then stops every further entry that day, 21–45 DTE entries included. | none: answered before this phase |
| OD-47 | Smallest account value for stage 1 | Default: no entry is sent below the floor the Step 2c cost report computes. A 0DTE credit is smaller than a 21–45 DTE credit, so `COST_DRAG` (D41) may refuse 0DTE entries above that floor; Step 18c2 reports it. | none: default ships |
| OD-60 | Soak venue if IBKR paper refuses XSP combinations | (a) SPX as a plumbing proxy on IBKR paper. Step 18a3 uses it for timing only, and only if the owner agrees. | 18a3 (only if paper refuses XSP) |
| OD-08 | Approval and ticket lifetimes | ApprovalRequest expires at the earlier of issue + 10 minutes and the end of the entry window; ticket 120 s. Default may ship. | none: default ships |
| OD-06 | What an UNKNOWN order blocks | (a) the whole account. An UNKNOWN 0DTE order freezes its structure, so no automatic exit runs on it. Default may ship. | none: default ships |
| OD-58 | Broker-side combination stops | (a) STP LMT only, decided on live one-lot evidence in 13H-evidence. This phase places no combination stop unless that decision allows one. Default may ship. | none: default ships |
| OD-63 | Widening hold | 10 minutes for every widening except a trade approval. Default may ship. | none: default ships |
| OD-38 | APPROVE_EACH to AUTOMATIC | (a) a 20-trade streak and a signed Mandate. This phase stays at APPROVE_EACH; a move to AUTOMATIC for 0DTE is outside it. | none: not reached |
| OD-04 | Pricing library | (a) vollib Black-76 on the parity forward. Step 18b keeps it and computes time to expiry in seconds itself. Default may ship. | none: default ships |
| OD-50 | Licence readings per (class, use) | The register rows in force. The 0DTE backtest needs the `THETADATA` backtest row and the exit loop the `ALPACA_BROKERAGE` decision row for OPRA-grade XSP quotes. Default may not ship. Whether Algo Trader Plus data is `ALPACA_BROKERAGE` or `ALPACA_MSA` is unknown (AL-31); an `ALPACA_MSA` class is plumbing only and cannot feed the exit loop. Step 18R checks both rows. | 18b2 if the decision row for XSP OPRA quotes is not cleared |

### Owner actions

| OA | Action | Needed by step |
| --- | --- | --- |
| OA-1 | IBKR account type, option level and margin method; re-read for 0DTE (Level 3 for credit spreads, IB-2; cash or margin, IB-4) | 18a |
| OA-11 | The IBKR account funded at or above the OD-47 floor; the 0DTE stage shares the account's envelope with live stage 1 | 18d |
| OA-12 | Stay a personal, non-professional subscriber; 0DTE adds orders to the meter (MK-20) | always |
| OA-16 | Hardened Apple ID and a second signing device; every 0DTE entry is signed | 18d |
| OA-17 | A second IBKR two-factor method, so a lost phone does not leave a 0DTE structure without a gateway session | 18d |

### Facts this phase rests on

- MK-22: at 15% volatility one standard deviation of the index is about 2.9 points a
  minute at 6,000 (SPX; about 0.29 XSP points). A multi-week spread moves a small
  fraction of a 0DTE one. This is the arithmetic behind the latency budget
  (illustrative, not measured).
- MK-1: XSP is European, cash-settled, PM-settled on 1/10 of the official SPX close;
  expiring XSP stops trading at 16:00 ET; tick 0.01.
- MK-2, MK-3: SPX monthlies are AM-settled and stop trading the day before; SPXW is
  PM-settled. Only a PM-settled series that expires today is a 0DTE candidate.
- MK-7, MK-8, MK-15, MK-16: complex-order ticks (XSP 0.01; SPX complex 0.05, so SPXW
  is not a like-for-like cost proxy); Cboe hours; market-wide halts (Level 1 and 2 can
  trigger until 15:25 ET and halt 15 minutes, Level 3 halts the rest of the day); LULD
  states hold stops and reject market orders.
- MK-19: a weekday XSP expiration on a holiday moves to the prior business day.
- IB-2, IB-4: XSP credit spreads need option Level 3; a cash account allows
  same-expiration spreads on European options, so XSP verticals are allowed in it.
- IB-10: IBKR Ireland (IBIE) accounts are not subject to the pattern day trader rule.
- IB-12, IB-15, IB-17, IB-19, IB-32, IB-36: BAG orders, WhatIf, the order efficiency
  ratio, IBKR's expiration liquidation (generally from about 14:00 ET, two hours before
  the close, so every 0DTE structure is open inside that window), paper fills at top of
  book, commissions (USD 0.65 a contract at a premium of 0.10 or more, less below it, at
  least USD 1.00 an order; fees on top).
- AL-23, AL-25, AL-31, DV-10, DV-13: at Alpaca, index option quotes come only on the
  OPRA feed (Algo Trader Plus), the free feed is indicative and must never set a limit
  or a check, and which Alpaca terms govern Algo Trader Plus data on a brokerage account
  is unknown. The exit loop's feed rests on these.
- IB-33: Cboe Global Trading Hours index products need Future Options permissions. 0DTE
  trades in regular hours only.
- AL-22, RG-8: FINRA replaced the PDT rule with intraday margin standards from
  2026-06-04, with phase-in to 2027-10-20. Alpaca applies them.
- AL-11, AL-26: Alpaca's expiry-day cut-offs and auto-liquidation; Greeks on 0DTE
  contracts reported null on expiry day. This phase does not trade 0DTE at Alpaca.
- DV-5, DV-7: ThetaData Standard holds tick-level NBBO history; XSP coverage is not stated.
- MK-21: spreads and realistic slippage have no primary source.
- MH-10: IB Gateway restarts daily; its time is configuration.

### Unknowns this phase measures

- Mac → IB Gateway → acknowledgment latency, p50 and p99, per segment: a first paper
  sample in Step 18a3, five trading days in 18H-review, live sends in 18d.
- Whether IBKR Ireland applies an intraday-margin regime that bites 0DTE (the open item
  under section 1 of `01-facts.md`), and whether IBKR's expiration liquidation (IB-19)
  can touch a defined-risk XSP 0DTE spread in the owner's account type: Step 18a reads
  the primary pages and a paper WhatIf; what stays unknown is written as unknown.
- Whether IBKR paper accepts an XSP 0DTE BAG and how its expiring-series close behaves
  (Step 18a, paper probe).
- Whether the owner's Alpaca account receives OPRA-grade XSP option quotes, and under
  which licence class (AL-23, AL-25, AL-31): Step 18a, fact g. Without a cleared feed the
  exit loop cannot be built.
- How long reconciling one structure on demand takes at IBKR (Step 18b3, measured inside
  t2→t4).
- Density of XSP 0DTE quote history (median gap between NBBO updates per leg) in the
  ThetaData history and in the own tape (Step 18c2).

### Ported from

No new inflect-compliance module is lifted. Two ideas are reused with their tests, and
the open-source items are ideas or dependencies already in the stack (G33).

| What | From | Used in step |
| --- | --- | --- |
| Source-constant brake on a ladder, flipped in its own commit so that a revert is the rollback | inflect-compliance `src/lib/integrations/external-write-ladder.ts` (`EXTERNAL_MAX_MODE`); strip tenant and A2A naming | 18a (`ZERO_DTE_BINDING_MAX`), 18a2 (`LATENCY_PROBE_BINDING_MAX`), 18d (the flip) |
| Heartbeat by proof of work: a beat is written only after real work, and silence is the alarm | inflect-compliance `src/app-layer/jobs/worker-heartbeat.ts`; strip BullMQ and tenant parts | 18b2 (loop heartbeat), 18b3 (dead-man check) |
| European Black-76 pricer and typed IV outcomes | `vollib` 1.0.11, MIT (dependency, already pinned in Step 3a); time to expiry is computed by granivan | 18b |
| Counter-example: an expiry-day price of zero with no error | QuantLib (BSD-3) appendix note; nothing taken, the hazard becomes a test | 18b |
| Fill model at fill fractions inside the spread; entry-calendar robustness | lambdaclass/options_portfolio_backtester (MIT) and DuFanYin/optra (Apache-2.0), already ported in Steps 3d2 and 3f | 18c2 |
| Counter-example: a 0DTE result that vanished when the half-spread was charged at its true size | vilkovgr/0dte-strategies (read only; nothing copied) | 18c2 (a cost-unit test) |
| Expiring index series stop at 15:00 CT, which the calendar library does not encode | rsheftel/pandas_market_calendars (MIT) caveat in `04-port-github.md`; already handled by the settlement table of Step 2d | 18a |

Not taken: matthewchung74/alpaca-gatekeeper (all rights reserved; Alpaca expiry-day
exits), because this phase does not trade 0DTE at Alpaca.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-83 | 0DTE details beyond OD-55 |
| OA-3 | New questions I7 to I10 (WhatIf on a read-only username, expiration-day liquidation, the phone as a display device, the minimum commission) |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 18R | Re-baseline Phase 18 | 13H-review | Standard | post-live |
| 18a | Facts and 0DTE scope in the Mandate and the Validator | 18R; OD-55 answered | Significant; live-affecting | post-live |
| 18a2 | Latency instrumentation, latency report and the probe strategy | 18a | Significant; live-affecting | post-live |
| 18a3 | The first paper latency sample and the proposed budget | 18a2 | Standard | post-live |
| 18b | Intraday pricer with second-resolution time | 18a2 | Significant; live-affecting | post-live |
| 18b2 | The 0DTE exit loop in the worker | 18b | Significant; live-affecting | post-live |
| 18b3 | Executor side: fast exit pickup, 0DTE exit ladder, dead-man exit | 18b2 | Significant; live-affecting | post-live |
| 18c | Strategy: the XSP 0DTE rules twin v1 | 18b3 | Significant; live-affecting | post-live |
| 18c2 | Registered backtest, edge verdict and paper start | 18c, 18a3 | Significant | post-live |
| 18d | Small live stage | 18H-evidence | Significant; live-affecting | post-live |
| 18H-review | Hardening review of Phase 18 | 18c2 | Significant | post-live |
| 18H-evidence | Operational evidence of Phase 18 | 18H-review | Standard | post-live |

Build order is 18R, 18a, 18a2, then 18a3 (it runs on paper for several trading days, in
parallel with 18b to 18c), 18b, 18b2, 18b3, 18c, 18c2, 18H-review, 18H-evidence, then
18d. Step 18a3 is split from 18a2 because the sample can only run after the 18a2 code is
merged and deployed on the paper stack, and it needs at least 100 exit sends at up to 20
round trips a day, so it cannot be part of the 18a2 pull request. Step 18d is listed
before the hardening entries because the outline lists it there; it cannot start until
18H-evidence closes.

Every step from 18a on changes a soak-frozen component (`services/validator`,
`services/executor`, `apps/worker`, `py/quant` or the schema). Live stage 1 is already
running, so each of these merges reaches live only through a promoted release manifest
after the D47 dwell (5 trading days on paper, zero reconciliation breaks), and each must
leave the 21–45 DTE XSP strategy's behaviour byte-identical: a replay of its recorded
cycles must give the same Verdicts, tickets and ExitIntents before and after the merge.

### Step 18R — Re-baseline Phase 18

**Goal.** Bring this phase file in line with the code as built, the facts sheet and every
decision taken since it was written, before any step of the phase starts.

**Depends on.** 13H-review  **Change class.** Standard  **Open decisions.** OD-55 (read
only; this step does not need the answer)

```text
You are implementing Step 18R of the granivan roadmap: Re-baseline Phase 18.

This is a documentation-only pull request. Change no code, no schema, no configuration.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 4.7 ExitIntent, 4.8 journal, 4.9 VenueQuote, 4.11 Mandate, 5.1 to 5.5 ladders and trading state, 6.3 and 6.3.1 Validator and refusal codes, 6.4.4 hard caps, 6.4.5 exits, 13, 16, 17, 18; global rules G3, G4, G5, G6, G7, G11, G12, G19, G31, G38, G42, G45, G48); docs/roadmap/00-decisions.md (D3, D10, D11, D33, D37, D38, D39, D41, D42, D43, D47, D52, OD-04, OD-06, OD-08, OD-31, OD-38, OD-50, OD-53, OD-55, OD-58, OD-63; OA-1, OA-11, OA-12, OA-16, OA-17); docs/roadmap/phases/phase-18-zero-dte.md (the whole file); docs/roadmap/01-facts.md (IB-10, IB-12, IB-15, IB-17, IB-19, IB-32, IB-33, IB-36, AL-11, AL-22, AL-26, MK-1, MK-2, MK-3, MK-7, MK-8, MK-15, MK-16, MK-21, MK-22, RG-8, DV-5, DV-7, MH-10, and the "Unknown" lists of sections 1, 3 and 4); docs/facts/ and docs/decisions/ (every file added since this phase file was written); the phase files and hardening reports of Phases 3, 4, 5 and 13 (docs/hardening/phase-3.md, phase-4.md, phase-5.md, phase-13.md).

Open each of these in the code as built and compare it with what this phase file assumes. Record every difference:
1. The ExitIntent schema and its `reason` enum in packages/core. This phase adds no reason value: a data-loss exit uses `LOSS` and a lost-loop exit uses `RECONCILER_REPAIR`, each with a code in a new nullable `detail` field that Step 18b2 adds (§4.7 has no such field today).
2. The Mandate schema in packages/core: scope fields (strategy versions, structures, DTE band, windows), the hard-caps section, the policy-key list with declared safe directions, the loss budget (D42).
3. The Validator rule list and refusal codes in services/validator, in particular EXPIRY_TOO_NEAR, OUTSIDE_WINDOW, EVENT_BLACKOUT, QUOTE_STALE, LOSS_BUDGET_EXHAUSTED (or the name 4b used for it).
4. The Executor's hard caps, exit checks, exit ladder and how it picks up ExitIntents in services/executor (polling interval, table names).
5. The worker's exit rules and position-check scheduler in apps/worker; the trigger table and how a trigger is scoped (account, venue, strategy).
6. The session table in py/quant and packages/core: does it carry the expiring-series close per root (16:00 ET for expiring XSP, MK-1) and the early-close flag?
7. The settlement table of Step 2d: AM/PM and root per series.
8. The pricer of Step 3a: how time to expiry is computed and in what unit.
9. The simulator, fill model, experiment ledger and edge-verdict writer of Steps 3d, 3d2, 3e and 3g: can each take a second strategy version, and at what time resolution does the simulator step?
10. The collector's live quote path for ALPACA_BROKERAGE and the own tape cadence of Step 2b.
11. The heartbeat payload and alert tiers of Step 7f; the release manifest and dwell check of Steps 7d and 7d2.
12. The ladder module: the source-constant brakes, and how a new (venue, strategy) pair is created.

13. The Executor's exit checks (§6.4.5): the value of `exit_recon_max_age_s`, how often the reconciler runs, and whether the Executor can reconcile one structure on demand before an exit (a 0DTE exit must not wait for a 5-minute timer).
14. The configured daily IB Gateway restart time (§6.4.3, MH-10): it must lie outside 09:30–16:00 ET on every session day.
15. The Step 5a0 probe script (scripts/probes/ibkr_paper_xsp.py) and whether a probe client can still reach the running paper gateway beside the paper Executor; and how old a quote is when the collector's write lands in each binding's database (the 0DTE exit loop of 18b2 reads it every second).
16. The desk order form of Step 8f2 (D52, G45): which candidate set it reads, which strategy version an `origin=owner` Proposal carries, and whether anything lets it offer a leg that expires today.

Re-check in docs/roadmap/00-decisions.md: is OD-55 answered? If yes, which option, and under which new decision id was D11 amended? Is OD-38 decided? Did 13H-evidence decide OD-58? How was OD-53 answered, and what OD-47 floor did the cost report compute? Which OD-50 register rows are in force for the `THETADATA` backtest use and for the decision use of Alpaca's OPRA XSP quotes, and is that data class `ALPACA_BROKERAGE` or `ALPACA_MSA` (AL-31)? What D42 verdict does the 21–45 DTE strategy hold, and is a measurement-stage budget in use? Are OA-1, OA-11, OA-12, OA-16 and OA-17 still closed?

Edit docs/roadmap/phases/phase-18-zero-dte.md where the code as built or a later decision differs: paths, names, refusal codes, policy keys, step dependencies. Keep every step id. List every difference, and the edit you made for it, in the pull-request body.

Stop and ask the owner, and do not edit around it, where a difference would change a safety rule: an exit that could be blocked by an entry gate, a market order, a retried UNKNOWN, an entry allowed after 14:00 ET, an IBKR value reaching the decision snapshot or a backtest, a model on the exit path, an exit that waits for a reconciliation timer, or a Gateway restart window inside regular hours.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**
- [ ] Each of the sixteen contracts above is listed in the pull-request body as "matches" or with its difference and the edit made.
- [ ] The OD-50 rows this phase needs, the OD-47 floor, the OD-53 answer and the 21–45 DTE D42 verdict are stated in the pull-request body; a missing `THETADATA` backtest row or a missing decision row for Alpaca OPRA XSP quotes is reported as a blocker for 18c2 or 18b2.
- [ ] A Gateway restart time inside 09:30–16:00 ET is reported to the owner as a blocker, not edited around.
- [ ] Every refusal code this phase adds is checked against §6.3.1 and the code as built; none reuses an existing code for a new meaning.
- [ ] The status of OD-55, OD-38 and OD-58, and the D id that amends D11 (if any), are stated in the pull-request body.
- [ ] No code, schema or configuration file is changed (the diff touches `docs/` only).
- [ ] Every new fact file since the phase file was written that binds 0DTE (IB-19, IB-33, intraday margin, XSP expiry-day hours) is cited in the edited phase file.

**Exit.** The phase file matches the code as built and the decision register, and the
pull request lists every difference found.

### Step 18a — Facts and 0DTE scope in the Mandate and the Validator

**Goal.** Record the facts 0DTE rests on, and make "0DTE" a scope the signed Mandate can
name and the Validator and the Executor enforce: today's PM-settled XSP only, regular
hours only, no entry after 14:00 ET, no entry on an early-close day, at most one open
0DTE structure, no entry while the exit loop or the latency budget is missing. Every
other strategy keeps the 7-trading-day expiry rule exactly as it is. The 0DTE binding is
capped at PAPER by a source constant until Step 18d.

**Depends on.** 18R  **Change class.** Significant; live-affecting  **Open decisions.**
OD-55 (default may not ship), OD-31

```text
Do not start until the owner has answered OD-55.

You are implementing Step 18a of the granivan roadmap: Facts and 0DTE scope in the Mandate and the Validator.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.11 Mandate, §5.1 execution ladder and its source-constant brake, §5.5 triggers, §6.3 order of checks, §6.3.1 refusal codes, §6.4.4 entry hard caps, §16, §17; G3, G5, G11, G12, G13, G14, G31, G41, G42, G45); docs/roadmap/00-decisions.md (D3, D10, D11 and the decision that amends it, D33, D37, D41, D42, D47, D52, OD-31, OD-55, OA-1); docs/roadmap/phases/phase-18-zero-dte.md ("Step 18a"); docs/roadmap/01-facts.md (IB-2, IB-4, IB-10, IB-15, IB-19, IB-32, IB-33, AL-22, AL-23, AL-25, AL-26, AL-31, DV-13, MK-1, MK-2, MK-3, MK-8, MK-15, MK-16, MK-17, MK-22, RG-8, MH-10); inflect-compliance src/lib/integrations/external-write-ladder.ts (the EXTERNAL_MAX_MODE brake, idea only); and the code as built: packages/core (Mandate schema, ladder module, session-table reader), services/validator (rule engine, EXPIRY_TOO_NEAR, OUTSIDE_WINDOW), services/executor (hard caps), py/quant (session table and settlement table).

Before you change anything, check that the Mandate schema has a scope section with strategy versions, structures, a DTE band and windows; that EXPIRY_TOO_NEAR exists as §6.3 describes; that the session table carries per-root expiring-series close times and an early-close flag; that the settlement table names AM or PM per series; and that the ladder module has a source-constant brake per field. For fact c, read Step 5a0 in docs/roadmap/phases/phase-05-ibkr.md and its fact files in docs/facts/, find the probe script it created (scripts/probes/ibkr_paper_xsp.py), and check that the running paper gateway still admits a probe client on its own clientId beside the paper Executor (Step 5a pinned one clientId per binding; no gateway port is published, so the probe may need to run inside the paper gateway's network), and that the paper reconciler of Step 5d explains an order whose `orderRef` carries a probe id instead of counting it as a break (a break would restart the 21–45 DTE paper dwell). If one differs, stop and report the difference. Do not build around it.

If OD-55 was answered (b), "no 0DTE": write docs/decisions/OD-55.md if it does not exist, mark every later step of this phase "not built: OD-55 (b)" in the phase file, change no code, and stop.

Otherwise:

1. Facts. Write one file per fact under docs/facts/ (YYYY-MM-DD-slug.md), each with source, read date and confidence: (a) IBKR Ireland and intraday margin: read IBKR's current pages and say whether an intraday or day-trading margin regime applies to the owner's account type (RG-8, IB-10, AL-22 for contrast); (b) IBKR expiration liquidation (IB-19) as it applies to a defined-risk, cash-settled XSP spread in the owner's account type; (c) a paper probe on IBKR paper: one non-marketable one-lot XSP 0DTE put vertical BAG at a 0.01-increment limit, its acknowledgment, then a cancel; a WhatIf on the same BAG, recording initial and maintenance margin and "Post Expiry Margin" if returned. Add a `--zero-dte` mode to the Step 5a0 script for this; it keeps every 5a0 rule (paper-account check against the OA-2 file, its own clientId, limit orders only, one lot, Decimal prices, IBKR quotes used only to set the probe's limit and never written to a tracked file, D39). The owner runs it by hand on the host, outside the 21–45 DTE entry windows ±10 minutes and outside the Gateway restart window, and the fact file records outcomes, codes and margin fields only. This step's own Validator rules refuse 0DTE entries, so the probe does not go through the Validator; it is the only order this step sends; (d) the expiring XSP close (16:00 ET; MK-1) and the half-day close as the session table holds them; (e) GTH: 0DTE trades in regular hours only (IB-33); (f) the configured daily IB Gateway restart time (§6.4.3, MH-10): if its 10-minute no-send window touches 09:30–16:00 ET on any session day, stop and report, because a 0DTE exit could not be sent inside it; (g) the exit loop's quote feed: whether Alpaca's OPRA feed (Algo Trader Plus) carries XSP option quotes on the owner's account (AL-23, AL-25), which licence class that data has (`ALPACA_BROKERAGE` or `ALPACA_MSA`, AL-31) and whether the OD-50 register clears it for decisions; the free indicative feed never qualifies (DV-13). If no feed is cleared, record it, and the phase stops before 18b2. What no primary source answers is written as unknown. A paper probe is run by hand and recorded; it never runs in CI (G49).
2. Scope in the Mandate. Add an expiry class to the scope of a strategy version: `standard` (today's behaviour) or `zero_dte`. Add policy keys, each with its declared safe direction and no code default (G12): `zero_dte_last_entry_et` (safe direction: earlier; the Mandate template proposes 14:00 ET from OD-55 and a signed value later than 14:00 is refused at Mandate validation), `zero_dte_windows` (a list; each window must end by `zero_dte_last_entry_et`; template: the 10:15 ET window of OD-31 only), `zero_dte_max_open_structures` (safe: lower; template 1), `zero_dte_latency_budget_ms` (safe: lower; no template value; the owner signs it from the 18a3 sample), `zero_dte_event_day_entry` (`no_entry` or `blackout_only`; safe: `no_entry`; template `no_entry`). This is a schema change: write a forward-only, expand-only migration.
3. Validator rules, in the §6.3 order after the calendar rules, every one run every time (G13): EXPIRY_TOO_NEAR is unchanged for every strategy whose scope is `standard`. For a `zero_dte` strategy it is replaced by these checks: `ZERO_DTE_SERIES_NOT_ALLOWED` (any leg is not XSP, not PM-settled per the settlement table, or does not expire today by the session table; AM-settled series and SPX/SPXW roots are refused, MK-2, MK-3); `ZERO_DTE_ENTRY_CUTOFF` (database clock at or after `zero_dte_last_entry_et` in America/New_York via the session table, G3); `ZERO_DTE_EARLY_CLOSE_DAY` (the session table flags an early close); `ZERO_DTE_STRUCTURE_LIMIT` (open plus reserved 0DTE structures would exceed `zero_dte_max_open_structures`); `ZERO_DTE_EVENT_DAY` (a FOMC, CPI or jobs-report day when the key says `no_entry`); `ZERO_DTE_EXIT_LOOP_DOWN` (no exit-loop heartbeat row fresher than its policy age; the row and its writer come in 18b2, so until then this rule always refuses); `ZERO_DTE_LATENCY_NOT_MEASURED` (no signed `zero_dte_latency_budget_ms`; or no `latency_report` ledger record (its writer comes in 18a2, so until then this rule always refuses) written within the last 5 trading days for the SAME binding as the entry, whose window holds at least 100 exit sends; or that report's trigger-to-acknowledgment p99 is above the budget. A paper report never clears a LIVE entry. Where a binding has no t0 samples yet, the record states the t0→t1 term it used and the rule compares the sum of that term and the binding's own t1→t5 p99: for a LIVE binding the term is the paper loop's measured t0→t1 p99; for the PAPER binding before its loop has fired any exit, the term is the loop's tick period plus the p99 of its tick duration from its heartbeat rows (18b2), and with no heartbeat rows the term is missing and the rule refuses). Each rule reads the heartbeat and the report of its own binding and account (G37, G41). Add each code to §6.3.1 in the same pull request. The desk order form (D52, G45, Step 8f2) gets no path around these rules: an `origin=owner` Proposal is checked under the scope of the strategy version whose candidate it was built from, so a `standard` candidate with a leg inside 7 trading days is still refused `EXPIRY_TOO_NEAR`, and a candidate of a `zero_dte` version passes every rule above. A 0DTE structure opened from the desk counts against `zero_dte_max_open_structures`, and it stays outside the strategy's registered statistics (G45).
4. Executor hard caps (§6.4.4), checked from the signed Mandate: for a `zero_dte` entry, the series check and the entry cutoff again, read on the database clock. A disagreement with a signed ticket refuses `HARD_CAP_EXCEEDED`, sets REDUCING and pages, as today.
5. Brake. Add the source constant `ZERO_DTE_BINDING_MAX = 'PAPER'` beside the ladder's other brakes: a (venue, strategy) pair whose strategy is `zero_dte` reads at most PAPER, whatever is stored. Step 18d flips it in a commit of its own.
6. Scope document: docs/roadmap/zero-dte-scope.md, plain words, for the owner to sign into the Mandate: product, venue (IBKR only; Alpaca 0DTE is out of scope, AL-11), hours, cutoff, windows, structures (1-wide verticals and 1-wide iron condors, D37, D41), one lot, the exit design of 18b2 and 18b3, what IBKR's expiration liquidation may do to an open 0DTE structure (IB-19, fact b), and what happens when the Mac is down with a 0DTE structure open (§5.6: nothing is sent, the loss is capped at the structure's maximum loss, the owner closes it in the IBKR app).

Out of scope: the exit loop, latency measurement, the strategy, any model slot. No model is added (G4, OD-55).

Tests: a case file per new refusal code, including the boundary cases (13:59:59 ET passes the cutoff rule, 14:00:00 refuses; a Mandate with `zero_dte_last_entry_et` = 14:01 is refused); for `ZERO_DTE_LATENCY_NOT_MEASURED`, one case each for no budget key, no report, a report older than 5 trading days, a report with 99 exit sends, a p99 one millisecond over the budget, a paper report offered for a LIVE entry, and a PAPER binding with no t0 samples and no heartbeat rows (the report and heartbeat rows are seeded fixtures in this step); a 21–45 DTE replay of recorded cycles giving byte-identical Verdicts before and after; a `standard` strategy proposing a 0DTE leg is still refused EXPIRY_TOO_NEAR; an `origin=owner` desk Proposal with a 0DTE leg is refused EXPIRY_TOO_NEAR under a `standard` scope and refused `ZERO_DTE_ENTRY_CUTOFF` at 14:00:00 ET under a `zero_dte` scope (D52, G45); a missing key refuses entries and lets exits pass (G12); the brake test: a stored LIVE binding for a `zero_dte` pair reads PAPER; Executor mutation tests for both hard caps; G14 property test still green. CI uses fakes only.

Deliver per the Definition of done. This step is Significant and live-affecting (it changes the Validator, the Executor hard caps and the Mandate schema). The pull request carries a rollback plan (revert the commit; promote the previous manifest, which runs on the expanded schema; the new keys are unused by it) and a risk assessment (what could let a 0DTE entry through, and what could change the 21–45 DTE strategy).
```

**Hardening.**
- [ ] An entry for a `zero_dte` strategy at 14:00:00 ET by the database clock is refused `ZERO_DTE_ENTRY_CUTOFF` by the Validator and, with a forged ticket, by the Executor.
- [ ] A Mandate signing `zero_dte_last_entry_et` later than 14:00 ET is refused at verification.
- [ ] An AM-settled series, an SPX or SPXW leg, and a leg expiring tomorrow are each refused `ZERO_DTE_SERIES_NOT_ALLOWED`.
- [ ] A `standard` strategy is still refused `EXPIRY_TOO_NEAR` for a leg inside 7 trading days; a replay of recorded 21–45 DTE cycles gives byte-identical Verdicts.
- [ ] With no exit-loop heartbeat, or no latency record, every 0DTE entry is refused, and exits of open structures are not affected.
- [ ] Removing any `zero_dte_*` key refuses 0DTE entries and lets every exit pass (G12).
- [ ] A stored LIVE binding for a `zero_dte` pair reads PAPER because of `ZERO_DTE_BINDING_MAX`.
- [ ] An `origin=owner` order from the desk form gets no path around the 0DTE rules (D52, G45): with a 0DTE leg it is refused `EXPIRY_TOO_NEAR` under a `standard` scope and by every `ZERO_DTE_*` rule under a `zero_dte` scope, and a desk-opened 0DTE structure counts against `zero_dte_max_open_structures`.
- [ ] The early-close day and the event day are refused on a session table and calendar built for a known date (for example 2026-11-27, MK-17).
- [ ] Each fact of instruction 1 exists as a file in `docs/facts/` with source and read date; the paper probe's order and cancel appear in the paper journal with no UNKNOWN.
- [ ] A latency report from the paper binding does not clear a LIVE 0DTE entry; a report whose p99 is above the signed budget refuses `ZERO_DTE_LATENCY_NOT_MEASURED`; a paper heartbeat does not clear a LIVE entry (G41).
- [ ] The fact file for IB-19 says plainly whether IBKR may liquidate a defined-risk XSP 0DTE spread from about 14:00 ET in the owner's account type, or that this is unknown; the scope document repeats it.
- [ ] The Gateway restart window and the exit loop's feed and licence class are recorded (facts f and g); a restart window inside regular hours or an uncleared feed is reported as a blocker.
- [ ] The scope document says what happens when the Mac is down with a 0DTE structure open (§5.6): nothing is sent, the loss is capped at the structure's maximum loss, the resting profit-take stays at IBKR, the heartbeat pages within 5 minutes (D46), and the owner closes it in the IBKR app.

**Exit.** The Mandate can name a `zero_dte` scope, every 0DTE entry rule refuses as
listed, the 21–45 DTE strategy behaves byte-identically, and the facts are recorded.

### Step 18a2 — Latency instrumentation, latency report and the probe strategy

**Goal.** Make the time from an exit trigger to the broker's acknowledgment measurable,
segment by segment, on the database clock; build the latency report and its ledger
record; and build the probe strategy version and probe rule that Step 18a3 runs on IBKR
paper. Without a latency report record Step 18a's rule refuses every 0DTE entry. The
paper sample itself is Step 18a3; five full trading days are measured later, in
18H-review.

**Depends on.** 18a  **Change class.** Significant; live-affecting  **Open decisions.**
OD-55

```text
You are implementing Step 18a2 of the granivan roadmap: Latency instrumentation, latency report and the probe strategy.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.7, §4.8 journal events, §4.9 VenueQuote, §4.13 ledger, §6.4 Executor, §6.4.1 lease, §6.4.3 Gateway restart window, §4.11 Mandate, §5.1 ladders and brakes, §6.3.1 refusal codes, §17 time, §18.4 metrics; G3, G5, G6, G7, G8, G12, G17, G25, G36, G37, G42, G48, G49); docs/roadmap/phases/phase-03-strategy-backtest.md ("Step 3c": how a strategy version file is written and hashed, for the probe version); docs/roadmap/00-decisions.md (D11 and its amendment, OD-55, OD-06, OA-12); docs/roadmap/phases/phase-18-zero-dte.md ("Step 18a2"); docs/roadmap/01-facts.md (IB-17, IB-32, MK-22, MH-10, MK-20); and the code as built: services/executor (journal writer, exit pickup), apps/worker (exit rules), py/broker_ibkr (order service), py/collector (live quote path), services/validator (the rule ZERO_DTE_LATENCY_NOT_MEASURED from 18a).

Before you change anything, check that journal events carry a database-clock time (`written_at` or equivalent), that the ExitIntent row has a creation time on the database clock, that the Executor records when it read an ExitIntent and when it read the VenueQuote, and that ACKNOWLEDGED is written from the broker's order status (G8). If one differs, stop and report the difference. Do not build around it.

1. Segments. Every time is the database clock (G3, §17); no container clock is used. For each exit order, store: t0 the quote event that fired the trigger (its `receipt_time`, and the feed's own `event_time` beside it); t1 the ExitIntent commit; t2 the Executor's read of the ExitIntent; t3 the VenueQuote receipt; t4 the SEND_ATTEMPTED commit; t5 the ACKNOWLEDGED commit. Store the same t2 to t5 for entry orders. These are new nullable columns or a side table keyed by journal id, carrying `account_id` and binding (G37): a forward-only, expand-only migration. A missing segment is null with a reason, never zero.
2. Report. A pure function in apps/worker (outside the model-slot directory) builds a latency report over a stated window: count, p50, p99 and maximum per segment and for t0→t5 and t1→t5, per binding and per intent (entry, exit), with the trading days covered. It refuses to report p99 from fewer than 100 samples and says so in the record (`INSUFFICIENT_SAMPLES`); it never reports a percentile it did not compute. A worker job of each binding (and a host-console subcommand that runs the same job by hand) calls the function over a stated window and appends the result as a ledger record (type `latency_report`) with its inputs' journal ids, its binding, `account_id` and the window's first and last trading day. The record also states the t0→t1 term it used, as Step 18a's rule `ZERO_DTE_LATENCY_NOT_MEASURED` defines it. Point that rule at this record type and keep its fixture tests green against real records.
3. Budget arithmetic, written in the report, never used to trade: the expected one-standard-deviation adverse move of a structure over a latency L, from MK-22's form: index sigma per second × sqrt(L) × net delta × the contract multiplier read from the contract type (G2). A 0DTE vertical's net delta grows as expiry nears, so the report gives the move twice: at the net delta at entry, and at a net delta of 1 per lot (the bound for a vertical on one expiry, where each leg's delta lies between 0 and 1). Money in the report is integer cents with its currency, USD (G1). The report states, for the measured p99, that move as a share of the structure's maximum loss, for the structures the strategy may trade, at the volatility it names. The design rule is: the budget is acceptable only if that share is at most 10% (a design value for the owner to confirm; it is a signed key, not a code constant). As an illustration only (MK-22 is not a measurement): at 15% volatility and net delta 0.5 on one XSP lot, the 1-sigma move is about USD 4 in 5 s and about USD 7 in 14 s (XSP near 600, so about 0.037 index points per root second); at a net delta of 1 it is twice that.
4. Probe strategy, built here and run in Step 18a3. A strategy version file `xsp-latency-probe-v1`, registered for this probe only, excluded from every registered statistic, edge verdict and model evidence, and held at PAPER by its own source-constant brake `LATENCY_PROBE_BINDING_MAX = 'PAPER'` beside the ladder's other brakes. It proposes one-lot XSP verticals from the paper 21–45 DTE grid (not 0DTE: 18a's rules refuse every 0DTE entry until the exit loop and the budget exist; the BAG path from ExitIntent to acknowledgment is the same), entered at a marketable limit through the real paper Validator, ticket and Executor path (one sender, limit orders only, G5), and closed by an ExitIntent that a probe exit rule writes with reason `TIME` a stated number of minutes after the fill. Such a trigger has no quote event, so t0 is null with the reason `not_quote_triggered`. Its limits are policy keys with no code default (G12): `latency_probe_windows`, `latency_probe_max_open_structures` (template 1) and `latency_probe_max_round_trips_per_day` (template 20, IB-17). Mandate validation refuses a probe window that starts less than 10 minutes after or ends less than 10 minutes before a 21–45 DTE entry window. The Validator refuses a probe entry outside its windows (`OUTSIDE_WINDOW`), and a second open probe structure or a round trip over the daily count with a new code `LATENCY_PROBE_LIMIT`, added to §6.3.1 in the same pull request. It never reuses a contract an open structure holds (`LEG_OVERLAP`). Running it needs the owner to sign the probe version into the paper Mandate's scope (a widening, held, OD-63); this step writes the Mandate template entry and does not sign it.
5. Write the run procedure for Step 18a3 in docs/runbooks/latency-probe.md: who signs what, the windows, how to stop the probe (narrow its authority to DISABLED), and how to run the report job.

Order-path rules hold unchanged: limit orders only; one sender; seal before send (SEND_ATTEMPTED before the first byte, G6); an UNKNOWN is never retried (G7) and sets REDUCING with its structure FROZEN; exits are never blocked by an entry gate (G11); a journal that cannot be written gives SEND_BLOCKED; only the owner sets HALTED. Instrumentation must never delay a send: a failed latency write is logged and counted and does not block the order.

Tests: unit tests of the report on fixed timestamps (percentiles, the 100-sample refusal, a null segment with its reason); the ledger record's fields and its binding; a crash test that kills the Executor between SEND_ATTEMPTED and ACKNOWLEDGED and shows the order goes UNKNOWN and the latency row stays open, never closed with a guess; a test that a failing latency write does not block a send on the fake broker; the probe version on the fake broker: one round trip with every segment t1 to t5 stamped, a second open probe structure refused, a 21st round trip in a day refused, a window too close to a 21–45 DTE window refused, a stored LIVE binding for the probe reading PAPER; the 21–45 DTE replay is byte-identical. CI uses the fake broker only (G49). No paper order is sent in this step.

Out of scope: running the paper sample and proposing the budget (Step 18a3), the exit loop, 0DTE entries.

Deliver per the Definition of done. This step is Significant and live-affecting (schema migration; Executor and journal path). Rollback: revert, and promote the previous manifest; the new columns are nullable and unread by it. Risk: a timing write on the send path that blocks or delays a send.
```

**Hardening.**
- [ ] Every latency segment is read from the database clock; a test with a skewed container clock gives the same report.
- [ ] A latency write that fails does not delay or block the send on the fake broker; the failure is counted.
- [ ] The report refuses p99 under 100 samples and records `INSUFFICIENT_SAMPLES`.
- [ ] A crash between SEND_ATTEMPTED and ACKNOWLEDGED leaves the order UNKNOWN and the latency row open; nothing is resent.
- [ ] The `latency_report` ledger record carries binding, `account_id`, its window and its t0→t1 term, and 18a's rule reads it.
- [ ] Every latency row carries `account_id` and binding; a paper row never enters a LIVE report.
- [ ] On the fake broker, the probe version refuses a second open structure and a 21st round trip in a day (`LATENCY_PROBE_LIMIT`), Mandate validation refuses a probe window within 10 minutes of a 21–45 DTE window, and a stored LIVE binding for the probe reads PAPER.
- [ ] A missing probe policy key refuses probe entries (G12).
- [ ] A replay of recorded 21–45 DTE cycles gives byte-identical Verdicts, tickets and ExitIntents.

**Exit.** Latency is measured per segment on the database clock, the report is written to
the ledger, and the probe strategy is ready for Step 18a3 to run on paper.

### Step 18a3 — The first paper latency sample and the proposed budget

**Goal.** Run the 18a2 probe strategy on IBKR paper until at least 100 exit sends are
recorded, write the paper latency as a fact, and propose the value of the signed key
`zero_dte_latency_budget_ms`.

**Depends on.** 18a2 (merged and deployed on the paper stack)  **Change class.** Standard
(a recorded run and documentation; no code)  **Open decisions.** OD-55, OD-60, OD-63

```text
You are implementing Step 18a3 of the granivan roadmap: The first paper latency sample and the proposed budget.

This pull request changes no code, schema or configuration. It holds a fact file, an implementation note and the proposed budget.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.1, §6.4.3, §12, §15; G41, G42, G49); docs/roadmap/00-decisions.md (D47, OD-55, OD-60, OD-63); docs/roadmap/phases/phase-18-zero-dte.md ("Step 18a2" and "Step 18a3"); docs/roadmap/01-facts.md (IB-17, IB-32, MK-20, MK-22, MH-10); docs/runbooks/latency-probe.md (from 18a2).

Before you start the run, check that the paper stack runs a manifest that contains the 18a2 merge, that the owner has signed `xsp-latency-probe-v1` into the paper Mandate's scope with its three probe keys, that the probe binding reads PAPER, and that the Gateway restart time lies outside the probe windows. If one is missing, stop and report it.

1. Run. The owner moves the probe's authority on paper to AUTOMATIC one rung at a time, each a signed widening held per OD-63 (paper only; the probe never reaches LIVE). The probe runs only in its signed windows, at most one structure open and at most 20 round trips a day. Never inside the Gateway restart window (MH-10). Paper fills at top of book (IB-32), which is enough for timing and proves nothing about fills.
2. Watch the paper 21–45 DTE strategy. The probe must not disturb it or its D47 dwell evidence: a `LEG_OVERLAP` or `ENVELOPE_STRUCTURE_COUNT` refusal of the 21–45 DTE paper strategy, or a reconciliation break the probe causes, stops the run; the break counts against the dwell like any other. Stop the probe by narrowing its authority to DISABLED (one tap, no hold).
3. Collect at least 100 exit sends over as many trading days as needed. Then run the 18a2 report job over the window and check that the ledger record exists.
4. If IBKR paper refuses XSP combinations, record it and stop: the owner decides whether OD-60's SPX proxy is acceptable for timing.
5. Record the paper p50 and p99 per segment as a fact file in docs/facts/. In the pull-request body propose `zero_dte_latency_budget_ms` with the 18a2 budget arithmetic: the 1-sigma move over the p99 as a share of the structure's maximum loss, at the entry delta and at a net delta of 1, against the 10% design rule. The owner signs the value into the paper Mandate (a widening, signed and held, OD-63). Until then 0DTE entries stay refused by 18a's rule.
6. When the sample is complete, the owner narrows the probe to DISABLED. The probe version stays registered so the run can be repeated to refresh the report (Step 18c2).

Deliver per the Definition of done. Standard: a recorded run, no code. Operational evidence is never ticked from a test.
```

**Hardening.**
- [ ] The paper sample has at least 100 exit sends, all through the real paper Validator, ticket and Executor path, none in the Gateway restart window, with the paper order meter and OER inside their limits on every day.
- [ ] The probe never had more than one structure open, never sent inside a 21–45 DTE entry window ±10 minutes, and caused no `LEG_OVERLAP` or `ENVELOPE_STRUCTURE_COUNT` refusal of the 21–45 DTE paper strategy and no reconciliation break.
- [ ] A `latency_report` ledger record exists for the paper binding over the sample window, with t0 null and the reason `not_quote_triggered` on every row.
- [ ] The paper p50 and p99 per segment are recorded as a fact file; the proposed budget and its 10% share calculation, at the entry delta and at a net delta of 1, are in the pull-request body.
- [ ] The probe's authority is DISABLED at the end of the run, and the paper account holds no probe structure.
- [ ] The diff touches `docs/` only.

**Exit.** A first paper sample of at least 100 exit sends is recorded as a fact, and the
owner has a proposed budget to sign.

### Step 18b — Intraday pricer with second-resolution time

**Goal.** Price and compute Greeks for options that expire today. Time to expiry is
computed by granivan in seconds from the session table, to the expiring series' own
close (16:00 ET for expiring XSP, MK-1), never by a library and never as a whole day.
Near expiry the pricer refuses rather than returning a value that looks riskless. Vendor
Greeks on expiry day are null (AL-26) and are never used.

**Depends on.** 18a2  **Change class.** Significant; live-affecting  **Open decisions.**
OD-04

```text
You are implementing Step 18b of the granivan roadmap: Intraday pricer with second-resolution time.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.1 encoding, §4.3 Snapshot fields, §17 time; G1, G2, G3, G12, G15, G17, G19, G36, G42); docs/roadmap/00-decisions.md (OD-04, D39); docs/roadmap/phases/phase-18-zero-dte.md ("Step 18b"); docs/roadmap/01-facts.md (MK-1, MK-3, MK-22, MK-25, AL-26, DV-5); docs/roadmap/04-port-github.md (section "Options pricing, structures and strategy bots", the "What the skeptic concluded" list: time to expiry computed by granivan, and QuantLib's zero on expiry day as a counter-example) and docs/roadmap/04-port-github-appendix.md (the `lballabio/QuantLib` row: never accept the library's "expired means zero" result); docs/roadmap/phases/phase-03-strategy-backtest.md ("Step 3a", the pricer this step extends); and the code as built: py/quant (the Step 3a pricer, IV solver and its typed outcomes, the session-table reader), packages/core (session-table reader).

Before you change anything, check that the Step 3a pricer wraps vollib Black-76 on the parity forward, that its IV solver returns typed outcomes, that its time to expiry comes from the session table and in which unit, and that the session table gives the expiring-series close per root. If one differs, stop and report the difference. Do not build around it.

1. Time to expiry. A pure function in py/quant: `t_years(as_of_utc, expiry_series)` = trading seconds from `as_of` to the series' expiring close on the session table, divided by a fixed year of trading seconds (252 × 6.5 × 3600). The convention is named in the function's docstring and in the output record, so a backtest and the live path use the same one. `as_of` is passed in; the function reads no clock (G3). After the close it returns a typed `EXPIRED`, never 0 and never a negative number.
2. Pricing and Greeks for a European option at that time: vollib Black-76 on the parity forward (OD-04), with the new time input. Below a floor `zero_dte_min_t_s` (a policy key with no code default; the Mandate template proposes 300 s) the pricer returns the typed outcome `TOO_NEAR_EXPIRY` with no price and no Greeks. The IV solver keeps its typed outcomes (converged, no solution, below intrinsic) and adds `TOO_NEAR_EXPIRY`. Every value carries source `granivan_quant`, model, as-of and the time convention (G17).
3. Inputs keep their licence classes (G19). A quote with licence `IBKR` is refused by the pricer's input builder (D39): this pricer serves candidates, the decision snapshot and the backtest, which IBKR data may not enter. The exit loop does not need Greeks; it reads combination marks (18b2).
4. Vendor Greeks on an expiring contract are dropped with the reason `vendor_null_on_expiry_day` (AL-26) and never fill a gap. Null is not zero.
5. Wire the new time function into the candidate generator for `zero_dte` strategies only. A `standard` strategy keeps the Step 3a path unchanged; prove it with a golden test.

Out of scope: the exit loop, the Executor, the strategy, any model.

Tests: golden values from published Black-76 examples at small T, checked against the 3a pricer at the same T (G15); a sign check per Greek; a property test that price and |delta| move toward intrinsic as T falls; T from fixed instants on a fixed session table, including a half day and a holiday-shifted expiry (MK-19); `EXPIRED` after 16:00 ET; `TOO_NEAR_EXPIRY` below the floor; a test that feeds the QuantLib-style hazard (a zero price on expiry day with no error) and shows the pricer refuses instead; an IBKR-tagged input refused; the 21–45 DTE candidate set byte-identical before and after. CI only.

Deliver per the Definition of done. This step is Significant and live-affecting (py/quant is soak-frozen, G42). Rollback: revert and promote the previous manifest; nothing is stored in a new shape. Risk: a time convention that differs between the live path and the backtest, or a near-expiry value that reads as riskless.
```

**Hardening.**
- [ ] `t_years` takes `as_of` as input and reads no clock; a test with a frozen and a moving clock gives the same result.
- [ ] After the expiring close the function returns `EXPIRED`, never 0 or a negative number.
- [ ] Below `zero_dte_min_t_s` the pricer returns `TOO_NEAR_EXPIRY` with no price and no Greeks; a missing key refuses (G12).
- [ ] Golden values match published examples within the stated tolerance; every Greek has a sign check (G15).
- [ ] A half-day session and a holiday-shifted expiry give the times the session table implies.
- [ ] A vendor Greek on an expiring contract is dropped with `vendor_null_on_expiry_day`, never used.
- [ ] An input tagged `IBKR` is refused by the pricer's input builder.
- [ ] The 21–45 DTE candidate set and its Greeks are byte-identical before and after the merge.

**Exit.** Options expiring today are priced with a second-resolution time to their own
close, and the pricer refuses near expiry instead of returning a riskless-looking value.

### Step 18b2 — The 0DTE exit loop in the worker

**Goal.** A code-only loop in the worker reads the licence-cleared quote feed every
second for each open 0DTE structure and emits an ExitIntent when a written exit rule
fires. No model is in the loop (OD-55). The loop proves it is alive with a heartbeat,
and the Validator refuses every 0DTE entry while the heartbeat is missing.

**Depends on.** 18b  **Change class.** Significant; live-affecting  **Open decisions.**
OD-55, OD-58, OD-50 (a cleared decision row for the loop's feed)

```text
Do not start until the owner has answered OD-55.

You are implementing Step 18b2 of the granivan roadmap: The 0DTE exit loop in the worker.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.7 ExitIntent, §5.4, §5.5 trading-state triggers, §6.4.5 Executor exit checks, §16 licence classes, §19; G4, G11, G12, G16, G19, G24, G36, G37, G38, G41, G42); docs/roadmap/00-decisions.md (D10, D11 and its amendment recorded for OD-55, D33, D39, OD-50 and its default table, OD-58); docs/decisions/OD-55.md; docs/roadmap/phases/phase-18-zero-dte.md ("Step 18b2"); docs/roadmap/zero-dte-scope.md (from 18a); docs/roadmap/01-facts.md (MK-22, IB-19, DV-5, DV-13, AL-23, AL-25, AL-31); the 18a fact file on the exit loop's feed (fact g); §3.1 and §3.2 (the `worker-<b>` processes, which hold model keys and no data-vendor key; the `collector`, which holds the vendor keys and writes quotes); inflect-compliance src/app-layer/jobs/worker-heartbeat.ts (proof-of-work heartbeat, idea only; strip BullMQ and tenant parts); and the code as built: apps/worker (the exit-rule evaluator, the ExitIntent writer, the Step 18a2 latency recorder, the existing worker heartbeat), py/collector (the live quote path of Step 2b: which table of each binding's database it writes, how often, with which licence class tag), deploy/ (the compose file that defines `worker-<b>`).

Before you change anything, check that ExitIntent carries reason, origin and a strategy version, that the worker's existing exit evaluator runs on a schedule rather than per quote, that the collector writes every quote with a licence class tag into a table of the binding's own database that the worker can read, and how old a quote is when it lands there (if the collector writes in batches slower than one second, stop and report: the loop cannot tick on data it does not have), that 18a's Validator code `ZERO_DTE_EXIT_LOOP_DOWN` refuses all entries today, and that the 18a fact file (fact g) names an OPRA-grade XSP feed whose licence class holds a cleared decision row. If one differs, stop and report the difference. Do not build around it.

The rules of the order path still bind this step. The loop sends nothing to a broker: it writes ExitIntents, and the Executor is the one sender. Orders are limit orders only. Every request is sealed before it is sent. An UNKNOWN outcome is never retried; it is reconciled. Exits are never blocked by entry gates. A failure fails closed.

1. The loop. A separate entry point in apps/worker (for example apps/worker/src/zero-dte-exit-loop/), run as its own container `zero-dte-exit-<b>` per binding in the BRAIN zone. Its compose entry mounts no model key and no data-vendor key, and its database role reads quotes, structures and the Mandate and writes only ExitIntents, heartbeat rows and latency rows. Add its row to the §3.2 zone table in the same pull request. One process per binding (G41): the paper loop and the live loop are separate processes, each reads and writes only rows of its own binding and account (G37), and a paper loop never writes a LIVE ExitIntent or heartbeat. One task per open structure whose strategy version is `zero_dte`. Each tick reads, from the collector's quote table in its binding's database, the latest OPRA-grade quote of the licence class 18a recorded (fact g), which must hold a cleared decision row in the OD-50 register; it never reads `IBKR` (D39), an `ALPACA_MSA` quote, or an indicative quote (DV-13, AL-25). A quote of any other class is refused `LICENCE_NOT_CLEARED` and logged. It evaluates the strategy version's written exit rules, in code: profit take, loss stop, a time exit at `zero_dte_time_exit_et` (a policy key with no code default; the template proposes 15:30 ET), and the expiry rule. Each rule names the mark it reads; the loss stop reads the combination's natural (the price to close now), never the mid. The first rule that fires writes one ExitIntent with origin `rules`, the matching reason, and t0 set to the quote's receipt time for the 18a2 latency record.
2. Stale data. Two ages are kept apart: the feed's age (the newest message of any kind on the stream) and each leg's quote age (a quiet far out-of-the-money leg may not change for a while). A feed older than `zero_dte_max_feed_age_s`, or a leg quote older than `zero_dte_max_quote_age_s`, or a leg quote that is crossed, has no bid and no ask, or is one-sided where a mark needs both sides, is not a valid mark (both keys are policy keys with no code default, G12). Past either age, for an open structure, the loop writes an ExitIntent with reason `LOSS` and `detail` = `data_loss`, once, and raises the §5.5 trigger "stale or unavailable decision data" (REDUCING, scope account or venue as §5.5 says, signed lift). A loop that cannot read the feed at all does the same for every open 0DTE structure. It never waits for the data to return. `detail` is a new nullable ExitIntent field (forward-only, expand-only migration); add it to §4.7 in the same pull request. No new `reason` value is added.
3. One working exit (G38). If an ExitIntent for the structure is open, or an exit order is working, the loop writes no second one; it logs the rule that fired. A FROZEN or UNKNOWN structure gets no ExitIntent from the loop (§5.4, §6.4.5): the loop logs the rule that fired and the Executor's PAGE stands. A broker event on a 0DTE structure (IBKR's expiration liquidation, IB-19, or any administrative order) is the reconciler's, which sets REDUCING and FROZEN and pages (§5.5); the loop never answers it with an exit of its own.
4. Heartbeat. The loop writes a heartbeat row every second, after a tick that read the feed and evaluated every open structure (a beat is proof of work), with its host, `account_id`, binding, its open-structure count, the feed age and the tick duration in milliseconds (from the feed read to the end of the last evaluation; Step 18a's latency rule reads its p99 for a PAPER binding with no t0 samples). The Validator's `ZERO_DTE_EXIT_LOOP_DOWN` now refuses a 0DTE entry only when the newest heartbeat of the entry's own binding is older than `zero_dte_heartbeat_max_age_s` (policy key, no code default), or its feed age is over the limit. Port the heartbeat shape from the reference noted in the phase file; do not copy its code.
5. Shadow models. No model is called inside the loop process, and the loop never waits on a model (G4). A model may score the open structure on its usual schedule in its own process; its output is logged beside the rule decision under a 0DTE slot of its own, never pooled into a 21–45 DTE slot's evidence (§19). It never writes an ExitIntent (D33). No model output becomes a label or feature for another model (G24).

Failure states: a crashed loop sets nothing by itself; the Executor's dead-man (18b3) acts. Only the owner sets HALTED.

Out of scope: the Executor changes (18b3), entries, the strategy (18c).

Tests: each rule firing at its boundary on recorded quote paths; no rule fires twice; a stale leg quote, a crossed leg quote and a dead feed each write one `LOSS` intent and raise the stale-data trigger, while a quiet leg on a live feed does not; an IBKR-tagged, `ALPACA_MSA` or indicative quote refused; a FROZEN structure gets no intent; a 0DTE structure opened by an `origin=owner` desk order (D52, G45) is watched like any other; paper and live loops never cross bindings; heartbeat present and missing, with the Validator outcome for each, on real Postgres; a missing policy key stops the loop for that strategy and writes no heartbeat for it; a compose-file test that `zero-dte-exit-<b>` mounts no model or vendor key; a model output that disagrees with the rule changes nothing. CI uses recorded fixtures only and calls no vendor (G49).

Deliver per the Definition of done. Significant and live-affecting. Rollback: revert and promote the previous manifest; with no heartbeat the Validator refuses every 0DTE entry again. Risk: a loop that stops silently while a structure is open, which 18b3 backstops.
```

**Hardening.**
- [ ] The loop writes ExitIntents only; a test shows it holds no broker client.
- [ ] Every exit rule fires at its boundary on recorded quote paths and nowhere else.
- [ ] A missing policy key refuses the loop's start for that strategy (G12) and writes no heartbeat for it, so 0DTE entries are refused and any open 0DTE structure is closed by the 18b3 dead-man exit; a missing key never leaves an open structure unwatched in silence.
- [ ] A quote tagged `IBKR`, `ALPACA_MSA` or indicative is refused `LICENCE_NOT_CLEARED` and logged; the loop reads only the OPRA-grade class 18a recorded with a cleared decision row.
- [ ] A stale leg quote, a crossed or empty leg quote past its age, and a dead feed each write exactly one `LOSS` intent with `detail` = `data_loss` and raise the §5.5 stale-data trigger (REDUCING, account or venue scope).
- [ ] A quiet leg on a live feed does not by itself read as a dead feed: the test separates feed age from leg quote age.
- [ ] The paper loop and the live loop are separate processes; a paper heartbeat or ExitIntent never reaches a LIVE row (G41), and every row carries `account_id` (G37).
- [ ] A FROZEN or UNKNOWN 0DTE structure, and one touched by a broker liquidation event, get no ExitIntent from the loop; the reconciler's FROZEN and PAGE stand.
- [ ] A guard test shows the loop process imports no model client (G4), and a test over the compose file shows `zero-dte-exit-<b>` mounts no model key and no data-vendor key; its row is in the §3.2 zone table.
- [ ] Each heartbeat row carries the tick duration, and a test shows Step 18a's latency rule reads its p99 for a PAPER binding with no t0 samples.
- [ ] With an exit already working, the loop writes no second ExitIntent (G38).
- [ ] The heartbeat is written each second; the Validator refuses 0DTE entries when it is late and admits them when it is fresh.
- [ ] A model score is logged and never becomes an ExitIntent.
- [ ] Every ExitIntent carries t0 for the latency record.

**Exit.** Open 0DTE structures are watched every second by code, an exit rule that fires
becomes an ExitIntent, and entries are refused whenever the loop cannot show it is alive.

### Step 18b3 — Executor side: fast exit pickup, 0DTE exit ladder, dead-man exit

**Goal.** The Executor picks up a 0DTE ExitIntent within the latency budget, works it on a
short exit ladder priced from IBKR VenueQuotes, and closes every open 0DTE structure by
itself when the exit loop's heartbeat is lost.

**Depends on.** 18b2  **Change class.** Significant; live-affecting  **Open decisions.**
OD-55, OD-38

```text
Do not start until the owner has answered OD-55.

You are implementing Step 18b3 of the granivan roadmap: Executor side: fast exit pickup, 0DTE exit ladder, dead-man exit.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.9 VenueQuote, §5.3, §5.4, §5.5, §5.6, §6.4.3, §6.4.4 hard caps, §6.4.5 exit checks and the exit ladder, §6.4.6, §18.2; G4, G5, G6, G7, G8, G11, G12, G36, G38, G41, G42, G48); docs/roadmap/00-decisions.md (D11 and its OD-55 amendment, D38, D39, OD-06, OD-38, OD-58); docs/roadmap/phases/phase-18-zero-dte.md ("Step 18b3"); docs/roadmap/01-facts.md (MK-1, MK-15, MK-16, MK-22, IB-10, IB-12, IB-17, IB-19); and the code as built: the Executor's intent pickup, the exit ladder (exit_step_s, exit_max_min), the VenueQuote reader, the reconciler, the 18b2 heartbeat.

Before you change anything, check how the Executor learns of a new ExitIntent today (poll interval or notification), that the exit ladder reads its step and limit from the Mandate, that VenueQuote is used only for pricing and placing, and that an UNKNOWN outcome goes to the reconciler without a resend. If one differs, stop and report the difference. Do not build around it.

The rules of the order path bind every line of this step. Limit orders only, never market orders. The Executor is the one sender. Every request is sealed before it is sent. An UNKNOWN outcome is never retried; the reconciler settles it. Exits are never blocked by entry gates, the 0DTE cutoff included. A failure fails closed.

1. Pickup. A 0DTE ExitIntent wakes the Executor by a Postgres notification on write (a trigger on the ExitIntent table runs NOTIFY with the row id only; the Executor runs LISTEN on its existing database connection), with the existing poll kept as the backstop. The notification carries no work: it only wakes the Executor, which then reads and verifies the ExitIntent from its own table as it does today (G48; the guard test that the Executor imports no queue client stays green). The 18a2 recorder stamps t2 at pickup. If the structure was not broker-reconciled within `exit_recon_max_age_s`, the Executor reconciles that one structure at pickup instead of refusing `EXIT_RECON_STALE` and waiting for the reconciler's timer; the time this takes is inside t2→t4 and is reported. Measure the new path and report it.
2. 0DTE exit ladder. For `zero_dte` structures the ladder reads `zero_dte_exit_step_s` and `zero_dte_exit_max_s` (policy keys, no code default; the templates propose 2 s and 30 s). Each rung reprices the combination from a fresh VenueQuote, inside the existing hard caps. At the last rung the price may cross to the far side of the quote, still as a limit, and never past the §6.4.5 bounds: never more than the width to close a credit spread, never less than zero to close a debit spread. Each rung modifies the one working exit order in place (the resting profit-take at IBKR, G38); it never sends a second order. A rung never sends while an earlier request's outcome is pending or UNKNOWN (G38). An exit still unfilled at the last rung is not cancelled: it stays working, is repriced from each fresh VenueQuote inside those bounds, and pages (PAGE). With no fresh VenueQuote (for example during a market-wide halt, MK-15, or an LULD state, MK-16) nothing is sent, `EXIT_NO_VENUE_QUOTE` pages, and the ladder resumes when quotes return; it never sends a market order.
3. Expiry handling. Every open 0DTE structure must be closed before `zero_dte_flat_by_et` (policy key, no code default; template 15:45 ET, before the 16:00 ET stop of expiring XSP, MK-1, with room for a full `zero_dte_exit_max_s` ladder). This time is NOT clear of IBKR's expiration liquidation: IB-19 says it generally starts about 14:00 ET, so every 0DTE structure is open inside that window. What 18a recorded about it (fact b) decides only how the reconciler classifies a liquidation (a broker event: REDUCING, FROZEN, PAGE, §5.5); it never moves the flat-by later. At that time the Executor writes its own ExitIntent with reason `EXPIRY_RULE`, or, if an exit is already working, leaves that one working (G38). The §6.4.5 expiry escalation applies unchanged (the owner may acknowledge it at entry). In addition, a 0DTE structure still open at the flat-by time pages (PAGE) every 5 minutes until it is closed.
4. Dead-man exit. Grant the Executor's database role read access to the 18b2 heartbeat table (§3.4), in a forward-only migration. If the newest 18b2 heartbeat of its own binding is older than `zero_dte_heartbeat_max_age_s` while a 0DTE structure is open, the Executor writes an ExitIntent with origin `reconciler`, reason `RECONCILER_REPAIR` and `detail` = `EXIT_LOOP_LOST`, for each open structure that is not FROZEN or UNKNOWN and has no working exit, and raises a new §5.5 trigger "0DTE exit loop lost" (REDUCING, scope strategy, signed lift; add the row to §5.5 in the same pull request). It does this once per structure and pages (PAGE). A structure that already has a working exit keeps that one (G38). A FROZEN or UNKNOWN structure gets no dead-man intent; it pages, naming the flat-by time and the runbook "close a position by hand in the broker apps".
5. Order-efficiency. Count every send, modify and cancel of the 0DTE ladder with the Step 4b2 OER arithmetic (a submission 1, a modify 1, a cancel plus replace 2) and send a PUSH when the day's ratio reaches the share of the `OER_LIMIT` policy key that the Mandate sets for this alert (a new policy key `zero_dte_oer_alert_share`, safe direction lower, no code default). The count never blocks or delays an exit (G11); `OER_LIMIT` refuses entries only.
6. HALTED with a 0DTE structure open. Under HALTED no automatic exit runs (§5.4), and this step does not change that: only the owner sets or lifts HALTED. When HALTED is set, or is already set, while a 0DTE structure is open, the Executor pages (PAGE) naming each open 0DTE structure and the flat-by time, so the owner knows the structure is now closed only by an owner-signed close, FLATTEN or the broker app.

Failure states: a failed exit check refuses with its `EXIT_*` code and pages (§6.4.5); it does not set SEND_BLOCKED. SEND_BLOCKED is the journal-or-state precondition of §5.3: while it holds, nothing is sent, exits included, and it pages; the owner closes in the broker app (§5.6). A reconciliation break sets FROZEN; only the owner sets HALTED.

Out of scope: the exit rules (18b2), entries, the strategy.

Tests: pickup by notification and by poll, and a notification that is lost (the poll still picks it up); reconcile-at-pickup on a structure whose reconciliation is older than `exit_recon_max_age_s`; each ladder rung's price and timing on a fake broker, each a modify of the one working order; the last rung never past the width; an unfilled last rung stays working and pages; no rung while UNKNOWN; no send and no market order with no fresh VenueQuote; the flat-by time, and the 5-minute PAGE after it; the dead-man with a stopped heartbeat, skipping FROZEN structures and structures with a working exit; HALTED with a 0DTE structure open pages and sends nothing automatic; exits admitted after the entry cutoff and under REDUCING; nothing sent under SEND_BLOCKED; an OER count over its limit never blocks an exit; a 21–45 DTE exit unchanged byte for byte. CI uses the fake broker only (G49).

Deliver per the Definition of done. Significant and live-affecting (the Executor is soak-frozen; live only through a promoted manifest after the dwell). Rollback: revert and promote the previous manifest; the 18a brake still holds 0DTE at PAPER. Risk: a ladder that crosses too early, or a dead-man that fires on a healthy loop; both are measured in 18H-review.
```

**Hardening.**
- [ ] Every 0DTE exit is a limit order; a test refuses a market order at the sender, also with no fresh VenueQuote and during a simulated halt.
- [ ] Pickup by notification and by poll both work; t2 is stamped for each; the notification carries no work and the Executor imports no queue client (G48).
- [ ] A structure whose reconciliation is older than `exit_recon_max_age_s` is reconciled at pickup and its exit is sent, not refused to wait for the timer.
- [ ] Each rung reprices from a fresh VenueQuote by modifying the one working order (G38), stays inside the hard caps, and never pays more than the width to close a credit spread.
- [ ] An exit unfilled at the last rung stays working, is repriced inside the bounds, and pages; it is never cancelled to leave the structure without an exit.
- [ ] No rung is sent while an earlier outcome is pending or UNKNOWN; UNKNOWN goes to the reconciler and is never resent (G7).
- [ ] Missing ladder or flat-by keys refuse 0DTE entries and leave exits to the standard ladder (G12); with the flat-by key missing while a 0DTE structure is open, the Executor pages.
- [ ] The flat-by ExitIntent is written for every open 0DTE structure that has no working exit at the set time; a structure still open after it pages every 5 minutes.
- [ ] A stopped heartbeat writes one dead-man ExitIntent per open, unfrozen structure without a working exit, raises the "0DTE exit loop lost" trigger and pages; a FROZEN structure gets a PAGE instead of an intent.
- [ ] HALTED with a 0DTE structure open pages and sends no automatic exit.
- [ ] Exits pass after the entry cutoff and under REDUCING; under SEND_BLOCKED nothing is sent and the Executor pages.
- [ ] An OER count over its limit never blocks or delays an exit.
- [ ] The 21–45 DTE exit path is byte-identical before and after.

**Exit.** A 0DTE exit reaches the broker inside the measured budget, works a short limit
ladder, and every open 0DTE structure is closed by the Executor even when the loop is lost.

### Step 18c — Strategy: the XSP 0DTE rules twin v1

**Goal.** Write the first 0DTE strategy as a rules twin: one-lot defined-risk XSP
verticals, entered only in the signed windows, sized so the worst loss fits the stage
budget, with every exit rule in code. Models score it in shadow and choose nothing.

**Depends on.** 18b3  **Change class.** Significant; live-affecting  **Open decisions.**
OD-55, OD-31, OD-53

```text
Do not start until the owner has answered OD-55.

You are implementing Step 18c of the granivan roadmap: Strategy: the XSP 0DTE rules twin v1.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.4 CandidateSet, §4.5 Proposal and the rules choice, §4.11 Mandate and its policy keys, §5.2 model authority, §6.3.1 refusal codes (`COST_DRAG`), §19; G12, G15, G36, G42); docs/roadmap/phases/phase-03-strategy-backtest.md ("Step 3b" candidates and "Step 3c", the 21–45 DTE rules twin this version follows); docs/roadmap/00-decisions.md (D10, D11 and its OD-55 amendment, D33, OD-31, OD-53); docs/roadmap/zero-dte-scope.md; docs/roadmap/phases/phase-18-zero-dte.md ("Step 18c"); docs/roadmap/01-facts.md (MK-1, MK-22, AL-22, IB-36); global rules G1, G2, G24, G46; decisions D37, D41, D43, D49; and the code as built: the existing 21–45 DTE rules twin and its strategy version file, the candidate generator, the 18b pricer and the 18b2 exit rules.

Before you change anything, check that a strategy version is an immutable, hashed file, that the rules twin of the 21–45 DTE strategy decides entries in code with models in shadow, and that the candidate generator can be limited to one expiry class. If one differs, stop and report the difference. Do not build around it.

1. The version file `xsp-0dte-rules-v1`: expiry class `zero_dte`; structure one-lot put or call credit vertical on XSP, width and short-strike rule stated in deltas from the 18b pricer; entry windows from `zero_dte_windows`; no entry after `zero_dte_last_entry_et`; no entry on event days while `zero_dte_event_day_entry` is `no_entry`; at most `zero_dte_max_open_structures` open. Every number is a policy key in the Mandate, not a constant in code (G12).
2. Sizing: the worst loss of a structure is its width less credit, times the contract multiplier read from the contract type (G2; USD 100 for XSP, MK-1), in integer cents (G1). A candidate whose worst loss is over the per-structure loss limit is refused, never shrunk. The envelope rules apply unchanged: the D37 one-lot floor (maximum loss under 2% of NLV), the daily-loss limit (OD-53), open risk and the structure count are shared with the 21–45 DTE strategy. Costs: `COST_DRAG` (D41) applies to every 0DTE entry unchanged. Because every 0DTE structure is closed by the flat-by rule, never left to expire, the cost is always a full round trip: commission for each contract opened and closed at the IB-36 tier of its premium (USD 0.65 at 0.10 or more, less below), at least USD 1.00 an order, plus exchange, clearing and regulatory fees and the expected slippage both ways. A 0DTE credit is small, so state in the pull-request body, from recorded quotes, what share of the version's candidates `COST_DRAG` would refuse.
3. Exit rules, all code, consumed by 18b2: profit take at a stated share of credit, loss stop at a stated multiple of credit, time exit, flat-by, the expiry rule. The version file names them; 18b2 evaluates them.
4. Shadow: the models that score the 21–45 DTE strategy may score these candidates and log the score, under 0DTE slots of their own at SHADOW (G46), never pooled into a 21–45 DTE slot's evidence (§19). A model's score never admits, refuses or sizes a candidate (D33). A shadow slot that does not answer is a missing answer: 0DTE entries and exits go on by the rules (D43). Model requests carry derived features only, never raw vendor prices (D49), and no IBKR-derived value (D39).
5. The version is held at PAPER by `ZERO_DTE_BINDING_MAX` and at its authority rung by the ladder; this step changes neither.

This step does not send orders. Entries it proposes go through the Validator and the Executor as every entry does: limit orders, one sender, sealed before send, UNKNOWN never retried, exits never blocked by entry gates.

Out of scope: the backtest and the edge verdict (18c2), live.

Tests: each entry rule at its boundary on recorded market days; a candidate refused for worst loss over the limit; a candidate refused `COST_DRAG` when its round-trip costs exceed the signed share of its credit; the worst loss computed from the contract type's multiplier, not a literal; the event-day refusal; the open-structure limit; a shadow score that disagrees changes nothing; a shadow-slot outage changes nothing (D43); the version hash stable across runs; the 21–45 DTE candidate set byte-identical. CI uses recorded fixtures (G49).

Deliver per the Definition of done. Significant and live-affecting. Rollback: retire the version; nothing else depends on it. Risk: a rule written too loosely to be refused by the Validator; the Validator's 0DTE codes are the backstop.
```

**Hardening.**
- [ ] Every number in the strategy is a Mandate policy key; a missing key refuses the strategy (G12).
- [ ] Entry rules hold at their boundaries on recorded days, the cutoff and windows included.
- [ ] A candidate over the per-structure loss limit is refused, never resized.
- [ ] `COST_DRAG` refuses a 0DTE candidate whose full round-trip costs (IB-36 tiers, the per-order minimum, fees, slippage both ways) exceed the signed share of its credit.
- [ ] The multiplier comes from the contract type (G2) and money is integer cents with currency (G1).
- [ ] Shadow scores land in 0DTE slots at SHADOW and in no 21–45 DTE slot's evidence.
- [ ] Event days refuse entry while the key is `no_entry`.
- [ ] A model score is logged and changes no decision; a shadow-slot outage blocks no 0DTE entry or exit (D43).
- [ ] The version file hash is stable and recorded.
- [ ] The 21–45 DTE candidate set is byte-identical before and after.

**Exit.** A hashed 0DTE rules twin exists, every number in it is a signed policy key, and
models only shadow it.

### Step 18c2 — Registered backtest, edge verdict and paper start

**Goal.** Register the 0DTE backtest before it runs, run it with an intraday fill model
and the costs of a one-lot stage, record an edge verdict, and start the strategy on
paper under the real path.

**Depends on.** 18c  **Change class.** Significant  **Open decisions.** OD-55, OD-08,
OD-06, OD-63

```text
Do not start until the owner has answered OD-55.

You are implementing Step 18c2 of the granivan roadmap: Registered backtest, edge verdict and paper start.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.1 bindings, §5.1 the ladders and the measurement stage, §12, §16 licence classes; G15, G19, G27, G36, G49); docs/roadmap/phases/phase-03-strategy-backtest.md ("Step 3d" simulator, "Step 3d2" fill model and fees, "Step 3e" experiment ledger, "Step 3f" registered backtest, "Step 3g" edge verdict); docs/roadmap/00-decisions.md (D47, OD-08, OD-06, OD-63); docs/roadmap/phases/phase-18-zero-dte.md ("Step 18c2" and the "Ported from" table); docs/roadmap/01-facts.md (MK-7, MK-21, MK-22, IB-32, IB-36, DV-5, DV-6, DV-7, MH-10); decision D42 and global rule G27; and the code as built: the backtest registry, the fill model, the cost model, the history store and its licence classes.

Before you change anything, check that a paper `latency_report` record exists for the paper binding written within the last 5 trading days with at least 100 exit sends in its window (if not, the owner re-runs the Step 18a3 probe first; otherwise 18a's rule refuses every paper 0DTE entry and the paper start of item 4 cannot happen), that the owner has signed `zero_dte_latency_budget_ms` into the paper Mandate, that a backtest must be registered with its hypothesis, data window and pass rule before it runs, that the fill model has an intraday mode or can take one, and that the history store holds intraday option quotes for XSP or SPX with a licence class that permits backtesting. If the history is too thin to test the windows, stop and report the gap. Do not build around it.

1. Register first (G27): hypothesis, the version hash from 18c, the series and data window, costs (commissions at the IB-36 tier of each leg's premium with the USD 1.00 per-order minimum, exchange, clearing and regulatory fees, and a spread charge from the recorded quotes at its full size), the pass rule and the minimum trade count. Registration is immutable. If XSP 0DTE quote history is missing or too thin (DV-7) and SPXW is used instead, register it as a proxy: prices are scaled by 1/10, and costs use XSP's ticks (0.01, MK-7) and XSP's fees, never SPX's. The verdict record names the proxy. The XSP index level comes from the parity-implied forward or the ThetaData index plan (DV-6), never from IBKR.
2. Fill model: fill a limit at the recorded quote only when the quote crosses it, with a stated delay of at least the paper t1→t5 p99 recorded in 18a3 plus one exit-loop tick (1 s), and charge exits at the far side on the ladder's last rung. Port the robustness ideas from the references in the phase file in your own code; take nothing from the read-only reference.
3. Run, write the result to the ledger, and record the D42 edge verdict as Step 3g defines it: `EDGE`, `NO_EVIDENCE` or `NEGATIVE`. `NEGATIVE` blocks live (D42, `EDGE_NEGATIVE`): Step 18d is not built and the phase report says so. `NO_EVIDENCE` allows Step 18d only as a D42 measurement stage under a signed loss budget (§5.1). Whether the 0DTE stage gets a loss budget of its own or shares the 21–45 DTE strategy's, and whether a verdict that rests on an SPXW proxy may clear Step 18d, are owner decisions with no id yet: stop and ask, and do not decide them here. Report the share of candidates `COST_DRAG` refused in the run.
4. Paper start, for every verdict (paper is evidence and risks no money): move the version to PAPER under the real Validator, ticket and Executor path at the authority rung the owner signs, each widening signed and held (OD-63). Paper fills at top of book (IB-32), so paper P&L proves nothing about live fills.

Paper orders follow every order-path rule: limit only, one sender, sealed before send, UNKNOWN never retried, exits never blocked.

CI runs the backtest on a small recorded fixture and calls no vendor (G49).

Deliver per the Definition of done. Significant. Rollback: withdraw the paper binding; the registration and result stay. Risk: a fill model that flatters fast exits; the latency delay and far-side rung are the guard.
```

**Hardening.**
- [ ] The backtest is registered before it runs, and the registration cannot change.
- [ ] History used carries a licence class that permits backtesting; IBKR data is refused (D39).
- [ ] Fills wait at least the 18a3 paper t1→t5 p99 plus one loop tick and charge the far side on the last rung.
- [ ] The result and verdict are in the ledger with the version hash.
- [ ] The verdict is one of `EDGE`, `NO_EVIDENCE`, `NEGATIVE`; `NEGATIVE` keeps the strategy off live; `NO_EVIDENCE` allows only a D42 measurement stage.
- [ ] Costs use the IB-36 tiers with the per-order minimum and the full half-spread; a test charges a known spread and gets the known cost (the cost-unit test named in "Ported from").
- [ ] A proxy run on SPXW is registered as a proxy, scaled to XSP, and costed with XSP ticks and fees.
- [ ] Paper runs through the real Validator, ticket and Executor path.

**Exit.** A registered, recorded D42 edge verdict exists for the 0DTE rules twin, and
the strategy is running on paper through the real path whatever the verdict.

### Step 18d — Small live stage

**Goal.** Run the 0DTE rules twin live at one lot under APPROVE_EACH, after the owner
signs the latency budget and the stage loss limit, and reconcile the first five live round
trips to the cent.

**Depends on.** 18H-evidence  **Change class.** Significant; live-affecting  **Open
decisions.** OD-55, OD-38, OD-58, OD-50, OD-47, OD-63

```text
Do not start until the owner has answered OD-55, and has signed the latency budget and the stage loss limit recorded in 18H-evidence. Do not start if the 18c2 edge verdict is `NEGATIVE` (D42). If it is `NO_EVIDENCE`, this stage is a D42 measurement stage: the stage loss limit is the signed loss budget of §5.1, and the binding drops to PAPER by itself when the budget's loss or round-trip count is used up.

You are implementing Step 18d of the granivan roadmap: Small live stage.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.1 the binding and authority ladders and the brakes, §5.5, §6.4.4, §4.15 release manifest, §13.4 change classes, §15 owner signatures; G5, G6, G7, G11, G31, G36, G39, G41, G42); docs/roadmap/00-decisions.md (D37, D42, D47, OD-38, OD-50, OD-58, OD-63; OA-1, OA-11, OA-16, OA-17); docs/roadmap/phases/phase-13-live-stage-1.md (the live-stage shape this follows); docs/roadmap/phases/phase-18-zero-dte.md ("Step 18d"); docs/hardening/phase-18.md; and the code as built: `ZERO_DTE_BINDING_MAX`, the binding writer, the approval queue.

Before you change anything, check that 18H-evidence recorded the signed budget and stage loss limit, that a LIVE latency report exists for the live binding (18a's rule needs one; the live 21–45 DTE exits give t1→t5), that the dwell rule has been met for every merge since the last promoted manifest, that the account's option level is still Level 3 (IB-2, OA-1), that the account is funded at or above the OD-47 floor with the D37 one-lot floor met (OA-11), and that OA-16 and OA-17 are done. If one is missing, stop and report it.

1. In a commit of its own, set `ZERO_DTE_BINDING_MAX` to `'LIVE'`, so reverting that commit is the rollback. This widens, so its release reaches live only through a promoted manifest after the full D47 dwell (5 trading days on paper, zero reconciliation breaks); the tighten-only exemption of D47 does not apply. The promotion is a signed widening with the OD-63 hold (G31).
2. The owner moves the version's binding to LIVE and its authority to APPROVE_EACH, each a signed widening verified by the Executor (G39) and held (OD-63), one rung at a time (§5.1). A move from PAPER to LIVE stores authority at most APPROVE_EACH. Nothing in code sets either.
3. Each live entry waits for the owner's approval. Exits never wait for approval and are never blocked by entry gates.
4. For the first five live round trips record: each latency segment, fills against the VenueQuote at send, commissions and fees, and the reconciled position and cash to the cent.
5. If any of the first five trips' trigger-to-acknowledgment time exceeds the signed budget, write an ExitIntent (origin `reconciler`, reason `RECONCILER_REPAIR`, `detail` = `LATENCY_OVER_BUDGET`) for any open 0DTE structure that has no working exit (G38), and raise a new §5.5 trigger "0DTE latency over budget" (REDUCING, scope strategy, signed lift; add the row to §5.5 in the same pull request). It does not set HALTED. New 0DTE entries stay refused until the owner lifts it.

Order path: limit orders only, one sender, sealed before send, UNKNOWN never retried, exits never blocked. A reconciliation break sets FROZEN; only the owner sets HALTED.

Deliver per the Definition of done. Live-affecting. Rollback: revert the brake commit and the owner moves the binding back to PAPER; open structures close through the exit loop. Risk: live latency worse than paper; step 5 is the guard.
```

**Hardening.**
- [ ] The brake flip is a single commit that reverts alone, and its manifest met the full D47 dwell.
- [ ] Binding and authority are moved by the owner, not by code, each signed, verified by the Executor and held (OD-63).
- [ ] A `NEGATIVE` verdict stops the step; under `NO_EVIDENCE` the loss budget refuses an entry it cannot cover (`LOSS_BUDGET_EXHAUSTED`) and the binding drops to PAPER when it is used up.
- [ ] A paper latency report or a paper heartbeat never clears a live 0DTE entry.
- [ ] Every live entry waits for approval; no exit does.
- [ ] Five live round trips reconcile to the cent.
- [ ] A trip over the budget writes one exit per open 0DTE structure without a working exit, raises the "0DTE latency over budget" trigger, and sets no HALTED.
- [ ] Only promoted manifests that met the dwell reached live.

**Exit.** Five live one-lot 0DTE round trips are reconciled to the cent and every one
stayed inside the signed latency budget.

### Step 18H-review — Hardening review of Phase 18

**Depends on.** 18c2  **Change class.** Significant

**Part 1, adversarial review.** Read every step of the phase as built and try to break it:
an exit that waits on an entry gate or a reconciliation timer, a time computed by a
library, an IBKR quote reaching a model or a backtest, a rung sent while an outcome is
UNKNOWN, two working exits on one structure, a market order, a ladder past the width, a
missing policy key that falls back to a value, a paper row that clears a live check, a
model call in the loop process, an automatic trigger that sets HALTED, a 21–45 DTE replay
that moved.

**Part 2, latency over five trading days.** Measure Mac → IB Gateway → acknowledgment
latency on paper with the real 18b2 loop and the 18b3 Executor, over 5 full trading days:
p50 and p99 per segment (t0 to t5, 18a2) and for t0→t5, with the count of samples. A p99
from fewer than 100 samples is reported as `INSUFFICIENT_SAMPLES`, not as a number.
Every 0DTE order on those days was sent in regular hours with `outsideRth=false`
(IB-33); none was sent in the Gateway restart window (MH-10).

**Part 3, drills** on paper (or on the fake broker where paper cannot produce the
event, stated as such), one at a time, each with its expected outcome written first.

**Part 4, report** at docs/hardening/phase-18.md: each finding, its fix or its reason to
stand, the five-day latency table, and each drill's result.

**Drills.**
- Kill the exit loop with a structure open: the dead-man exit fires within the heartbeat limit.
- Stop the quote feed: one LOSS intent per open structure, REDUCING set.
- Make the broker answer UNKNOWN on an exit rung: no resend; the reconciler settles it.
- Reach the entry cutoff with an exit working: the exit continues.
- Reach the flat-by time with a structure open: the Executor closes it.
- Restart the Gateway mid-ladder: the exit resumes after reconciliation.
- Replay one recorded 21–45 DTE day: output byte-identical.
- Leave the ladder unfilled at its last rung: the order stays working, is repriced inside the width, and pages; no second order exists at the broker (G38).
- Make an exit order UNKNOWN 20 minutes before the flat-by time: no resend, the structure is FROZEN, the account REDUCING, a PAGE names the structure and the flat-by time, and the dead-man and flat-by write nothing for it.
- Set HALTED with a 0DTE structure open: no automatic exit is sent, and a PAGE names the structure and the flat-by time.
- On the fake broker, inject an IBKR expiration liquidation of one leg (IB-19): the reconciler records a broker event, sets REDUCING and FROZEN and pages; the loop writes no exit for it; no leg is left open unreported.
- On the fake broker, stop quotes for 15 minutes at 15:20 ET (a market-wide halt, MK-15): no market order, `EXIT_NO_VENUE_QUOTE` pages, the exit resumes when quotes return.
- Set the reconciliation age of an open structure past `exit_recon_max_age_s` and fire an exit: it reconciles at pickup and sends; the extra time is recorded.
- Start the paper loop and stop the live one (or the reverse on a test stack): the live Validator refuses 0DTE entries; a paper heartbeat clears nothing live (G41).
- Feed an indicative or `ALPACA_MSA`-tagged quote to the loop: refused `LICENCE_NOT_CLEARED`.

**Exit.** Every finding is fixed or justified, every drill met its written outcome, the
five-day latency table is filed with at least 100 exit sends or marked
`INSUFFICIENT_SAMPLES`, and the report is filed.

### Step 18H-evidence — Operational evidence of Phase 18

**Depends on.** 18H-review  **Change class.** Standard

**Part 1.** Collect at least twenty paper trading days of the 0DTE strategy on the real
path. **Part 2.** Compute the paper latency p99 per segment and the loss each implies, at
the entry delta and at a net delta of 1 (18a2). **Part 3.** Write the budget and the stage
loss limit for the owner to sign (under a `NO_EVIDENCE` verdict the stage loss limit is
the D42 loss budget), and append the evidence to docs/hardening/phase-18.md.

**Operational evidence.** Paper fills at top of book (IB-32): this evidence proves timing
and plumbing, never live fill quality.
- At least twenty paper trading days, on which at least 20 0DTE round trips were completed;
  round trips from `origin=owner` desk orders are listed on their own line and not counted (G45).
- Latency p50 and p99 per segment and for t0→t5 over at least 100 exit sends; t0→t5 p99 at
  or under the proposed budget on every one of the twenty days.
- Every exit path exercised at least once on paper (D47): profit take, loss stop, time
  exit, flat-by, data loss, dead-man. Each dead-man, data-loss and flat-by exit is listed
  with its cause.
- Zero 0DTE structures open at 16:00 ET on any day, and zero structures left to expire.
- Zero UNKNOWN orders unresolved at the end of any day, and zero exits ever sent while an
  earlier outcome on the same structure was pending (G38).
- Zero market orders and zero exits priced past the width (journal query).
- Reconciliation breaks: zero, or each explained and fixed, with the dwell restarted.
- Order-efficiency ratio under the `OER_LIMIT` policy key (starting at 15) on every day
  and under IB-17's 20 on the rolling 20 days; the order meter's daily average under its
  limit (MK-20, OA-12).
- The share of 0DTE candidates refused `COST_DRAG`, and the realised costs per round trip
  against the 18c2 cost model.
- Five trading days of dwell with zero breaks for the manifest to be promoted (D47).

**Exit.** The owner has signed the latency budget and the stage loss limit, backed by
recorded paper evidence.
