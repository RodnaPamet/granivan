# Phase 2 — Market data and the tape

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 2 replaces the Phase 1 free-plan data with decision-grade market data
from licensed, non-IBKR feeds (D39, OD-13), and gives every field its source, times,
quality and licence class (G17, G19). It starts the recorded tape that later phases
score and backtest on (D35), and it builds the settlement, strike, tick and fee tables
that every cost and expiry rule reads. It answers the XSP cost question (can a one-lot
clear its costs?) before any strategy work starts, because Step 3c reads that answer
(D41, OD-47). Two steps run early in the soak, because they change soak-frozen
components: the full history ingest (2c2) and the risk-event calendar with its
blackouts (2e).

**Ends when.** Snapshot v1 is decision-grade from a feed the licence register clears, the
tape records every leg of every candidate, the XSP coverage and cost report exists, and
(during the soak) the longest window the coverage report shows for XSP quotes, in years,
is ingested and cleaned.

**Depends on.** Phase 1 (1H-review closed). The OA-6 and OA-14 answers, or signed
readings, for the decision-snapshot and tape rows of the licence register (OD-50).

**On the critical path?** pre-soak for 2R, 2a, 2b, 2d, 2c, 2H-review sitting 1 and
2H-evidence; built while the soak runs for 2c2, 2e and 2H-review sitting 2. The soak
needs decision-grade snapshots and the tape, Step 3c needs the cost report, and live
stage 1 (Step 13a) needs the cleaned history behind the edge verdict and the event
blackouts.

Step 5a0 (the IBKR paper XSP probe) belongs to Phase 5 but runs during this phase, once
OA-1 and OA-2 are done. It feeds OD-60, which Step 3a decides. Its prompt is in the
Phase 5 file.

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-13 | Which feed builds the decision snapshot? | From Step 2a: Alpaca Algo Trader Plus (OPRA, USD 99 a month, AL-25, DV-10), unless OA-6 confirms that ThetaData Standard streams real-time XSP option NBBO through the Terminal and OD-50 clears it for decisions; then ThetaData. IBKR data never builds the snapshot (D39). | **2a.** Default may not ship: the owner answers first. |
| OD-50 | Which (licence class, use) pairs are cleared? | The table "OD-50 default" in `00-decisions.md` (§16 of the architecture). A use with no row is refused `LICENCE_NOT_CLEARED`. | **2a** (decision-snapshot and tape-and-history rows); **2c** (the `THETADATA` backtest row). Default may not ship: each row needs a vendor answer or an owner-signed `TERMS_READING_ACCEPTED`. |
| OD-03 | Where does the SPX level for XSP come from? | The parity-implied forward from option quotes, plus the ThetaData index plan if its price is small (OA-6). Fills and marks use XSP's own quotes. Expiry settlement uses the official SPX close ÷ 10 (`PUBLIC`); the parity forward at 15:59 ET is checked against it, and a difference above 0.05 index points marks the day unsettleable. | none: default ships. 2a builds the forward; 2c settles OD-03 from the measured history depth and OA-6's price. |
| OD-30 | News scope at first | (a) risk-event flags only | none: default ships (2e). |
| OD-57 | Alpaca's official MCP server | (a) not mounted for models; news enters through the collector as typed flags | none: default ships (2e). |
| OD-31 | Session windows and blackouts | Windows at 10:15 and 14:30 ET (10:15 and 11:30 ET on a 13:00 close); no entry from 30 minutes before to 90 minutes after a scheduled FOMC statement, CPI release or jobs report | none: built in 1g; the blackout part lands in 2e; 2c uses the windows. |
| OD-47 | The smallest account value at which stage 1 clears `COST_DRAG` (structure part decided by D41) | No entry is sent below the floor the 2c report computes | none in this phase. 2c computes the input; Step 3c needs the answer. |
| OD-60 | Soak venue if IBKR paper refuses XSP combinations | (a) SPX at its complex ticks as a plumbing proxy | none in this phase. Step 5a0 runs during Phase 2; Step 3a decides. |
| OD-101 | What a quarterly expiry day changes for entries | (a) the QUARTERLY_EXPIRY and POST_QUARTERLY_EXPIRY flags are recorded and refuse nothing | none: default ships (2e). |
| OD-102 | Where per-contract open interest comes from | (a) the decision feed for snapshots, (b) ThetaData history for backtests, each under its licence row | none: default ships (2a). |

### Owner actions

