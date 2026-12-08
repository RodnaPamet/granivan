# granivan — roadmap

> **Status: living design** — no step has started. The repository holds this roadmap
> and nothing else.

granivan is an options trading agent for one owner: five layers (Observer, Analyzer,
Validator, Executor, Recorder), each with its own library and two models (System 1 =
Jev, System 2 = Claude), trading through Interactive Brokers and Alpaca, hosted on the
owner's Mac, with a web desk and an iOS client.

## Files

| File | What it is |
| --- | --- |
| [`00-decisions.md`](00-decisions.md) | What the owner decided (D1–D52), what is open (OD-01 to OD-85), what only the owner can do (OA-1 to OA-29) |
| [`01-facts.md`](01-facts.md) | Verified facts the design rests on, each with an id, its source and its date |
| [`02-architecture.md`](02-architecture.md) | The design, the data contracts, the two ladders and the global rules (G1–G52) |
| [`03-port-inflect.md`](03-port-inflect.md) | What to port from inflect-compliance, the UI included. Its five part files are in [`port-inflect/`](port-inflect/): order path, records, security and operations (part A); agents and models (part B); library and numbers (part C); operator interface (part D); cross-cutting (part E) |
| [`04-port-github.md`](04-port-github.md) | What to take from open-source trading repositories, and what to leave |
| [`04-port-github-appendix.md`](04-port-github-appendix.md) | The per-repository detail behind `04-port-github.md` |
| [`05-step-index.md`](05-step-index.md) | Every step id with its title, class, tag and dependencies. Generated from the "Steps" tables of the phase files; never edited by hand. Step `0-pre` adds the generator to the repository |
| [`phases/`](phases/) | One file per phase: steps, each with a full prompt and a hardening checklist. Every prompt is written before the build starts (OD-62) |

Steps `0-pre` and `0a2` set where each kind of record lives:

| Record | Where it lives |
| --- | --- |
| A measured fact (from Step 0-pre) | A new file `docs/facts/<YYYY-MM-DD>-<slug>.md`. `01-facts.md` is generated from that folder in CI and is never hand-edited again. |
| A settled open decision (from Step 0-pre) | `docs/decisions/<OD-id>.md`. The row in `00-decisions.md` reads "settled, see file". |
| A new rule (from Step 0a2) | The `CLAUDE.md` of the directory it binds. The root `CLAUDE.md` holds the G-rule index, capped at 300 lines by a guard test. |

`0-pre` also adds the doc-class index (authoritative, living, historical), the
generator of the step index and the roadmap id check.

### Old step ids

The step ids changed once, when the design critiques were merged. The "Binds" column of
the facts uses the current ids. The port documents (`03-port-inflect.md`, its part
files, `04-port-github.md` and its appendix) still cite the earlier ids. The old-id to
new-id table in `phases/phase-00-foundation.md` (Step 0-pre) maps them, and the roadmap
id check accepts an old id only in those files.

## How to use this roadmap

- **One step, one pull request, one fresh session.** Paste the step's prompt into a
  new Claude Code session on a new branch. The prompt says what to read.
- **Every prompt first reads the code as built.** If a contract the prompt relies on
  differs from what the prompt assumes, the session stops and reports. It does not
  bend the code to the prompt or the prompt to the code (OD-62).
- **Every phase opens with its `NR` step** (`1R` … `19R`; Phase 0 opens with `0-pre`).
  It is documentation only. It re-bases the phase file against the code as built, the
  facts sheet and every decision taken since the file was written.
- **The hardening checklist is the acceptance test.** Copy it into the pull-request
  body and tick each item beside the test or recorded run that proves it.
- **Each step has a class.** Standard, or Significant (a schema migration, a new egress
  path, a security boundary, or any change to the Validator, the Executor, the ticket,
  the journal, the ledger or a soak-frozen component). A Significant pull request
  carries a rollback plan and a risk assessment.
- **Never start a step before its dependencies are merged.** Each step in its phase
  file lists them under "Depends on"; `05-step-index.md` collects them.
- **Every phase ends with two hardening entries:**

