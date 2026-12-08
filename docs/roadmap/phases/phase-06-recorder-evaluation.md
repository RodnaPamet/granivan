# Phase 6 — Recorder, replay and evaluation

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 6 turns the records that Phases 1 to 5 write into evidence a third
party can check. It adds a verifiable ledger with daily Merkle roots, a trade journal of
round trips, deterministic replay, accounting to the cent in USD and EUR, outcome
scoring of every candidate, and the pre-registered tests that decide model authority.
It also defines the soak report and completes the licence register, so that every use
of every data source in force has a written basis. The phase proves that the records
are complete and consistent. It does not prove that any strategy or model has an edge.

**Ends when.** Paper broker statements reconcile to the cent for 10 paper days, replay of
the recorded paper history matches 100%, the pre-registration is hashed in the ledger
before any shadow answer exists, and `deploy/licences.yaml` has a row for every
(licence class, use) in force.

**Depends on.** Sitting 1 (6R, 6b, 6c, 6g and the first sitting of 6H-review) needs
5H-review. The in-soak steps (6a, 6d, 6d2, 6e, 6f, 6f2, 6h, 6i) need 7H-evidence, so
that the paper soak has started on Phase 7's digests. 6f also needs 3f (the measured
variance and correlation of the paired score). 6e also needs 3d2 (the simulator of 3d
and the registered fill and fee model), because it scores candidates through them and
wires the simulator into the daily parity job that 6c builds. 6H-evidence needs 6d2.

**On the critical path?** Yes, in two places.

- Sitting 1 blocks Phase 7: 6R, 6b, 6c, 6g and 6H-review sitting 1 must close first.
- Sitting 2 closes before Step 13a. Gate 4 of 13a needs 6d and 6d2 merged and the
  6H-evidence statements reconciled. Gate 6 needs the soak report defined in 6g. Gate 7
  needs the licence register of 6i.
- 6f must merge before 10e and 11c. No shadow answer is recorded before the
  pre-registration is hashed in the ledger.

**Soak-frozen components (G42).** 6a, 6d, 6d2, 6e, 6f, 6f2, 6h and 6i run during the
paper soak and touch soak-frozen components (`packages/ledger`, `py/quant`, `apps/worker`
outside its model-slot directory, `packages/core`, and the schema version). A merge of
any of them starts a new soak segment. All of them must merge before the final soak segment of at least
4 weeks that Step 13a needs. Each in-soak prompt says which frozen component it touches.

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-03 | Where does SPX history for XSP come from, and how is expiry settled? | Settlement at the official SPX close ÷ 10 from a `PUBLIC` source; the parity forward at 15:59 ET is checked against it; a difference above 0.05 index points marks the day unsettleable. Default may ship. | 6e |
| OD-16 | Unit of evidence for model authority | One decision opportunity, scored as outcome ÷ maximum loss, NO_TRADE = 0, net of API cost; one cluster per expiry date. Default may not ship. | 6f, 6f2 |
| OD-17 | May a model layer be backtested? | Never for authority; forward only after the training cutoff (release date when none is published; `jev-1.14.0`: 2026-10-14). Default may ship. | 6f |
| OD-19 | Tamper-evidence anchor | Daily Merkle roots from 6a; RFC 3161 timestamp in 13d. Only a hash leaves the Mac. Default may ship. | 6a (scope only) |
| OD-28 | When may a probability gate anything? | 500 out-of-time labels, 100 in the minority class, ECE upper bound ≤ 0.05 over five bins with a 90% bootstrap, an abstain band. Settled in 10d; rechecked on the 6f review dates. | 6f2 (check only) |
| OD-37 | Thresholds of the promotion test | Written into the pre-registration and hashed before any shadow answer. Default may not ship. | 6f |
| OD-39 | FX and tax records | ECB reference rate as republished by the BNB, source URL per date; EUR minor units plus the original USD and `fx_source`; FIFO lots. Default may ship; rework expected after OA-8. | 6d2 |
| OD-50 | Data-licence readings per (class, use) | The §16 table of `02-architecture.md`. No row means no (`LICENCE_NOT_CLEARED`). Default may not ship. | 6e (evaluation rows), 6i |
| OD-51 | Retention at model vendors | Accept standard retention and record `retention_class` per call. Settled in 11a. | 6c (recorded field) |
| OD-60 | Soak venue if IBKR paper refuses XSP combinations | IBKR paper with SPX at its complex ticks as a plumbing proxy. Default may not ship; decided after Step 5a0. | 6g (which instrument the gate counts) |
| OD-61 | Model SELECT under AUTOMATIC | (c): refused by a source constant until Anthropic answers OA-13 C1, unless the owner signs an `AUP_READING_ACCEPTED` ledger record. Tier A (SELECT under APPROVE_EACH) is not held by it. Settled in 15d. | 6f (named in Tier B only) |

### Owner actions

| OA | What | Needed by | Effect if not done |
| --- | --- | --- | --- |
| OA-8 | Tax adviser answers X1 to X5 (taxation of premiums and cash settlement, FX source, how long to keep records, BNB reporting, US withholding) | 6d2 on the default; closed before 13a | 6d2 ships on the OD-39 default and is reworked; the retention table carries "unknown" for the Bulgarian keep-for period |
| OA-12 | Stay a personal, non-professional subscriber; keep the certification PDFs each vendor asks for | 6i | 6i cannot record the certification made per source |
| OA-14 (A1) | Alpaca's written answer on non-display use by an AI tool and on evaluation of a local model | 6e | `ALPACA_BROKERAGE` evaluation rows stay on the OD-50 default reading |
| OA-6 (T-D1, T-D3) | ThetaData's answer on derived works, the 30-day expunge rule and local model evaluation | 6e, 6h | `THETADATA` results stay tagged as derived and purgeable |
| OA-3 | IBKR questions I1 to I6 (I2: derived works and GFIS s.4 non-display use; I3: encrypted cloud backup). No question asks about IBKR statements in the tax record | closed before 13a | 6d2 uses IBKR statements only as `OWN` account records, never IBKR market data |
| OA-1 | Whether the IBKR backup counts as a third-party system | 6i | the IBKR row in the register stays "pricing and placing at IBKR only" |

### Facts this phase rests on

| Fact | What it says | Used in |
| --- | --- | --- |
| MK-1 | XSP settles at 1/10 of the official SPX close on the last trading day; European, cash-settled, multiplier USD 100 | 6e, 6g |
| MK-10 | OCC exercises expiring options ITM by USD 0.01 or more unless told otherwise; a firm may use another threshold | 6e |
| IB-36 | IBKR Pro option commissions: USD 0.65 per contract at a premium of 0.10 or more, USD 0.50 at 0.05 to 0.10, USD 0.25 below 0.05; minimum USD 1.00 per order; exchange, clearing and regulatory fees on top | 6d |
| AL-16 | Alpaca assignment, exercise and expiry are non-trade activities, polled, posted around 21:00 ET, next day on paper | 6b |
| RG-9 | 10% flat tax on capital gains; base is total gains minus losses of the year; return by 30 April | 6d, 6d2 |
| RG-11 | Euro adopted 2026-01-01 at 1.95583 BGN/EUR, so conversion is USD to EUR | 6d2 |
| RG-12 | The base uses a "documentarily supported acquisition price"; neither broker issues a Bulgarian tax report | 6d2 |
| DT-6 | Alpaca MSA s.8(a): certify subscriber status and intended uses before receiving data; s.8(c): notify within 5 business days of a change in status or intended use | 6i |
| DT-7 | Alpaca MSA s.10(c): keep records of receiving systems and uses for at least 3 years | 6i |
| DT-8 | Alpaca MSA s.20(d): delete affected data within 5 business days of termination | 6h |
| DT-16 | ThetaData SA s.8(e): expunge all data within 30 days of termination; no legal-hold exception | 6h |
| DT-17 | ThetaData SA Exhibit A: OPRA data solely for the subscriber's own use | 6i |
| DT-20 | ThetaData T&C s.12.2: certify removal in writing within 30 days | 6h |
| DT-26 | IBKR data may be stored for own trading-related use and not ingested into a system a third party can reach | 6c, 6i |
| DT-27 | GFIS s.4: no non-display use, no derived data products and no populating of accounting systems with the data without consent; own fills and statements are not market data | 6d, 6d2 |
| S1-6 | `jev-1.14.0` released 2026-10-14; the fact names no training cutoff, so OD-17 uses the release date | 6f |

**Unknowns this phase measures.** Each one is written as a fact file
(`docs/facts/<YYYY-MM-DD>-<slug>.md`) by the step named.

- The replay match rate over the whole Phase 1 to 5 paper history (6c, 6H-review).
- The distribution of the difference between the 15:59 ET parity forward and the official
  SPX close ÷ 10, and the share of unsettleable days (6e).
- The tape gap rate for candidate legs between snapshot and settlement (6e).
- The time and memory the verify tool needs for a full chain on the Mac (6a).
- How long a purge of one licence class takes, and how many records it tombstones (6h).
- The number of reconciliation breaks per paper day against broker statements (6d2,
  6H-evidence).

The Bulgarian keep-for period for trade records is not measured here. It is asked of the
adviser (OA-8 X3).

### Ported from

None of these sources is in the granivan repository. A path written as
"inflect-compliance `<path>`" is in the owner's inflect-compliance repository (own code;
ask the owner for read access if it is not checked out beside granivan). Every other
source is a public GitHub repository, named below as owner/name: LuxAlgo/trade-journal,
ml4t/diagnostic, ml4t/live, BichengWang/RL-pricing, DuFanYin/optra,
mnemox-ai/tradememory-protocol, davidalmeida90/glassbench, TauricResearch/TradingAgents,
nautechsystems/nautilus_trader, LuxAlgo/whale-options, joaquinbejar/OptionStratLib,
BijectiveLabs/bitra and waylonli/FINSABER. Clone each one outside the granivan tree, read its
licence again before copying (04-port-github.md, "Licence rules"; G33), and write the
commit you read in the NOTICE beside any ported file.