| OA | What | Needed by | Note |
| --- | --- | --- | --- |
| OA-6 | Written questions to ThetaData, T-D1 to T-D6 | 2a (T-D5 for OD-13), 2c (T-D6 coverage, backtest use), 2c2 | Until it answers, a `THETADATA` use needs an owner-signed `TERMS_READING_ACCEPTED`. |
| OA-14 | Written questions to Alpaca on data terms: A0 and A3 | 2a | A0 decides whether Algo Trader Plus data is `ALPACA_BROKERAGE` or `ALPACA_MSA`, also on the paper account. |
| OA-14 | A2 (news served by Alpaca's MCP server) | 2e | Until it answers, no Alpaca news source is enabled. |
| OA-12 | Stay a non-professional subscriber; answer each subscriber questionnaire truthfully | 2a (subscribing to Algo Trader Plus and ThetaData) | Store each answer as a PDF; Step 6i records it. |
| OA-1, OA-2 | IBKR settings and a second username | Step 5a0, which runs during this phase; also the `liquidHours` probe of 2d | Without them the 2d probe item stays open and moves to Step 5R. |

The subscriptions themselves (Algo Trader Plus, ThetaData Options Standard, and the
ThetaData index plan if OD-03 takes it) are owner purchases: OA-21.

### Facts this phase rests on

- AL-25: the free plan is indicative, not OPRA; Algo Trader Plus (USD 99 a month) gives OPRA.
- AL-26: Greeks on 0DTE contracts are reported null on expiry day (low confidence).
- AL-27: Alpaca's official MCP server and its test fixture that cancels every order.
- AL-31, DT-1, DT-2, DT-4, DT-8, DT-9, DT-10: which Alpaca terms govern the data; deletion on termination.
- DV-1: OPRA is the consolidated options feed.
- DV-4, DV-5: ThetaData Standard: tick-level history from 2016-01-01, every OPRA NBBO quote, 4 concurrent requests, first-order Greeks only.
- DV-6: the SPX index level is a separate ThetaData subscription; Standard index history from 2022-01-01.
- DV-7: XSP coverage at ThetaData is not stated.
- DV-8, DV-9: the Terminal v3 MCP server; `ThetaDataDx` is a quirk reference only.
- DV-10, DV-13: Alpaca index option data only on OPRA; indicative data never sets a limit or a check.
- DT-12 to DT-21: ThetaData's two contracts; no disclosure to a third party; expunge within 30 days of termination; the T&C clause against archiving.
- IB-24, DT-26: IBKR data is for trading at IBKR; never the tape (D39).
- IB-19: IBKR's expiration-day liquidation window.
- IB-36: IBKR US option commissions.
- IB-32: IBKR paper has no penny trading for US options (2d's paper tick row).
- MK-15, MK-16: market-wide circuit breakers and limit up-limit down states (2e).
- AL-11, AL-23: Alpaca expiry cut-offs; Alpaca index option fees.
- MK-1 to MK-4, MK-6 to MK-9, MK-14, MK-15, MK-17 to MK-19, MK-24: product, tick, hours, holiday, expiry-shift and corporate-action rules.
- MK-21: typical spreads and realistic slippage have no primary source; 2c measures XSP's.
- DT-4, DT-14, DT-16: no derived figure from a vendor class leaves the host or reaches git unless its register row clears that use (§16 "Off-site backup").

**Unknowns this phase measures.**

| Unknown | Where it is measured | How |
| --- | --- | --- |
| Whether Algo Trader Plus delivers OPRA to the paper account's keys | 2a | paper probe, recorded as a fact |
| Receipt-time lag and quoted-mid difference between the non-IBKR sources | 2a | one recorded trading day, by hand |
| XSP strike intervals by DTE; the narrowest listed width | 2d | read from the chain; fact file |
| SPXO live listing dates (MK-4) | 2d | read from the chain; fact file |
| XSP's expiring-series close on a half day | 2c from history if a past half day is in the window; else a probe; 2d holds the assumed value until then | last quote time of the expiring series on past half days, or a probe on the next half day (2026-12-24, then 2027-11-26, MK-17, MK-18); fact file. Until then 13:00 ET is assumed (SPXW's rule, MK-3) |
| Whether the decision feed reports a market-wide halt | 2e | read the feed's documentation and a recorded fixture; fact file |
| IBKR `liquidHours` content for XSP | 2d | paper probe after OA-1 and OA-2; else moved to 5R |
| ThetaData XSP and SPX coverage and history depth per root (DV-7) | 2c | measured from the Terminal; fact file |
| Whether the parity forward reproduces SPX closely enough before 2022 | 2c | compared with the index plan where both exist |
| XSP combination widths at the entry windows (part of MK-21) | 2c | from ThetaData NBBO history |
| Alpaca market-data rate limit on the owner's plan | 2b | measured while recording; fact file |
| Resumption after a Level 3 halt (MK-15) | 2e | read the filing; fact file |
| Decision-grade snapshot rate per feed; tape gaps; storage growth | 2H-evidence | 10 trading days of running |

### Ported from

| What | From | Used in step |
| --- | --- | --- |
| Content-addressed snapshot record with per-field provenance; `FeedAdapter` with `capabilities()` and explicit nulls; vendor canaries that fail when not run | LuxAlgo/whale-options (MIT; ideas only, rebuilt). Strip the 16-hex short hash (use full SHA-256) and the canary that skips green without secrets | 2a, 2H-review |
| Quality vocabulary (zero, null, stale, unavailable are different); parity-implied forward (median over strikes, minimum pair count) | khakhasshi/OptionWorkstation (Apache-2.0; rebuilt). Strip its conversion of missing open interest to 0 and its request-coordinate ids | 2a |
| Sentinel and quote-readiness hygiene (NaN, −1 and 0 sentinels become null with a reason; timestamp must change; live data only) | Hellek1/ib-mcp (BSD-3-Clause; idea only) and ib-api-reloaded/ib_async `ib_async/ticker.py` (BSD-2-Clause; idea only). Applied to the non-IBKR adapters; nothing IBKR is read here | 2a |
| Four-state measure, rebuilt as the field quality state `ok`, `stale`, `unavailable`, `indicative` | inflect-compliance `src/lib/agentic/report-measures.ts` (ADAPT; refuse NaN and Infinity) | 2a |
| Recorder idea for a cadence tape | DuFanYin/optra (Apache-2.0; idea only) | 2b |
| Chain cleaning gates: crossed markets, flat prints, foreign roots, impossible time value, expiration conventions | lambdaclass/options_portfolio_backtester `options_portfolio_backtester/data/cleaning.py` (MIT; copy with licence and a changed-file mark). 2c may not change py/quant, so it uses only its own usable-quote rule; the gates land in 2c2 | 2c2 |
| ThetaData v3 parameter and quirk map (what to pin for reproducible pulls) | userFRM/ThetaDataDx (Apache-2.0; read only, never a dependency: it presents itself as the vendor's terminal, DV-9) | 2c, 2c2 |
| Data freshness gauges | inflect-compliance `src/lib/observability/connection-freshness.ts` (PATTERN; rebuild without Prisma and posture providers) | 2a |
| Snapshot-consistent paged read with exactly one `complete: true` | inflect-compliance `src/lib/mcp/client/index.ts`, `src/lib/mcp/client/errors.ts` (PATTERN; make the single completion a type, not a comment) | 2a, 2c |
| Failure isolation in fan-out (one bad root neither stops the pass nor disappears) | inflect-compliance `src/lib/agentic/failure-isolation.ts` (ADAPT; drop `ContextIntegrityError` and logger imports) | 2b |
| Throttle handling and credential host allowlist for the Python collectors | inflect-compliance `src/app-layer/integrations/http-resilience.ts`, `allowed-host.ts`, `bounded-fetch.ts` (PATTERN; drop vendor host lists and metrics; never imported by an order path) | 2c, 2c2 |
| Bounded staleness of cached contract facts | inflect-compliance `src/lib/agentic/a2a/card-cache.ts` (REFERENCE; the age is a config key, not 15 minutes) | 2d |
| Plain-text sanitiser for text taken from publisher pages and news flags | inflect-compliance `src/lib/security/sanitize.ts` (LIFT; drop `sanitizePolicyContent` and the rich-text allowlist) | 2e |

Not taken in this phase: inflect-compliance's AI guard (`src/app-layer/ai/guard/`), the
injection corpus (`tests/fixtures/prompt-injection-corpus.ts`) and content provenance
(`src/lib/agentic/content-provenance.ts`). The port documents placed them at 2e, but no
model reads news in this phase (OD-30), so they arrive with the first step that lets a
model read untrusted text (Phases 10 and 11). The open-source suggestion to mount
Alpaca's MCP server read-only (`04-port-github.md`, market data row 10, and Alpaca
row 7) is overruled by the OD-57 default. Three more items the port documents tag for
Phase 2 are not built here: the own MCP server shell (inflect-compliance) and the
store-then-query read tools (`04-port-github.md`, market data row 8) belong to the model
read layer, which moved to Step 10a0; the IBKR pacing gate (`04-port-github.md`,
Interactive Brokers row 10) belongs to the IBKR read service (Step 5b), because this
phase reads no IBKR data.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OA-21 | The data subscriptions |
| OA-4 | New questions 3 and 4 (assignment in the API; expiration-day cut-offs for XSP) |

## Steps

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

Every step of this phase runs code a live process will run, so each also reaches live
only through a promoted release manifest (G31) after the D47 dwell.

### Step 2R — Re-baseline Phase 2

**Goal.** Bring this phase file in line with the code as built, the facts sheet and every
decision taken since it was written, before any step of the phase starts.

**Depends on.** 1H-review.  **Change class.** Standard  **Open decisions.** OD-03,
OD-13, OD-30, OD-31, OD-47, OD-50, OD-57, OD-60 (re-checked, not decided here).

```text
You are implementing Step 2R of the granivan roadmap: Re-baseline Phase 2.
This is a documentation-only pull request. You change no code, no schema, no test and
no configuration.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 3.2, 3.5, 4.3, 4.4,
4.8, 4.9, 6.1, 6.5, 11 rules G1, G2, G3, G11, G12, G16 to G19, G25, G29, G41, G42, G43,
G49, 13, 16, 17, 18.3);
docs/roadmap/00-decisions.md (D35, D39, D41, D49; OD-03, OD-13, OD-30, OD-31, OD-47,
OD-50, OD-57, OD-60; OA-1, OA-2, OA-6, OA-12, OA-14); docs/roadmap/phases/
phase-02-market-data.md (all of it); docs/roadmap/01-facts.md sections "Market data
vendors", "Options market rules" and "Vendor terms on data, models and retention";
docs/facts/ and docs/decisions/ for every file added since this phase file was written;
docs/hardening/phase-1.md.

Before you change anything, check that 1H-review has closed and that
docs/hardening/phase-1.md records it. If one differs, stop and report the difference.

1. Open each contract this phase assumes, and compare it with what the prompts below
   say. For each, record "as assumed" or the exact difference:
   - Snapshot v0 (Step 1c): its schema in packages/core, the builder in apps/worker,
     the per-field attributes (src, licence, event_time, receipt_time, quality), the
     plumbing_only flag, and which process reads the Alpaca chain today. If the worker
     reads alpaca-read directly for quotes, note it: Step 2a moves that read into the
     collector.
   - The broker contract (Step 1a): the chain and quote read tools, their schemas.
   - alpaca-read (Step 1b) in py/broker_alpaca: how the data feed is chosen, how a
     quote is tagged with its feed.
   - The session table (Step 1g0): generator in py/quant, reader in packages/core, its
     columns, its coverage check and CALENDAR_NOT_COVERED.
   - The ledger envelope with payload_refs[] and the vendor_blob(licence, sha256,
     bytes) interface (Step 0d) in packages/ledger.
   - The journal entry schema (Step 1e) in services/executor, and whether it has a
     paper_artifact field.
   - CandidateSet (Step 1c): candidate_id, cost_round_trip, half_spread_at_entry, and
     the v0 Alpaca fee row.
   - The trading-state triggers (Step 1g): the stale-data trigger and the
     CALENDAR_NOT_COVERED trigger; the risk-event hook that 2e fills.
   - The configuration modules (Step 0e) and the job queue (Step 0f).
   - Whether py/collector and deploy/licences.yaml exist yet, and whether a collector
     container, a DATA-zone egress allowlist and a `collector` database role exist
     (§3.4 lists no `collector` role; Step 2a adds one if none exists).
   - Validator v0 (Step 1d): its DATA_NOT_DECISION_GRADE refusal and the binding it
     checks.
   - The host-console CLI (apps/console, Phase 1 "Placements"): its stub signer of
     Step 1g, and the owner-signature verifier library in packages/core.
   - The session table (Step 1g0): whether each row carries the option close per root
     (SPY, XSP, SPX), which Step 2b reads.
   - alpaca-read (Step 1b): whether it exposes Alpaca's trading-calendar endpoint as a
     tool. Step 2d's daily calendar check reads it through the collector, because the
     worker's zone cannot reach alpaca-read (§3.2).
   - How `py/quant` is packaged: whether `py/collector` can import its pure functions
     as a Python package (no network call). Steps 2b, 2c and 2c2 compute the parity
     forward and apply the cleaning gates inside the collector this way.
2. Re-check in docs/roadmap/00-decisions.md every open decision listed above and the
   owner actions OA-1, OA-2, OA-6, OA-12 and OA-14. For each, record its status today.
   If OA-6 or OA-14 has answered, check that the answer is in docs/facts/ and in the
   licence table rows this phase writes. If OD-13 or OD-50 is still open, write at the
   top of Step 2a's block that 2a cannot start.
3. Re-read the facts named in this file's "Facts this phase rests on". Where a fact
   changed, or a new fact file covers an unknown this phase was going to measure,
   update the step that measures it.
4. Edit this phase file where the code as built differs: paths, names, schemas, fields,
   refusal codes, step dependencies. Keep step ids unchanged. Do not widen any step.
5. List every difference in the pull request body: what the file assumed, what the code
   has, and what you changed in the file.

Stop and ask the owner, without editing, where a difference would change a safety rule:
the licence class of a source, which feed builds a decision snapshot, the rule that
IBKR data never reaches the tape, a fail-closed behaviour, a trading-state effect, or
a G rule.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**
- [ ] Every contract in instruction 1 is listed in the pull request with "as assumed" or its difference.
- [ ] The status of OD-13 and OD-50 is stated, and Step 2a carries a "cannot start" line if either is open.
- [ ] Every OA-6 or OA-14 answer received is a file in `docs/facts/`, and the licence rows of this file match it.
- [ ] No code, schema, test or configuration file changes in the diff.
- [ ] Every edit that touches a licence class, a feed, a fail-closed rule or a trading-state effect was approved by the owner in the pull request.
- [ ] Step ids are unchanged; any new difference that adds a step is reported as a split, not made silently.

**Exit.** This phase file matches the code of Phase 1 as built and the current decisions,
and the pull request lists every difference it found.

### Step 2a — Feed adapters, Snapshot v1 and the licence rows for decisions and the tape

**Goal.** After this step the decision snapshot is built only from licensed, non-IBKR
feeds, every field carries its source, licence class, times and quality, and the
snapshot can be decision-grade. The licence register exists as a file with the rows for
the decision snapshot and the tape, and one rule decides which fields a tape row,
dataset, export or model request may carry. Every later phase depends on this contract.

**Depends on.** 2R.  **Change class.** Significant  **Open decisions.** OD-13 (may not
ship), OD-50 decision and tape rows (may not ship), OD-03 (default ships), OD-102
(default ships).

```text
You are implementing Step 2a of the granivan roadmap: Feed adapters, Snapshot v1 and
the licence rows for decisions and the tape.

Do not start until the owner has answered OD-13 and OD-50 (the decision_snapshot and
tape_and_history rows). Each row needs a vendor's written answer (OA-6, OA-14
A0 and A3) or an owner-signed TERMS_READING_ACCEPTED record.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (3.2, 3.5, 4.1, 4.3, 4.9, 6.1,
6.3.1, 16, 17; rules G1, G2, G3, G11, G12, G16 to G19, G29, G39, G41, G43, G49);
docs/roadmap/00-decisions.md (D35, D39, D49; OD-03, OD-13, OD-50, OD-102; OA-6, OA-12,
OA-14);
docs/roadmap/01-facts.md (AL-25, AL-26, AL-31, DV-1, DV-5, DV-6, DV-9, DV-10, DV-13,
DT-1, DT-2, DT-4, DT-9); the OA-6 and OA-14 answers in docs/facts/; this file's "Step
2a" and "Ported from"; and the code as built: packages/core (Snapshot v0, Money,
ContractId, Clock), apps/worker (the v0 builder), py/broker_alpaca (alpaca-read),
packages/ledger (vendor_blob, payload_refs), py/quant, the Step 0e config modules.

Before you change anything, check that Snapshot v0, vendor_blob, payload_refs,
alpaca-read's quote tools, the session table reader, validator v0's
DATA_NOT_DECISION_GRADE refusal, the host-console stub signer of Step 1g in
apps/console and the owner-signature verifier library in packages/core exist as
Step 2R recorded them. If one differs, stop and report the difference.

0. The collector process. If Step 2R found no collector container, add it in the DATA
   zone (§3.2): a compose service, the DATA-zone egress allowlist (the vendor hosts of
   item 3 only), and a `collector` database role that may write only the feed-record
   tables of this step, the tape tables of Step 2b and vendor_blob, and nothing §3.4
   reserves for another role. A guard test writes the journal, a ticket and each
   authority row of §3.4 with the `collector` role and proves each write is refused.
   Record the new role in the pull request as a difference from §3.4.

