# granivan — step index

> Generated from the "Steps" tables of the phase files. Do not edit by hand.

228 steps in 20 phases. Tags: `pre-soak` (merged before the paper soak starts), `in-soak` (built while it runs), `pre-live` (on the gate list of Step 13a), `post-live` (after the first live promotion).


## Phase 0 — Foundation

File: [`phases/phase-00-foundation.md`](phases/phase-00-foundation.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 0-pre | Facts, decisions and phase files as repository files | — | Standard | pre-soak |
| 0a | Monorepo and toolchains | 0-pre | Standard | pre-soak |
| 0a2 | Repository rules, guard helpers and CLAUDE.md | 0a | Significant | pre-soak |
| 0b | Canonical JSON, content ids and the schema pipeline | 0a | Significant | pre-soak |
| 0b2 | Money, quantity, contract identity, clock and display vectors | 0b, 0a2 | Significant | pre-soak |
| 0c | Database, the account seam and the test harness | 0b2 | Significant | pre-soak |
| 0c2 | Migration safety and schema hygiene guards | 0c | Significant | pre-soak |
| 0d | Ledger core | 0c | Significant | pre-soak |
| 0d2 | Python ledger client and the cross-language chain | 0d | Significant | pre-soak |
| 0e | Process skeletons and the paper/live split in configuration | 0c, 0d | Significant | pre-soak |
| 0f | Postgres job queue, observability interface and shutdown | 0e | Significant | pre-soak |
| 0H-review | Hardening review of Phase 0 | 0a2, 0c2, 0d2, 0f | Significant | pre-soak |
| 0H-evidence | Operational evidence of Phase 0 | 0H-review | Significant | pre-soak |

## Phase 1 — Walking skeleton

File: [`phases/phase-01-walking-skeleton.md`](phases/phase-01-walking-skeleton.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 1R | Re-baseline Phase 1 | 0H-review | Standard | pre-soak |
| 1a | Broker contract and the fake broker | 1R | Significant | pre-soak |
| 1a2 | Dev stack | 1a | Standard | pre-soak |
| 1b | alpaca-read service | 1a | Significant | pre-soak |
| 1b2 | alpaca-orders service | 1b | Significant | pre-soak |
| 1c | Observer v0, Analyzer v0 and the skeleton strategy | 1b | Significant | pre-soak |
| 1d | Validator v0 and the ticket | 1c, 1a2 | Significant | pre-soak |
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

## Phase 2 — Market data and the tape

File: [`phases/phase-02-market-data.md`](phases/phase-02-market-data.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 2R | Re-baseline Phase 2 | 1H-review | Standard | pre-soak |
| 2a | Feed adapters, Snapshot v1 and the licence rows for decisions and the tape | 2R | Significant | pre-soak |
| 2b | The tape | 2a | Significant | pre-soak |
| 2d | Settlement, strike, tick and fee tables | 2a | Significant | pre-soak |
| 2c | XSP coverage, liquidity and cost report | 2b, 2d | Standard | pre-soak |
| 2c2 | Full history ingest and cleaning | 2c, 7H-evidence | Significant | in-soak |
| 2e | Risk events and news flags | 2a, 7H-evidence | Significant | in-soak |
| 2H-review | Hardening review of Phase 2 (sitting 1: 2a, 2b, 2d, 2c; sitting 2: 2c2, 2e) | 2d, 2c (sitting 2: 2c2, 2e) | Significant | pre-soak (sitting 2: in-soak) |
| 2H-evidence | Operational evidence of Phase 2 | 2H-review | Standard | pre-soak |

## Phase 3 — Pricing, strategy and backtest

File: [`phases/phase-03-strategy-backtest.md`](phases/phase-03-strategy-backtest.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 3R | Re-baseline Phase 3 | 2H-review | Standard | pre-soak |
| 3a | Pricing and Greeks (European) | 3R, 5a0 | Significant | pre-soak |
| 3b | Structure arithmetic and candidates | 3a | Significant | pre-soak |
| 3c | Strategy definition: the XSP rules twin v1 | 3b, 2c | Significant | pre-soak |
| 3d0 | Validator backtest instance | 3c, 4b2 | Significant | in-soak |
| 3d | Simulator: event loop and expiry settlement | 3d0, 2c2 | Significant | in-soak |
| 3d2 | Fill model, fees and the parity contract test | 3d | Significant | in-soak |
| 3e | Experiment ledger and statistics | 3d2 | Significant | in-soak |
| 3f | Baselines and the first registered backtest | 3e | Significant | in-soak |
| 3g | Edge verdict | 3f | Significant | pre-live |
| 3H-review | Hardening review of Phase 3 (two sittings) | 3c (sitting 2: 3g) | Significant | pre-soak (sitting 2: in-soak) |
| 3H-evidence | Operational evidence of Phase 3 | 3g | Standard | pre-live |

## Phase 4 — Validator, Mandate and owner signing

File: [`phases/phase-04-validator-mandate.md`](phases/phase-04-validator-mandate.md)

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

## Phase 5 — Interactive Brokers

File: [`phases/phase-05-ibkr.md`](phases/phase-05-ibkr.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 5R | Re-baseline Phase 5 | 4H-review | Standard | pre-soak |
| 5a0 | IBKR paper XSP probe | 2R, OA-1, OA-2 | Standard | pre-soak |
| 5a | IB Gateway on the Mac | 5R, 1i | Significant | pre-soak |
| 5a2 | Gateway restart window and weekly login | 5a | Significant | pre-soak |
| 5b | IBKR read service | 5a2 | Significant | pre-soak |
| 5c | IBKR order service and WhatIf gate | 5b, 4d | Significant | pre-soak |
| 5c2 | IBKR WhatIf gate | 5c | Significant | pre-soak |
| 5d | IBKR reconciler | 5c2 | Significant | pre-soak |
| 5e | Entry supervision | 5d | Significant | pre-soak |
| 5e2 | Exit supervision | 5e | Significant | pre-soak |
| 5f | Live and paper binding | 5e2 | Significant | pre-soak |
| 5H-review | Hardening review of Phase 5 | 5f | Significant | pre-soak |
| 5H-evidence | Operational evidence of Phase 5 | 5H-review | Standard | pre-soak |

## Phase 6 — Recorder, replay and evaluation

File: [`phases/phase-06-recorder-evaluation.md`](phases/phase-06-recorder-evaluation.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 6R | Re-baseline Phase 6 | 5H-review | Standard | pre-soak |
| 6b | Trade journal | 6R | Significant | pre-soak |
| 6c | Replay and determinism | 6b | Standard | pre-soak |
| 6g | Reports and the soak report definition | 6c | Standard | pre-soak |
| 6a | Ledger v1 | 6R, 7H-evidence | Significant | in-soak |
| 6d | Accounting | 6b, 7H-evidence | Significant | in-soak |
| 6d2 | FX, tax export, reconciliation and retention | 6d | Significant | in-soak |
| 6e | Outcomes and counterfactuals | 6d2, 3d2 | Significant | in-soak |
| 6h | Licence purge | 6a | Significant | in-soak |
| 6i | Data-use and licence register | 6a | Significant | in-soak |
| 6f | Cohorts and the pre-registered tests | 6e, 3f | Significant | in-soak |
| 6f2 | The registered test engine | 6f | Significant | in-soak |
| 6H-review | Hardening review of Phase 6 | 6g (sitting 2: 6a, 6d, 6d2, 6e, 6f, 6f2, 6h, 6i) | Significant | pre-soak (sitting 2: in-soak) |
| 6H-evidence | Operational evidence of Phase 6 | 6d2 | Standard | pre-live |

## Phase 7 — Operations on the Mac

File: [`phases/phase-07-operations.md`](phases/phase-07-operations.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 7R | Re-baseline Phase 7 | 6H-review (sitting 1) | Standard | pre-soak |
| 7a1 | Host power, login and restart routine | 7R | Significant | pre-soak |
| 7a2 | Resource budget | 7a1 | Significant | pre-soak |
| 7b | Network zones and egress | 7a2 | Significant | pre-soak |
| 7c | Secrets and key custody | 7b | Significant | pre-soak |
| 7d | Releases: signed images, the manifest and the G31 check | 7c, 4h | Significant | pre-soak |
| 7d2 | Releases: updater, promotion and rollback | 7d | Significant | pre-soak |
| 7e | Backups and restore | 7d2 | Significant | pre-soak |
| 7f | Heartbeat, PAGE path and disk actions | 7e | Significant | pre-soak |
| 7f2 | Notifier, DIGEST and runbooks | 7f | Significant | pre-soak |
| 7H-review | Hardening review of Phase 7 | 7f2 | Significant | pre-soak |
| 7H-evidence | Operational evidence of Phase 7; the soak starts | 7H-review, 0H-evidence, 1H-evidence, 2H-evidence, 4H-evidence, 5H-evidence | Standard | pre-soak |

## Phase 8 — Trading desk (web)

File: [`phases/phase-08-desk-web.md`](phases/phase-08-desk-web.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 8R | Re-baseline Phase 8 | 7H-evidence | Standard | pre-live |
| 8a | View API v1 and stream rules | 8R | Standard | pre-live |
| 8b1 | UI package fork and tokens | 8R, OA-18 | Standard | pre-live |
| 8b2 | Shells and navigation | 8b1 | Standard | pre-live |
| 8b3 | DataTable subset and overlays | 8b2 | Standard | pre-live |
| 8c | Charts and options views | 8b3 | Standard | pre-live |
| 8d | Cockpit, cycles, positions and risk pages | 8c, 8a, 6a | Standard | pre-live |
| 8e | Orders, journal, ledger and reconciliation pages | 8d, 6a, 6d, 6d2, 6i | Standard | pre-live |
| 8g | Sessions and device management | 8e | Significant | pre-live |
| 8f | Controls | 8g | Significant | pre-live |
| 8f2 | Owner order form | 8f, 6d, 6f | Significant | pre-live |
| 8f3 | Stage-1 brakes and the go record | 8f2, 5f, 7d2 | Significant; live-affecting | pre-live |
| 8H-review | Hardening review of Phase 8 | 8f3 | Significant | pre-live |
| 8H-evidence | Operational evidence of Phase 8 | 8H-review | Standard | pre-live |

## Phase 9 — iOS client

File: [`phases/phase-09-ios.md`](phases/phase-09-ios.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 9R | Re-baseline Phase 9 | 8a, 4h | Standard | in-soak |
| 9a | Project and API client | 9R, 8b1 | Significant | in-soak |
| 9a2 | Keys, enrolment and sessions | 9a, 8g, 7f | Significant | in-soak |
| 9b | Cockpit, positions, cycles | 9a2, 8d | Standard | in-soak |
| 9c | Approvals, HALT and FLATTEN | 9b, 8f | Significant | in-soak |
| 9d | Push | 9c, 7f | Standard | in-soak |
| 9H-review | Hardening review of Phase 9 | 9d | Significant | in-soak |
| 9H-evidence | Operational evidence of Phase 9 | 9H-review | Standard | in-soak |

## Phase 10 — System 1 (Jev)

File: [`phases/phase-10-system-one.md`](phases/phase-10-system-one.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 10R | Re-baseline Phase 10 | 7H-evidence | Standard | pre-live |
| 10a0 | Model read layer and model-view schema | 10R, 6i | Significant | pre-live |
| 10a | Codec, transport, client discipline | 10a0 | Standard | pre-live |
| 10b | Question sets | 10a | Standard | pre-live |
| 10c | Recording, replay cache, canary, outage | 10b | Significant | pre-live |
| 10d | Calibration and abstention | 10c | Standard | pre-live |
| 10e | Wiring in SHADOW | 10d, 6f, 4i | Significant | pre-live |
| 10f | Version bridge | 10e | Standard | pre-live |
| 10H-review | Hardening review of Phase 10 | 10f | Significant | pre-live |
| 10H-evidence | Operational evidence of Phase 10 | 10H-review | Standard | pre-live |

## Phase 11 — System 2 (Claude)

File: [`phases/phase-11-system-two.md`](phases/phase-11-system-two.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 11R | Re-baseline Phase 11 | 7H-evidence | Standard | pre-live |
| 11a | Client seam, pins and budgets | 11R, 10a0 | Significant | pre-live |
| 11b | Egress guard and the two-call contract | 11a | Significant | pre-live |
| 11c | Analyzer agent in SHADOW | 11b, 6f | Significant | pre-live |
| 11d | Validator reviewer | 11c, 4i | Significant | pre-live |
| 11e | Observer triage | 11d | Standard | pre-live |
| 11e2 | Recorder nightly | 11e | Standard | pre-live |
| 11e3 | Execution supervisor | 11e2 | Standard | pre-live |
| 11f | Decision log and model-call viewer | 11e3 | Standard | pre-live |
| 11H-review | Hardening review of Phase 11 | 11f | Significant | pre-live |
| 11H-evidence | Operational evidence of Phase 11 | 11H-review | Standard | pre-live |

## Phase 12 — The library

File: [`phases/phase-12-library.md`](phases/phase-12-library.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 12R | Re-baseline Phase 12 | 7H-evidence, 10a0 | Standard | pre-live |
| 12a | Upload, storage and the document record | 12R | Significant | pre-live |
| 12a2 | Antivirus scan and admission | 12a | Significant | pre-live |
| 12b | Local parsing and page accounting | 12a2 | Significant | pre-live |
| 12b2 | Parser bake-off (OD-22, OD-24) | 12b | Standard | pre-live |
| 12c | Chunking with page provenance | 12b | Significant | pre-live |
| 12c2 | Local embeddings and the index | 12c | Significant | pre-live |
| 12d | Shelves and the cohort snapshot | 12c2, 10c | Significant | pre-live |
| 12e | Retrieval core | 12d, 11b | Significant | pre-live |
| 12e2 | Retrieval in the model calls | 12e, 11b, 11c, 11H-review | Significant | pre-live |
| 12g | Library skills and retrieval evaluation | 12e2 | Standard | pre-live |
| 12h | Library ablation | 12g, 11c, 6f | Standard | pre-live |
| 12H-review | Hardening review of Phase 12 | 12h, 12b2 | Significant | pre-live |
| 12H-evidence | Operational evidence of Phase 12 | 12H-review | Standard | pre-live |
| 12f | Rules from rulebooks | 13H-evidence | Significant | post-live |

## Phase 13 — Live stage 1

File: [`phases/phase-13-live-stage-1.md`](phases/phase-13-live-stage-1.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 13R | Re-baseline Phase 13 | 3H-evidence | Standard | pre-live |
| 13a | Soak review and go/no-go | 13R, 2e, 6h, 6H-evidence, 8H-evidence, 10H-evidence, 11H-evidence, 12H-evidence | Significant | pre-live |
| 13b | First promotion | 13a | Significant | pre-live |
| 13c | Fill calibration and live cost reconciliation | 13b | Significant | post-live |
| 13c2 | APPROVE_EACH to AUTOMATIC | 13c | Significant | post-live |
| 13d | Live operations: routines, weekly review and monitors | 13c2 | Significant | post-live |
| 13d2 | Live ticket key rotation | 13d | Significant | post-live |
| 13d3 | RFC 3161 anchor of the daily Merkle root | 13d2 | Significant | post-live |
| 13H-review | Hardening review of Phase 13 | 13d3 | Significant | post-live |
| 13H-evidence | Operational evidence of Phase 13 | 13H-review | Standard | post-live |

## Phase 14 — Fitted layers and the local System 1

File: [`phases/phase-14-fitted-local-s1.md`](phases/phase-14-fitted-local-s1.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 14R | Re-baseline Phase 14 | 13b | Standard | post-live |
| 14a | Labels and datasets | 14R | Significant | post-live |
| 14b0 | Classical baselines | 14a | Standard | post-live |
| 14b | Fitted layers | 14b0 | Standard | post-live |
| 14c | Local System 1 training | 14b | Standard | post-live |
| 14c2 | Local System 1 serving in SHADOW | 14c | Standard | post-live |
| 14d | The gate | 14c2 | Significant | post-live |
| 14e | Lessons and memory | 14d | Standard | post-live |
| 14H-review | Hardening review of Phase 14 | 14e | Significant | post-live |
| 14H-evidence | Operational evidence of Phase 14 | 14H-review | Standard | post-live |

## Phase 15 — Model authority

File: [`phases/phase-15-model-authority.md`](phases/phase-15-model-authority.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 15R | Re-baseline Phase 15 | 13b | Standard | post-live |
| 15a | Confirm the registered tests | 15R | Significant | post-live |
| 15a2 | Review job and verdict records | 15a | Significant; live-affecting | post-live |
| 15b | SHADOW to VETO for System 1 | 15a2 | Significant; live-affecting | post-live |
| 15b2 | Blind sample for VETO questions | 15b | Significant; live-affecting | post-live |
| 15c | Tier A: SELECT under APPROVE_EACH | 15b | Significant; live-affecting | post-live |
| 15d | Tier B: SELECT under AUTOMATIC | 15c | Significant; live-affecting | post-live |
| 15e | Demotion | 15c, 15d, 15b2 | Significant; live-affecting | post-live |
| 15H-review | Hardening review of Phase 15 | 15e, 15d, 15b2 | Significant | post-live |
| 15H-evidence | Operational evidence of Phase 15 | 15H-review | Standard | post-live |

## Phase 16 — The wheel

File: [`phases/phase-16-wheel.md`](phases/phase-16-wheel.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 16R | Re-baseline Phase 16 | 13H-review | Standard | post-live |
| 16a | Scope and facts | 16R | Standard | post-live |
| 16a2 | American pricing with QuantLib | 16a; OD-48 and OD-15 answered | Significant; live-affecting | post-live |
| 16a3 | Single-stock instruments and data | 16a2 | Significant; live-affecting | post-live |
| 16b | Strategy: wheel structures and the assignment state | 16a3 | Significant; live-affecting | post-live |
| 16b2 | Order path for the wheel | 16b | Significant; live-affecting | post-live |
| 16b3 | The wheel rules twin | 16b2 | Significant; live-affecting | post-live |
| 16c | Early assignment and ex-dividend | 16b3 | Significant; live-affecting | post-live |
| 16d0 | Simulator: American exercise, assignment and dividends | 16c | Significant | post-live |
| 16d | Backtest, paper, promotion gate | 16d0 | Significant; live-affecting | post-live |
| 16d2 | Live promotion at one lot | 16H-evidence | Significant; live-affecting | post-live |
| 16H-review | Hardening review of Phase 16 | 16d | Significant | post-live |
| 16H-evidence | Operational evidence of Phase 16 | 16H-review | Standard | post-live |

## Phase 17 — Alpaca live

File: [`phases/phase-17-alpaca-live.md`](phases/phase-17-alpaca-live.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 17R | Re-baseline Phase 17 | 13H-review | Standard | post-live |
| 17a | Probes and facts | 17R | Significant; live-affecting | post-live |
| 17a2 | Alpaca margin gate and the shared order meter | 17a | Significant; live-affecting | post-live |
| 17b | Expiry, assignment, liquidation | 17a2 | Significant; live-affecting | post-live |
| 17c | Venue routing rules | 17b | Significant; live-affecting | post-live |
| 17c2 | Paper dwell gate and promotion to live | 17c | Significant; live-affecting | post-live |
| 17H-review | Hardening review of Phase 17 | 17c2 | Significant; live-affecting | post-live |
| 17H-evidence | Operational evidence of Phase 17 | 17H-review | Standard | post-live |

## Phase 18 — 0DTE index

File: [`phases/phase-18-zero-dte.md`](phases/phase-18-zero-dte.md)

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

## Phase 19 — The product gate

File: [`phases/phase-19-product-gate.md`](phases/phase-19-product-gate.md)

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 19R | Re-baseline Phase 19 | 13H-evidence | Standard | post-live |
| 19a | What must change, and the decision record | 19R | Standard | post-live |
| 19H-review | Hardening review of Phase 19 | 19a | Significant | post-live |
| 19H-evidence | Operational evidence of Phase 19 | 19H-review | Standard | post-live |