| What | From | Used in step |
| --- | --- | --- |
| Paged chain verifier; total order of a chain | inflect-compliance `src/lib/audit/verify.ts`, `scripts/verify-audit-chain.ts`, `tests/guards/audit-chain-order-is-total.test.ts` (own code; ADAPT) | 6a |
| Checkpoint signing references (Ed25519 only) | inflect-compliance `src/lib/agentic/a2a/signer-key.ts`, `src/lib/agentic/a2a/receipt.ts`, `src/lib/mcp/receipt-verification.ts` (read only) | 6a |
| Ledger and Merkle ideas | BichengWang/RL-pricing `rl/bench/ledger.py` (MIT); mnemox-ai/tradememory-protocol `src/tradememory/audit/chain.py` (read for ideas) | 6a |
| Fail-stop on an unwritable store | nautechsystems/nautilus_trader `crates/event_store` (LGPL; idea only, no code) | 6a |
| Round trips and journal metrics | LuxAlgo/trade-journal `packages/core/src/round-trips.ts`, `packages/core/tests/round-trips.test.ts`, `packages/core/src/metrics.ts` (MIT; keep the licence) | 6b |
| Exact-decimal FIFO matcher | ml4t/diagnostic `src/ml4t/diagnostic/evaluation/portfolio_analysis/fifo.py` (MIT; rebuild the idea) | 6b, 6d |
| Causal parity contract test | ml4t/live `tests/contracts/test_causal_strategy_parity.py` (MIT) | 6c |
| Determinism proof and replay diff | LuxAlgo/whale-options `packages/core/test/determinism.test.ts`, `packages/core/test/goldens.test.ts`, `docs/replay.md` (MIT; rebuild the idea) | 6c |
| Evidence records | DuFanYin/optra `app/server/optra/research/evidence.py` (Apache-2.0) | 6c |
| Model-call record | inflect-compliance `src/app-layer/ai/decision-log/index.ts`, `prisma/schema/automation.prisma`, `prisma/migrations/20260703130000_ai_decision_log/migration.sql`, `src/lib/agentic/flue/model-decision.ts` (ADAPT) | 6c |
| Look-ahead audit by truncation and future poisoning | BichengWang/RL-pricing `rl/bench/causal.py`, `rl/bench/info.py`, `tests/test_bench_info.py` (MIT) | 6c |
| Metric-definition registry and report envelope; daily report job | inflect-compliance `src/lib/agentic/report-definitions.ts`, `src/lib/agentic/report-definition-text.ts`, `src/lib/agentic/pack-document.ts`, `src/app-layer/jobs/snapshot.ts`, `src/app-layer/jobs/compliance-digest.ts` (PATTERN) | 6g |
| Safe file download header | inflect-compliance `src/lib/http/content-disposition.ts` (LIFT) | 6g |
| CSV parse and formula-safe export | inflect-compliance `src/lib/csv/parse-csv.ts`, `src/lib/csv/format-csv.ts`, `docs/domain-import-export.md` (LIFT) | 6d, 6d2 |
| Retention table and its coverage guard | inflect-compliance `docs/data-retention.md`, `tests/guardrails/retention-policy-coverage.test.ts` (PATTERN) | 6d2 |
| Settlement as a pure function | TauricResearch/TradingAgents `src/engine/settlement.ts` (Apache-2.0; idea) | 6e |
| Settlement, exercise and assignment rule table (exact arithmetic, one rounding, settlement-price cutoff) | joaquinbejar/OptionStratLib `crates/optionstratlib-core/src/model/settlement.rs`, `tests/settlement_obligation_test.rs` (MIT; rebuild the idea, add the OCC USD 0.01 threshold) | 6e |
| Write-once evaluation records | inflect-compliance `src/lib/agentic/audit-workpaper.ts`, `prisma/migrations/20261018170000_auditor_independence_workpapers/migration.sql` (PATTERN) | 6e |
| Pre-registration, runner and protocol | BichengWang/RL-pricing `rl/bench/runner.py`, `rl/bench/submission.py`, `.plan/lab-protocol.md`, `reports/TEMPLATE.md`, `rl/bench/verdicts.py` (MIT); DuFanYin/optra `app/server/optra/research/ledger.py`, `app/server/optra/research/promotion.py`, `app/server/optra/research/exam.py` (Apache-2.0) | 6f |
| Evaluation arena: versioned baselines, seeded random null, day-block bootstrap, "sample too small", contamination by model cutoff, only-tighten amendments | BijectiveLabs/bitra `src/trading_research_agents/evaluation/arena.py`, `src/trading_research_agents/evaluation/baselines.py`, `src/trading_research_agents/evaluation/stats.py` (MIT; keep the copyright notice) | 6f, 6f2 |
| Evaluation record recomputed from raw answers | inflect-compliance `src/lib/ai/evals/rag-record.ts`, `src/lib/ai/evals/parse-record.ts`, `src/app-layer/ai/identity-match/evaluation-record.ts` (PATTERN; build new, with granivan's own canonical-JSON module) | 6f, 6f2 |
| PSR/DSR, paired stationary bootstrap, Newey-West | BichengWang/RL-pricing `rl/bench/scoring.py`, `tests/test_bench_scoring.py` (MIT; copy with notice) | 6f2 |
| DSR reference values for golden tests | ml4t/diagnostic `src/ml4t/diagnostic/evaluation/stats/deflated_sharpe_ratio.py`, `tests/test_evaluation/fixtures/dsr_reference.py` (MIT) | 6f2 |
| Model spend as a cost per decision; an unknown price fails closed, never 0 | waylonli/FINSABER `backtest/toolkit/llm_cost_monitor.py` (Apache-2.0; idea) | 6f2 |
| Forecast against outcome calibration | inflect-compliance `src/lib/risk/loss-calibration.ts`, `src/app-layer/usecases/loss-event.ts` (PATTERN) | 6f2 |
| Placebo and luck tests | davidalmeida90/glassbench `arena/luck.py`, `backend/deskapp/simulate.py` (Apache-2.0 with NOTICE; rebuild for options) | 6f2 |

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-70 | What counts as a clean day in an evidence window |
| OD-79 | Model promotion parameters that the Step 6f registration fixes |
| OD-85 | Whether the Recorder signs its checkpoints |

## Steps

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

6f2 is a split of 6f. 6f writes and hashes the pre-registration, which 10e and 11c need.
6f2 builds the code that runs the registered tests on the review dates. It must merge
before the first review date and before Step 15c.

Steps are listed in build order. Sitting 1 is 6R, 6b, 6c, 6g and 6H-review sitting 1.

### Step 6R — Re-baseline Phase 6

**Goal.** Bring this file in line with the code as built after Phase 5, before any
Phase 6 code is written.

**Depends on.** 5H-review. **Change class.** Standard. **Open decisions.** none (it
re-checks all of them).

```text
You are implementing Step 6R of the granivan roadmap: Re-baseline Phase 6.
This step is documentation only. You change no code, no schema, no test and no
roadmap file other than docs/roadmap/phases/phase-06-recorder-evaluation.md.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4.13 (Ledger record),
6.5 (Recorder), 10 (Repository layout), 11 (G1, G3, G16, G17, G19, G24 to G27, G33,
G36, G42, G43, G45, G49, G51), 12, 13, 16, 19; docs/roadmap/00-decisions.md;
docs/roadmap/01-facts.md; docs/roadmap/phases/phase-06-recorder-evaluation.md (the
whole file); the implementation notes in docs/implementation-notes/ of Phase 0 (the
ledger spool of Step 0d), Phase 1 (the recorder) and Phase 5 (the IBKR broker
services).

1. For each item below, find it in the code and compare it with what this file
   assumes. Record its real path, its real name and every difference.
   - The ledger table and its writer: the sealing API in packages/ledger, the fields
     of section 4.13 (seq, prev_hash, record_hash, type, schema_version, payload,
     payload_refs[], written_at), the database role that may append, and the
     refusal of UPDATE and DELETE for every role.
   - The vendor_blob store (G43): its table or directory, its key
     (licence, sha256), and how the ledger references it.
   - The spool that holds exit records while the ledger is unwritable (G25), and
     the code that seals the spool when the ledger returns.
   - The Executor's order journal and its states, the fill and execution tables,
     and the broker statement imports for Alpaca and IBKR paper (including the
     non-trade activities of AL-16 and the IBKR cash-settlement rows for XSP).
   - The decision snapshot, the tape (py/collector), the candidate set, the
     simulator in py/quant, and the rules twin.
   - The model-call record (vendor, pinned and served model id, request and response
     hashes, cost, retention_class) and the SHADOW slot records from Phase 5 or
     earlier, if any exist.
   - deploy/licences.yaml as started in Step 2a: its schema and the rows present.
   - The session table reader in packages/core and the America/New_York session
     date it gives.
   - The Proposal and cycle records and whether they carry origin (G45).
   - The measured outputs of Step 3f (paired score variance and correlation), if
     3f has run.
   - Whether Steps 3d (simulator) and 3d2 (fill model, fee model, parity contract
     test) have merged. Both are in-soak, so at 6R they normally have not; 6c and 6g
     are written for that case.
   - The Step 2d fee table and the trigger-hold table with the reason code used for
     "Ledger unwritable" (02-architecture.md section 5.5).
2. Re-check every OD and OA named in this file against 00-decisions.md: its current
   default, whether that default may ship, whether it has been settled, and which
   step it blocks. Re-read every fact id this file cites in 01-facts.md and in
   docs/facts/. Note any fact that changed or was withdrawn.
3. Update this file so each step prompt names the real paths and names. Keep every
   step id, title, class, tag and dependency as written. If a step no longer fits
   one pull request, split it with a digit suffix and say so in the PR body.
4. List every difference in the PR body as a table: item, what this file assumed,
   what the code has, what you changed in this file.
5. If a difference would change a safety rule (G1, G16, G19, G25, G42, G43, G45, or
   any rule on the ledger, the journal or a licence class), stop. Do not edit around
   it. Write the difference in the PR body and ask the owner what to do.

Tests: none. Run the docs lint and the roadmap link check if they exist.

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Standard (documentation only).
```

**Hardening.**

- [ ] Every path named in a Phase 6 prompt exists in the code, or the prompt says the
      step creates it.
- [ ] Every OD, OA and fact id in this file resolves in `00-decisions.md`,
      `01-facts.md` or `docs/facts/`.
- [ ] The PR body lists every difference found, including "none".
- [ ] No file outside this phase file is changed.
- [ ] Any difference that touches a safety rule is raised to the owner, not resolved
      in the file.

**Exit.** This file names the real paths, every difference is in the merged PR body,
and no safety-rule question is open without an owner answer.

### Step 6b — Trade journal

**Goal.** Build the trade journal: every fill grouped into strategy instances and round
trips, in exact decimals, with expiry, assignment and exercise closing lots, and MAE and
MFE from the position's own premium marks.

**Depends on.** 6R. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 6b of the granivan roadmap: Trade journal.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4 (data contracts),
6.5 (Recorder), 16 (licence classes) and rules G1, G2, G3, G17, G19, G25, G26, G33,
G36, G45; decisions D39, D52; docs/roadmap/phases/phase-06-recorder-evaluation.md
("Step 6b"); facts AL-16, MK-1, MK-10; the port sources LuxAlgo/trade-journal
packages/core/src/round-trips.ts, packages/core/tests/round-trips.test.ts,
packages/core/src/metrics.ts and ml4t/diagnostic
src/ml4t/diagnostic/evaluation/portfolio_analysis/fifo.py; the code as built for
fills, executions, broker non-trade activities, the Proposal and cycle records, and
the tape.

Before you change anything, check that the fill table, the Alpaca non-trade activity
import (OPEXC, OPASN, OPEXP), the IBKR cash-settlement rows, the strategy instance id
on Proposals, and the origin field on Proposals and cycles exist as this prompt
assumes. If one differs, stop and report the difference. Do not build around it.

Names. "Trade journal" in this step means the analytic record of round trips. It is
not the Executor's order journal of G25. Do not touch the order journal.

1. Create the journal module at apps/worker/src/recorder/trade-journal/ (or the path
   6R recorded). Add one migration with tables trade_journal_instance,
   trade_journal_leg_lot and trade_journal_round_trip, each with account_id (G37).
   Money is bigint minor units with an ISO currency column (G1). No float column.
2. Group legs by strategy instance, never by symbol. A vertical is one instance with
   two legs. Per-symbol grouping, as in the LuxAlgo source, misreports spreads: do not
   port it.
3. Match lots first-in first-out per leg identity (G2: root, expiry, strike, right,
   multiplier), inside the instance. The opening book is declared, not guessed: a
   position open before the journal's first record gets an OPENING lot with its
   source. An unknown cost is null, never 0.
4. Expiry, assignment and exercise are lot-closing events (AL-16). Expired worthless
   closes at 0. XSP cash settlement closes at the broker's settlement amount (OWN
   data, MK-1). An Alpaca event that posts the next day on paper closes the lot on
   its event date, with its receipt time kept (G17). A missing settlement row is a
   gap with a reason, never a silent close.
5. MAE and MFE come from the position's own premium marks: the mid of each leg's
   option quote, combined by the structure's signs, at the tape cadence. Never from
   underlying candles. Marks must come from a licence class whose register row clears
   tape and evaluation use (G19). IBKR-delivered quotes are never used (D39): the
   journal refuses an `IBKR` mark with LICENCE_NOT_CLEARED. Where no cleared mark
   exists, MAE and MFE are null with the reason. The evaluation rows of the register
   are decided by OD-50 at Step 6e, so at this step no class may clear evaluation yet
   and every MAE and MFE may be null with LICENCE_NOT_CLEARED. That is the expected
   result, not a defect: do not add a row to make marks pass.
6. Busts and broker adjustments are new CORRECTION records that reference the record
   they correct. No journal row is updated or deleted.
7. Every round trip and instance carries origin from its Proposal: rules, model or
   owner (G45). Owner rows are reported on their own line and are excluded from every
   strategy statistic.
8. Port metrics.ts for win rate, expectancy and holding time, recomputed in exact
   decimals. Fix the float money of the source. Keep the MIT licence text and the
   source path in a NOTICE beside the ported files (G33). Do not use the LuxAlgo name
   in any product text (it is a trademark).
9. The journal reads only. It never sends, never writes to the ledger except through
   the sealing API, and never blocks a cycle. If it cannot build a round trip it
   records the reason and moves on.

Out of scope: fees and P&L in EUR (6d, 6d2), outcomes of untraded candidates (6e).