1. Licence register: deploy/licences.yaml, one row per (class, use) with cleared (yes,
   no, plumbing_only), basis (vendor_answer or terms_reading_accepted), the text relied
   on, who accepted it, when, and the ledger record hash. Write the
   decision_snapshot and tape_and_history rows for every section 16 class as the owner
   answered OD-50. IBKR is "no" for both and cannot be cleared: the loader refuses to
   start on an IBKR row whose cleared value is not "no". Every row whose cleared value
   is yes or plumbing_only, whatever its basis (a vendor answer too), cites an
   owner-signed ledger record; the loader verifies that signature in the process that
   reads the register (G39, never DESK) and treats a row whose record is missing or does
   not verify as no row. A row edited in git alone therefore clears nothing. Until Step
   4h exists, the record is signed with the Step 1g host-console stub and re-signed at
   4h. A loader refuses a missing or unknown key (G12) and answers cleared(class, use).
   No row means LICENCE_NOT_CLEARED. The use names are a closed list in packages/core,
   one per §16 column: decision_snapshot, tape_and_history, backtest_and_research
   (§16 "Backtest and evaluation"), model_request, model_training, offsite_backup; an
   unknown use or class refuses at load. Write the loader twice, in packages/core
   (with its owner-signature verifier) and in py/collector, and test both on one shared
   set of signed-record fixtures. Add one host-console command in apps/console that
   writes the owner-signed record for one register row (class, use, cleared value,
   basis, the text relied on) through the Step 1g stub signer and prints the ledger
   record hash to put in the row. Nothing else writes these records.
2. The field rule (G19): cleared_fields(use, fields, register) keeps the cleared fields
   and records each drop. Implement it in packages/core and in py/collector against one
   shared golden-vector file. Every builder of a tape row, dataset, export or model
   request calls it; a guard test fails on a writer that does not.
3. FeedAdapter in py/collector, with capabilities() and explicit nulls. Adapters:
   alpaca_opra (through alpaca-read with the Algo Trader Plus OPRA feed, AL-25) and
   thetadata_terminal (the official Terminal v3 REST in the DATA zone, never a
   third-party client, DV-9, and never the Terminal's MCP server, DV-8). Move any worker
   quote read into the collector. Every vendor connection goes through the egress proxy
   with a DATA-zone allowlist (G29). ThetaData requests share one concurrency limit, a
   config key that may not exceed the 4 concurrent requests of Standard (DV-5). The
   paper stack reads data with paper-binding keys only; if Algo Trader Plus OPRA does
   not reach the paper keys, stop and ask the owner, and never hand a live key to a
   paper-binding process (G41). Collectors page to completion under one as-of, store
   raw responses in vendor_blob under their class (G43), and write records with src,
   licence, event_time, receipt_time (database clock) and quality. The paged read
   follows the pattern of inflect-compliance src/lib/mcp/client/index.ts and
   src/lib/mcp/client/errors.ts (read only, rebuilt): exactly one completion, as a type,
   so an unfinished read is never reported complete.
4. Quality: ok, stale, unavailable or indicative (the four-state idea of
   inflect-compliance src/lib/agentic/report-measures.ts, rebuilt as a field state; a
   NaN or Infinity is never a value). A per-adapter sentinel map turns sentinel values
   (−1, 0 where the vendor uses it for "no value", NaN) into null with a reason; a real
   zero bid stays zero. stale when the
   receipt age or the vendor event_time age, both measured on the database clock (G3),
   exceeds quote_max_age_s, a required config key with no code default; a re-delivered
   old quote is stale even with a fresh receipt_time. A crossed quote is unavailable.
   Prices are Money in minor units with currency USD, never a float (G1); a contract
   carries its multiplier from the vendor's contract record, and a contract whose
   multiplier differs from its root's (USD 100 for XSP, MK-1; Step 2d moves this into
   the settlement table) is unavailable with a reason (G2).
   A freshness gauge per feed ages from creation if the feed never succeeded (pattern:
   inflect-compliance src/lib/observability/connection-freshness.ts, rebuilt without
   Prisma and posture providers).
5. Snapshot v1 per section 4.3, built in apps/worker from collector records.
   decision_grade is false if any required field is not ok; plumbing_only is true for
   any indicative source. Uncleared and IBKR fields are refused (guard test). The
   header's binding is the binding of the worker that built it; a snapshot is never read
   by the other binding's worker or validator (G41).
6. Forward (py/quant): median over strikes of K + exp(rT)(C − P) from mid quotes of ok
   pairs only, per expiry, with a minimum pair count (config) and a PUBLIC rate with its
   source. Too few pairs: unavailable with a reason. The XSP underlying is that forward
   or the index plan's level (OD-03), never an IBKR value. The index plan's level enters
   the snapshot only while the THETADATA decision_snapshot row is cleared; otherwise the
   forward is used.
7. FX: fx.base_per_usd from account records (OWN), with its source and time; absent
   while USD-based.
7a. Open interest (OD-102). Each chain record carries the contract's open interest as
   the feed delivers it, an integer count or null with a reason, never zero for
   "unknown". It is a once-a-day value: its event_time is the date the source states,
   never the receipt time (G17), and a value older than the previous trading day on the
   session table is stale. Record as a fact whether each adapter carries it. Open
   interest is not a required field: its absence never makes a snapshot not
   decision-grade, because no rule reads it (OD-103).
8. Stale data: a snapshot that is stale or unavailable at an entry window raises the
   stale-data trigger: REDUCING, never HALTED, and exits price from the VenueQuote
   (G11). At PAPER a snapshot whose only non-ok quality is indicative may run with
   plumbing_only=true (G16) without raising the trigger; once 2a ships, the paper stack
   that feeds the soak runs on the OPRA feed, and an indicative source there is a
   defect reported in 2H-evidence.

Tests: recorded fixtures only (G49); golden vectors in both languages; null never
zero, stale never ok; the guard tests; a missing row refuses LICENCE_NOT_CLEARED; a
non-decision-grade snapshot at LIVE refused DATA_NOT_DECISION_GRADE; the
forward against a hand-computed case; a register row whose signed record is missing
or does not verify reads as no row; the host-console command's record verifies in
both loaders; an unknown use name refuses at load; a snapshot of the other binding
refused; a contract with a wrong multiplier unavailable; each write of the guard test
in item 0 refused. Paper probes by hand, recorded as facts:
does Algo Trader Plus OPRA reach the paper keys (if not, stop and ask the owner which
keys serve paper data); and one trading day of XSP quotes from each subscribed
non-IBKR source, with receipt lag and mid difference. The fact file is committed to
git, so it holds summary statistics only (percentiles of lag in milliseconds and of mid
difference in ticks), never a quote; the per-quote rows stay in the database under
their licence classes (§16, off-site column). The probe compares the non-IBKR sources
with each other only. It never records IBKR's venue quote as a study (D39): that
comparison is made only by FEED_DISAGREE (Step 4b2, §6.3.1) on orders the Validator
prices.

Deliver per the Definition of done. This step is Significant (schema migration, a new
egress path, a security boundary, and soak-frozen packages/core and py/quant): the pull
request carries a rollback plan and a risk assessment.
```

**Hardening.**
- [ ] Probe recorded as a fact: one trading day of XSP quotes from each subscribed non-IBKR source, with receipt-time lag and quoted-mid difference between them.
- [ ] Probe recorded as a fact: whether Algo Trader Plus OPRA reaches the paper account's keys.
- [ ] The probe holds no IBKR value; the comparison with IBKR's venue quote is left to FEED_DISAGREE (4b2).
- [ ] A sentinel of −1, 0 or NaN from each adapter's recorded fixture becomes null with a reason; `fx.base_per_usd`, when present, carries its source and time.
- [ ] A use with no register row is refused `LICENCE_NOT_CLEARED`; a test removes each row in turn.
- [ ] A field with licence `IBKR` handed to the snapshot builder or to `cleared_fields` for any use is refused; a test plants one.
- [ ] `cleared_fields` gives the same output in TypeScript and Python on every golden vector.
- [ ] A module that writes a tape, dataset or export table without calling `cleared_fields` fails the guard test; a mutation test adds one.
- [ ] A sentinel value becomes null with a reason; a real zero bid stays zero.
- [ ] A crossed quote, a stale quote and a missing quote each make the snapshot not decision-grade, with the field's quality and reason recorded.
- [ ] An empty chain from a source that should have data is a failure, not a clean snapshot (G18).
- [ ] A non-decision-grade snapshot at an entry window sets REDUCING through the stale-data trigger, and a due exit still prices from the VenueQuote.
- [ ] The parity forward is unavailable with a reason when pairs are below the minimum, and is never taken from an IBKR value.
- [ ] Every `TERMS_READING_ACCEPTED` row in `deploy/licences.yaml` has a matching signed ledger record.
- [ ] A row set to cleared in `deploy/licences.yaml` without a verifying owner-signed ledger record reads as no row and its use is refused `LICENCE_NOT_CLEARED`; a test edits the file alone.
- [ ] An `IBKR` row with any cleared value other than "no" stops the loader at start.
- [ ] A re-delivered quote with an old vendor `event_time` and a fresh `receipt_time` reads `stale`.
- [ ] Open interest carries the source's date as its `event_time`, is null with a reason when absent, and its absence leaves the snapshot decision-grade (OD-102); whether each adapter carries it is a fact file.
- [ ] No price column or field is a float; prices are minor units with currency (G1).
- [ ] A contract whose multiplier differs from its root's is `unavailable` with a reason.
- [ ] A snapshot written by the paper worker is refused by the live validator, and the reverse.
- [ ] No paper-binding process holds a live key to read data (G41).
- [ ] ThetaData requests never exceed the concurrency key, and the key may not exceed 4 (DV-5).
- [ ] The probe fact file holds percentiles only, no quote.
- [ ] The `collector` database role cannot write the journal, a ticket or any authority row of §3.4; the guard test tries each.
- [ ] The register loaders in TypeScript and Python give the same `cleared(class, use)` answer on every signed-record fixture, and an unknown use name refuses at load.

**Exit.** A paper cycle runs on a decision-grade Snapshot v1 built from a cleared,
non-IBKR feed, and the licence register holds signed rows for the decision snapshot and
the tape.

### Step 2b — The tape

**Goal.** After this step granivan records its own tape: the live quotes and chains of
cleared non-IBKR sources, at a fixed cadence, for every leg of every candidate until
that candidate can be scored. The tape is what the simulator (3d), the counterfactual
scoring (6c, 6e) and the model evidence (Phase 15) read. It never holds IBKR data, it
can be purged by licence class, and it never serves a value as of a time before it was
received.

**Depends on.** 2a.  **Change class.** Significant  **Open decisions.** none (uses the
OD-50 tape rows 2a wrote).

```text
You are implementing Step 2b of the granivan roadmap: The tape.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (4.3, 4.4, 4.9, 6.5, 16, 17,
18.3; rules G1, G2, G3, G16, G17, G18, G19, G25, G41, G43, G49);
docs/roadmap/00-decisions.md (D35,
D39; OD-03, OD-50); docs/roadmap/phases/phase-02-market-data.md ("Step 2b" and its
"Ported from" rows);
docs/roadmap/01-facts.md (IB-24, AL-25, AL-31, DV-10, DT-8, DT-16, DT-19, DT-20); and
the code as built:
py/collector (FeedAdapter, cleared_fields), deploy/licences.yaml and its loader,
packages/ledger (vendor_blob), apps/worker (the cycle and the CandidateSet it writes),
the job queue of Step 0f, the session table reader.

