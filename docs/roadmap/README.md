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
| [`00-decisions.md`](00-decisions.md) | What the owner decided (D1–D40), what is open (OD), what only the owner can do (OA) |
| [`01-facts.md`](01-facts.md) | Verified facts the design rests on, each with its source and date |
| [`02-architecture.md`](02-architecture.md) | The design, the data contracts, the two ladders and the global rules (G1–G37) |
| [`03-port-inflect.md`](03-port-inflect.md) | What to port from inflect-compliance, the UI included |
| [`04-port-github.md`](04-port-github.md) | What to take from open-source trading repositories, and what to leave |
| [`phases/`](phases/) | One file per phase: steps, each with a prompt and a hardening checklist |

## How to use this roadmap

- **One step, one pull request, one fresh session.** Paste the step's prompt into a
  new Claude Code session on a new branch. The prompt says what to read.
- **The hardening checklist is the acceptance test.** Copy it into the pull-request
  body and tick each item beside the test or recorded run that proves it.
- **Never start a step before its dependencies are merged.**
- **Check the open decisions first.** A step that names an `OD` whose table says
  "default may ship: no" does not start until the owner has answered.
- **Every phase ends with a hardening sub-phase.** The next phase does not start on a
  money path until it is closed.

## Phases

| # | Phase | Steps | Ends when |
| --- | --- | --- | --- |
| 0 | [Foundation](phases/phase-00-foundation.md) | 0a–0f, 0H | The repository builds, tests and seals a ledger record |
| 1 | [Walking skeleton](phases/phase-01-walking-skeleton.md) | 1a–1h, 1H | One spread is traded on Alpaca paper end to end, by rules, recorded and replayed |
| 2 | [Market data and the tape](phases/phase-02-market-data.md) | 2a–2f, 2H | Decision-grade snapshots, a recorded tape and ten years of cleaned history |
| 3 | [Pricing, strategy and backtest](phases/phase-03-strategy-backtest.md) | 3a–3f, 3H | The XSP rules twin exists and has one registered backtest |
| 4 | [Validator and mandate](phases/phase-04-validator-mandate.md) | 4a–4g, 4H | Every limit, the mandate, HALT and the ticket are complete |
| 5 | [Interactive Brokers](phases/phase-05-ibkr.md) | 5a–5f, 5H | XSP spreads trade on IBKR paper through our own MCP servers |
| 6 | [Recorder, replay and evaluation](phases/phase-06-recorder-evaluation.md) | 6a–6g, 6H | The ledger is anchored, trades settle, replays match, cohorts score |
| 7 | [Operations on the Mac](phases/phase-07-operations.md) | 7a–7f, 7H | Signed releases, zones, backups, heartbeat. **The paper soak starts here.** |
| 8 | [Trading desk (web)](phases/phase-08-desk-web.md) | 8a–8g, 8H | The desk shows and controls everything the system does |
| 9 | [iOS client](phases/phase-09-ios.md) | 9a–9e, 9H | Approvals, promotion, HALT and alerts work from the phone |
| 10 | [System 1 (Jev)](phases/phase-10-system-one.md) | 10a–10e, 10H | Jev answers typed questions in every layer, in shadow |
| 11 | [System 2 (Claude)](phases/phase-11-system-two.md) | 11a–11f, 11H | Claude runs in every layer, in shadow, behind the egress guard |
| 12 | [The library](phases/phase-12-library.md) | 12a–12g, 12H | PDFs are parsed, shelved, retrieved with page citations per layer |
| 13 | [Live stage 1](phases/phase-13-live-stage-1.md) | 13a–13d, 13H | The rules twin trades XSP live: approve-each, then automatic in the mandate |
| 14 | [Fitted layers and the local System 1](phases/phase-14-fitted-local-s1.md) | 14a–14e, 14H | Calibration and a trained local model pass the gate, in shadow |
| 15 | [Model authority](phases/phase-15-model-authority.md) | 15a–15c, 15H | Models hold exactly the authority a registered test gave them |
| 16 | [The wheel](phases/phase-16-wheel.md) | 16a–16d, 16H | Cash-secured puts and covered calls on single stocks at IBKR |
| 17 | [Alpaca live](phases/phase-17-alpaca-live.md) | 17a–17c, 17H | Alpaca is a second live venue |
| 18 | [0DTE index](phases/phase-18-zero-dte.md) | 18a–18d, 18H | Intraday index structures with code-managed exits |
| 19 | [The product gate](phases/phase-19-product-gate.md) | 19a–19b, 19H | A written go or no-go on offering granivan to others |

## Order and the soak clock

```
 0 ─ 1 ─ 2 ─ 3 ─ 4 ─ 5 ─ 6 ─ 7 ══ paper soak (4–6 weeks, D24) ══ 13 ─ 15 ─ 16 ─ 17 ─ 18 ─ 19
                               │                                   ▲
                               ├─ 8 ─ 9 ──────────────────────────┤   approvals need 8 and 9
                               └─ 10 ─ 11 ─ 12 ───────────────────┘   shadow data accrues during the soak
                                                  └─ 14 (needs label counts, OD-26)
```

- The critical path to real money is **0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → soak → 13**.
- The soak is the longest fixed wait in the plan. Phases 8 to 12 are built while it
  runs. Models start in shadow during the soak, so their record begins as early as
  possible (D33).
- Phase 13 needs Phase 8 and Phase 9 (the owner approves each trade from a device)
  and the soak report. It does not need any model: the rules twin trades.
- Phase 14 starts when the label counts exist (OD-26), not on a date.
- Phases 16, 17 and 18 are independent of each other. Each repeats the pattern:
  facts, backtest, paper soak, promotion.

Steps that depend on nothing new and can start on day one: **0a**, and the owner
actions **OA-1 to OA-9** in `00-decisions.md`. Several of those have long waits
(vendor answers, counsel), so they start first.

## What "done" means for the roadmap itself

The roadmap is finished when Phase 13 has closed with real fills reconciled to the
cent, the ledger verifies from its first record, and every model in the system holds
only the authority a registered test gave it. Everything after that is expansion.