Tests: golden round trips for a vertical opened in two fills and closed in one, an
iron condor closed leg by leg, an XSP vertical held to cash settlement, an Alpaca
assignment that posts the next day, a bust followed by a CORRECTION, and an opening
lot of unknown cost; a property test that the sum of lot quantities per leg is the
open position; a test that an IBKR mark is refused; a test that an owner round trip is
absent from strategy metrics. Port the LuxAlgo round-trip tests and fix the cases that
assumed floats.

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Significant (schema migration;
apps/worker outside the model-slot directory is soak-frozen, and this step merges
before the soak starts). Put a rollback plan (drop the three new tables; nothing else
reads them yet) and a risk assessment in the PR.
```

**Hardening.**

- [ ] A vertical bought in two fills and sold in one gives one round trip with exact
      decimal P&L in minor units.
- [ ] Expiry, assignment, exercise and XSP cash settlement each close lots, each
      proven by a golden test.
- [ ] A missing settlement row produces a gap with a reason, not a closed lot.
- [ ] An `IBKR` mark is refused with `LICENCE_NOT_CLEARED`.
- [ ] MAE and MFE come from premium marks; a test with flat underlying candles and a
      moving premium proves it.
- [ ] A CORRECTION record leaves the original row unchanged.
- [ ] Owner-origin round trips do not appear in strategy metrics.
- [ ] No float type is used for money in the module (lint rule or guard test).
- [ ] The NOTICE for the MIT port is present and names the source paths.

**Exit.** Every paper fill since Phase 1 is in a round trip, a gap or an open lot, and
the counts are in the implementation note.

### Step 6c — Replay and determinism

**Goal.** Prove that the deterministic layers give byte-identical proposals from the
same snapshot and strategy version, that model outputs replay from the record, and that
a new version shows its diff against the recorded history.

**Depends on.** 6b. **Change class.** Standard. **Open decisions.** OD-51 (recorded
field only; settled in 11a).

```text
You are implementing Step 6c of the granivan roadmap: Replay and determinism.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4.13, 6.5, 7 (Models),
13.6, 16 and rules G3, G16, G17, G19, G20, G22, G24, G25, G28, G33, G36, G43, G49; decisions
D33, D39, D43; docs/roadmap/phases/phase-06-recorder-evaluation.md ("Step 6c"); fact
DT-26; the port sources ml4t/live tests/contracts/test_causal_strategy_parity.py,
LuxAlgo/whale-options packages/core/test/determinism.test.ts,
packages/core/test/goldens.test.ts and docs/replay.md (MIT; rebuild the idea),
DuFanYin/optra app/server/optra/research/evidence.py, BichengWang/RL-pricing
rl/bench/causal.py, rl/bench/info.py and tests/test_bench_info.py, and
inflect-compliance src/app-layer/ai/decision-log/index.ts, prisma/schema/automation.prisma,
prisma/migrations/20260703130000_ai_decision_log/migration.sql and
src/lib/agentic/flue/model-decision.ts; the code as built for the snapshot, the
candidate generator, the rules twin, the model-call record and the tape, and the
simulator of Step 3d if it has merged (normally it has not: 3d and 3d2 are in-soak).

Before you change anything, check that the decision snapshot is stored by hash, that
the strategy version id is on every Proposal, that the model-call record holds request
and response hashes, and that the tape is stored by licence class, as this prompt
assumes. If one differs, stop and report the difference. Do not build around it.

1. Add a replay tool at apps/worker/src/recorder/replay/ with a CLI
   `granivan replay --from <date> --to <date> [--strategy-version <id>]`. For each
   recorded cycle it loads the snapshot by hash, runs the deterministic layers
   (candidates, rules twin, sizing, Validator checks in dry mode) and compares the
   output bytes with the recorded Proposal in canonical JSON. The result per cycle is
   match, diff (with the first differing path) or unreplayable with a reason. Dry mode
   never loads the ticket signing key (G28), never builds or signs a ticket and never
   writes a journal entry; a check that needs a VenueQuote is reported as not
   replayed, never re-priced from another source.
2. Model outputs are never re-requested. A model answer replays from the recorded
   response by its hash. The replay tool has no model client, no broker client and no
   tool that sends an order or reads a broker; a guard test proves the module imports
   none (G49).
3. Port the model-call record from inflect-compliance as an ADAPT, not a copy. Fix:
   the digest is RFC 8785 canonical JSON over the bytes actually sent; records are hash
   chained and the table refuses DELETE for every role; a failed write of the record
   ends the cycle NO_TRADE, never a send. Each record keeps vendor, pinned and served
   model id, request and response hashes, schema version of the output, cost,
   retention_class (OD-51) and the model-view allowlist version used. Output that
   failed schema validation is recorded as failed, and a missing answer is recorded as
   missing, never as "no" or "no veto" (G22).
4. Licence rules. Decision snapshots hold no IBKR-delivered data (D39). The VenueQuote
   stored with an order, in the src=ibkr partition, is never replayed or compared
   outside its own journal and ledger record. Replaying a recorded IBKR snapshot is a
   determinism check of the order path only, and its output never leaves the ledger.
   A replay that needs bytes whose licence class was purged reports
   `unreplayable: licence_purged` (G43), never a pass.
5. The daily parity backtest runs the simulator on that day's tape and compares it
   with the live paper cycles. It never reads IBKR data. Build the daily job at
   apps/worker/src/recorder/replay/parity-job.ts with the comparison and its report
   rows, and take the simulator through one interface. Use the ml4t/live parity
   contract test as the shape of the comparison. The simulator (Step 3d) and the fill
   model (Step 3d2) are in-soak and normally not merged when this step runs: in that
   case the job records `parity: simulator_not_built` for each session, the 6g daily
   report shows it, and it is never counted as a match. Step 6e wires the real
   simulator into this job. Do not write a stand-in simulator for production use.
6. Add a look-ahead audit: truncate the tape at the snapshot's cutoff and also poison
   every value after the cutoff; the outputs must be identical. Every cutoff is a UTC
   instant (G3), never a day.
7. Golden fixtures go to evals/replay/: at least one cycle per strategy, one NO_TRADE
   cycle, one refused cycle (G26) and one cycle with a recorded model answer.
8. A replay under a new strategy version produces a diff report: cycles changed, the
   first differing path, and counts. It never overwrites a recorded Proposal.

Out of scope: outcomes (6e); the scoring of model answers (6f2).

Tests: golden replay of every fixture; a test that a changed constant in the rules twin
shows a diff; a test that a future-poisoned tape changes nothing; a test that a purged
blob gives unreplayable: licence_purged; a guard test that the replay module imports
no broker, model or order client and never loads the ticket signing key; a test that a
failed model-record write ends the cycle NO_TRADE; a parity-job test against a fixture
simulator output (match and one diff), and a test that with no simulator the job
records `parity: simulator_not_built` and never a match.

Deliver per the Definition of done (02-architecture.md section 13.5). This step is
Standard (no money path, no new egress; the model-record change runs before the
soak) only if the model-call record table is already hash chained and already refuses
DELETE for every role. If either needs a migration (a new column, a trigger or a role
change), the step is Significant: say so in the PR title and add a rollback plan and a
risk assessment.
```

**Hardening.**

- [ ] Replay of every golden fixture matches byte for byte.
- [ ] A one-constant change in the rules twin produces a diff naming the first path.
- [ ] Truncation and future poisoning give identical outputs on every fixture.
- [ ] A purged blob gives `unreplayable: licence_purged`.
- [ ] The replay module imports no broker, model or order client (guard test).
- [ ] Replay never loads the ticket signing key and writes no ticket or journal entry.
- [ ] No IBKR-delivered value appears in a snapshot or in replay output outside the
      `src=ibkr` journal records.
- [ ] A failed model-call record write ends the cycle NO_TRADE.
- [ ] A missing or schema-invalid model answer replays as missing or invalid, never as
      "no".
- [ ] With no simulator merged, the daily parity job records
      `parity: simulator_not_built`, never a match (test).

**Exit.** A replay of the whole recorded paper history runs, and its match, diff and
unreplayable counts are in the implementation note.

### Step 6g — Reports and the soak report definition

**Goal.** Produce daily and weekly reports, and define the soak report that Step 13a
reads, with operational gates only.

**Depends on.** 6c. **Change class.** Standard. **Open decisions.** OD-60 (which
instrument the IBKR paper count uses; decided after Step 5a0).

```text
You are implementing Step 6g of the granivan roadmap: Reports and the soak report
definition.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 9 (Interface), 12
(What paper trading proves), 17 (Time), 18 (Alerts) and rules G3, G19, G26, G42, G44,
G45; decisions D24, D39, D47; OD-60;
docs/roadmap/phases/phase-06-recorder-evaluation.md ("Step 6g");
fact MK-1; the port sources inflect-compliance src/lib/agentic/report-definitions.ts,
src/lib/agentic/report-definition-text.ts, src/lib/agentic/pack-document.ts,
src/app-layer/jobs/snapshot.ts, src/app-layer/jobs/compliance-digest.ts and
src/lib/http/content-disposition.ts; the code as
built for the trade journal (6b), the replay tool (6c), the reconciler, the
ApprovalRequest records and the DIGEST notification.

Before you change anything, check that the reconciler records breaks, that
ApprovalRequest records carry a signed state and an expiry, that the session table
gives the America/New_York session date, and that the DIGEST job exists, as this
prompt assumes. If one differs, stop and report the difference. Do not build around it.

1. Add a metric-definition registry at apps/worker/src/recorder/reports/definitions.ts
   after the inflect-compliance pattern. Each metric has a permanent id, a one-line
   definition, its unit, its source tables and its licence classes. An id is never
   reused or renamed; a changed definition gets a new id. A report shows only
   registered metrics. Keep the source's report envelope (pack-document.ts): a report
   cut short says so first, before any figure (`truncated` rendered first). Drop the
   compliance definitions, the Prisma reads and the tenant context of the source.
   The source's snapshot job keys on UTC midnight (toSnapshotDate); do not port that.
2. Daily report job: key it on the America/New_York session date from the session
   table, never on UTC midnight (G3). It runs after the close and after the broker's
   end-of-day rows. It holds per account: fills, round trips, open lots, gaps,
   reconciliation breaks, refusals by reason code (G26), NO_TRADE cycles,
   decision-grade snapshot rate, and replay match counts. Owner-origin trades are on
   their own line (G45).
3. Weekly report: the same metrics summed over the week, plus approval latency and
   approval expiries.
4. Define the soak report as a registered document type, not a page. Gates are
   operational only (D24): reconciliation breaks (zero), uptime, decision-grade
   snapshot rate, slippage against the registered fill model, APPROVE_EACH latency and
   approval expiries. No P&L figure is a gate and the report says so in its header.
   Slippage is measured from OWN fills against tape marks of a class whose register
   row clears evaluation; the VenueQuote and every other IBKR-delivered value are never
   used for it (D39, G19). A fill with no cleared mark is counted as unmeasured, never
   as zero slippage. Until OD-50 sets the evaluation rows (Step 6e) every fill may be
   unmeasured; that is expected. The registered fill model is built in Step 3d2, which
   is in-soak: until it merges, the slippage gate reads `fill_model_not_built`, and a
   gate in that state is a failed gate, never a pass. Build the gate against the
   fill-model interface and test it with a fixture fill model.
   It names the soak segment and the digests of every soak-frozen component it covers
   (G42), and counts trading days and signed APPROVE_EACH entries on the IBKR paper
   binding only, with XSP, or with SPX as a plumbing proxy if OD-60 so decides (gate:
   at least 10 trading days, at least 10 entries, at least 4 weeks in one segment).
   Alpaca paper days and entries are shown on their own line and never counted. A merge to a
   soak-frozen component closes the segment and the report shows the new one.
5. The soak report has a section for one one-lot XSP paper spread held to expiry on
   purpose, under an owner-signed exception record. The section shows the cash
   settlement reconciled from IBKR account records (OWN data) against 1/10 of the
   official SPX close (MK-1). If no such exception exists yet, the section reads
   "not yet held".
6. The report is produced at Step 13a, not here. This step builds the definition, a
   generator and a test fixture.
7. Downloads use the ported content-disposition helper (LIFT). Every view is an
   /api/v1 operation (G44). The DIGEST is sent daily at 16:30 ET and links the daily
   report.

Out of scope: P&L in EUR (6d2), model evidence (6f2).

Tests: a fixture week with one reconciliation break shows a failed gate; a fixture
with a merge to packages/ledger mid-week shows two segments; a daily job run at 23:30
UTC on a DST change day keys the right session date; a test that no gate reads a P&L
metric; a test that an unregistered metric id is refused; a test that a report cut
short shows `truncated` before any figure; a test that Alpaca paper
APPROVE_EACH entries are not counted toward the gate; a test that slippage refuses an
`IBKR` mark and counts a fill with no cleared mark as unmeasured; a test that with no
fill model the slippage gate reads `fill_model_not_built` and fails. The soak record
of G42 (segments and digests) may not exist yet: build the reader against its G42
shape and test it with fixtures. No test calls a broker or a vendor (G49).

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Standard (reports only; no money
path, no schema change beyond report tables if 6R finds none exist; if a migration is
needed, reclassify as Significant).
```

**Hardening.**

- [ ] The daily report keys on the America/New_York session date on a DST change day.
- [ ] No soak gate reads a P&L metric (test).
- [ ] A merge to a soak-frozen component opens a new segment in the report fixture.
- [ ] The APPROVE_EACH count reads only signed entries; an unsigned one is not counted.
- [ ] Only IBKR paper days and entries count toward the gate; Alpaca paper entries do
      not (test).
- [ ] Slippage never reads a VenueQuote or another `IBKR` value; a fill without a
      cleared mark is unmeasured, not zero (test).
- [ ] Without the Step 3d2 fill model the slippage gate fails as
      `fill_model_not_built` (test).
- [ ] Every metric shown has a registered id; an unregistered id is refused.
- [ ] A truncated report says so before any figure (test).
- [ ] Refusals and NO_TRADE cycles appear with their reason codes.
- [ ] Owner-origin trades are on their own line.
- [ ] The XSP held-to-expiry section reads "not yet held" when no exception exists.

**Exit.** The soak report generator produces a correct report from the fixture, and a
daily report has been produced on paper for at least one session.

### Step 6a — Ledger v1

**Goal.** Make the ledger verifiable: a daily Merkle root, a paged verify tool, the
fail-stop wiring of G25 and an export envelope.

**Depends on.** 6R, 7H-evidence. **Change class.** Significant. **Open decisions.**
OD-19 (default may ship; scope only).

```text
You are implementing Step 6a of the granivan roadmap: Ledger v1.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 3.3 (keys), 3.4
(database roles), 4.13 (Ledger record), 5 (trading state; 5.5 triggers), 6.5, 13.6, 14 and rules G25, G26, G36, G42,
G43, G49, G51; decisions D24, D47; OD-19; docs/roadmap/phases/phase-06-recorder-
evaluation.md ("Step 6a"); the port sources inflect-compliance src/lib/audit/verify.ts,
scripts/verify-audit-chain.ts, tests/guards/audit-chain-order-is-total.test.ts,
src/lib/agentic/a2a/signer-key.ts, src/lib/agentic/a2a/receipt.ts,
src/lib/mcp/receipt-verification.ts, BichengWang/RL-pricing rl/bench/ledger.py,
mnemox-ai/tradememory-protocol src/tradememory/audit/chain.py, and
nautechsystems/nautilus_trader crates/event_store
(idea only); the code as built in packages/ledger.