Before you change anything, check that the FeedAdapter interface, cleared_fields, the
licence register loader, vendor_blob and the CandidateSet with candidate_id and legs
exist as Step 2a left them, that the session table carries the option close per root,
and that py/collector can import py/quant's parity forward as a package (Step 2R
recorded both). If one differs, stop and report the difference. Do not build around
it.

1. Storage. Tape tables in Postgres, list-partitioned by licence class so that Step 6h
   can drop a whole class, and range-partitioned by trading day. A tape row holds the
   contract identity (ContractId with multiplier), bid, ask, sizes, last, implied
   volatility and Greeks as delivered, src, licence, event_time, receipt_time, quality,
   and a payload_ref (sha256 plus licence) to the raw bytes in vendor_blob (G43). Every
   tape row is built through cleared_fields(use="tape_and_history"); a field whose class
   is not cleared is dropped and the drop is counted. Bid, ask and last are bigint minor
   units with currency USD; IV and Greeks are numeric; no column is a float (G1). The
   tape lives in the database of the binding whose worker generated the candidates
   (§3.1, OD-54); one binding never reads the other's tape rows as its own (G41).
2. Never IBKR (D39, G19). The tape has no IBKR partition. The writer refuses a row whose
   licence is IBKR or whose src names an IBKR session, and records the refusal. A guard
   test fails if py/collector imports ib_async or py/broker_ibkr, and if any module
   writes a tape table other than the tape writer.