| Entry | What it is | What it blocks |
| --- | --- | --- |
| `NH-review` | An adversarial review by a fresh session, and failure-injection drills | The next phase's money-path steps |
| `NH-evidence` | A run window on the deployed digests, for a stated time | Never the next phase's build steps. It runs in the background and must close before the gate its phase file names (the soak start, Step 13a, or a later promotion). A merge that changes a component it observes restarts it. |

  Phases 2, 3 and 6 straddle the soak start. Their `NH-review` sits twice: sitting 1
  covers the pre-soak steps, sitting 2 the steps built during the soak.
- **Check the open decisions first.** A step that names an `OD` whose table says
  "default may ship: no" does not start until the owner has answered.

## Phases

| # | Phase | Steps | Ends when |
| --- | --- | --- | --- |
| 0 | [Foundation](phases/phase-00-foundation.md) | 0-pre, 0a, 0a2, 0b, 0b2, 0c, 0c2, 0d, 0d2, 0e, 0f, 0H | The repository builds, tests and seals a ledger record in both languages; facts and decisions live as files; the paper/live split exists in configuration |
| 1 | [Walking skeleton](phases/phase-01-walking-skeleton.md) | 1R, 1a, 1a2, 1b, 1b2, 1c, 1d, 1e, 1e2, 1f, 1g0, 1g, 1g2, 1h, 1i, 1H | One SPY put credit vertical (XSP on Alpaca is unconfirmed until OA-4; see `01-facts.md`) is traded on Alpaca paper end to end, exited by rules, reconciled, recorded and replayed, unattended for 5 trading days |
| 2 | [Market data and the tape](phases/phase-02-market-data.md) | 2R, 2a, 2b, 2c, 2c2, 2d, 2e, 2H | Snapshots are decision-grade from a cleared feed, the tape records every candidate leg, the XSP coverage and cost report exists, and the available XSP history is ingested and cleaned |
| 3 | [Pricing, strategy and backtest](phases/phase-03-strategy-backtest.md) | 3R, 3a–3c, 3d0, 3d, 3d2, 3e–3g, 3H | The XSP rules twin exists, has one registered backtest at three fill fractions, and an edge verdict is written to the ledger |
| 4 | [Validator and mandate](phases/phase-04-validator-mandate.md) | 4R, 4a, 4b, 4b2, 4c–4i, 4H | Every limit and refusal code is enforced, the Mandate is signed and verified, passkey signing works with the widening hold, and 10 paper days show every refusal reason at least once |
| 5 | [Interactive Brokers](phases/phase-05-ibkr.md) | 5R, 5a0, 5a, 5a2, 5b, 5c, 5c2, 5d, 5e, 5e2, 5f, 5H | 10 IBKR paper days with XSP spreads (or SPX per OD-60), zero reconciliation breaks, order meter, OER and pacing inside budget |
| 6 | [Recorder, replay and evaluation](phases/phase-06-recorder-evaluation.md) | 6R, 6a–6d, 6d2, 6e, 6f, 6f2, 6g–6i, 6H | Paper statements reconcile to the cent, replay matches 100%, the pre-registration is hashed, the licence register covers every use in force |
| 7 | [Operations on the Mac](phases/phase-07-operations.md) | 7R, 7a1, 7a2, 7b, 7c, 7d, 7d2, 7e, 7f, 7f2, 7H | 72 hours unattended with every drill logged and the signed soak entry checklist. **The paper soak starts here.** |
| 8 | [Trading desk (web)](phases/phase-08-desk-web.md) | 8R, 8a, 8b1, 8b2, 8b3, 8c–8e, 8g, 8f, 8f2, 8f3, 8H | The owner runs a full paper trading day from the desk only |
| 9 | [iOS client](phases/phase-09-ios.md) | 9R, 9a, 9a2, 9b–9d, 9H | The lost-phone drill passes and phone approvals work on paper |
| 10 | [System 1 (Jev)](phases/phase-10-system-one.md) | 10R, 10a0, 10a–10f, 10H | Jev answers are recorded per question in shadow during the soak; the canary is green daily |
| 11 | [System 2 (Claude)](phases/phase-11-system-two.md) | 11R, 11a–11e, 11e2, 11e3, 11f, 11H | Claude decisions are recorded in shadow for every cycle, with zero egress-scanner violations |
| 12 | [The library](phases/phase-12-library.md) | 12R, 12a, 12a2, 12b, 12b2, 12c, 12c2, 12d, 12e, 12e2, 12g, 12h, 12H, then 12f | The owner's first 20 documents are ingested with an accounting report |
| 13 | [Live stage 1](phases/phase-13-live-stage-1.md) | 13R, 13a–13c, 13c2, 13d, 13d2, 13d3, 13H | 20 live round trips reconciled to the cent; the fill model recalibrated from live fills |
| 14 | [Fitted layers and the local System 1](phases/phase-14-fitted-local-s1.md) | 14R, 14a, 14b0, 14b, 14c, 14c2, 14d, 14e, 14H | An out-of-time evaluation report exists |
| 15 | [Model authority](phases/phase-15-model-authority.md) | 15R, 15a, 15a2, 15b, 15b2, 15c–15e, 15H | Each registered test has a verdict by rule; models hold exactly the authority it gave |
| 16 | [The wheel](phases/phase-16-wheel.md) | 16R, 16a, 16a2, 16a3, 16b, 16b2, 16b3, 16c, 16d0, 16d, 16d2, 16H | Cash-secured puts and covered calls at IBKR, promoted after their own paper dwell |
| 17 | [Alpaca live](phases/phase-17-alpaca-live.md) | 17R, 17a, 17a2, 17b, 17c, 17c2, 17H | Alpaca is a second live venue, with venue routing rules |
| 18 | [0DTE index](phases/phase-18-zero-dte.md) | 18R, 18a, 18a2, 18a3, 18b, 18b2, 18b3, 18c, 18c2, 18d, 18H | A small live 0DTE stage runs with code-managed exits |
| 19 | [The product gate](phases/phase-19-product-gate.md) | 19R, 19a, 19H | A written go or no-go on offering granivan to others |