Before you change anything, check that the ledger table has the fields of section
4.13, that only the sealing API appends, that UPDATE and DELETE are refused for every
role, that the exit-record spool exists, and that trading state REDUCING exists, as
this prompt assumes. If one differs, stop and report the difference. Do not build
around it.

This step touches packages/ledger, which is soak-frozen (G42). Merging it starts a
new soak segment. It must merge before the final soak segment of at least 4 weeks.

Order-path rules this step must keep. Orders are limit orders only. There is one
sender, the Executor. A record is sealed in the journal before a send. An UNKNOWN
order state is never retried. Exits are never blocked by entry gates. New risk fails
closed. If the ledger cannot be written, the account goes REDUCING: entries stop,
exits continue and their records go to the spool, which is sealed into the ledger in
order when it returns (G25). If the order journal cannot be written, nothing is sent
(SEND_BLOCKED).

1. Daily Merkle root. After each America/New_York session (session table, G3), compute
   an RFC 6962 Merkle tree over record_hash of every record from the seq after the last
   MERKLE_ROOT's last seq up to the current head. The range is contiguous and keyed on
   seq, never on written_at, so records written outside market hours (Alpaca non-trade
   activities around 21:00 ET, AL-16; weekend jobs) are covered by the next root. Every
   seq is in exactly one root. Leaf hash is
   SHA-256(0x00 || record_hash), node hash is SHA-256(0x01 || left || right). Do not
   use the Bitcoin rule of duplicating the last odd node, which the RL-pricing and
   tradememory sources use. Store the root, the first and last seq and the leaf count
   as a ledger record of type MERKLE_ROOT. The RFC 3161 timestamp is Step 13d3 (OD-19);
   do not add it. Only a hash may ever leave the Mac.
2. Record hash. record_hash covers every field of the record (type, schema_version,
   payload, payload_refs, prev_hash, seq, written_at) in canonical JSON. The ported
   sources hash only input fields; fix that.
3. Verify tool: `granivan ledger verify [--from-checkpoint]`. It is paged (10,000
   records a page), walks from the last verified checkpoint, and reports seq gaps,
   duplicate seq, prev_hash breaks, record_hash mismatches and Merkle root mismatches,
   each with the first seq affected. It verifies with referenced vendor_blob bytes
   absent (G43). Keep one paged verifier; drop the erasure tolerance of the
   inflect-compliance source. A clean run writes a VERIFY_CHECKPOINT record.
4. Checkpoints are unsigned in this step. Section 3.3 of 02-architecture.md lists no
   recorder key, and adding a key is a custody decision for the owner. Keep a
   nullable signature field in the VERIFY_CHECKPOINT payload (Ed25519 only, with the
   inflect-compliance signer files as a read-only reference; never the ML-DSA half),
   and write in the PR body that a checkpoint key needs an owner decision.
5. State the limit in the module's CLAUDE.md: a keyless chain proves internal
   consistency, not authorship or completeness. Truncation of the tail is caught only
   by the external anchor of 13d.
6. Fail-stop wiring. A write error on the ledger sets REDUCING within one cycle and
   sends a PAGE (section 18.2). The process that sees the error writes the trigger
   hold of section 5.5 ("Ledger unwritable while the journal is writable", detected by
   any writer), with the reason code 6R recorded; it never writes trading_state
   itself, because only the executor role may (section 3.4). The Executor turns the
   hold into REDUCING. The hold table is not a ledger table, so it can be written
   while the ledger cannot. Exit records, and the fills and broker events that
   arrive meanwhile, go to the spool. On return, the spool is sealed once, in order,
   and each spooled record is appended exactly once (idempotent by spool id). The
   ledger never drops a record silently. Recovery does not lift REDUCING: the lift is
   an owner-signed command verified by the Executor (section 5.5, G39). This step adds
   no trigger that sets HALTED.
7. Export envelope: `granivan ledger export --from <seq> --to <seq>` writes the
   records, the Merkle roots that cover them and the checkpoints as one file with a
   manifest of hashes. Vendor blobs are never exported; only their sha256 and licence.
8. Write a fact file with the verify time and peak memory for the full paper chain on
   the Mac.

Out of scope: the RFC 3161 anchor (13d); purge (6h).

Tests: tamper tests (change one payload byte, swap two records, delete a middle
record, append a record with a wrong prev_hash) each found with the right seq; a fixed
chain of 25,000 records verifies in pages; an odd leaf count gives the RFC 6962 root
from published test vectors; a kill mid-append leaves the chain verifiable; a ledger
write failure sets REDUCING, an exit is still sent, and the spooled record is sealed
exactly once; an entry attempted while REDUCING is refused; REDUCING is still held
after the ledger returns until a signed lift; a record written at 21:00 ET and one
written on a Saturday are each covered by exactly one MERKLE_ROOT.

Tests run on real Postgres and the fake broker (section 13.6); the 25,000-record chain
is a generated fixture; no test calls a broker or a vendor (G49).

Deliver per the Definition of done (02-architecture.md section 13.5). This step is
Significant (packages/ledger and the trading-state wiring; soak-frozen; if the wiring
needs a change in services/executor, that directory is soak-frozen too and is named in
the PR). Put a rollback plan (revert the merge; MERKLE_ROOT
and VERIFY_CHECKPOINT records stay in the chain as inert records, and the previous
build ignores unknown types) and a risk assessment in the PR.
```

**Hardening.**

- [ ] Each of the four tamper cases is found and names the first bad seq.
- [ ] The Merkle root matches RFC 6962 test vectors, including an odd leaf count.
- [ ] Every seq is covered by exactly one MERKLE_ROOT, including records written
      outside market hours and on non-trading days (test).
- [ ] `record_hash` covers every stored field (a test changes each field in turn).
- [ ] The verifier passes with every vendor blob absent.
- [ ] A kill during an append leaves a verifiable chain (crash test).
- [ ] A ledger write failure sets REDUCING within one cycle, sends a PAGE, and exits
      still send.
- [ ] The detecting process writes only the trigger hold; no role but `executor`
      writes trading_state (test).
- [ ] Recovery of the ledger does not lift REDUCING; only a signed lift does.
- [ ] Spooled exit records are sealed once and in order after recovery.
- [ ] An entry is refused while REDUCING.
- [ ] The export contains no vendor blob bytes.
- [ ] The verify time and memory for the full paper chain are in a fact file.

**Exit.** `granivan ledger verify` passes on the full paper chain, a MERKLE_ROOT record
exists for every session since the merge, and the new soak segment is recorded.

### Step 6d — Accounting

**Goal.** Compute fees, lots and realised and unrealised profit and loss per account in
exact decimals in USD, from the account's own records.

**Depends on.** 6b, 7H-evidence. **Change class.** Significant. **Open decisions.**
none.

```text
You are implementing Step 6d of the granivan roadmap: Accounting.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4, 6.5, 16 and rules
G1, G2, G17, G19, G25, G36, G37, G41, G42, G45; decisions D39, D52;
docs/roadmap/phases/phase-06-recorder-evaluation.md ("Step 6d"); facts RG-9, IB-36,
AL-16, MK-1, DT-27; the port sources inflect-compliance src/lib/csv/parse-csv.ts,
src/lib/csv/format-csv.ts and docs/domain-import-export.md, and ml4t/diagnostic
src/ml4t/diagnostic/evaluation/portfolio_analysis/fifo.py; the code as built for the
trade journal (6b), fills, the Step 2d fee table and broker statement imports.

Before you change anything, check that the trade journal tables of 6b, the fee fields
on fills, the Step 2d fee table with all three IB-36 tiers, and the broker statement
imports for Alpaca and IBKR paper exist as this
prompt assumes. If one differs, stop and report the difference. Do not build around it.

This step touches apps/worker outside its model-slot directory and the schema version,
which are soak-frozen (G42). Merging it starts a new soak segment. It must merge
before the final soak segment of at least 4 weeks.

Licence classes. Accounting uses OWN data only: fills, commissions, fees and cash
settlements from the account's own broker records. It never uses a market quote to
value a closed trade. Unrealised P&L uses a mark only from a class whose register row
clears that use; IBKR-delivered quotes are never used outside pricing and placing at
IBKR (D39), and GFIS s.4 forbids populating an accounting system with them (DT-27).
Where no cleared mark exists, unrealised P&L is null with the reason.

Bindings. Every row carries account_id and its binding. Paper and live accounts are
never summed, netted or matched against each other (G41); a lot matcher that receives
fills of two bindings refuses.

1. Add an accounting module at apps/worker/src/recorder/accounting/ with one migration
   for tables acct_lot, acct_fee and acct_pnl_daily, each with account_id (G37). Money
   is bigint minor units with currency (G1).
2. Lots are first-in first-out per leg identity (G2) inside a strategy instance, read
   from the 6b journal. Do not build a second lot matcher; extend 6b's. acct_lot is
   the accounting view of a 6b lot: one row per trade_journal_leg_lot row, keyed by
   that row's id, holding the cost basis with fees allocated and the realised amount.
   It never re-matches fills.
3. Fees: commission, exchange, clearing and regulatory fees each in their own row, as
   the broker reports them. When the broker reports only a total, keep the total and
   mark the split unknown. A fee schedule such as IB-36 is used only to check the
   reported amount; a difference above USD 0.01 per order is a reconciliation item,
   never a correction of the broker's figure. The IB-36 check uses all three premium
   tiers (USD 0.65 at 0.10 or more, 0.50 at 0.05 to 0.10, 0.25 below 0.05 per contract)
   and the USD 1.00 minimum per order; checking only the 0.65 tier would flag every
   cheap wing. The schedule is the Step 2d fee table, with its fact id and read date;
   read it from there and do not add a second fee table or a constant.
4. Realised P&L per round trip, per instance, per day and per account, net of fees.
   Expiry, assignment, exercise and XSP cash settlement realise as 6b closes them.
5. Unrealised P&L per open lot at the session close, with the mark's licence class
   and time stored beside it.
6. A correction is a new row that references the row it corrects. No accounting row is
   updated or deleted. Every daily total is sealed into the ledger as a record.
7. Owner-origin trades (G45) are accounted like every other trade and reported on
   their own line.
8. CSV export of lots and realised P&L uses the ported format-csv helper with its
   formula-injection defence, and money as decimal strings. CSV import of a statement
   uses parse-csv.

Out of scope: EUR conversion, tax export and statement reconciliation (6d2).