3. What is recorded. (a) The chain slices of the decision feed for every root in a
   strategy's scope, at each entry window. (b) Every leg of every candidate generated in
   a cycle, deduplicated by contract, at a 5-minute cadence on the session table from
   09:30 ET to the product's own close, read from the session table's per-root option
   close (Step 1g0: XSP 16:15 ET; 16:00 ET for a series on its expiry day, MK-1; SPY as
   the table states), until that candidate's counterfactual settles: its expiry. On a
   half day the session table's close applies; for an expiring XSP series on a half day
   the close is the config key xsp_expiring_halfday_close (no code default; set it to
   13:00 ET, SPXW's rule, MK-3) until a fact records XSP's own half-day close (2c or
   2d). Until Step 3c, the candidates are Step 1c's SPY skeleton candidates; the
   recorder treats every root alike. (c) The parity forward of 2a with every interval,
   and at 15:59 ET on every XSP expiry day (12:59 ET on a 13:00 close) computed from the
   series expiring that day, so that Step 2c and later Step 3d can check it against the
   official close (OD-03). A forward from a later expiry carries cost of carry and is
   not compared with the close. The collector computes the forward by importing the
   pure function of py/quant as a package (no network call, and no change to
   py/quant).
   The job runs on the Postgres queue (D45) and fans out per root and per contract
   batch: one failed batch neither stops the pass nor disappears; it is counted
   (pattern: inflect-compliance src/lib/agentic/failure-isolation.ts, adapted without
   ContextIntegrityError and its logger imports).
   A leg whose only source has no cleared tape_and_history row is not recorded, and
   its candidate is unsettleable with reason licence (§16), counted like a gap.
4. Gaps. A regular-hours interval with no ok quote for a needed leg is a gap. It marks
   every candidate needing that leg unsettleable with reason gap, is counted per day
   and source, and is never filled later. A daily gap report names each gap's cause
   where known (feed outage, rate limit, process down).
5. As-of reads (G17). read_tape(contracts, as_of) returns only rows with receipt_time
   ≤ as_of and refuses an as_of past the store's "complete through" watermark.
6. Retention. Each tape_and_history row of deploy/licences.yaml gets a retention block:
   keep_for_days and purge_within_days_of_termination, each cited to its clause
   (THETADATA: 30 days, data and derived works, DT-16, DT-20; ALPACA_BROKERAGE: none
   stated, DT-9, so purge only on the owner's command or a vendor answer). ALPACA_MSA has
   no cleared tape row by default (§16); if a signed reading ever clears one, its block
   is 5 business days (DT-8). A row with no retention block refuses the write
   (LICENCE_NOT_CLEARED). Step 6h executes a purge.
7. Disk (18.3). The recorder never back-fills (item 4), so §18.3's 80% stop of
   backfills has nothing to stop here; live recording continues past 80% (the 80%
   REDUCING is the heartbeat's, not this step's). At 90% the existing PAGE fires. A
   tape write that fails, for disk space or any other cause, is recorded as a gap with
   its cause, and the recorder runs again at the next interval.
8. Rate limits. Measure the request rate the recorder uses against the account's limit
   and record both as a fact. On a 429, stop that batch, count a gap, and do not retry
   inside the interval.

Out of scope: history ingest and cleaning (2c2), simulation (3d), purge (6h).

Tests: real Postgres (the Step 0c harness) and recorded fixtures (G49). A truncation
test (an earlier as_of reads byte-identical after later rows arrive); a
future-poisoning test (a planted later row is never returned); a gap test per cause;
an IBKR-tagged row refused; dropping the THETADATA partition on a copy leaves the other
classes readable and the ledger chain verifying; one failing batch counted while the
rest are recorded; a recorded 429 stops its batch with no retry and counts a gap; a
failed write (injected disk-full error) recorded as a gap with cause disk while the
next interval records; a tape_and_history row without a retention block refuses the
write; a schema test that no price column is a float; the expiry-day forward taken
from the expiring series; a paper tape row not readable by the live binding, and the
reverse.

Deliver per the Definition of done. This step is Significant (schema migration, a new
egress path, and apps/worker, a soak-frozen component): the pull request carries a
rollback plan and a risk assessment.
```

**Hardening.**
- [ ] A row with licence `IBKR`, or with an IBKR `src`, is refused by the tape writer and the refusal is recorded.
- [ ] `py/collector` importing `ib_async` or `py/broker_ibkr` fails the guard test; a mutation test adds the import.
- [ ] A read at an earlier `as_of` is byte-identical before and after later rows arrive (truncation test).
- [ ] A planted row with `receipt_time` after `as_of` is never returned (future-poisoning test).
- [ ] A missing interval for a needed leg makes the candidate `unsettleable` with reason `gap` and is counted; nothing back-fills it.
- [ ] A leg whose source has no cleared `tape_and_history` row makes the candidate `unsettleable` with reason `licence`, and is counted.
- [ ] One failing batch does not stop the pass, and the failure is counted in the day's report.
- [ ] Dropping one licence partition leaves the other classes readable and the ledger chain verifying.
- [ ] Every `tape_and_history` row in the register carries a retention block.
- [ ] A tape write that fails for disk space is a gap with cause `disk` in the gap report, and the next interval still records; nothing back-fills it.
- [ ] A 429 from the feed stops that batch without a retry inside the interval and counts a gap.
- [ ] No tape column holding a price is a float; a schema test reads the column types (G1).
- [ ] The expiry-day forward is computed from the series expiring that day; a test with a later expiry's forward shows it is not used for the check.
- [ ] Every retention block cites its clause, and a `tape_and_history` row without one refuses the write.
- [ ] A paper tape row is never read by the live binding, and the reverse.
- [ ] The expiring XSP series on a half day stops recording at `xsp_expiring_halfday_close`; a missing key refuses to start the recorder (G12).

**Exit.** The tape records every leg of every candidate at the 5-minute cadence from a
cleared source, with a daily gap report, and an as-of read never returns a later value.

### Step 2d — Settlement, strike, tick and fee tables

**Goal.** After this step every fact about a contract that a price, an order or a
settlement depends on is read from one place, with its source and date: how each root
settles, its strike interval, the tick size of each venue and binding, the fee of each
venue and product, and the session table. A fact that is not known is marked unknown
and used as unknown. It is never filled with a guess.

**Depends on.** 2a.  **Change class.** Significant  **Open decisions.** OD-03 (ships
on its default; this step supplies the settlement facts it reads).

```text
You are implementing Step 2d of the granivan roadmap: Settlement, strike, tick and
fee tables.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (4.2, 4.3, 5.5, 6.3, 10, 16;
rules G1, G2, G11, G12, G16, G19, G49); docs/roadmap/00-decisions.md (D37, D39, D41;
OD-03, OD-60);
docs/roadmap/01-facts.md (MK-1, MK-2, MK-3, MK-4, MK-6, MK-7, MK-8, MK-9, MK-14, MK-17,
MK-18, MK-19, MK-24, IB-19, IB-32, IB-36, AL-11, AL-23); docs/roadmap/phases/phase-02-market-data.md
("Step 2d"); pandas_market_calendars CBOE_Index_Options (MIT; MK-24); and the code as
built: packages/core (ContractId, the session table reader of Step 1g0, the
trading-state machine), py/collector, the journal entry type, and the
CALENDAR_NOT_COVERED refusal.

Before you change anything, check that ContractId carries the multiplier, that the
session table of Step 1g0 covers 2026 and 2027 holidays and half days, that
CALENDAR_NOT_COVERED sets REDUCING, that alpaca-read exposes Alpaca's calendar endpoint,
and where Step 1c's candidate code computes cost_round_trip from its v0 Alpaca fee row.
If one differs, stop and report the difference.

0. Where the tables live. The settlement, tick and fee tables are PUBLIC: store them
   the way Step 1g0 stores the session table, as versioned canonical JSON with a
   content hash, committed, with one reader in packages/core and one in py/quant that
   share golden vectors. The strike grid carries a chain's licence class (see "Data and
   licences" below), so it is a Postgres table with a licence column, never a committed
   file. Record the file and table names in the implementation note; Step 3R reads
   them.

1. Settlement table, one row per root: style, settlement (AM/PM, cash/physical),
   multiplier, the settlement value used, last trading time, and the holiday shift
   rule. XSP: European, cash, PM, multiplier USD 100, 1/10 of the official SPX close,
   expiring series to 16:00 ET (MK-1). XSP's expiring-series close on a half day is
   unknown: the row reads 13:00 ET, SPXW's rule (MK-3), marked "assumed" until a fact
   records XSP's own close; the earlier time is the safe one. Step 2c measures it from
   the last quote time of the expiring XSP series on past half days in the history; if
   no past half day is covered, a probe on the next half day (2026-12-24, then
   2027-11-26; MK-17, MK-18) records it. Either way it is a fact file. SPX
   monthly: AM, SET, last trade the prior business day, multiplier USD 100, MK-2. SPXW:
   PM, official close, expiring series to 16:00 ET (13:00 on a half day), MK-3; it is
   the row OD-60's default proxy would use on paper. SPXO: listed by the broker, live
   dates unknown (MK-4); a strategy that names it
   is refused until a fact records its listing. Holiday shift per MK-19. A root with a
   corporate action that changed its deliverable (MK-14) is refused with its reason;
   index roots have none, ETF roots are checked against the contract's deliverable. A
   contract whose multiplier or deliverable differs from its root's row is refused for
   entries with its reason (G2). Expiry days per root come from the listed chain, never
   from a weekday rule: Cboe lists Monday and Wednesday expirations for select stocks
   and ETFs (MK-6). Regular hours only: no quote outside the session table's regular
   session is used, even where Cboe runs extended sessions for a class (MK-9).
   Broker expiry-day windows, one row per (broker, product), each with its fact and
   marked as an upper bound where the fact says so: IBKR may liquidate expiring
   positions from about 2 hours before the close (IB-19); Alpaca rejects opening orders
   on contracts expiring today after 15:15 or 15:30 ET and may auto-liquidate from about
   15:30 or 15:45 ET (AL-11, written for the Broker API, so unconfirmed for this
   account). Step 4f's expiry calendar reads these rows; this step only stores them.
2. Strike intervals. Measure the strike grid per root and expiry from the decision feed
   chain and store it with its date, summarised per DTE bucket for XSP (the intervals
   are unverified until measured here). Never assume an interval.
3. Tick table, one row per (venue, binding, product, price band, order type simple or
   complex), from MK-7 for Cboe and from each broker for what it accepts. Complex-order
   increments are their own rows: a Cboe complex order prices in 0.01 or greater, and
   an SPX complex order (except box or roll) in 0.05 or greater (MK-7). The IBKR paper row stays "unverified" until the
   Step 5a0 paper probe records a fact (IB-32 says paper has no penny trading for US
   options). Add a paper_artifact field to the journal entry: a paper fill that a live
   venue would not give (a sub-tick price, a combo paper refuses) is flagged, not used
   as evidence.
4. Fee table, one row per (venue, product): broker commission and pass-through exchange
   fees, with a source URL and a reading date. IBKR from IB-36 (0.65 / 0.50 / 0.25 per
   contract by premium band, judged per leg, USD 1.00 minimum per order; exchange,
   clearing and regulatory fees on top are unknown). Alpaca from AL-23 (0.50 per
   contract plus the pass-through Cboe fee: XSP USD 0 below 10 contracts, else USD
   0.07). Amounts are Money in minor units with currency (G1). A fee with no primary
   source is stored as unknown with an upper bound, a config key with no code default
   (G12). The simulator of Step 3d reads the same table. The cost function in py/quant
   reads this table and replaces Step 1c's v0
   Alpaca fee row: it reports a range (fee at 0 and at the bound), never a single
   number, and a candidate's cost_round_trip is set at the upper bound. The COST_DRAG
   check is built in Step 4b2 and reads cost_round_trip, so it gets the upper bound
   without further work; this step does not build COST_DRAG. An unknown fee with no
   bound set never prices as 0: the generator emits no candidate that needs it and
   records the skip in the cycle with reason fee_unknown_no_bound, so no entry can
   follow.
5. Sessions. Test the half-day close (13:00 ET) on fixtures. Each trading day, the
   collector reads Alpaca's calendar endpoint through alpaca-read (the worker's zone
   cannot reach alpaca-read, §3.2) and stores it as a PUBLIC record; the worker
   compares it with the session table and holds the trigger (§5.5). That endpoint
   describes the equity market, so compare only what it can answer: which days trade
   and which days close early. A failed or missing calendar read for the day is a
   disagreement. Never compare its 16:00 close with XSP's 16:15, or
   every day reads as a disagreement. A disagreement on today or the next 10 trading
   days sets REDUCING with CALENDAR_NOT_COVERED and names the day. The IBKR liquidHours
   probe is a manual paper probe after OA-1 and OA-2, recorded as a fact (the hours IBKR
   states for XSP, read for our own trading at IBKR; only the agree or disagree result
   leaves the src=ibkr partition, D39); wiring it into the daily check belongs to
   Phase 5.
6. Freshness of cached facts. Each fact carries fetched_at and a max_age from config
   (no code default; the reference is inflect-compliance
   src/lib/agentic/a2a/card-cache.ts, read only, with the age a config key rather than
   its fixed 15 minutes). An older fact is treated as unknown for a new entry; an exit never
   waits for a fact (G11).

Data and licences: settlement, tick, fee and calendar facts are PUBLIC (exchange and
broker documents). The strike grid read from a chain carries the licence class of that
chain and may be used only for the uses its register row clears. Nothing here comes
from IBKR market data.

Tests: golden tests for every settlement row; a holiday-shift test for each 2026 and
2027 holiday that lands on an expiry; a tick test per band edge (2.99, 3.00, 3.01); a
fee test per IB-36 band edge and the per-order minimum; a test that an unknown fee
yields a range and that the candidate's cost_round_trip equals its upper bound; a test
that an unknown fee with no bound yields no candidate and records
fee_unknown_no_bound; a wrong-multiplier contract refused; a calendar test where
Alpaca's 16:00 close does not disagree with XSP's 16:15; a calendar-disagreement test
that sets REDUCING; a failed calendar read that sets REDUCING; a half-day test on a
fixture built for 2026-11-27 (its session-table row and quotes of the expiring XSP
series); a paper_artifact test with a sub-tick paper fill; the TypeScript and Python
readers agree on every golden vector. CI uses recorded or built fixtures only, never a
vendor call (G49).

Deliver per the Definition of done. This step is Significant (it changes packages/core,
a soak-frozen component, and the facts every price depends on): the pull request
carries a rollback plan and a risk assessment.
```

**Hardening.**
- [ ] Every settlement row cites a fact id; a row without one fails a test.
- [ ] A root whose deliverable changed is refused with its reason, not traded.
- [ ] The strike grid is read from a chain with a date; no code holds a fixed interval.
- [ ] Tick band edges at 2.99, 3.00 and 3.01 price to the right tick per venue and binding.
- [ ] Complex-order increments are separate rows: a combination limit is checked against the complex row, an SPX complex limit at 0.05 (MK-7).
- [ ] Each broker expiry-day window row (IB-19, AL-11) cites its fact and is marked an upper bound where the fact says so.
- [ ] An expiry date is taken from the listed chain; a test with a Monday or Wednesday expiry (MK-6) reads it, and no code holds a weekday rule.
- [ ] The IBKR paper tick row reads "unverified" until a 5a0 fact exists.
- [ ] A sub-tick paper fill is flagged `paper_artifact` and excluded from evidence.
- [ ] An unknown fee gives a range, and the candidate's `cost_round_trip` (which Step 4b2's COST_DRAG reads) uses its upper bound.
- [ ] A session-table disagreement with the broker calendar, or a failed calendar read, sets REDUCING with `CALENDAR_NOT_COVERED`.
- [ ] An expired cached fact is unknown for an entry and never delays an exit.
- [ ] XSP's half-day close reads 13:00 ET "assumed" until a fact records it; a test on a fixture built for 2026-11-27 shows the settlement row's last trading time for the expiring series is 13:00 (the tape's own half-day stop is tested in 2b).
- [ ] A contract whose multiplier or deliverable differs from its root's row is refused for entries.
- [ ] An unknown fee with no upper bound configured yields no candidate, recorded `fee_unknown_no_bound`; it never prices as 0.
- [ ] The strike grid is stored in the database with its chain's licence class and appears in no committed file.
- [ ] The daily Alpaca calendar check compares trading days and early closes only; a normal XSP day does not set REDUCING.
- [ ] No IBKR hours value is stored outside the `src=ibkr` partition; only the agree or disagree result is.

**Exit.** Settlement, strike, tick, fee and session facts are read from one place with
sources, unknowns are explicit, and a calendar disagreement sets REDUCING.


### Step 2c — XSP coverage, liquidity and cost report

**Goal.** After this step the owner holds measured answers to two questions. First:
how far back does usable XSP history go at ThetaData, and does the parity forward
reproduce SPX well enough to settle on? Second: can a small account trade XSP credit
spreads at all, after fees and spread? For each expiry bucket, delta band, width and
entry window the report gives the natural width, the credit after fees, whether
COST_DRAG would refuse, and the smallest account that can hold one lot. Every figure
names its sample.

**Depends on.** 2b, 2d.  **Change class.** Standard  **Open decisions.** OD-50 (the
THETADATA backtest and tape rows must be signed before history is read); OD-03 (settled here);
OD-47 (fed here, answered by the owner before 3c).

```text
You are implementing Step 2c of the granivan roadmap: XSP coverage, liquidity and cost
report.

Do not start until the owner has answered OD-50 for the THETADATA backtest_and_research
use and the THETADATA tape_and_history use (the raw bytes go to vendor_blob), and
deploy/licences.yaml holds a cleared row for each with its owner-signed ledger record
(a vendor answer from OA-6 or a TERMS_READING_ACCEPTED reading, DT-19).

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (6.3, 6.5, 16, 17; rules G1, G2,
G12, G16, G17, G19, G29, G43, G49); docs/roadmap/00-decisions.md (D37, D41; OD-03,
OD-31, OD-47, OD-50); docs/roadmap/01-facts.md (MK-1, MK-3, MK-7, MK-17, MK-18, MK-21,
IB-36, AL-23, DV-4, DV-5, DV-6, DV-7, DV-8, DV-9, DT-13, DT-14, DT-15, DT-16, DT-17, DT-19);
docs/roadmap/phases/phase-02-market-data.md ("Step 2c", "Ported
from"); ThetaData's own Terminal v3 REST documentation; this file's "Ported from" rows
for 2c
(ThetaDataDx is read only, never a dependency, DV-9); and the code as built:
the fee and tick tables of 2d, the cost function of 2d in py/quant, the parity forward
of 2a, cleared_fields, vendor_blob, and the THETADATA adapter and concurrency key of 2a.

Before you change anything, check that the cost function returns a range for an
unknown fee and gives no price for one with no bound, that section 6.3 states COST_DRAG
as total costs both ways (commissions and fees from the fee table, plus expected slippage) above
cost_drag_ratio × credit, and that both THETADATA register rows are signed. If one
differs, stop and report the difference. Section 6.3 does not define expected
slippage. This report uses two half-widths of the combination at entry (entry and
exit), so COST_DRAG refuses when cost_round_trip + 2 × half_spread_at_entry >
cost_drag_ratio × mid credit. State this in the report: Step 4b2 must use the same
definition or the report is re-run.

0. Where the code lives. The read path and the report are Python in py/collector
   (for example a reports module beside the adapters), run by hand on the host. The
   parity forward is imported from py/quant as a package (no network call, no change
   to py/quant). The cleaning gates are not built here (2c2 builds them in py/quant);
   this report drops a quote only by the rule in item 2 and counts each drop by reason.

1. Source. Read ThetaData history only through the official Terminal v3 REST in the
   DATA zone (py/collector), never its MCP server (DV-8), through the egress proxy
   (G29), at no more than the shared concurrency key of 2a (at most 4, DV-5). Pin the
   request parameters so a pull is reproducible.
   A paged read has one completion, as a type: an unfinished pull is never reported
   complete. On a 429 or busy answer, back off and resume from the last completed
   page. Raw responses
   go to vendor_blob with licence THETADATA (G43). The throttle handling and the
   host allowlist follow the pattern of inflect-compliance
   src/app-layer/integrations/http-resilience.ts, allowed-host.ts and bounded-fetch.ts
   (rebuilt in Python without their vendor host lists and metrics; never imported by
   an order path).
2. Coverage (DV-7, OA-6 T-D6). Per root (XSP, and SPX as the reference index), record
   the first date with option NBBO quotes, the first date with usable XSP quotes at the
   entry windows, and the days missing inside that range. A quote is usable when both
   sides are present, are not a sentinel, and ask > bid (a crossed or locked quote is
   dropped). A day is usable when, at both entry windows, at least one XSP expiry in
   DTE 21 to 45 has usable quotes on at least the forward's minimum pair count of 2a.
   State this rule in the report. Record these as facts, including the longest usable
   XSP window in years. Also record, for every half day in the window, the last quote
   time of the XSP series expiring that day: this is the fact Step 2d waits for. List
   the past half days with the same pinned pandas_market_calendars CBOE_Index_Options
   calendar the Step 1g0 generator uses (MK-17, MK-18, MK-24), read only.
3. Parity check (OD-03). Where both exist, compare the parity forward at 15:59 ET,
   computed from the series expiring that day (a later expiry carries cost of carry),
   with the official SPX close ÷ 10 from a named PUBLIC source, and with the ThetaData
   index plan if subscribed. Report the gap distribution per year, the share of expiry
   days above 0.05 index points (those days are unsettleable), and whether the parity
   forward holds before 2022-01-01. Record the measurement as a fact. Write
   docs/decisions/OD-03.md with the answer the measurement supports; the owner confirms
   it in the pull request.
4. Grid. XSP only. DTE 21 to 45 in weekly buckets; the bucket edges are a report
   parameter. Short-leg delta 0.10 to 0.30 in 0.05 bands, using ThetaData's delta with
   its model parameters recorded. Widths 1, 2, 3 and 5 points, never narrower than the
   strike interval listed in that day's historical chain (the 2d measurement covers
   today's chain only). Entry windows 10:15 and 14:30 ET (10:15 and 11:30 on a 13:00
   close, OD-31). Put and call credit verticals and the 1-wide iron condor. The
   combination's natural width is the sum of its legs' NBBO widths; OPRA NBBO carries no
   complex order book, which can be tighter, so the report states that its widths are an
   upper bound.
5. Sample. At least the most recent 250 trading days inside the usable window. If the
   usable window is shorter, the report says so, uses what exists, and marks the OD-47
   input provisional. The minimum count per cell is a report parameter stated in the
   report. The report states the window and every excluded day with its reason.
6. Per cell: count; median and p90 natural width of the combination; median mid
   credit; credit after fees per venue (IB-36, AL-23); whether COST_DRAG refuses at
   cost_drag_ratio 0.5 (D41), with expected slippage equal to two half-widths as in
   section 6.3; the share of samples it would refuse; max loss per lot, computed with
   the multiplier from the settlement table (USD 100, MK-1, G2): a vertical's width ×
   100 − credit, a 1-wide condor's larger side × 100 − total credit; and the one-lot
   floor: NLV above max loss / 0.02 (D37 allows the lot only when max loss is under 2%
   of NLV). Commissions per IB-36 are judged per leg by premium band, with the USD 1.00
   per-order minimum. All money is decimal.Decimal minor units with currency, never a
   float (G1). An unknown fee shows at 0 and at its configured bound; with no bound the
   cell reads "fee unknown", never a figure.
7. OD-47 input. For each cell, the share of samples that pass COST_DRAG, and the
   smallest NLV at which the D37 floor admits it. State the smallest NLV at which at
   least one cell passes COST_DRAG in more than half its samples, beside the full
   table. The owner answers OD-47 from this; the report does not. Step 3c may not
   start without this report (it gates 3c).
   The report records every licence class it used (THETADATA for quotes, PUBLIC for
   the SPX close and the fee and settlement tables).
8. Where it lives. Every figure computed from quotes (widths, credits, pass shares,
   max losses, floors, parity gaps) derives from THETADATA data (DT-14, DT-15, DT-16):
   it stays on the host, tagged THETADATA, as a report artefact in vendor_blob
   referenced by a ledger record, so this step adds no table (a schema migration would
   make it Significant). git is off-site, and §16 clears no off-site copy of THETADATA
   (DT-14 forbids disclosure to a third party), so nothing derived from a quote is
   committed. docs/reports/xsp-cost-<date>.md holds only the parameters, the coverage
   facts (dates and day counts), the counts of unsettleable days, the yes or no
   verdicts, and the ledger hash of the full report. The owner reads the full report on
   the host. The floor the owner chooses for OD-47 is the owner's decision, recorded in
   docs/decisions/OD-47.md.

Data and licences: THETADATA may be used for backtest_and_research once its row is
signed. It may not feed a decision, a model input or anyone but the owner (DT-13,
DT-17). ALPACA_MSA and IBKR data are not used. The SPX close is PUBLIC.

Tests on recorded Terminal responses (G49): single completion, throttle resume,
delta-band assignment at band edges, COST_DRAG on hand-computed cases, the one-lot
floor (strictly under 2%, at the edge), max loss with the multiplier, the fee range,
an unknown fee with no bound, the IB-36 per-leg band and per-order minimum, the
parity gap rule at 0.05, the expiry-day forward taken from the expiring series, the
concurrency cap, the usable-quote and usable-day rule on a fixture with a crossed, a
locked and a one-sided quote, the refusal to run while either THETADATA row lacks a
verifying signed record, a cell under the minimum count reading "no sample", and the
guard test that scans docs/reports/, docs/facts/ and docs/decisions/ for a figure the
report computed from a quote.

Deliver per the Definition of done. This step is Standard (a report and a read path in
py/collector; no order path, no new table and no soak-frozen component changes). If
the build needs a table or a change to py/quant, stop: the step becomes Significant
and the owner reclassifies it.
```

**Hardening.**
- [ ] The report refuses to run while the THETADATA `backtest_and_research` row is unsigned.
- [ ] History is read only through Terminal v3 REST; a guard test finds no other ThetaData client and no ThetaDataDx dependency.
- [ ] An unfinished pull is never reported complete; a test cuts the last page.
- [ ] A throttled pull resumes from the last completed page and loses none.
- [ ] COST_DRAG matches three hand-computed cases: below, on and above the line.
- [ ] A cell under the minimum count reads "no sample", never a number.
- [ ] Unknown fees appear as two columns, at 0 and at the bound.
- [ ] A parity gap above 0.05 points marks the day unsettleable in the report.
- [ ] No figure derived from a THETADATA quote is committed; a guard test scans `docs/reports/`, `docs/facts/` and `docs/decisions/` for the report's figures.
- [ ] The report refuses to run while either THETADATA row (`backtest_and_research`, `tape_and_history`) lacks a verifying signed record.
- [ ] Max loss uses the multiplier; a mutation that drops it fails a hand-computed case (G2).
- [ ] The one-lot floor at exactly 2% of NLV is refused; one cent above passes (D37).
- [ ] The report states its slippage definition (two half-widths) and that widths from leg NBBO are an upper bound.
- [ ] The half-day last-quote times of the expiring XSP series are recorded as a fact, or the report says no past half day is covered.
- [ ] No ThetaData request runs above the concurrency key (at most 4, DV-5).
- [ ] The usable-quote and usable-day rule is stated in the report; a crossed, locked or one-sided quote is dropped and counted by reason.
- [ ] The report names every licence class it used.

**Exit.** XSP coverage per root, the parity check and the one-lot floor are recorded
facts, OD-03 is settled, and the owner has the input for OD-47.

### Step 2c2 — Full history ingest and cleaning

**Goal.** After this step the full usable XSP history that 2c measured sits in
granivan's store at the tape's 5-minute resolution, cleaned by named gates, tagged
THETADATA, and readable as of any time. The simulator (3d) reads it. A bad print is
refused with its reason, never smoothed over.

**Depends on.** 2c, 7H-evidence.  **Change class.** Significant  **Open decisions.**
OD-50 (THETADATA backtest row, signed before 2c), OD-03 (as settled in 2c); OA-6
(its answer, or the signed reading that stands in for it, covers bulk history storage,
T-D4).

```text
You are implementing Step 2c2 of the granivan roadmap: Full history ingest and
cleaning.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (5.5, 6.5, 16, 17, 18.3; rules G1, G2,
G16, G17, G19, G29, G42, G43, G49); docs/roadmap/00-decisions.md (OD-03, OD-50; OA-6);
docs/roadmap/01-facts.md (MK-1, MK-19, DV-5, DV-7, DV-9, DT-14, DT-15, DT-16, DT-19); the 2c report and its
coverage facts; docs/roadmap/phases/phase-02-market-data.md ("Step 2c2", "Ported
from"); lambdaclass/options_portfolio_backtester options_portfolio_backtester/data/
cleaning.py (MIT); and the code as built: the 2c read path, the tape tables and
read_tape of 2b, vendor_blob, py/quant (the parity forward).

Before you change anything, check that 7H-evidence has closed, that the 2c coverage
facts exist, that the THETADATA backtest and tape rows are still signed and verify, and
that read_tape refuses
an as_of later than its watermark. If one differs, stop and report the difference.

This step runs during the soak. It changes py/quant, a soak-frozen component (G42), so
merging it restarts the soak segment. Merge it early in the soak, in one pull request,
not in pieces.

1. Ingest. Pull the usable XSP window from 2c through the same Terminal v3 REST read
   path, at 5-minute resolution over regular hours, into vendor_blob and the THETADATA
   history partition, at no more than the shared ThetaData concurrency key (at most 4,
   DV-5), with the throttle handling and host allowlist 2c built. If OA-6 has answered
   T-D4 (archiving and local storage) with a no, stop and ask the owner. Prices are minor units with currency, never a float (G1). The pull is
   resumable by day; a day is complete only when every interval is present or recorded
   as missing with its cause.
2. Disk. The 80% level of section 18.3 sets REDUCING for the whole host (§5.5), which
   would stop entries on the soak's paper stack, so the ingest must never reach it.
   Before the first day, project the ingest's size from the 2c coverage and the bytes
   per day measured on the first days, and refuse to start if the projection takes the
   disk past 70% (the PUSH level). Read the disk level before each day; at 70% stop the
   ingest and record where it stopped. The 70% PUSH itself is the heartbeat's; this
   step adds no new alert tier.
3. Cleaning gates in py/quant, copied from cleaning.py with its MIT licence header kept
   and a changed-file mark: crossed or locked markets, zero or flat prints, foreign
   roots, impossible time value (below intrinsic or above the width), and expiration
   conventions (the holiday shifts of 2d). Each refused row keeps its payload_ref and a
   reason code; refusals are counted per day and per gate. A row whose multiplier is not
   the root's (USD 100 for XSP, MK-1) is refused with its own code (G2).
4. Settlement. Each historical expiry settles on the official SPX close ÷ 10 (PUBLIC)
   only if the series was PM-settled and cash-settled on that date; a historical series
   whose settlement style differs from today's XSP row, or whose expiry date breaks the
   holiday shift rule (MK-19), is refused with a reason, never settled at the PM close.
   The parity forward is checked against it as in 2c; a gap above 0.05 index points
   makes the day unsettleable for the simulator.
5. As-of. History rows carry the vendor's event_time and an ingest receipt_time. The
   simulator reads history as of event_time; a guard test proves a read never returns a
   row with event_time after as_of.
6. Tags. Every row and every derived figure carries licence THETADATA and use
   backtest_and_research. The derived figures this step stores are the per-day
   cleaning counts and the per-expiry parity check of item 4; each keeps the
   payload_refs of its source rows. A purge of the THETADATA partition (Step 6h) must
   leave them reporting unreplayable: licence_purged, never silently empty. Step 6h
   does not exist yet, so the test drops the partition on a copy.

The ingest runs in py/collector and applies the gates and the parity forward by
importing py/quant as a package, as Steps 2b and 2c do.

Data and licences: THETADATA, cleared for backtest_and_research only. It may not reach
a decision snapshot, a model input or a training set, and nothing leaves the owner's
host (DT-14, DT-17).

Out of scope: the simulator (3d), purge execution (6h).

Tests: gate tests on known bad prints (one fixture per gate, each refused with its
code); a resume test that stops mid-day and continues with no duplicate and no gap; a
disk-stop test at 70% and a refusal to start on a projection past 70%; a
wrong-multiplier row refused; a series of another settlement style refused; an expiry
date that breaks the holiday shift rule refused; an as-of test with a planted future
row; a parity gap above 0.05 points marking the day unsettleable; the concurrency cap;
a partition drop on a copy that shows the derived figures report licence_purged. CI
uses recorded fixtures only (G49).

Deliver per the Definition of done. This step is Significant (it changes py/quant, a
soak-frozen component, and adds bulk storage): the pull request carries a rollback
plan and a risk assessment, and states that merging restarts the soak segment.
```

**Hardening.**
- [ ] The pull request states that it restarts the soak segment, and the soak log records the restart.
- [ ] Each cleaning gate refuses its known bad print with its own reason code.
- [ ] The copied `cleaning.py` keeps its MIT header and a changed-file mark.
- [ ] A stopped ingest resumes with no duplicate row and no unrecorded gap.
- [ ] At 70% disk the ingest stops and records where; it never brings the host to the 80% REDUCING level.
- [ ] The ingest refuses to start when its projected size would take the disk past 70%.
- [ ] A historical series of another settlement style, or a wrong multiplier, is refused, never settled at the PM close.
- [ ] No ingest request runs above the ThetaData concurrency key (at most 4, DV-5).
- [ ] A row with `event_time` after `as_of` is never returned.
- [ ] A day whose parity gap is above 0.05 points is unsettleable.
- [ ] After a THETADATA purge on a copy, derived results report `licence_purged`.

**Exit.** The usable XSP history is stored, cleaned and readable as of any time, with
refusals counted per gate and every row tagged THETADATA.

### Step 2e — Risk events and news flags

**Goal.** After this step granivan knows the scheduled events that move the index
(FOMC statements, CPI releases, jobs reports) and market-wide halts, as typed records
with sources. No new entry is sent inside a blackout, and an exit is never blocked by
one. News reaches the system only as typed flags, never as text a model or a rule
reads.

**Depends on.** 2a, 7H-evidence.  **Change class.** Significant  **Open decisions.**
OD-30 (ships on its default: risk-event flags only); OD-31 (ships on its default: no
entry from 30 minutes before to 90 minutes after); OD-57 (ships on its default:
Alpaca's MCP server is not mounted); OD-101 (ships on its default: the quarterly
expiry is a flag, not a gate).

```text
You are implementing Step 2e of the granivan roadmap: Risk events and news flags.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (4.3, 5.3, 5.5, 6, 7, 16, 17;
rules G3, G5, G6, G7, G11, G12, G13, G16, G19, G21, G42, G49);
docs/roadmap/00-decisions.md (OD-30, OD-31, OD-57, OD-101; OA-14 A2);
docs/roadmap/01-facts.md (MK-15, MK-16, MK-17, MK-18, AL-27, DT-10);
docs/roadmap/phases/phase-02-market-data.md ("Step 2e"); and the code as built: the
risk-event hook of 1g, the worker's entry window, services/validator and its refusal
codes (EVENT_BLACKOUT, CALENDAR_NOT_COVERED), the trading-state machine.

Before you change anything, check that 7H-evidence has closed, that EVENT_BLACKOUT
exists as a refusal code, that the 1g risk-event hook is present and empty, and that
exits do not pass through the entry checks. If one differs, stop and report the
difference.

This step runs during the soak. It changes apps/worker and services/validator, both
soak-frozen (G42), so merging it restarts the soak segment. Merge it as one pull
request.

1. Risk-event calendar. A table of typed events: kind (FOMC_STATEMENT, CPI_RELEASE,
   JOBS_REPORT, MARKET_HALT), scheduled time in ET, source URL and the date it was read.
   Fill it from the publishers' own calendars (Federal Reserve for FOMC statements, BLS
   for CPI and the jobs report) for the current and next year. A collector job in
   py/collector fetches the published schedule pages through the egress proxy; add
   only those publishers' hosts to the DATA-zone allowlist (G29). A page that does not
   parse adds no rows and is recorded as a failure, so coverage (item 2) runs out
   rather than a wrong row being written. Text taken from a publisher's page (an event
   title) is stored only after the plain-text sanitiser, lifted from inflect-compliance
   src/lib/security/sanitize.ts (decode entities, then strip, repeated until nothing
   changes; drop sanitizePolicyContent and the rich-text allowlist). It is not a
   prompt-injection defence, and no model reads it in this phase. If a publisher's
   page cannot be fetched or
   parsed at all, stop and ask the owner whether rows may be entered by a host-console
   command from the publisher's page, each with its URL and read date. Licence class
   PUBLIC. A row without a source is refused.