`NH` in the table means both `NH-review` and `NH-evidence`. A range such as `0c–0f`
covers the single-letter steps only; split steps are named.

## Order and the soak clock

### The critical path to the soak

| Phase | Steps on the path |
| --- | --- |
| 0 | 0-pre, 0a, 0a2, 0b, 0b2, 0c, 0c2, 0d, 0d2, 0e, 0f, 0H-review |
| 1 | 1R, 1a, 1a2, 1b, 1b2, 1c, 1d, 1e, 1e2, 1f, 1g0, 1g, 1g2, 1h, 1i, 1H-review |
| 2 | 2R, 2a, 2b, 2d, 2c, 2H-review sitting 1. Step 5a0 (the IBKR paper XSP probe) runs during Phase 2, once OA-1 and OA-2 are done. |
| 3 | 3R, 3a, 3b, 3c, 3H-review sitting 1 |
| 4 | 4R, 4a, 4b, 4b2, 4c, 4d, 4e, 4f, 4g, 4h, 4i, 4H-review |
| 5 | 5R, 5a, 5a2, 5b, 5c, 5c2, 5d, 5e, 5e2, 5f, 5H-review |
| 6 | 6R, 6b, 6c, 6g, 6H-review sitting 1 |
| 7 | 7R, 7a1, 7a2, 7b, 7c, 7d, 7d2, 7e, 7f, 7f2, 7H-review, 7H-evidence |

The `NH-evidence` windows of Phases 0, 1, 2, 4 and 5 close before the soak. The soak
clock starts when 7H-evidence closes and the owner signs the soak entry checklist.

**Where the soak runs.** On IBKR paper, trading XSP spreads. If the Step 5a0 probe shows
that IBKR paper refuses XSP combinations, OD-60 decides the venue in Step 3a. Its
recommended default is SPX on paper as a plumbing proxy. The owner must answer it before
Step 3a. The soak is bound to release digests (G42). It proves plumbing and
reconciliation, never edge (D24). No profit or loss figure is a soak gate.

### Work done while the soak runs