Tests: golden P&L for a vertical, an iron condor closed leg by leg, an XSP cash
settlement and an assignment; a property test that realised plus unrealised plus fees
equals cash change plus position value change on a generated sequence; a test that a
quote-based value is never used for a closed trade; a CSV export test with a value
that starts with "=" or "+"; a test that a fee differing from the schedule creates a
reconciliation item and leaves the broker figure; a fee check on an order with legs at
premiums 0.12, 0.07 and 0.03 and on a one-contract order below the USD 1.00 minimum;
a test that fills of a paper and a live account are never matched into one lot.

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Significant (schema migration;
soak-frozen component). Put a rollback plan (revert; the new tables are read by no
other step until 6d2) and a risk assessment in the PR.
```

**Hardening.**

- [ ] No float touches money in the module (lint rule or guard test).
- [ ] The property test on realised, unrealised, fees and cash holds over generated
      sequences.
- [ ] A closed trade is valued only from OWN records (test).
- [ ] An unrealised mark from an uncleared class is refused, and the value is null with
      a reason.
- [ ] A broker fee is never overwritten by the schedule.
- [ ] The fee check applies every IB-36 tier and the per-order minimum (test).
- [ ] Paper and live rows are never matched or summed together (test).
- [ ] CSV export neutralises leading `=`, `+`, `-` and `@`.
- [ ] Corrections reference the corrected row; no row is updated (database role test).
- [ ] Daily totals are sealed into the ledger.

**Exit.** Realised P&L for every paper round trip since Phase 1 is computed, and the
total matches the broker's realised figure or the difference is a listed
reconciliation item.

### Step 6d2 — FX, tax export, reconciliation and retention

**Goal.** Convert every amount to EUR at a stored rate, export the tax record from the
account's own data, reconcile to broker statements to the cent, and write the retention
table.

**Depends on.** 6d. **Change class.** Significant. **Open decisions.** OD-39 (default
may ship); OA-8 (rework expected when it answers).

```text
You are implementing Step 6d2 of the granivan roadmap: FX, tax export, reconciliation
and retention.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4, 6.5, 16 and rules
G1, G3, G10, G17, G19, G25, G29, G36, G37, G41, G42, G43, G49; decisions D39; OD-39; OA-8;
docs/roadmap/phases/phase-06-recorder-evaluation.md ("Step 6d2"); facts RG-9, RG-11,
RG-12, DT-27; the port sources inflect-compliance docs/data-retention.md,
tests/guardrails/retention-policy-coverage.test.ts, src/lib/csv/format-csv.ts; the
code as built for accounting (6d) and the broker statement imports.

Before you change anything, check that the accounting tables of 6d exist, that both
brokers' daily statements are imported with their cash and position lines, and that
docs/decisions/OD-39.md does or does not exist, as this prompt assumes. If one
differs, stop and report the difference. Do not build around it.

This step touches apps/worker outside its model-slot directory and the schema version,
which are soak-frozen (G42). Merging it starts a new soak segment. It must merge
before the final soak segment of at least 4 weeks. When OA-8 answers, the rework is a
new step and also starts a segment; plan it before the final segment.

Licence classes. FX rates are PUBLIC (the ECB reference rate as republished by the
BNB). The tax export uses OWN data only. GFIS s.4 (DT-27) forbids non-display use and
derived data products from IBKR-delivered market data, so no IBKR market data field
enters the tax record, the FX table or any export. IBKR statements are the account's
own records and may be used as OWN data.

1. FX source. No fact in 01-facts.md names the page that republishes the ECB USD
   reference rate. Before you write the fetcher, find that page on the BNB site, read
   its format, its publish time and its quote direction, and write them as a fact
   file docs/facts/<YYYY-MM-DD>-bnb-ecb-usd-rate.md with the URL. The fetcher takes
   its host and URL from configuration that cites this fact, never from a guessed
   constant. If no BNB page serves the rate in a machine-readable form, stop and ask
   the owner (OD-39); do not switch to another source.
   FX table fx_rate(date, base, quote, rate, source_url, fetched_at, sha256 of the
   page). Rate as an exact decimal string with the source's precision. One row per
   ECB business day. The rate for a trade is the rate of its trade date; if the date
   has no rate, use the last earlier published rate and store which date was used.
   Never interpolate. Store the quote direction the source publishes and convert by
   it; a test with a known rate proves the direction (USD 100.00 at 1.25 USD per EUR
   is EUR 80.00). The fetch is a scheduled job, never a CI call (G49); its host is
   added to the worker zone's egress allowlist as a reviewed change (G29). A day with
   no row after the fetch is a gap with a reason, never a default rate.
2. Every amount is stored in EUR minor units beside the original USD minor units, with
   an fx_source field naming the rate row (OD-39). Rounding is half-up to the euro
   cent, applied once per amount, never to a sum. RG-11: conversion is USD to EUR.
3. Tax export: `granivan tax export --year <yyyy> --account <alias>` reads only accounts
   of the live binding; a paper account, or a lot that holds a paper fill, is refused
   by name and never appears in the file (G41). It writes per closed lot the trade
   dates, instrument, quantity, acquisition and disposal price, fees, currency, FX
   rate and date used, and EUR amounts (RG-12), plus the year's total gains and total
   losses (RG-9). Use the formula-safe CSV helper. The file header says the export is
   built on the OD-39 default until docs/decisions/OD-39.md records the adviser's
   answer.
4. Reconciliation: each day, compare cash, positions and realised P&L per account
   with the broker's statement to the cent. A statement is imported only under the
   account its own header names; a statement whose account does not match the
   account_id it is filed under is refused. Each difference is a break record with
   both values and the source rows. A break is never auto-corrected; it is resolved by
   a CORRECTION record that cites its evidence. A position or quantity difference is
   also handed to the reconciler's break path (G10: REDUCING, FROZEN, PAGE); this job
   never sets trading state itself and adds no new trigger. A missing statement for a
   day is a break of its own, never a clean day. The daily report of 6g shows the
   count.
5. Retention table at docs/data-retention.md and as data in
   apps/worker/src/recorder/retention.ts: record type, licence class, keep-for, purge
   rule, the source of the rule. Ledger rows are never deleted (G25); vendor blobs
   follow their licence class and Step 6h. The Bulgarian keep-for period is "unknown,
   asked in OA-8 X3" until answered; until then nothing OWN is deleted. Port the
   coverage guard: every table in the schema must be classified or CI fails.

Out of scope: outcome scoring (6e); purge (6h).

Tests: an FX lookup on a weekend trade uses the prior Friday and stores that date; a
rounding test where per-amount and summed rounding differ; a reconciliation fixture
with a one-cent difference produces one break; a test that no IBKR market data field
can be selected into the tax export (guard on the export query); the retention
coverage guard fails on an unclassified test table; a tax export asked for a paper
account is refused, and a lot holding a paper fill never appears; a statement filed
under the wrong account is refused; a position difference reaches the reconciler's
break path; a day with no statement counts as a break; the FX direction test with a
known rate. The FX tests read a recorded page fixture; no test fetches the page (G49).

Deliver per the Definition of done (02-architecture.md section 13.5). This step is
Significant (schema migration; a new egress host; soak-frozen component; the tax
record). Put a rollback plan (revert; the FX table and
EUR columns are additive and nullable) and a risk assessment in the PR.
```

**Hardening.**

- [ ] Every EUR amount names its FX row; a weekend trade uses the last earlier rate.
- [ ] Rounding is per amount, proven by a test where the two methods differ.
- [ ] A one-cent difference against a statement produces exactly one break.
- [ ] No break is auto-corrected.
- [ ] No IBKR market data field can reach the tax export (guard test).
- [ ] The tax export states that it rests on the OD-39 default while OA-8 is open.
- [ ] Every schema table is in the retention table (guard test).
- [ ] No OWN record is deleted while the keep-for period is unknown.
- [ ] The FX fetch runs only in a scheduled job, never in CI, through the egress
      allowlist.
- [ ] The FX conversion direction is proven with a known rate.
- [ ] The FX source page, format and quote direction are in a fact file, and the
      fetcher's URL cites it.
- [ ] The tax export never contains a paper account or a paper fill (test).
- [ ] A statement filed under the wrong account is refused.
- [ ] A position difference reaches the reconciler's break path (G10); a missing
      statement is a break, not a clean day.

**Exit.** A tax export for the paper period exists, and each paper day since the merge
has a reconciliation result with its break count.

### Step 6e — Outcomes and counterfactuals

**Goal.** Settle every traded structure and every untraded candidate with a pure
function, and score rejected and no-trade cycles, only from sources whose licence
clears evaluation.

**Depends on.** 6d2, 3d2. **Change class.** Significant. **Open decisions.** OD-50
(evaluation rows; default may not ship); OD-03 (default may ship); OA-14 A1; OA-6.

```text
Do not start until the owner has answered OD-50.

You are implementing Step 6e of the granivan roadmap: Outcomes and counterfactuals.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 6.4.5 (exits), 6.5
(Recorder), 16 (licence classes), 19.1 and rules G1, G2, G3, G14, G17, G18, G19, G24,
G26, G27, G36, G42, G43, G45; decisions D23, D33, D39, D49; OD-03, OD-50; OA-14 (A1), OA-6;
docs/decisions/OD-50.md; docs/roadmap/phases/phase-06-recorder-evaluation.md
("Step 6e"); facts MK-1, MK-10, AL-16; the port sources TauricResearch/TradingAgents
src/engine/settlement.ts (idea), joaquinbejar/OptionStratLib
crates/optionstratlib-core/src/model/settlement.rs and tests/settlement_obligation_test.rs
(MIT; idea: exact arithmetic, one rounding, refuse a settlement price observed after
the cutoff; the source treats any ITM amount as exercised, so add the OCC USD 0.01
threshold of MK-10), inflect-compliance src/lib/agentic/audit-workpaper.ts
and prisma/migrations/20261018170000_auditor_independence_workpapers/migration.sql
(pattern); the code as built for the tape, the candidate set, the rules twin, the
simulator (Step 3d), the fill model and fee model (Step 3d2), the daily parity job of
6c (apps/worker/src/recorder/replay/parity-job.ts), accounting (6d, 6d2) and
deploy/licences.yaml.

Before you change anything, check that Step 3d2 has merged, that every candidate in a
cycle is recorded with its legs, that the tape records each candidate leg at the
5-minute cadence, that the rules twin's exit design is callable by the simulator, and that the licence register has an
evaluation row per class, as this prompt assumes. If one differs, stop and report the
difference. Do not build around it.

This step touches py/quant, apps/worker outside its model-slot directory and the
schema version, which are soak-frozen (G42). Merging it starts a new soak segment. It
must merge before the final soak segment of at least 4 weeks.

Licence classes. Traded outcomes use OWN data (fills, broker cash settlements) and
PUBLIC data (the official SPX close). Counterfactual marks of untraded candidates use
only a class whose register row clears evaluation: under the OD-50 default that is
ALPACA_BROKERAGE and THETADATA (results tagged derived and purgeable). IBKR-delivered
data is never used (D39). ALPACA_MSA is plumbing only. A candidate whose marks come
from an uncleared class is `unsettleable: licence`. A label or score inherits the
licence classes of every input (G19) and is stored with them.

1. Settlement is a pure function in py/quant/outcomes/settle.py:
   settle(structure, records, as_of) returns settled, immature, gap or unsettleable,
   each with a reason. No clock read, no I/O; inputs are passed in. as_of is a UTC
   instant.
2. XSP settles at the official SPX close divided by 10 from a PUBLIC source (MK-1).
   Compare it with the put-call parity forward at 15:59 ET from the tape. If the
   difference is above 0.05 index points, the day is unsettleable with the reason
   and both values (OD-03). Write a fact file with the distribution of the difference
   and the share of unsettleable days.
3. Exercise follows OCC exercise by exception (MK-10) unless the broker's records say
   otherwise; the broker record wins for a traded structure.
4. Counterfactual scoring covers every candidate of every cycle, including refused
   cycles and NO_TRADE cycles (G26). The simulator applies the rules twin's exits on
   the recorded tape. The tape keeps every candidate leg at the 5-minute cadence until
   the candidate settles; each missing mark is counted, and a candidate with a gap in
   its exit path is gap, never a guessed fill. Write the gap rate to a fact file.
5. Score per candidate: outcome divided by the structure's maximum loss, NO_TRADE = 0
   (the OD-16 unit). Maximum loss is recomputed from the legs with the contract
   multiplier in the type (G2), never taken from the Proposal or the candidate record
   (the G14 principle); a structure whose maximum loss is zero or not computable is
   unsettleable with the reason, never divided. Outcome and maximum loss are exact
   decimals in minor units until the ratio is formed (G1). Both arms are net of the
   same registered fee model (Step 3d2); a traded structure's accounting uses the
   broker's fees (6d), its score uses the fee model, and the two are never mixed. Model
   cost is added in 6f2, not here. The benchmark is the rules twin's choice in the same
   cycle.
6. Outcome records are write-once, after the inflect-compliance workpaper pattern:
   codes, ids and counts only, no free text; a trigger refuses UPDATE and DELETE; an
   open or immature period can only be INCONCLUSIVE; the first settled outcome for a
   candidate is binding, and a later different result is a CORRECTION record that
   cites its evidence.
7. Owner-origin trades (G45) are settled for accounting and excluded from every
   evaluation score.
8. Outcome labels may later feed training only through G24's rules: every row carries
   origin = outcome and its licence classes. This step writes no training set.
9. Wire the Step 3d simulator, with the 3d2 fill model, into the 6c daily parity job
   through the interface 6c defined. From the first session after this merge the job
   reports match or diff, never `parity: simulator_not_built`. It still never reads
   IBKR data.