2. Coverage. The calendar states the last date it covers. If today or the next 10
   trading days are not covered, set REDUCING with CALENDAR_NOT_COVERED and a detail
   field naming the risk-event calendar, so it is told apart from the session table.
3. Blackout. From 30 minutes before to 90 minutes after each scheduled event (OD-31),
   the worker generates no entry candidate. The validator checks the same window
   independently and refuses an entry with EVENT_BLACKOUT, so a worker bug cannot send
   one. Both read one table; the window lengths are config keys with no code default.
4. Market-wide halts (MK-15). A halt is a typed event recorded when the feed reports
   it. First record as a fact whether the decision feed reports a market-wide halt at
   all; if it does not, a halt shows only as quotes that stop updating, and the
   stale-data trigger of 2a (REDUCING) is the detection: say so in the fact file. During
   a halt no entry is sent; after it, entries stay refused until the halt's end plus
   the blackout tail. The refusal gets its own stable code, added to §6.3.1 in this
   pull request (G13); EVENT_BLACKOUT keeps its meaning. A halt never blocks an exit
   (G11): the exit follows the existing exit path, and if no fresh VenueQuote exists the
   existing EXIT_NO_VENUE_QUOTE incident applies (PAGE; the profit-take stays). Record
   the Level 3 resumption rule as a fact from the rule filing.