| Work | Order and note |
| --- | --- |
| 2c2, 2e, 2H-review sitting 2 | Early in the soak. Both change soak-frozen components. |
| 3d0, 3d, 3d2, 3e, 3f, 3g, 3H-review sitting 2 | 3d0 needs 4b2; 3d needs 3d0 and 2c2. 3f comes before 6f: 6f's power table uses 3f's measured variance. 3g writes the edge verdict. |
| 6a, 6d, 6d2, 6e, 6f, 6f2, 6h, 6i, 6H-review sitting 2 | 6f writes and hashes the pre-registered tests before any shadow answer exists. |
| Phase 8 | The web desk. Its controls, signing and owner order form (8f2) gate live. Step 8f3 raises the stage-1 brakes and adds the go record; it must merge before the final soak segment (OD-65). |
| Phases 10, 11, 12 | 10a0 first. Then 6f before 10e and 11c: no shadow answer is recorded before the pre-registration is hashed in the ledger. |
| Phase 9 | The iOS client. Built during the soak after 8a and 4h. It gates nothing (D48). |

A merge to a soak-frozen component (G42) starts a new soak segment. Steps that touch one
are scheduled before the final segment: 2c2, 2e, 3d0, 3d, 3d2, 6a, 6d, 6d2, 6e, 6f2,
6h, 8f2 and 8f3 always; 8c, 8g, 9a2, 10e and 12e2 when
they add a migration to a trading database or change a frozen package; and any other
step whose pull request says so. The final unbroken segment of at least 4 weeks starts
after the last such merge. After Step 8f3 no source constant on the live path changes
before Step 13b (`02-architecture.md` §5.1).

### The gates Step 13a checks before live

| # | Gate | Source |
| --- | --- | --- |
| 1 | Step 3g's edge verdict. `EDGE`: live stage 1 as planned. `NO_EVIDENCE`: a measurement stage, one lot, under the signed loss budget (default 3% of the account and 30 round trips), then an automatic drop to paper. `NEGATIVE`: no go. | D42 |
| 2 | One unbroken soak segment of at least 4 weeks on the exact digests the promotion names: at least 10 trading days, at least 10 signed APPROVE_EACH entries on IBKR paper, zero reconciliation breaks, the operational gates of the soak report. | D24, D47, G42 |
| 3 | The release to be promoted has met the paper dwell: 5 trading days on paper with zero reconciliation breaks. For the first go-live, gate 2 covers it. | D47, G31 |
| 4 | Accounting: Steps 6d and 6d2 merged; paper statements reconciled to the cent (6H-evidence). | 6d, 6d2 |
| 5 | Web desk controls and passkey signing: Steps 4h, 8a, 8d, 8e, 8f, 8f2, 8f3 and 8g merged, 8H-evidence closed. At least two signing credentials on two devices. The widening hold set in the signed Mandate. | D48, D52, OA-16, OD-63 |
| 6 | The soak report (6g), including one XSP paper spread held to expiry on purpose under an owner-signed exception, with its cash settlement (MK-1) reconciled. | 6g |
| 7 | The licence register (6i) holds a cleared row for every (licence class, use) in force. | OD-50 |
| 8 | Every NH-review and NH-evidence of Phases 0 to 8 and 10 to 12 closed. Phase 9 is not required. | G42 |
| 9 | OD-47 (the stage-1 account floor), OD-53 and OD-60 settled. | 00-decisions |
| 10 | OA-1, OA-3, OA-7, OA-8, OA-11, OA-16 and OA-17 closed. The travelling-week routine (AWAY, D46) is in the runbook. | 00-decisions |

Live stage 1 needs no model authority: the rules twin trades (D33). Models run in shadow
during the soak so that their record starts as early as possible.

Live stage 1 needs the web desk and passkey signing, not the phone. Phase 9 (iOS) is
off the critical path to live. It still exists in full.

### Diagram

```
 0 - 1 - 2 - 3 - 4 - 5 - 6 - 7 == paper soak, IBKR paper XSP, >= 4 weeks ======== 13a - 13b
         |   (3a-3c)     (6b,6c,6g) |                                               ^
       5a0 (during 2)               |  during the soak:                             |
                                    +- 2c2, 2e, 3d0-3g, 6a, 6d-6f2, 6h, 6i ---------+  gates 1, 4, 6, 7
                                    +- 8 (with 8f2, 8f3) ---------------------------+  gate 5
                                    +- 10a0 - 10, 11 - 12 --------------------------+  gate 8
                                    +- 9 (iOS; gates nothing)
                                    3f -> 6f -> 10e, 11c

 after 13b:  14 (when OD-26's label counts exist)
             15 (when 6f's Tier A or Tier B count is reached)
             16, 17, 18 (after 13H-review; independent of each other; 18 needs OD-55)
             19 (after 13H-evidence)
```