Out of scope: the registered tests and cohorts (6f, 6f2).

Tests: golden settlements of an XSP vertical ITM, OTM and straddling the strike; a day
with a parity difference of 0.06 points is unsettleable; a candidate whose marks are
from IBKR or ALPACA_MSA is unsettleable: licence; a candidate with a missing 5-minute
mark in its exit path is gap; a property test that settle() is pure (same inputs, same
output, no clock); a test that an outcome row cannot be updated; a test that an owner
trade has no evaluation score; a test that a candidate whose stored maximum loss
disagrees with its legs is scored on the recomputed value; a test that an XSP leg
recorded with a multiplier other than USD 100 (MK-1) is refused at the leg identity,
never scored; a test that the parity job, given a recorded fixture day, runs the real
simulator and reports match or diff. Every test uses recorded tape and PUBLIC close
fixtures; none fetches the SPX close or calls a vendor (G49).

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Significant (schema migration;
soak-frozen components; evaluation data under a licence reading). Put a rollback plan
(revert; outcome tables are read by no live path) and a risk assessment in the PR.
```

**Hardening.**

- [ ] `settle()` is pure: a test runs it twice with a frozen and a moved clock and
      gets the same result.
- [ ] A parity difference above 0.05 index points marks the day unsettleable.
- [ ] Every candidate of every cycle, including refused and NO_TRADE cycles, has an
      outcome row or a reason.
- [ ] Marks from `IBKR` or `ALPACA_MSA` give `unsettleable: licence`.
- [ ] A missing mark in an exit path gives `gap`, never a guessed fill.
- [ ] Each score row carries the licence classes of its inputs.
- [ ] Maximum loss is recomputed from the legs with the multiplier; a zero or
      uncomputable maximum loss is unsettleable, never a division (test).
- [ ] Both arms use the same registered fee model.
- [ ] Outcome rows refuse UPDATE and DELETE for every role.
- [ ] Owner-origin trades have no evaluation score.
- [ ] Fact files record the parity difference distribution and the tape gap rate.
- [ ] The daily parity job runs the real simulator and no longer reports
      `parity: simulator_not_built` (test and one recorded session).

**Exit.** Every paper cycle since Phase 1 has outcome rows or reasons for all its
candidates, and the two fact files are merged.

### Step 6h — Licence purge

**Goal.** Delete every byte of one licence class, and everything derived from it, while
the ledger chain still verifies and replays report the loss.

**Depends on.** 6a. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 6h of the granivan roadmap: Licence purge.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 3.2 (zone HOST), 3.4,
4.13, 15, 16 and rules G3, G11, G19, G24, G25, G36, G39, G41, G42, G43; section 15
points 5 and 9;
docs/roadmap/phases/phase-06-recorder-evaluation.md ("Step 6h"); facts DT-8, DT-16, DT-20; the code as built in packages/ledger (6a),
vendor_blob, the tape, and every table that stores results derived from a licence
class (backtests, outcomes from 6e, features, weights, datasets).

Before you change anything, check that vendor_blob is keyed by (licence, sha256), that
derived results and weights carry the licence classes of their inputs, and that the
ledger verifies with blobs absent, as this prompt assumes. If one differs, stop and
report the difference. Do not build around it.

This step touches packages/ledger, which is soak-frozen (G42). Merging it starts a new
soak segment. It must merge before the final soak segment of at least 4 weeks.

Licence classes. The purge works for any class. The vendor deadlines it must meet:
Alpaca deletes within 5 business days of termination (DT-8); ThetaData expunges all
data, derived works included, within 30 days with no legal-hold exception (DT-16) and
certifies removal in writing within 30 days (DT-20). OWN and PUBLIC are never purged
by this tool.

1. CLI: `granivan licence purge --class <CLASS> [--dry-run] --signed <owner signature>`.
   A purge destroys data and cannot be undone, so it needs an owner signature
   verified by the process that acts on it, never by DESK (G39). The acting process
   is the host-console CLI (02-architecture.md section 3.2, zone HOST, run by hand as
   the operator account). It verifies the signature itself with the owner-signature
   verifier library in packages/core against the device registry, and refuses if it
   cannot read the registry (section 15 point 9). It deletes through one new database
   role, licence_purge, which may delete only from vendor_blob and from tables that
   carry a licence-class tag, may write the purge index of point 3, and may append to
   the ledger only through the sealing API. No container and no application role
   holds licence_purge. Neither section 3.4 nor the payload table of section 15 lists
   this role or this payload yet: name both in the PR body and the risk assessment as
   a new security boundary, and add the role to the section 3.4 guard test that proves
   desk and worker cannot use it.
   --dry-run lists what would be deleted, writes a manifest (class, binding,
   tables, row counts, the sha256 list) and its hash, and needs no signature. The signed payload is canonical JSON
   with a nonce, the 5-minute expiry and the target binding (section 15 point 5), and
   it names the dry-run manifest hash. The purge recomputes the manifest at start and
   refuses if the hash differs, if the signature has expired, or if the payload was
   signed for the other binding (G41).
   The purge refuses a class while any register row still clears it for the decision
   snapshot; the row is withdrawn first (6i), so a live cycle never loses its feed
   mid-session. The purge never touches the order journal or the trading state, and
   never stops an exit (G11).
2. The purge deletes the class's vendor_blob bytes, and every derived result, feature,
   dataset row and model weight tagged with the class (G43), unless a vendor's written
   answer recorded in deploy/licences.yaml says a derived kind may be kept.
3. References are tombstoned: the ledger record is not touched; its payload_refs keep
   sha256 and licence; a purge index marks the hashes as purged. Then the tool runs
   the full verify of 6a. The chain must still verify.
4. The tool writes a LICENCE_PURGE ledger record: class, reason, counts per table,
   bytes deleted, start and end time, and the verify result. It writes a removal
   certificate draft (counts and dates, no data) for the owner to send to the vendor.
5. Replays that need purged bytes report `unreplayable: licence_purged`. Evaluations
   whose inputs were purged report the same and are not re-scored from other data.
6. A vendor's "no" is applied backwards: when a register row is withdrawn, the purge
   is planned for all data of that class received under the withdrawn use.
7. A purge that fails part way is resumable and idempotent; it never leaves a half
   state that verify accepts silently.

Out of scope: the register itself (6i).

Tests: purge THETADATA on a fixture database: blobs gone, derived rows gone, chain
verifies, a replay needing a purged blob reports unreplayable: licence_purged; a purge
without a valid signature is refused; an interrupted purge resumed gives the same end
state; a derived kind kept by a recorded vendor answer survives; OWN and PUBLIC cannot
be named as a class to purge; a signature over a different dry-run manifest, an
expired signature and a payload signed for the other binding are each refused; a purge
of a class still cleared for the decision snapshot is refused; a test that the desk
and worker roles cannot use the licence_purge role or delete a vendor_blob row. Owner
signatures in tests come from a test credential enrolled in a fixture device registry;
no test uses a real owner device.

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Significant (packages/ledger;
deletion of data; an owner-signed command). Put a rollback plan (revert the tool; a
purge already run is not reversible, which is why the dry run and the signature exist)
and a risk assessment in the PR.
```

**Hardening.**

- [ ] After a purge on a fixture, `granivan ledger verify` passes.
- [ ] Every row tagged with the purged class is gone, proved by a query per table.
- [ ] A replay that needs purged bytes reports `unreplayable: licence_purged`.
- [ ] A purge without a valid owner signature is refused by the acting process.
- [ ] Only the host-console CLI holds the licence_purge role; desk and worker cannot
      delete a vendor_blob row (test).
- [ ] The signature binds the dry-run manifest hash; a changed set, an expired
      signature or the wrong binding is refused.
- [ ] A class still cleared for the decision snapshot cannot be purged.
- [ ] An interrupted purge resumes to the same end state.
- [ ] `OWN` and `PUBLIC` cannot be purged.
- [ ] The LICENCE_PURGE ledger record holds counts, times and the verify result.
- [ ] The time a full purge of one class takes is in a fact file.

**Exit.** A purge of a copy of the paper database runs inside the shortest vendor
deadline (5 business days), with the chain verified after it.

### Step 6i — Data-use and licence register

**Goal.** Complete `deploy/licences.yaml` for every (licence class, use) in force, mirror
it to the ledger, and keep the per-source records a vendor may audit.

**Depends on.** 6a. **Change class.** Significant. **Open decisions.** OD-50 (default
may not ship); OA-12; OA-1.

```text
Do not start until the owner has answered OD-50.

You are implementing Step 6i of the granivan roadmap: Data-use and licence register.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4.13, 15 (owner
authority), 16 (licence classes) and rules G11, G19, G24, G29, G39, G42, G43;
decisions D39, D49; OD-50 and docs/decisions/OD-50.md; OA-12, OA-1;
docs/roadmap/phases/phase-06-recorder-evaluation.md ("Step 6i"); facts DT-6, DT-7,
DT-17, DT-26, DT-27; the code as built for deploy/licences.yaml (started in Step 2a),
the register reader that enforces LICENCE_NOT_CLEARED, the zone containers and their
egress allowlists, and packages/ledger (6a).

Before you change anything, check that deploy/licences.yaml exists with the schema 2a
gave it, that one reader enforces it for the snapshot, the tape, model requests,
evaluations, training and exports, and that each container's data inputs are listed
in deploy/, as this prompt assumes. If one differs, stop and report the difference.
Do not build around it.

This step touches the schema version and apps/worker outside its model-slot
directory, which are soak-frozen (G42). Merging it starts a new soak segment. It must
merge before the final soak segment of at least 4 weeks.

Licence classes and the uses this register covers. Classes: OWN, PUBLIC, IBKR,
ALPACA_BROKERAGE, ALPACA_MSA, THETADATA, and any class 6R found. Uses: decision
snapshot, tape, backtest, model request, evaluation, training, backup, export. Under
the OD-50 default: OWN and PUBLIC every use; IBKR pricing and placing at IBKR only,
never snapshot, tape, backtest, model, evaluation or training (D39); ALPACA_BROKERAGE
snapshot, tape, backtest and evaluation, model input derived only (D49), training no
until OA-14; ALPACA_MSA plumbing only; THETADATA tape in vendor_blob and purgeable,
backtest and evaluation with results tagged derived, model input derived only,
training and backup no until OA-6. No row means no (LICENCE_NOT_CLEARED). Use the
owner's answer to OD-50 where it differs from this default.

1. Give every (class, use) pair a row, including the refused ones, so that "no" is
   written and not implied. Each row holds: the clause relied on (vendor, document,
   section, date read), the reading in one sentence, the decision (cleared, refused,
   cleared derived only), who accepted it and when, and the ledger seq of its record.
2. A row cleared on a reading, not on a vendor's written answer, needs an owner-signed
   TERMS_READING_ACCEPTED ledger record. The signature is verified by the acting zone
   that enforces the register, never by the desk (G39). A row whose record is missing
   or whose signature fails reads as refused.
3. Mirror every change to the ledger as a record (old row hash, new row hash, reason).
   The register file and the ledger must agree; a startup check refuses to start the
   collector and the model read layer if they differ. The model read layer is built
   in Step 10a0 and may not exist yet: put the check in the shared register reader so
   that every process that loads the reader runs it at startup. The check never stops the
   Executor, the Validator's VenueQuote re-read or an exit (G11): the `IBKR` use for
   pricing and placing at IBKR is fixed by G19 and D39 in code, is not read from the
   file, and no row can widen it. A mismatch sends a PAGE.
4. Per source, keep a ledger record of the subscriber certification made (OA-12, the
   PDF stored as OWN by hash), the containers that receive the data, each non-display
   use and each change (DT-6, DT-7). Keep these at least 3 years (DT-7); add the row
   to the retention table of 6d2. Show them on the desk as an /api/v1 view. A change
   that adds or changes a use of ALPACA_MSA data, or of ALPACA_BROKERAGE data while
   OA-14 A0 has not said which agreement governs it, opens an owner task with a deadline
   of 5 business days to notify Alpaca (DT-6 s.8(c)), sent as a PUSH and kept in the
   DIGEST until the owner records that the notice was sent.
5. OPRA data through ThetaData is for the subscriber's own use only (DT-17); IBKR data
   is never ingested into a system a third party can reach (DT-26); GFIS data has no
   non-display use without consent (DT-27). Each is a refused row with its clause.
6. A guard test lists every code path that reads a licensed field (the register
   reader's callers) and fails if a new caller bypasses the reader.
7. Withdrawing a row schedules the purge of 6h for data received under that use.

Out of scope: buying licences; answering vendor questions.

Tests: a missing row refuses with LICENCE_NOT_CLEARED for each use; a reading row with
a bad signature reads as refused; a register file edited without a ledger record stops
the collector at startup; every class has a row for every use; the desk view returns
the per-source records; a guard test that no path reads a licensed field without the
reader; a register file that disagrees with its ledger mirror leaves the Executor
running and an exit on the fake broker still sent; a new use of ALPACA_BROKERAGE opens
the 5-business-day notice task. Owner signatures in tests come from a test credential
in a fixture device registry; the PUSH is asserted on its `alert_outbox` row, never
sent to a device (G49).

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Significant (a security boundary on
data use; soak-frozen component). Put a rollback plan (revert to the 2a register; the
ledger records stay) and a risk assessment in the PR.
```