5. News. News reaches the system only as typed flags (for example EARNINGS_DATE,
   INDEX_REBALANCE) with a source and a time. Earnings flags for single stocks are
   not built here: they come with single-stock trading (Phase 16). Raw text is stored
   local_only, passes the same sanitiser at write time, is never
   placed in a snapshot, a prompt or a log line, and never decides anything. No Alpaca
   news source is enabled until OA-14 A2 is answered.
5a. Quarterly expiry (OD-101). Add the kinds QUARTERLY_EXPIRY and POST_QUARTERLY_EXPIRY,
   written from the session table's flags (Step 1g0), never fetched and never derived
   here (G3). Each is a typed flag on every snapshot and cycle record of its day. On the
   OD-101 default it refuses nothing; if the owner chose (b) or (c), entries in that
   window are refused with EVENT_BLACKOUT and a detail naming the kind, by the worker
   and the validator alike, and exits are never blocked (G11).
6. No Alpaca MCP server (OD-57, AL-27, DT-10). A guard test fails if any process
   configuration mounts alpacahq/alpaca-mcp-server or depends on its package.

Order path: this step adds refusals, not a sender. Orders stay limit orders only (G5),
sent by the one executor, journalled before send (G6). An UNKNOWN order is never
retried (G7). Exits are never blocked by a blackout, a halt flag or an uncovered
calendar: they follow the existing exit path and price from the VenueQuote (G11). Every
failure here fails closed for entries. The trading state this step sets is REDUCING,
for an uncovered calendar only; nothing here sets HALTED (§5.3).

Data and licences: the calendar and halt records are PUBLIC. News flags carry the
licence class of their source, and none is enabled yet.

Tests: a blackout test on a recorded FOMC day (entries refused at the window edges,
allowed one minute outside); a test that an exit inside a blackout is sent; a test
that an exit during a halt is not blocked by the halt flag; a halt refused with its own
code, not EVENT_BLACKOUT; a validator test that refuses an entry the worker was forced to generate; a coverage
test that sets REDUCING; a halt test; a test that raw news text never reaches a
snapshot or a log; the MCP guard test with a planted config; a risk-event row without
a source refused; a recorded publisher page that does not parse adds no row; a
recorded page with encoded markup stored as plain text after the sanitiser; a missing
blackout window key refuses entries (G12); no Alpaca news source enabled while OA-14
A2 is open; a quarterly expiry day and its next trading day carry their flags, and on
the OD-101 default an entry on either is not refused. Recorded fixtures only (G49).