### After live stage 1

- Phase 14 starts when the label counts of OD-26 exist, not on a date.
- Phase 15 starts when the pre-registered count is reached, as estimated in 6f's power
  table: about 40 decision opportunities for Tier A, about 100 independent expiry
  clusters for Tier B (D44). It does not wait for Phase 13 to close.
- Phases 16, 17 and 18 start after 13H-review and are independent of each other. Each
  repeats facts, backtest, paper dwell, promotion. Phase 18 needs OD-55.
- Step 12f (the rule language) is built after Phase 13 (OD-25).

## Scale and schedule

| Count | Steps |
| --- | --- |
| Re-baseline steps (`NR`) | 19 |
| `0-pre` | 1 |
| Build steps | 168 |
| NH-review | 20 |
| NH-evidence | 20 |
| **Total** | **228** |

By tag: 85 pre-soak, 23 in-soak (8 of them Phase 9), 55 pre-live, 65 post-live.

Each step except an NH-evidence window is one pull request: 208 pull requests. Fixes
that a review or a window finds add more, so expect about 215 to 240.

At one merged pull request a working day (about 21 a month):

- The soak starts no earlier than month 4: 85 pre-soak steps come first, 8 of them
  evidence windows, so 77 pull requests.
- Live stage 1 (Step 13b) starts no earlier than month 7: 70 in-soak and pre-live steps
  outside Phase 9 (66 pull requests) are built while the 4-week soak runs. Live also waits at least 4 weeks
  after the last merge to a soak-frozen component, so month 7 is a lower bound.

Model authority comes in two tiers (D44):

- **Tier A** (a model may SELECT, but every trade is still approved by the owner) can
  come earlier. Its gate is lighter: stable picks, and not worse than the rules over
  about 40 decision opportunities.
- **Tier B** (SELECT under AUTOMATIC) is likely years away. With an estimated 6 to 10
  entries a month on one index, detecting a gain of 0.10 of maximum loss per trade needs
  about 100 independent expiry clusters (D44; Step 6f's power table replaces the
  estimate). OD-61 also holds it, decided by Step 15d.

## Day one

These can start at once:

| Item | Note |
| --- | --- |
| Step `0-pre` | Depends on nothing. Step 0a follows as soon as it is merged. |
| Owner actions OA-1 to OA-29 | Those that can start on day one do, in the order of the "Start on day one" table in `00-decisions.md`. OA-6, OA-14, OA-3, OA-13, OA-5 and OA-15 have long vendor and counsel waits, so they go first. OA-17 follows OA-3's answer I6. OA-11 follows OD-47's floor. OA-1 and OA-2 unlock the Step 5a0 probe during Phase 2. OA-16 is needed by Step 4h. OA-19 and OA-20 (development keys, the Alpaca paper account) are needed in the first weeks. |
| Open decisions due early | OD-32 and OD-64 by Step 0a, OD-54 by Step 0c, OD-13 and OD-50 by Step 2a, OD-60 by Step 3a, OD-47 by Step 3c, OD-53 by Step 4b, OD-63 by Step 4h, OD-10 by Step 5a, OD-33 by Step 7d. Each has a recommended default in `00-decisions.md`. OD-13, OD-50, OD-60, OD-47, OD-53, OD-10 and OD-33 say "default may ship: no": their step waits for the owner's answer. OD-65 to OD-85 were added by the reviews of the phase files; each phase file lists the ones it uses, and all but OD-74 and OD-83 ship on their defaults. |

## What "done" means for the roadmap itself

The roadmap is finished when Phase 13 has closed with real fills reconciled to the
cent, the ledger verifies from its first record, and every model in the system holds
only the authority a registered test gave it. Everything after that is expansion.