**Hardening.**

- [ ] Every class has a row for every use, including refused ones (test).
- [ ] A missing row refuses with `LICENCE_NOT_CLEARED` for each use.
- [ ] A reading row without a valid owner signature reads as refused.
- [ ] The register file and its ledger mirror must agree or the collector does not
      start.
- [ ] The per-source certification, receiving containers and uses are ledger records
      kept at least 3 years.
- [ ] No code path reads a licensed field without the register reader (guard test).
- [ ] The `IBKR` row allows only pricing and placing at IBKR.
- [ ] Withdrawing a row schedules a 6h purge.
- [ ] A register mismatch never stops the Executor or an exit (test).
- [ ] A change of an Alpaca use opens the DT-6 notice task with its deadline.

**Exit.** Every (class, use) in force has a row backed by a vendor answer or a signed
reading, and the ledger mirror agrees with the file.

### Step 6f — Cohorts and the pre-registered tests

**Goal.** Write the tests that decide model authority, with their power table, cohort
rules and review dates, and hash them into the ledger before any shadow answer exists.

**Depends on.** 6e, 3f. **Change class.** Significant. **Open decisions.** OD-16 and
OD-37 (defaults may not ship); OD-17 (default may ship); OD-28 (settled in 10d);
OD-61 (named in Tier B only).

```text
Do not start until the owner has answered OD-16 and OD-37.

You are implementing Step 6f of the granivan roadmap: Cohorts and the pre-registered
tests.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 5.2 (the model
ladder), 7 (Models), 19 (Evidence for model authority) and rules G20, G22, G23, G24,
G27, G42, G45, G46, G47; decisions D23, D33, D43, D44, D51; OD-16, OD-17, OD-28,
OD-37, OD-61 and their files in docs/decisions/; docs/roadmap/phases/phase-06-
recorder-evaluation.md ("Step 6f"); fact S1-6 and the Step 3f fact files (paired score
variance and correlation); the port sources BichengWang/RL-pricing rl/bench/runner.py,
rl/bench/submission.py, .plan/lab-protocol.md, reports/TEMPLATE.md and
rl/bench/verdicts.py, DuFanYin/optra app/server/optra/research/ledger.py,
app/server/optra/research/promotion.py and app/server/optra/research/exam.py, and
BijectiveLabs/bitra src/trading_research_agents/evaluation/arena.py and baselines.py
(MIT; keep the copyright notice); the code as built for model slots, the
model-call record (6c), outcomes (6e) and packages/ledger (6a).

Before you change anything, check that no model slot holds a recorded shadow answer
yet, that every slot's stored authority is OFF or SHADOW (G46), that 6e outcome rows
exist, and that the 3f fact files give the paired variance and correlation, as this
prompt assumes. If any shadow answer is already recorded, stop: the pre-registration
can no longer precede it. Report to the owner. Do not build around it.

This step touches apps/worker outside its model-slot directory, packages/core (the
registration schema) and the schema version, which are soak-frozen (G42). Merging it
starts a new soak segment. It must merge before 10e and 11c, and before the final soak
segment of at least 4 weeks.

Model rules this step writes into the registration. Model output is schema-validated;
an invalid output is recorded as invalid. No model has a tool that sends an order or
reads a broker. Every slot starts at SHADOW (G46). A model sees only the model-view
allowlist through the egress guard (G20). Each answer is recorded for replay with the
6c model-call record. A missing answer is never a "no" and never "no veto" (G22); it
scores as the fallback.

1. Write the pre-registration as one canonical JSON document, docs/preregistration/
   v1.json, with a schema in packages/core. It holds, with the owner's OD-16 and OD-37
   answers where they differ from the defaults below:
   - unit and score (OD-16): one decision opportunity, which is a session window with
     a free slot, or a forced-hypothetical slot when all four slots are full; outcome
     divided by maximum loss; NO_TRADE = 0; net of the model's measured API cost for that decision;
     both arms through the same simulator on the recorded tape with the rules twin's
     exits; realised results never compared with simulated ones;
   - clustering: one cluster per expiry date; block bootstrap over expiry weeks, or HAC
     with lag equal to the longest holding period;
   - baselines: the rules twin, a keyed-random candidate from the same set, NO_TRADE;
     promotion must beat the rules twin and the random baseline;
   - Tier A (D44): stable picks and not worse than the rules twin over about 40
     decision opportunities; grants SELECT under APPROVE_EACH only (Step 15c);
   - Tier B (D44): the full clustered test over about 100 independent expiry clusters;
     grants SELECT under AUTOMATIC (Step 15d), also held by OD-61;
   - the veto test: would-be-vetoed rules trades have a lower mean normalised outcome
     by the registered margin, one-sided, clustered by expiry; veto rate at most 25%
     of entries; calibration (OD-28) is a precondition;
   - alpha, minimum detectable effect and minimum number of clusters per test; Holm
     correction across every slot reviewed on one date;
   - missing answers score as the fallback; more than 5% missing blocks promotion;
     two calls on the same input agree at least 80%;
   - choice frequency by shown position: non-uniform at p < 0.01 blocks promotion;
     choices among candidates within 10% of the rules choice's maximum loss, or scores
     reported both ways;
   - demotion: a one-sided CUSUM on the paired difference tuned for under 5% false
     demotion a year; automatic demotion without a test on a pin change, a served
     model differing from the pin, a non-poolable cohort boundary, or the calibration
     gate failing on two consecutive review dates;
   - a 5-trading-day candidate-mark indicator that can only block, never promote;
   - the contamination gate (OD-17): only decision opportunities after the training
     cutoff of the pinned model that answered count, judged per pin; with no published
     cutoff the release date is used (jev-1.14.0: 2026-10-14, S1-6); a pin change
     starts again from that model's own cutoff, and the new version inherits evidence
     only through the Step 10f version bridge (agreement with the old version on at
     least 90% of recorded inputs, 02-architecture.md section 19.5); a model layer is
     never backtested for authority; historical replay of a model is for debugging
     only;
   - evaluation cases (D23): a case Claude drafted is never used to evaluate a Claude
     slot; Claude slots are evaluated on an owner-written held-out set or on cases
     drawn from recorded cycles;
   - placebo and luck tests to run beside every test;
   - owner-origin rows are excluded (G45); the full shadow book, under its own
     four-slot cap, is descriptive only and never a test input;
   - the library ablation that Step 12h runs: its arms (with and without retrieved
     citations), the keyed share of cycles in each arm, the statistic and the review
     date. Step 12h stops if this entry is missing;
   - the parameters of OD-79 as the owner set them, or its defaults: the blind sample
     rate, the Tier B review rate, the paper dwell before a live slot move, the
     re-promotion rule after an operational demotion, and the list of automatic
     demotion triggers.
2. Power table: effect size against months to a decision, from the 3f measured
   variance and correlation. Show the illustration as a check, not as the input: with
   SD about 0.4 and correlation about 0.6 the paired SD is about 0.36; an effect of
   0.10 needs about 100 clusters (about 2 years) and 0.05 about 400.
3. Cohorts (D51): quarterly cohorts with fixed review dates on the first trading day
   of each quarter, written as dates for the next 8 quarters (this closes OD-56). The
   poolable list holds library additions on shelves other than the Analyzer. Any other
   change (to the library snapshot, prompts or lessons, OD-56) makes the boundary
   non-poolable and starts a new cohort.
4. Strategy-version freeze: each strategy version is frozen, published as a ledger
   record and forward-scored. Re-promotion needs a full new sample.
5. Hash: the canonical JSON is SHA-256 hashed and sealed as a PREREGISTRATION ledger
   record. Add a guard in the model-slot recorder: a shadow answer is refused unless a
   PREREGISTRATION record exists with a seq lower than the answer's, and the refusal is
   recorded. Most slots are built later (Phases 10 and 11), so put the guard in the
   one writer of the 6c model-call record, on the path that records an answer of a
   slot at SHADOW; every later slot then passes through it. A guard test fails if a
   second writer of that record appears. Step 15a may only tighten the document; a tightening is a new version that
   records that its author had seen shadow data.

Out of scope: the code that runs the tests (6f2); any model slot (Phase 10, 11).

Tests: the document validates against its schema; the guard refuses a shadow answer
recorded before the PREREGISTRATION record; a looser v2 is refused by a check that
compares each threshold one way; the power table reproduces the illustration numbers
from the illustration inputs; review dates fall on first trading days from the session
table; a guard test that the model-call record has one writer. The ledger in tests is a
real Postgres fixture; no test calls a model vendor (G49).

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Significant (it fixes the rules that
grant model authority; soak-frozen component). Put a rollback plan (a registration
cannot be withdrawn once hashed; a revert removes only the guard, so revert only
before 10e) and a risk assessment in the PR.
```

**Hardening.**

- [ ] The PREREGISTRATION ledger record exists before any shadow answer.
- [ ] A shadow answer without a prior PREREGISTRATION record is refused and recorded.
- [ ] Every threshold listed in section 19 is present in the document.
- [ ] A v2 that loosens any threshold is refused.
- [ ] Tier B names OD-61 as a further hold.
- [ ] The contamination gate excludes every opportunity before the release date of
      `jev-1.14.0`.
- [ ] Review dates are first trading days from the session table.
- [ ] Owner-origin rows are excluded by the registration.
- [ ] The power table is computed from 3f's measured values, not the illustration.
- [ ] The registration states that a Claude-drafted case never evaluates a Claude
      slot (D23) and that a pin change inherits evidence only through the Step 10f
      bridge.

**Exit.** The PREREGISTRATION record is in the ledger, its hash is in the
implementation note, and 10e and 11c can start.

### Step 6f2 — The registered test engine

**Goal.** Build the code that runs the tests registered in 6f on each review date and
writes evaluation records whose figures are recomputed from raw answers.

**Depends on.** 6f. **Change class.** Significant. **Open decisions.** OD-16 and
OD-37 (as settled for 6f); OD-28 (settled in 10d; checked here).