Deliver per the Definition of done. This step is Significant (it changes
services/validator and apps/worker, both soak-frozen, and adds a refusal on the entry
path): the pull request carries a rollback plan and a risk assessment, and states
that merging restarts the soak segment.
```

**Hardening.**
- [ ] An entry inside a blackout is refused by the validator with `EVENT_BLACKOUT` even when the worker generates it.
- [ ] An exit inside a blackout or a halt is sent and priced from the VenueQuote; nothing in this step blocks an exit.
- [ ] Whether the feed reports a market-wide halt is a fact file; if it does not, the stale-data trigger is named as the detection.
- [ ] An entry during a halt is refused with its own new code in §6.3.1, not `EVENT_BLACKOUT`.
- [ ] No trigger in this step sets HALTED.
- [ ] Blackout edges are exact: refused at minus 30 and plus 90 minutes, allowed one minute outside.
- [ ] A risk-event row without a source is refused.
- [ ] An uncovered risk-event calendar sets REDUCING with `CALENDAR_NOT_COVERED` and a detail naming it.
- [ ] Raw news text never appears in a snapshot, a prompt or a log line.
- [ ] Text from a publisher's page is stored only after the plain-text sanitiser; a recorded page with encoded markup is stored as plain text.
- [ ] No Alpaca news source is enabled while OA-14 A2 is open.
- [ ] A planted mount of the Alpaca MCP server fails the guard test.
- [ ] The pull request states that it restarts the soak segment.
- [ ] QUARTERLY_EXPIRY and POST_QUARTERLY_EXPIRY flags come from the session table and appear on every snapshot of their day; what they refuse follows OD-101.

**Exit.** Scheduled risk events and halts are typed, sourced records, entries are
refused inside a blackout by both worker and validator, and exits are never blocked.

### Step 2H-review — Hardening review of Phase 2

**Goal.** An adversarial review of the data layer, in two sittings. Sitting 1 covers
2a, 2b, 2d and 2c and must close before Phase 3 starts (3R depends on it). Sitting 2
covers 2c2 and 2e and must close before Step 13a. The review tries to make the data
layer lie: serve a future value, pass an IBKR value into the tape, call a stale chain
decision-grade, or report an unfinished read as complete.

**Depends on.** 2d, 2c (sitting 2: 2c2, 2e).  **Change class.** Significant
**Open decisions.** none.

```text
You are implementing Step 2H-review of the granivan roadmap: Hardening review of
Phase 2. Run sitting 1 now unless 2c2 and 2e have merged, in which case run sitting 2.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (4.3, 5.3, 5.5, 6.5, 16, 17, 18;
rules G1, G2, G3, G11, G12, G16, G17, G19, G39, G41, G43, G49); docs/roadmap/phases/phase-02-market-data.md (every
step's Hardening list and Exit); docs/hardening/phase-1.md; and the code as built for
the steps in this sitting.

Before you change anything, check that every step in this sitting has merged and its
Exit line is true on main. If one differs, stop and report the difference.

Part 1, sitting 1 (2a, 2b, 2d, 2c).
1. Look-ahead audit (G17). For read_tape and the snapshot builder, run a truncation
   test (results before and after later data arrive are byte-identical) and a
   future-poisoning test (a planted future row is never read). Plant a deliberately
   leaky read; the audit must fail on it, or the audit itself is broken.
2. Licence audit (G19). Plant an IBKR-tagged value in a tape write and in a snapshot
   field; both must be refused. Remove one register row on a copy; every use of that
   (class, use) must refuse with LICENCE_NOT_CLEARED. Edit a row to cleared in the file
   without a signed ledger record; it must read as no row. Scan docs/ for any figure
   derived from a THETADATA or Alpaca quote; there must be none (§16, off-site).
3. Vendor drift canaries. A scheduled job calls each feed's canary on recorded
   expectations (shape, sentinel values, field names) and fails when its expectations
   drift. A canary that did not run in its window fails too; CI never calls a vendor
   (G49), so canaries run on the host only.
4. Drills below, each run and recorded.
5. Every Hardening item of 2a, 2b, 2d and 2c is checked off with a link to its test,
   or reopened as a defect.

Part 2, sitting 2 (2c2, 2e).
1. Cleaning gates on the known bad prints, one per gate, each refused with its code.
2. Blackouts replayed on a recorded FOMC day: entries refused by both worker and
   validator, an exit sent inside the window. A recorded halt: entries refused with the
   halt code, an exit not blocked.
3. The history ingest stops at 70% disk and the host never reaches the 80% REDUCING
   level because of it.
4. Every Hardening item of 2c2 and 2e checked off or reopened.

Part 3, the report. Write docs/hardening/phase-2.md: what was attacked, what held,
what broke, each defect with its fix or its owner decision, and the drill records.
A defect found here is fixed in its own pull request before the sitting closes.

Order path: the drills that touch it confirm that orders stay limit orders only from
the one executor, sealed before send; that UNKNOWN is never retried; that exits are
never blocked; and that every data failure fails closed for entries and sets REDUCING.

Deliver per the Definition of done. This step is Significant (it may add tests and
fixes in soak-frozen components and records the evidence Phase 3 starts from): the
pull request carries a rollback plan and a risk assessment.
```

**Drills.**
- [ ] Feed outage: stop the decision feed on paper. The trading state goes to REDUCING, no entry is sent, and an open position's exit prices from the VenueQuote.
- [ ] Partial chain: drop half the strikes from a recorded chain. The snapshot is not decision-grade and names the missing fields.
- [ ] Clock skew: shift the collector container's clock by more than 1 s. The clock-skew trigger sets REDUCING (§5.5), and quote ages still read the database clock, so no quote reads fresh because of the shift. Then plant a quote whose vendor `event_time` is older than `quote_max_age_s` with a fresh `receipt_time`: it reads `stale`.
- [ ] Planted IBKR value: an IBKR-tagged field in a tape row and in a snapshot is refused by both writers.
- [ ] Register removal: a removed row refuses its use with `LICENCE_NOT_CLEARED`.
- [ ] Tape gap: kill the recorder for two intervals. The candidates are `unsettleable` with reason `gap`, and the gap report names the cause.
- [ ] Calendar disagreement: a fixture where the broker calendar differs sets REDUCING with `CALENDAR_NOT_COVERED`.
- [ ] Leaky read: the planted look-ahead read fails the audit.
- [ ] Unsigned register row: a row set to cleared in `deploy/licences.yaml` with no signed ledger record is refused `LICENCE_NOT_CLEARED`.
- [ ] Wrong multiplier: a recorded chain with one XSP contract at multiplier 10 makes that contract `unavailable`, and no candidate uses it.
- [ ] Binding mix: a paper snapshot handed to the live validator is refused, and the reverse.
- [ ] Unknown fee with no bound: no candidate needing it is generated, the skip is recorded `fee_unknown_no_bound`, and the fee never prices as 0. (COST_DRAG itself is built and tested in Step 4b2.)
- [ ] Expiry-day forward: on a recorded XSP expiry day the tape's 15:59 ET forward is taken from the expiring series, and the 2c parity check on a fixture where a later expiry's forward would pass and the expiring series' fails marks the day unsettleable.
- [ ] (Sitting 2) Blackout: an entry inside a recorded FOMC window is refused by the validator; an exit inside it is sent.
- [ ] (Sitting 2) Halt: during a recorded market-wide halt an entry is refused with the halt code and an exit is not blocked by the halt flag.
- [ ] (Sitting 2) Ingest disk stop: on a test volume the history ingest stops at 70% and records where it stopped.

**Exit.** docs/hardening/phase-2.md records sitting 1 with every drill run and every
defect closed (Phase 3 may start), and later sitting 2, closed before Step 13a.

### Step 2H-evidence — Operational evidence of Phase 2

**Goal.** Show, from running, that the data layer works day after day: the tape
records without unexplained gaps, the decision snapshot is decision-grade at the entry
windows, storage growth is known, and CI is stable.

**Depends on.** 2H-review (sitting 1).  **Change class.** Standard  **Open
decisions.** none.

```text
You are implementing Step 2H-evidence of the granivan roadmap: Operational evidence
of Phase 2.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (5.5, 16, 17, 18; rules G16,
G19, G49, G51);
docs/roadmap/phases/phase-02-market-data.md ("Step 2H-evidence"); docs/hardening/
phase-2.md (sitting 1); and the code as built: the gap report of 2b, the freshness
gauges of 2a, the disk metrics, the CI history.

Before you change anything, check that sitting 1 of 2H-review has closed and that the
paper stack has run the tape and the decision snapshot for at least 10 trading days
since. If one differs, stop and report the difference and how many days are
available.

Part 1, collect. For 10 consecutive trading days: the daily gap reports; the
decision-grade rate per feed and per entry window (20 windows per feed: 2 a day), as
n of N, with every miss named by its field and cause; every stale-data REDUCING and
its cause; the tape and history storage per licence class per day; by query, the count
of tape rows with licence IBKR or an IBKR src, of tape rows written without a register
row, of snapshots with plumbing_only=true on the paper stack that feeds the soak, and
of LICENCE_NOT_CLEARED refusals.

Part 2, judge. Every gap has a named cause. The decision-grade rate at the entry
windows is stated per feed; a miss without a cause is a defect, fixed before this step
closes. The IBKR-row count and the no-register-row count are 0; any other value is a
blocker. Every plumbing_only snapshot and every LICENCE_NOT_CLEARED refusal has a named
cause. Project storage for 12 months from the measured growth, plus the 2c2 ingest
size projected from the 2c coverage, and compare it with the disk levels of section
18.3: the projection must stay below 70% (the PUSH level), or the owner is told before
the soak with the date it would cross. Check the last 20 merges to main: each was green on its
first run, or each re-run is traced to a named flaky test with an issue (G51).

Every figure is computed by a script committed with this step, from the database and
the CI history, so the next phase can rerun it. Do not hand-type a figure. The
decision-grade rate counts only entry windows on trading days in the session table.

Part 3, record. Write the figures into docs/hardening/phase-2.md under "Operational
evidence", with the dates of the window. A merge during the window that changes
py/collector, the snapshot builder or the tape schema restarts the window.

Deliver per the Definition of done. This step is Standard (evidence and records; no
code path changes beyond fixes it reopens as their own steps).
```

**Operational evidence.**
- [ ] 10 consecutive trading days of tape, each with a gap report; every gap has a named cause.
- [ ] Decision-grade rate per feed and per entry window, with every miss named.
- [ ] Storage per licence class per day, and a 12-month projection, including the 2c2 ingest, that stays below 70% disk or is reported to the owner with its crossing date.
- [ ] 0 tape rows with licence `IBKR` or an IBKR `src`, and 0 tape rows written without a register row, counted by a committed query over the 10 days.
- [ ] Every `plumbing_only` snapshot on the soak's paper stack, every stale-data REDUCING and every `LICENCE_NOT_CLEARED` refusal in the window has a named cause.
- [ ] The last 20 merges to main green on first run, or every re-run traced to a named flaky test (G51).
- [ ] No merge in the window changed `py/collector`, the snapshot builder or the tape schema, or the window was restarted.
- [ ] Every figure is produced by a committed script and can be rerun.

**Exit.** docs/hardening/phase-2.md holds 10 trading days of evidence with every gap
and miss explained, a storage projection, and a stable CI record, before the soak
starts.

## Notes

- The data subscriptions this phase needs (Alpaca Algo Trader Plus; ThetaData Standard
  and, if its price is small, the index plan) are purchases by the owner. They have no
  OA id; they are listed under Owner actions as prerequisites of 2a and 2c.