```text
Do not start until the owner has answered OD-16 and OD-37.

You are implementing Step 6f2 of the granivan roadmap: The registered test engine.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 5.2, 7, 13.6, 19 and
rules G1, G15, G19, G22, G23, G24, G27, G33, G36, G42, G45, G47, G49, G50, G52;
decisions D23, D33, D43, D44, D51; OD-16, OD-28, OD-37; docs/preregistration/v1.json and its PREREGISTRATION ledger
record; docs/roadmap/phases/phase-06-recorder-evaluation.md ("Step 6f2"); the port
sources BichengWang/RL-pricing rl/bench/scoring.py and tests/test_bench_scoring.py,
ml4t/diagnostic src/ml4t/diagnostic/evaluation/stats/deflated_sharpe_ratio.py and
tests/test_evaluation/fixtures/dsr_reference.py, BijectiveLabs/bitra
src/trading_research_agents/evaluation/stats.py, waylonli/FINSABER
backtest/toolkit/llm_cost_monitor.py (idea), davidalmeida90/glassbench arena/luck.py
and backend/deskapp/simulate.py, inflect-compliance src/lib/risk/loss-calibration.ts,
src/app-layer/usecases/loss-event.ts, src/lib/ai/evals/rag-record.ts,
src/lib/ai/evals/parse-record.ts and src/app-layer/ai/identity-match/evaluation-record.ts; the code as built for outcomes
(6e), the model-call record (6c) and py/quant.

Before you change anything, check that the PREREGISTRATION record exists and its hash
matches docs/preregistration/v1.json, that 6e score rows carry licence classes, and
that model-call records carry measured cost, as this prompt assumes. If one differs,
stop and report the difference. Do not build around it.

This step touches py/quant and apps/worker outside its model-slot directory, which are
soak-frozen (G42). Merging it starts a new soak segment. It must merge before the
final soak segment of at least 4 weeks, before the first review date and before Step
15c.

Model rules. The engine reads recorded answers only. It has no model client, no broker
client and no tool that sends an order or reads a broker; a guard test proves it. It
never changes a slot's authority: it writes an evaluation record, and a ladder move
still needs an owner signature (G23). A missing or schema-invalid answer scores as the
fallback, never as "no" or "no veto" (G22).

1. Port BichengWang/RL-pricing rl/bench/scoring.py (MIT) into py/quant/evaluation/ with its notice:
   PSR and DSR, the paired stationary bootstrap and Newey-West errors. Money is never
   float (G1). A score becomes float only after it is a dimensionless ratio. Add
   golden tests against published values (G15), using the ml4t/diagnostic DSR
   reference fixtures (MIT) for DSR.
2. The engine reads the registration by hash and refuses to run a test the document
   does not name. A result without its trial count is not reported (G27).
3. Implement each registered rule: Tier A and Tier B tests clustered by expiry; the
   veto test with the 25% veto-rate cap; Holm across every slot reviewed on one date;
   missing-answer share with the 5% block; two-call agreement with the 80% floor;
   choice frequency by shown position with the p < 0.01 block; the 10% maximum-loss
   band, reported both ways where the registration says so; placebo and luck tests,
   rebuilt for options from davidalmeida90/glassbench arena/luck.py (Apache-2.0 with NOTICE).
4. Scores are net of the model's measured API cost per decision, from the model-call
   record. A decision whose cost is unknown fails closed: it is not scored and is
   counted, never costed at 0 (the FINSABER source costs unknown models at 0; do not
   copy that). Development calls (G52) are never in a score. Each review run states
   its own compute cost before it runs (G52).
5. Calibration (OD-28): on each review date compute reliability over five bins with a
   90% bootstrap interval; a probability may gate only if the upper ECE bound is at
   most 0.05 with at least 500 out-of-time labels and 100 in the minority class. Use
   the inflect-compliance loss-calibration pattern, with a minimum sample below which
   no estimate is reported. The code that forms a forecast never reads outcomes. Only
   a question whose label was defined in the question registry before collection is
   calibrated (OD-28 (a), G47); a question labelled only by trade P&L cannot gate
   before the 500-label count holds. Inside the abstain band an answer is treated as
   no answer (02-architecture.md section 19.4). Two consecutive failures demote.
6. Demotion: a one-sided CUSUM on the paired difference, with parameters from the
   registration and a simulation in the tests showing false demotion under 5% a year.
   Automatic demotions (pin change, served model differs from pin, non-poolable cohort
   boundary) need no test and are written as records.
7. The 5-trading-day indicator runs daily and may only block; it never promotes.
8. Evaluation records are write-once and recompute every figure from raw answers and
   outcome rows; a stored figure is never trusted. Zero opportunities is never a pass:
   a test with no clusters is INCONCLUSIVE. Owner-origin rows are excluded (G45).
   Only rows whose licence classes clear evaluation are used (G19). A Claude-drafted
   case is refused as input to the evaluation of a Claude slot (D23).
9. A review-date job runs the full family on each registered date, writes the
   records, and sends a summary. Between review dates nothing is promoted.

Out of scope: moving a slot on the ladder (Phase 15); creating slots (Phase 10, 11).

Tests: golden PSR, DSR and Newey-West values; a simulated null with no edge passes
Tier B at most at alpha after Holm over 1,000 simulated reviews; the CUSUM false
demotion rate under a no-change simulation is below 5% a year; 6% missing answers
blocks promotion; 79% agreement blocks; a position-biased fake model is caught at
p < 0.01; an empty population is INCONCLUSIVE; an owner row in the input is excluded;
a decision with unknown model cost is not scored and never costed at 0; an answer
inside the abstain band counts as no answer; a Claude-drafted case is refused for a
Claude slot;
a guard test that the engine imports no model, broker or order client; CI runs on
recorded fixtures only (G49). The simulations use a fixed seed and
recorded inputs; if they push pull-request CI past 15 minutes at p90 (G50), move
them to the scheduled job in the same pull request.

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Significant (soak-frozen
components; it produces the evidence for model authority). Put a rollback plan
(revert; no slot has moved, since the engine cannot move one) and a risk assessment in
the PR.
```

**Hardening.**

- [ ] PSR, DSR and Newey-West match published golden values.
- [ ] Under a simulated null, the Tier B false pass rate is at most alpha after Holm.
- [ ] The CUSUM false demotion rate is below 5% a year in simulation.
- [ ] More than 5% missing answers blocks promotion.
- [ ] Agreement below 80% blocks promotion.
- [ ] A position-biased fake model is caught.
- [ ] Zero clusters gives INCONCLUSIVE, never a pass.
- [ ] Every figure in an evaluation record is recomputed from raw rows (test).
- [ ] Owner-origin rows and rows with uncleared licence classes are excluded.
- [ ] A decision with unknown model cost is never scored at a cost of 0 (test).
- [ ] Calibration uses only registry-labelled questions, and the abstain band reads as
      no answer (test).
- [ ] A Claude-drafted case never evaluates a Claude slot (test, D23).
- [ ] The engine imports no model, broker or order client (guard test).
- [ ] The MIT and Apache notices for the ported code are present.

**Exit.** A dry run of the review-date job on recorded shadow fixtures produces an
evaluation record for each registered test, and the first real review date is
scheduled.

### Step 6H-review — Hardening review of Phase 6

**Goal.** Attack the Phase 6 code, turn each finding into a failing test and a fix, and
run the failure drills. It sits twice.

**Depends on.** 6g (sitting 1); 6a, 6d, 6d2, 6e, 6f, 6f2, 6h and 6i (sitting 2).
**Change class.** Significant. **Open decisions.** none.

Sitting 1 covers 6b, 6c and 6g and blocks Phase 7. Sitting 2 covers the in-soak steps
and closes before Step 13a. Each sitting is its own pull request.

```text
You are implementing Step 6H-review of the granivan roadmap: Hardening review of
Phase 6. State in the PR title which sitting this is.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4.13, 5, 6.4.2
(client order id), 6.5, 12, 13, 16, 19 and rules G1, G3, G19, G22, G24, G25, G26, G27, G36, G39, G42, G43, G45, G49,
G51; docs/roadmap/phases/phase-06-recorder-evaluation.md (the whole file); the
implementation notes and PR bodies of every Phase 6 step merged so far; the code as
built for those steps.

Before you change anything, check that each step this sitting covers is merged and
that its hardening checklist is ticked with proof. If one is not, stop and report it.
Do not review around it.

Every fix that touches a soak-frozen component (G42) starts a new soak segment; say so
in the PR. Sitting 2 must merge before the final soak segment of at least 4 weeks.

Part 1. Adversarial review. Try to make each step lie. For each finding, first add a
test that fails, then fix the code, then show the test passing. Look at least for:
- a record that changes after it is written (journal, outcome, evaluation, ledger);
- a float on a money path; a rounding done on a sum instead of per amount;
- a time read from the wall clock or keyed on UTC midnight instead of the session date;
- a licensed field that reaches a snapshot, tape, evaluation, model request or export
  without the register reader; any IBKR-delivered value outside pricing and placing
  at IBKR;
- a missing model answer scored as "no" or "no veto"; an owner-origin row inside a
  score; an evaluation figure read from storage instead of recomputed;
- an empty population reported as a pass;
- a replay that passes with purged or missing bytes.

Part 2. Failure-injection drills. Run each on the dev stack with the fake broker
(G49), record the command, the result and the time, and keep the evidence.
Sitting 1:
- replay the whole Phase 1 to 5 paper history and report match, diff and unreplayable
  counts; every diff and every unreplayable cycle needs a reason;
- kill the trade journal build mid-run and rerun it; the result must be identical.
Sitting 2:
- tamper with the ledger (change a byte, swap two records, delete one, break a Merkle
  root); verify must name the first bad seq each time;
- make the ledger unwritable during a session: the account goes REDUCING with a PAGE,
  an exit is still sent, its record is spooled and sealed exactly once when the ledger
  returns, and REDUCING stays until a signed lift;
- kill the process mid-append; the chain must verify after restart;
- restore the database from backup on a copy and verify the chain. The restore
  procedure (Step 7e and its runbook) increments restore_epoch under an owner signature. The restored Executor
  must build client order ids as <binding>-<restore_epoch>-<uuidv7> with no collision
  with orders already at the fake broker, and must send nothing until a full
  reconciliation is clean;
- purge THETADATA on a copy: the chain verifies, and every replay that needs the
  bytes reports unreplayable: licence_purged;
- edit deploy/licences.yaml without a ledger record: the collector must not start,
  and the Executor still sends an exit on the fake broker;
- run a purge with a signature over a different dry-run manifest: it is refused;
- ask the tax export for a paper account, and file a statement under the wrong
  account: both are refused;
- run the 6f2 engine on a simulated null and on a position-biased fake model.

Part 3. Report. Write docs/hardening/phase-6.md with one section per sitting: the
findings (each with its test and fix), the drills (command, result, time, evidence
path), and anything left open with an owner question. A drill that fails is not
closed by the report: it gets a fix and a rerun, or an owner decision.

Tests: one failing-then-passing test per finding. No test is quarantined (G51); a
ledger test is a money-path test and is fixed first.

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Significant (fixes may touch
packages/ledger and other soak-frozen components). Put a rollback plan (each fix is a
separate commit and reverts alone) and a risk assessment in the PR.
```

**Drills.**

- [ ] Sitting 1: replay of the whole Phase 1 to 5 paper history, with every diff
      explained.
- [ ] Sitting 1: an interrupted trade journal build reruns to an identical result.
- [ ] Sitting 2: each of the four ledger tamper cases is found.
- [ ] Sitting 2: ledger unwritable sets REDUCING with a PAGE, exits still send, the
      spool seals once, and REDUCING holds until a signed lift.
- [ ] Sitting 2: kill mid-append leaves a verifiable chain.
- [ ] Sitting 2: restore from backup verifies the chain, increments restore_epoch
      under a signature, gives no client order id collision, and sends nothing before
      a clean reconciliation.
- [ ] Sitting 2: a THETADATA purge on a copy verifies and reports
      `unreplayable: licence_purged`.
- [ ] Sitting 2: an unrecorded register edit stops the collector and no exit.
- [ ] Sitting 2: a purge signed over a different dry-run manifest is refused.
- [ ] Sitting 2: the tax export refuses a paper account; a statement under the wrong
      account is refused.
- [ ] Sitting 2: the test engine passes the null simulation and catches the biased
      model.

**Exit.** `docs/hardening/phase-6.md` has a closed section for the sitting, every
finding has a merged test and fix, and every drill passed or has an owner decision on
record.

### Step 6H-evidence — Operational evidence of Phase 6

**Goal.** Show, on running paper accounts, that statements reconcile to the cent and
that replay matches 100%.

**Depends on.** 6d2. **Change class.** Standard. **Open decisions.** none.

```text
You are implementing Step 6H-evidence of the granivan roadmap: Operational evidence of
Phase 6.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 12, 13.5, 19 and rules
G25, G26, G42; decisions D24, D47; docs/roadmap/phases/phase-06-recorder-evaluation.md
("Step 6H-evidence"); docs/hardening/phase-6.md; the code as built for reconciliation
(6d2), replay (6c) and the daily report (6g).

Before you start the window, check that 6d2 is merged, that the daily report shows
reconciliation breaks and replay counts, and that both paper accounts receive daily
statements, as this prompt assumes. If one differs, stop and report the difference.
Do not build around it.

Part 1. What to observe, and for how long. This part cannot be closed by code.
- 10 consecutive paper trading days, counted from the first session after the last
  merge to an observed component (accounting, reconciliation, replay, ledger). A
  merge to one of them restarts the window.
- Each day: the statements of both paper accounts arrived, and every statement line
  reconciles to the cent in USD; every EUR amount names its FX row; breaks = 0. A day
  whose statement is missing is not a clean day.
- Each day: replay of that day's cycles matches 100%; unreplayable cycles = 0 unless
  the reason is a licence purge recorded in the ledger.
- Each day: the ledger verifies, and once 6a is merged a MERKLE_ROOT record exists
  for the session and covers every seq since the previous root.

Part 2. How evidence is collected and recorded. Each day, save the daily report, the
reconciliation result, the replay result and the verify output by hash, and add one
row to the evidence table in docs/hardening/phase-6.md: date, session, breaks, replay
match share, verify result, report hash. Do not edit a row after it is written; a
correction is a new row. The window closes with a summary row signed off in the PR.

Part 3. What to do on a fail. A break or a replay diff stops the count. Find the root
cause; fix it in its own pull request with a failing test first; then restart the
10-day window from the first session after that merge. Never close the window by
excluding a day. If a break comes from the broker's statement and not from granivan,
record the evidence and ask the owner whether the day counts.

Deliver per the Definition of done (02-architecture.md section 13.5).
This step is Standard (observation and records
only).
```

**Operational evidence.**

- [ ] 10 consecutive paper trading days with zero reconciliation breaks on both
      accounts.
- [ ] 100% replay match on each of those days.
- [ ] A verified ledger for each of those sessions, and a MERKLE_ROOT record once 6a
      is merged.
- [ ] Every day's evidence row in `docs/hardening/phase-6.md`, with hashes.
- [ ] No merge to an observed component inside the window.

**Exit.** The evidence table shows 10 clean days in one window, closed before Step 13a.
