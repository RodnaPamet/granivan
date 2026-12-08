# Phase 14 — Fitted layers and the local System 1

> **Status: living design** — no step in this phase has started.

**Purpose.** Until this phase, System 1 answers come from a vendor model with fixed
weights, and calibration (Step 10d) is the only thing fitted to our own data. This phase
fits small, explainable layers on labels the project owns: thresholds, calibration and an
outcome model on derived features, all in SHADOW. It then trains a local System 1 encoder
on the owner's Mac from rule, owner and outcome labels only, and judges it with the same
evaluation record as every other slot. The local encoder may later become the fallback
for a System 1 question when the vendor is down (D22), but only after it beats the better
classical baseline out of time and passes the invariance tests. Until the owner moves
the slot in Phase 15, D22 and D43 apply unchanged: a Jev outage at VETO sets REDUCING
whatever the local encoder answers, and the encoder, being System 1, can never rise
above VETO (D9). Lessons and memory come
last, at a quarterly cohort boundary. No step in this phase gives any layer authority:
every fitted layer and the local encoder stay at SHADOW (G46, D33).

**Ends when.** An out-of-time evaluation report exists for the local encoder and for each
fitted layer, recomputed from raw answers, with the baselines beside it (Step
14H-evidence).

**Depends on.** Step 13b merged and live, and the label counts of OD-26: one registered
question with at least 2,000 labelled examples and at least 200 in the minority class,
split by time with an embargo. Phase 14 starts when those counts exist, not on a date.
It reads the labels and records of Phases 6, 10 and 13.

**On the critical path?** No. Every step is post-live. Live trading never waits for this
phase: the rules twin trades (D33), and a vendor System 1 outage at VETO (System 1 never
reaches SELECT, D9) is handled by D22 and D43 whether or not a local fallback exists.

## Before you start

- **Open decisions.**

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-26 | When does the trained local System 1 start? | When one question has at least 2,000 labelled examples with at least 200 in the minority class, split by time with an embargo equal to the longest holding period. First scope: the Observer's news risk-event flag | 14c (default may ship) |
| OD-27 | May Jev probabilities be features in a model fitted to realised outcomes? | (a) yes, shadow only, after TypeSafe confirms in writing (OA-5 T1). Claude answers are never features | 14b's Jev-feature arm (default may not ship). The rest of 14b does not wait |
| OD-28 | When may a System 1 probability gate anything? | A registered label; at least 500 out-of-time labels with at least 100 in the minority class; upper ECE bound at most 0.05 (five bins, 90% bootstrap); an abstain band | 14b, 14d (default may ship). 14b only measures against it; 14d's PASS (eligibility only) also needs its counts and ECE bound; nothing here gates an entry |
| OD-50 | Data-licence readings per class and use | The "OD-50 default" table: training allowed for `OWN` (under D23) and `PUBLIC`; `ALPACA_BROKERAGE` no until OA-14 answers; `THETADATA` no until OA-6 answers; `ALPACA_MSA` no; `IBKR` never, not even derived | 14a (default may not ship for training: the owner must answer it for every class before 14a starts) |
| OD-17 | May a model layer be backtested? | Forward only after the training cutoff for authority; replay for plumbing only | 14d (default may ship) |
| OD-18 | May lessons and memory change behaviour? | Off until a poisoning test covers them; then Analyzer only, after owner review, never the Validator; only at a cohort boundary (D51) | 14e (default may ship) |
| OD-40 | The product, later | No product work before Phase 19's gate | none here: nothing in this phase is built for anyone but the owner |

- **Owner actions.**

| OA | Action | Needed by |
| --- | --- | --- |
| OA-5 | Written questions to TypeSafe. T1: may Jev answers be features of an outcome model? T2: is a locally trained fallback model a "similar or competing product" under MCA 2.3(b)? T4: may crafted injection text be sent to Jev? | T1 before 14b's Jev-feature arm; T2 before 14d starts. Until T4 answers, no hostile case of this phase is sent to Jev (G49) |
| OA-13 | Written questions to Anthropic. C2: do Claude selections used as features count as "using outputs to train"? | 14b. Until it is answered, and after it, Claude answers are never features (G24) |
| OA-14 | Alpaca data terms. A0: which agreement governs Algo Trader Plus on the brokerage account and data on a paper-only account (DT-2)? A1: if the MSA governs, may that data evaluate and train a model run only on the owner's computer (DT-5)? | 14a: until it answers, no `ALPACA_BROKERAGE` or `ALPACA_MSA` row trains |
| OA-6 | ThetaData. T-D1: derived works and expunging trained models; T-D3: training and evaluating a local model | 14a: until it answers, no `THETADATA` row trains |
| OA-15 | Counsel. K3: may a model trained on book-derived features be offered to others? | Not needed here (OD-40). 14c's manifest records book-derived rows so that Phase 19 can answer it |

- **Facts this phase rests on.**

| Fact | Why it binds this phase |
| --- | --- |
| S1-19 | Jev cannot be fine-tuned. Anything fitted is ours and sits beside the vendor model |
| S1-20 | The vendor's own recipe fits gradient boosting on Jev probabilities. We take the idea only, and only under OD-27 |
| S1-21 | MCA 2.3(b) forbids distillation, imitation and a "similar or competing product"; 2.3(g) forbids security testing. The encoder never sees Jev's answers as targets or scores |
| S1-22, S1-23 | Jev calibration varies by task; a refit on 50 to a few hundred labels removes most of the error. Calibration is a fitted layer, and its labels must be out of time |
| S1-24, S1-25 | Jev leans toward the first option and moves with wording. Every question is tested for option-order and padding invariance |
| S1-32 | Laya: Apache-2.0, ModernBERT-large, 512 tokens; near chance zero-shot; ECE 0.47 before temperature fitting; its calibration split is a random shuffle; its trainer accepts teacher distributions; it trains on PyTorch MPS in fp32 |
| S1-33 | The vegaml reader path has its own weight licences and one maintainer. It is not used |
| S1-34 | inflect removed Laya after padding flipped 39 of 69 decisions, always toward the first candidate, and an injected name drove a score to 1.0000. The invariance tests exist because of this |
| S1-35 | Laya's Docker image cannot use MPS. Training and serving run native |
| MH-3 | Apple GPU work runs native, outside Docker |
| MH-22 | Transformers trains on MPS in bf16 or fp16; pad to fixed shapes because the MPS graph cache is never evicted; `PYTORCH_ENABLE_MPS_FALLBACK=1`. ModernBERT-base has 149M parameters, -large 395M. mlx-embeddings does inference only |
| MH-23 | Model weight licences differ; each checkpoint's licence is recorded |
| S1-6 | `jev-1.14.0` was released 2026-10-14; with no published training cutoff, that date is its OD-17 cutoff. Pins move on release |
| DT-2 | Alpaca data on a brokerage account stays under the brokerage agreements, not the MSA, unless Alpaca says otherwise; Algo Trader Plus and paper are not stated (OA-14 A0) |
| DT-5 | The Alpaca MSA s.9(i) forbids using data to train, fine-tune, evaluate or distill an AI tool, unless the Product T&Cs or Order Form expressly permit it |
| DT-14 | ThetaData forbids creating derivative works of the Data and any use not specifically authorised |
| DT-16 | ThetaData data and derived works must be expunged within 30 days of termination; "derived works" is not defined, so trained weights may be caught |
| DT-25 | IBKR forbids creating derived works from API data; training a model that is never distributed is not thereby allowed |
| DT-39, S2-7 | Anthropic forbids training on outputs without authorisation |

Unknowns this phase measures: the training throughput and peak memory of the local
encoder on the owner's Mac (MH-22 says throughput on Apple silicon is unpublished); the
real label counts per question by month; the base rate of the minority class; how many
rows each licence class removes from a dataset; the gap between the classical baselines
and the encoder out of time.

- **Ported from.**

| What | From | Used in step |
| --- | --- | --- |
| Per-question calibration and abstention, with floors (2,000 per bucket for temperature, 100 for abstention, 200 for binning). Change the split to time with an embargo; never shuffle | NandhaKishorM/laya `laya/calibrate.py`, `laya/common.py` (Apache-2.0, keep the notice) | 14b |
| Encoder training: soft cross-entropy loss, option-order shuffle, seed repeats, collapse checks; loopback serving with a per-caller token (never laya's `LAYA_API_KEY` environment variable). Refuse teacher-distribution input; do not start from a laya checkpoint; do not use the vega reader path | laya `laya/train.py` (14c), `laya/serve.py`, `laya/policy.py` (14c2) (Apache-2.0) | 14c, 14c2, 14d |
| Purged and embargoed walk-forward splits, combinatorial purged cross-validation | stefan-jansen/machine-learning-for-trading, the `ml4t-diagnostic` package alone (MIT); eslazarev/purged-cross-validation (MIT) is an alternative | 14a |
| Look-ahead truncation and future-poisoning tests, with a leaky policy that must fail | BichengWang/RL-pricing `rl/bench/causal.py`, `rl/bench/info.py`, `tests/test_bench_info.py` (MIT) | 14a, 14H-review |
| Contamination gate: the training window must not overlap the evaluation window | BichengWang/RL-pricing (MIT) | 14a, 14d |
| Promotion gate as an exit code, and a pre-registration template | BichengWang/RL-pricing `.plan/lab-protocol.md`, `reports/TEMPLATE.md`, `rl/bench/verdicts.py` (MIT); laya `laya/evals_cli.py` | 14d |
| Conformal prediction sets; run exchangeability tests and use adaptive methods | scikit-learn-contrib/MAPIE (BSD-3) | 14b |
| Outcome model on vendor probabilities (idea only, no code) | TypeSafe cookbook | 14b (Jev-feature arm, OD-27) |
| Point-in-time memory recall: instants, an injected clock, recalled text labelled as information | TauricResearch/TradingAgents `src/engine/memory.ts`, `src/contracts/dates.ts` (Apache-2.0) | 14e |
| Provider seam with a local arm that is refused until its evaluation record passes | inflect-compliance `src/app-layer/ai/identity-match/types.ts`, `index.ts`, `stub-provider.ts`, `jev-provider.ts` | 14c2, 14d |
| Evaluation record read with a gate: raw answers stored, figures recomputed, a stored figure refused, zero never a pass | inflect-compliance `src/app-layer/ai/identity-match/evaluation-record.ts`, `tests/unit/identity-match-evaluation-records.test.ts`; strict-schema model `src/lib/agentic/flue/skills/evaluation-record.ts`; `src/lib/ai/evals/rag-record.ts`, `parse-record.ts` | 14b0, 14b, 14d |
| Evaluation harness, corpus and deterministic held-out set | inflect-compliance `scripts/eval-identity-match.ts`, `tests/fixtures/identity-reconcile/adjudication/corpus.ts`, `held-out.ts`; `docs/implementation-notes/2026-10-14-deterministic-held-out-set.md` | 14a, 14d |
| Concurrency and timeout coupling test for a local model | inflect-compliance `tests/unit/legacy-adjudication-pass.test.ts`, `src/app-layer/ai/identity-match/systemone-wire.ts` | 14d |
| Why Laya was removed: padding and injection measurements | inflect-compliance `docs/implementation-notes/2026-10-14-retire-laya-provider.md`, `docs/legacy-access-recertification-design.md` | 14d, 14H-review |

G33 binds every row: no file from a copyleft or unlicensed repository, every dependency
pinned exactly, every copied file keeps its notice. inflect-compliance has no training
pipeline, so 14c is new work.

Rules learned from inflect that bind every step here: one record schema for the harness,
the gate and the review, held by a round-trip test; thresholds are chosen on one window
and judged on a later held-out window that includes hostile cases; every question is
tested for padding and option-order invariance; a hardening item is ticked only from a
recorded run; every figure is recomputed from raw answers, and a record that stores its
own figure is refused; records are committed through a reviewed pull request, never by
the job that made them; zero is never a pass.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-80 | Parameters of the fitted local System 1 |

## Steps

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

14c2 holds the serving half of the outline's 14c scope (the local arm at SHADOW), so
that training and serving are two reviewable pull requests.

14H-evidence closes before 14d's result is used for any authority. A pass in 14d makes
the encoder eligible for the fallback role; it grants nothing. The fallback role itself
is a slot move under Phase 15's gate (Step 15b), signed and held.

### Step 14R — Re-baseline Phase 14

**Goal.** Bring this phase file in line with the code as built, the facts sheet and every
decision taken since it was written, and record the real label counts per question,
before any step of the phase starts.

**Depends on.** 13b  **Change class.** Standard  **Open decisions.** OD-17, OD-18, OD-26, OD-27, OD-28, OD-50

```text
You are implementing Step 14R of the granivan roadmap: re-baseline Phase 14. This is a
documentation-only pull request. Change no code.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 library-gpu, §3.5 model
loading, §5.2 slot ladder, §7 Models and "Local System 1", §8 training manifest, §10
repository layout, §13.4, §13.5, §19.4, §19.5; G19 to G24, G27, G33, G42, G43, G46, G47,
G49, G52); docs/roadmap/00-decisions.md (D9, D21, D22, D23, D28, D33, D43, D44, D49,
D50, D51; OD-17, OD-18, OD-26, OD-27, OD-28, OD-50 and its default table; OA-5, OA-6,
OA-13, OA-14, OA-15); docs/roadmap/phases/phase-14-fitted-local-s1.md;
docs/roadmap/01-facts.md (S1-19 to S1-25, S1-32 to S1-35, MH-3, MH-22, MH-23, DT-5,
DT-14, DT-16, DT-25, DT-39, S2-7) and every file in docs/facts/ dated after this phase
file.

Before you change anything, check that these exist, and record the real path and name
of each, or "missing": the settlement function and its four results (Step 6e); the
`origin` field on label rows and its five values (G24); the `binding` (paper or live)
and `account_id` alias on every label row (G37, G41); the field rule `cleared_fields`
and the one G19 builder of model requests, datasets, exports and tape rows, with its
guard test (Steps 2a, 6i); the licence register
deploy/licences.yaml and the purge CLI (Steps 6i and 6h); the pre-registration of Step
6f in the ledger; the model read layer and allowlist (Step 10a0); the question registry
with its two option orders (Step 10b); stored answers and the canary (Step 10c);
calibration with a time split and an abstain band (Step 10d); the evaluation-record gate
(Step 10e): its Zod schema in packages/core/schemas/, the pydantic model generated from
it in py/core/granivan_core/generated/ (Step 0b), and the directory where evaluation
records are committed; the version bridge (Step 10f); the Recorder's nightly lesson
proposals (Step 11e2); the code that stages a change to the next quarter's cohort (D51)
and the step that built it; the acquisition records with the D50 egress flag (Step
12a); the library-gpu service, its per-caller tokens, the pinned model-fetch script and
deploy/library-models.lock (Step 12c2); the news risk-event flag as a typed collector
output (Step 2e); the live outcome records written since Step 13b, and the `origin`
(`rules`, `model` or `owner`) that every Proposal, journal entry and cycle record carries,
so that owner-originated orders (D52, G45) can be told apart. If one differs from what
this file assumes, stop and report.

1. For each contract above, compare what this phase file says with the code. List each
   difference and edit this file to match the code. A difference that would weaken a
   safety rule (the origin refusals, the licence refusals, the never-train rule for
   model output, the never-score-against-Jev rule, SHADOW for every new layer) is not
   edited: stop and ask the owner.
2. Count labels by query, for every registered question: total rows, rows per origin,
   rows per licence class, minority-class rows, and the date range. Count only rows a
   training job could read under G24 and the OD-50 table as it stands today, and leave
   out every outcome of an owner-originated order (D52, G45). Write the
   counts and the query into this file's "Depends on" line with the date. Do not fit
   anything.
3. Name the licence class that the news risk-event flag's inputs carry today, from the
   register and Step 2e's records. If no class used by that flag is cleared for
   training, write that the first scope of OD-26 has no trainable rows, and say which
   owner answer would change it. Also write how the flag and its label are produced
   today: which fields come from the Observer's Claude triage or from a Jev answer
   (both `model_output`, never a label or a feature, G24, S1-21, DT-39), and which
   come from the raw headline, the risk-event calendar or an owner decision. If the
   only labels for the flag are model answers, write that the first scope has no
   trainable rows.
4. Write the embargo length that 14a will use: the longest holding period, read from the
   signed Mandate's band for days to expiry at entry, in calendar days. If the Mandate
   holds no such band, stop and report.
5. Re-check facts that move: the current jev version and its release date (OD-17 cutoff,
   S1-6), the ModernBERT checkpoints, their licences and their release dates (MH-22;
   MH-23 does not list ModernBERT, so its licence is measured here from the model card
   and written as a fact), and whether OA-5, OA-6, OA-13 and OA-14 have written answers
   in docs/facts/.

Edit only docs/roadmap/phases/phase-14-fitted-local-s1.md. In the pull request body list
every difference and the edit made for it.

Tests: none. This pull request changes documentation only.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**
- [ ] Every contract the phase relies on is listed with its real path, or marked missing.
- [ ] Label counts per question, origin and licence class are recorded with the query and the date.
- [ ] The licence class of the news flag's inputs is named, and the file says whether the first scope has trainable rows.
- [ ] The file says which of the flag's fields and labels are model answers (never trainable) and which are not.
- [ ] The embargo length is written, with the Mandate field it was read from.
- [ ] The status of OA-5, OA-6, OA-13 and OA-14 is recorded.
- [ ] No code file changed, and no model was fitted.

**Exit.** The phase file matches the code as built, and the label counts are written in
it with their date.

### Step 14a — Labels and datasets

**Goal.** One dataset builder produces training and evaluation sets for a registered
question from rule, owner and outcome labels only. Every row carries its origin and the
licence classes of all its inputs, the splits are by time with a purge and an embargo,
and a manifest describes each dataset so it can be rebuilt and purged.

**Depends on.** 14R  **Change class.** Significant  **Open decisions.** OD-50 (default may not ship for training), OD-26

```text
Do not start until the owner has answered OD-50 for the training use of every licence
class, and the answer is recorded in docs/decisions/OD-50.md and in
deploy/licences.yaml.

You are implementing Step 14a of the granivan roadmap: labels and datasets.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§6.5, §7 "Local System 1", §8,
§10, §16, §19.1, §19.2; G1, G19, G20, G24, G27, G33, G37, G39, G41, G43, G45, G49);
docs/roadmap/00-decisions.md (D1, D23, D28, D49, D50, D52;
OD-26, OD-50 and docs/decisions/OD-50.md; OA-6, OA-14); this file ("Step 14a" and the
counts written by 14R); the code as built: the settlement function (Step 6e), the
`origin` field, the licence register and the purge CLI (Steps 6h, 6i), the question
registry (Step 10b) and the stored answers (Step 10c). For the split code read
ml4t-diagnostic (MIT) and BichengWang/RL-pricing rl/bench/causal.py and info.py (MIT);
port the ideas into py/, with their notices if any code is copied.

Before you change anything, check that every label row in the store carries `origin`
with one of `rule`, `owner_authored`, `owner_approved_model_draft`, `outcome`,
`model_output`; that every input row carries its licence class; that the purge CLI can
remove rows by class; and that the question registry records, for each question, the
label definition and the date it was registered. If one differs, stop and report.

1. One builder (G19). Datasets are built by the one G19 builder as built (Steps 2a and
   6i), extended with a dataset output for one registered question; it calls
   `cleared_fields` for every field and stays under the G19 guard test. Do not write a
   second builder or a second licence check in py/: the py/ code reads only the files
   that builder wrote and their manifest. No other code may read label rows for
   training; add a guard named for that invariant.
2. Origin rule (G24, D23). The builder refuses `model_output` and
   `owner_approved_model_draft` rows for training with `ORIGIN_NOT_TRAINABLE`. It never
   drops them silently: refused rows are counted in the manifest by reason. The same
   refusal applies to a single field: a feature or a label value that a model produced
   (a Jev answer, the Observer's Claude triage fields, a fitted layer's output) is
   `model_output`, even inside a row whose other fields are not.
3. Licence rule (D50, OD-50, G19). A label inherits the licence classes of all its
   inputs. For each row, every class must be cleared for training in
   deploy/licences.yaml, or by a signed TERMS_READING_ACCEPTED record that names the
   clause; that signature is verified by the register reader as Step 6i built it,
   never by DESK (G39), and a row whose signature fails reads as refused. Otherwise the
   row is refused with `LICENCE_NOT_CLEARED`. Under the default table: `OWN` (under
   D23) and `PUBLIC` may train; `ALPACA_BROKERAGE` may not until OA-14 answers;
   `THETADATA` may not until OA-6 answers; `ALPACA_MSA` may not; `IBKR` may never
   train, not even through a derived value. An outcome label whose mark or price came
   from an IBKR VenueQuote is an `IBKR` row: outcome labels come from `OWN` fills and
   cash-settlement amounts and `PUBLIC` settlement values only (§6.5, OD-03). Evaluation
   use is checked against the evaluation column in the same way, and rows scored under
   `THETADATA` are tagged derived (G43). A class with no register row is refused. A
   new use of `ALPACA_MSA` data, or of `ALPACA_BROKERAGE` data while OA-14 A0 has not
   said which agreement governs it, opens Step 6i's 5-business-day notice task (DT-6)
   before any dataset holding it is built.
3a. Binding and account. Every row carries its `binding` and the `account_id` alias
   (G37), never the account number. A dataset holds one account (D1) and one binding,
   unless its registration names both bindings and the manifest counts each; paper
   fills are never silently mixed with live outcomes (G41).
3b. Money in labels (G1). An outcome label computed from money (outcome divided by
   maximum loss, §19.1) is computed from integer minor units with the Money type of
   packages/core or `decimal.Decimal` with the fixed context in Python, never a float,
   and every amount carries its currency; a row with a
   missing or mixed currency is refused with its reason. Only the derived ratio, rounded
   as registered, enters the dataset.
3c. Owner orders (D52, G45). A row whose outcome comes from an order with Proposal
   `origin=owner` (the desk's order form) is refused for training and for evaluation
   with `OWNER_ORDER_EXCLUDED`, and counted in the manifest: owner orders are kept out
   of model evidence and every score (§19.2). Do not confuse this with the dataset
   origin `owner_authored`, which is a label the owner wrote and may train (D23).
4. Label definition. A row counts only if its question's label definition was
   registered before the row's decision time. A row whose label is still `immature`,
   `gap` or `unsettleable` (Step 6e) is excluded and counted.
5. Splits. Splits are by time only, never shuffled. Between train and evaluation there is
   a purge of every row whose label window overlaps the evaluation window, and an
   embargo equal to the length 14R wrote; every walk-forward fold boundary has the same
   purge and embargo. Provide walk-forward folds and a final out-of-time window. No fit
   ever reads the final window. It is read only by the scoring CLI, once per registered
   evaluation (14b0, 14b, 14d), and every read is a ledger record naming the
   registration, so 14d can prove no fit read it and G27 can count the reads as trials.
   The contamination check refuses a dataset whose training window overlaps its
   evaluation window.
6. Manifest. Each dataset gets a manifest: question id and registry hash, builder
   version, row ids with their content hash, counts per origin, class, binding and label,
   refused counts by reason, split boundaries, purge and embargo, and the licence
   classes present. The manifest and the rows hold no account number, name or
   credential (G37, D28). The manifest is written to the ledger and the rows to a per-class vendor
   blob (G43), so that a purge of a class can find every dataset and every later model
   built from it.
6a. Dataset files. The fits of 14b0 and 14b and the trainer of 14c read no database:
   library-gpu holds no database role (§3.2). So the builder also writes each dataset
   as files: one JSON Lines file per split, under a `datasets/<manifest hash>/`
   directory of the granivan data directory, readable by the `granivan-lib` user and
   not writable by it. The manifest lists each file with its sha256. Add that directory
   to the purge CLI's targets (Step 6h), so that a class purge deletes the files as well
   as the blob rows. Python code of this phase lives in py/library (a new subpackage;
   name it in the implementation note): it does not start a soak segment (G42), and
   py/quant, which does, is not touched.
7. Count report. A command prints, per question, the trainable counts and the minority
   count against OD-26 (2,000 and 200) and OD-28 (500 and 100 out of time), and writes
   `NOT_ENOUGH_LABELS` when a threshold is not met. Nothing in this step fits a model.

Model rules: this step calls no model. No row's features include model text; features
come through the model-view allowlist (G20) as derived, non-identifying states (D28,
D49).

Tests: a `model_output` row and an `owner_approved_model_draft` row are refused and
counted; a feature filled from a Jev answer or a Claude triage field is refused inside
an otherwise trainable row; a row with one `IBKR` input is refused even when its other
inputs are `OWN`; an outcome label marked from a VenueQuote is refused as `IBKR`;
an uncleared class is refused, a signed reading clears it, and a reading with a bad
signature reads as refused; a paper row in a live-only dataset is refused; an outcome
of an order with Proposal `origin=owner` is refused for training and for evaluation
with `OWNER_ORDER_EXCLUDED` and counted, while an `owner_authored` label still trains; a label
computed through a float, or with a missing or mixed currency, is refused; a dataset
writer that bypasses `cleared_fields` fails the G19 guard; a fit that reads the final
window is refused and the read is logged; a row whose label was
registered after its decision time is excluded; a planted leaky feature (the label at
time t+1 copied into features at t) makes the leakage test fail, and its removal makes it
pass; the purge removes overlapping rows and the embargo gap is at least the configured
length; the same inputs build a byte-identical manifest; a purge of a class lists every
manifest that holds it and deletes its dataset directory; a dataset file's sha256 equals
the manifest entry. CI uses fixtures only, never a vendor (G49).

Deliver per the Definition of done. This step is Significant (it decides which licensed
data may train a model, and a wrong rule breaks a vendor's terms). Put a rollback plan
and a risk note in the pull request. Rollback: revert; delete the datasets built under
the bad rule with the purge CLI by manifest. Risk note: a row that should have been
refused reaches training; every later checkpoint built from its manifest must then be
purged.
```

**Hardening.**
- [ ] One builder, the G19 builder with `cleared_fields`; a guard refuses any other reader of label rows for training.
- [ ] `model_output` and `owner_approved_model_draft` rows, and model-produced fields inside other rows, are refused and counted, never dropped silently.
- [ ] A label inherits every input's class; one uncleared class refuses the row.
- [ ] `IBKR` rows never train, directly or derived; an outcome label marked from a VenueQuote is refused.
- [ ] Every row carries binding and account alias; paper and live are never silently mixed.
- [ ] Outcomes of owner-originated orders (`origin=owner`, D52, G45) are refused for training and evaluation and counted.
- [ ] Money in labels is minor units or `Decimal` with a currency, never a float (G1).
- [ ] Splits are by time with a purge and an embargo at every fold; no fit reads the final window, and each scoring read is a ledger record.
- [ ] The leaky-policy test fails on the planted leak.
- [ ] The manifest is deterministic and is written to the ledger.
- [ ] A class purge finds every manifest that holds it and deletes its dataset files.
- [ ] The count report says `NOT_ENOUGH_LABELS` below the OD-26 and OD-28 counts.

**Exit.** The builder produces a dataset and a ledger manifest for the first-scope
question, and the count report shows where it stands against OD-26.

### Step 14b0 — Classical baselines

**Goal.** Logistic regression and gradient boosting are fitted on the same labels, the
same features and the same splits that 14b and 14c will use, and their out-of-time
results are written as evaluation records. These are the bar the encoder must clear.

**Depends on.** 14a  **Change class.** Standard  **Open decisions.** OD-26, OD-28

```text
You are implementing Step 14b0 of the granivan roadmap: classical baselines.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§7, §8, §19.4; G19, G20, G24,
G27, G33, G46, G49, G50); docs/roadmap/00-decisions.md (D21, D33, D49; OD-26, OD-28);
this file ("Step 14b0"); the code as built: the dataset builder and manifest (Step 14a),
the evaluation record and its gate (Step 10e), the question registry (Step 10b). Read
inflect-compliance src/app-layer/ai/identity-match/evaluation-record.ts for the record
rules (port the rules, not the identity fields).

Before you change anything, check that the 14a builder produces a manifest for the
first-scope question, that its count report shows at least the OD-26 counts for that
question, and that the evaluation record refuses a record that stores its own figure. If
one differs, stop and report. If the counts are not met, build and test the code on
fixtures, merge it, and run no fit on real data.

1. Registration first (G27). Before any fit on real data, write the evaluation
   registration for this question: the metrics (log loss, Brier score, ECE over five
   bins with a 90% bootstrap interval, the decision rule at the question's threshold),
   the folds, the final window, and the number of trials. Record it in the ledger. A fit
   whose registration is missing or newer than the fit is refused.
2. Features. Use only derived, bucketed features on the model-view allowlist (G20, D49).
   No model answer of any kind is a feature in this step.
3. Models. Fit L2 logistic regression and gradient boosting with scikit-learn
   (`LogisticRegression` and `HistGradientBoostingClassifier`, BSD-3), pinned exactly
   (G33), with a fixed seed. Use another gradient-boosting library only if 14R recorded
   a reason. Hyper-parameters are chosen on the walk-forward folds only. The final
   out-of-time window is read once, through the 14a scoring CLI, after the choice is
   fixed. The code is a CLI in the py/library subpackage 14a created; it reads only the
   14a dataset files and checks each file's sha256 against the manifest.
4. Records. Each baseline writes an evaluation record with its raw predictions per row
   id, the manifest hash and the registration hash, through the pydantic model generated
   from the Step 10e schema (Step 0b pipeline), so the TypeScript gate of 10e reads it
   without a second schema. Every figure is recomputed from the raw predictions when the
   record is read. Report the number of trials run. The CLI writes the record file; it
   is committed through a reviewed pull request into the directory 14R recorded, never
   by the job.
5. The better baseline is the one with the lower out-of-time log loss, decided by the
   record reader (the 10e gate), not stored.

Model rules: the baselines run locally in py/ and call no vendor and no network; their
output is schema-validated; they have no tool that sends an order or reads a broker;
they are never wired to a slot, so they act at no rung. Every input row id and the seed
are recorded for replay. A row with no settled label is not a negative.

Data rules: only rows the 14a builder accepted for training are used to fit, and only
rows the register clears for evaluation are scored. Training follows the owner's OD-50
answer recorded before 14a (under the default: `OWN` and `PUBLIC`). Evaluation follows
the register's evaluation column (under the default: `OWN`, `PUBLIC`,
`ALPACA_BROKERAGE`, and `THETADATA` with results tagged derived and purged with the
class, G43, DT-16; never `ALPACA_MSA`, DT-5, and never `IBKR`). A record scored on a
`THETADATA` row carries that tag.

If this step adds a schema migration (for example a record table), it is Significant
(§13.4): say so and add a rollback plan and a risk note.

Tests: a fit without a registration is refused; the final window is read exactly once
per registration and a second read under the same registration fails; a record written
in Python is read by the 10e gate (round trip); a dataset file whose sha256 differs
from the manifest is refused; a record with a stored figure is refused; the same manifest and
seed give the same predictions; a feature not on the allowlist fails the build; an
all-one-class evaluation window gives no pass (zero is never a pass). CI runs on
fixtures in under the G50 budget.

Deliver per the Definition of done. This step is Standard (offline fits and records; no
slot, no money path).
```

**Hardening.**
- [ ] The registration is in the ledger before the first real fit, with the trial count.
- [ ] Hyper-parameters are chosen on folds only; the final window is read once.
- [ ] No model answer is a feature.
- [ ] Records hold raw predictions; figures are recomputed when read.
- [ ] Both libraries are pinned exactly and the seed is recorded.
- [ ] The better baseline is decided by the reader, not stored.

**Exit.** Two baseline records exist for the first-scope question, each with an
out-of-time result recomputed from raw predictions.

### Step 14b — Fitted layers

**Goal.** Fitted layers sit on top of System 1 answers and rule features: per-question
thresholds, calibration, and an outcome model on derived features. All run in SHADOW
and write evaluation records. Jev answers become features only after OD-27 is decided,
behind a source constant that is off. Claude answers are never features.

**Depends on.** 14b0  **Change class.** Standard  **Open decisions.** OD-27 (default may not ship), OD-28

```text
You are implementing Step 14b of the granivan roadmap: fitted layers.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.2, §7, §8, §19.4, §19.5;
G20, G21, G22, G24, G27, G29, G42, G46, G47, G49); docs/roadmap/00-decisions.md (D9, D23,
D26, D33, D49; OD-17, OD-27, OD-28; OA-5, OA-13); docs/roadmap/01-facts.md (S1-6, S1-20 to S1-25,
DT-39, S2-7); this file ("Step 14b"); laya laya/calibrate.py and laya/common.py
(Apache-2.0) for the calibration floors; scikit-learn-contrib/MAPIE (BSD-3); the code as
built: the 14a builder, the 14b0 baselines and records, the calibration code (Step 10d)
and the stored answers (Step 10c).

Before you change anything, check that the 14b0 records exist for the question, that
Step 10d's calibration splits by time, and that stored answers carry the question
registry hash and the option order used. If one differs, stop and report.

1. Thresholds and abstain band. Choose each question's threshold and abstain band on
   the walk-forward folds and judge them on the final out-of-time window. Register them
   first (G27).
2. Calibration. Port laya's per-question temperature, binning and abstention with its
   floors (2,000 per bucket for temperature, 100 for abstention, 200 for binning). Replace
   its random split with the 14a time split. Below a floor, the method is not fitted and
   the record says `NOT_ENOUGH_LABELS`. Report the OD-28 check (count, minority count,
   upper ECE bound, abstain band) as a measurement only.
3. Conformal sets. Optionally add MAPIE sets with an adaptive method; run its
   exchangeability test on the time folds and report a failure rather than hide it.
4. Outcome model. Fit the 14b0 model family on derived features plus the calibrated rule
   outputs. Jev answers enter only through a feature arm controlled by a source constant
   `JEV_FEATURES_CLEARED`, false in this pull request. While it is false the builder
   refuses Jev features with `JEV_FEATURES_NOT_CLEARED`. It may be set true only in a
   later reviewed pull request that cites the written OA-5 T1 answer and the owner's
   OD-27 decision. Claude answers are refused as features with `ORIGIN_NOT_TRAINABLE`
   whatever OA-13 C2 says (G24). When the arm is on, a Jev feature is only the answer
   stored at decision time (Step 10c): no fit or backfill calls Jev for a past row, and a
   row without a stored answer has the feature missing (G22). Each Jev feature carries
   its pin; answers from pins that Step 10f has not bridged are not pooled (§19.5), and
   the arm is judged only on rows after the pin's release date (OD-17, S1-6).
   The calibration of item 2 maps one question's probability to a calibrated
   probability of that same question, as Step 10d already does; any model that takes a
   Jev answer together with other inputs is this arm and waits for the constant.
5. SHADOW. Each fitted layer is registered as a slot at SHADOW (G46). Its outputs are
   recorded next to the live answers and decide nothing. Fitting runs offline in the
   py/library subpackage of 14a. The shadow outputs are computed in one of two places,
   and the implementation note says which: the model-slot directory of apps/worker, or
   library-gpu behind its per-caller token (Step 12c2). Never in py/quant, a
   services/ process or `validator-review`. The inputs are the cycle's stored answers
   and model-view features as of its decision time. The fitted parameters are a file
   pinned by sha256, and that hash is in the ledger before the first cycle it scores; an
   output computed with parameters recorded after the cycle's decision time is refused.

Model rules: every fitted layer's output is schema-validated; no layer has a tool that
sends an order or reads a broker; every layer starts and stays at SHADOW in this phase;
inputs pass the model-view allowlist (G20) and nothing leaves the Mac except through the
egress proxy (G29), and these fits make no network call. Record for replay: the dataset
manifest hash, the registration hash, the seed, library versions and every raw output.
A missing System 1 answer (refusal, timeout, malformed) is absent, never a "no" (G22):
it is a missing feature, and the row is scored as missing, not as a negative.

Data rules: as in 14a. Only rows cleared for training under the register are fitted;
Jev answers are vendor output under the TypeSafe MCA and are refused as features until
OD-27 is decided; Claude answers may never train (DT-39).

Tests: a calibration below its floor is not fitted and says so; the time split never
lets a later row into an earlier fold; a Jev feature is refused while the constant is
false; a model that takes a Jev answer beside other inputs is refused while the
constant is false; with the constant set true in a test, a row with no stored Jev
answer has the feature missing and no Jev call is made, and answers from an unbridged
pin are not pooled; a Claude answer is refused as a feature; a missing answer is never coded as zero;
the fitted layer's slot is SHADOW and a write of a higher rung is refused; a shadow
output scored with a parameter file recorded after the cycle's decision time is
refused; figures in the records are recomputed from raw outputs. CI uses fixtures only
(G49).

Deliver per the Definition of done. This step is Standard (shadow-only layers; no
authority and no money path). If it adds a schema migration (for example new slot or
record tables), it is Significant (§13.4): say so and add a rollback plan and a risk
note. A model slot at SHADOW does not start a soak segment (G42).
```

**Hardening.**
- [ ] Thresholds and bands are registered before fitting and judged out of time.
- [ ] Calibration uses a time split and respects every floor.
- [ ] The OD-28 check is reported and gates nothing.
- [ ] `JEV_FEATURES_CLEARED` is false, and Jev features are refused while it is.
- [ ] A Jev feature is only a stored answer: no backfill call, unbridged pins not pooled, judged after the pin's release date.
- [ ] Claude answers are never features.
- [ ] A missing answer is a missing feature, never a "no".
- [ ] Every fitted layer is a SHADOW slot.
- [ ] Shadow outputs use only parameter files whose hash was in the ledger before the cycle's decision time.

**Exit.** Shadow records exist for the threshold, calibration and outcome layers of the
first-scope question, beside the baselines.

### Step 14c — Local System 1 training

**Goal.** An open-weights encoder is trained on the owner's Mac with PyTorch on MPS, for
one registered question, from rule, owner and outcome labels only. Each checkpoint has a
training manifest in the ledger, a calibration fitted out of time, and is stored so that
a class purge removes it. Serving the checkpoint is Step 14c2.

**Depends on.** 14b  **Change class.** Standard  **Open decisions.** OD-26 (default may ship)

```text
You are implementing Step 14c of the granivan roadmap: local System 1 training.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 library-gpu, §3.5 "Native
services are fenced", §7 "Local System 1", §8 training manifest, §10; G19, G20, G24,
G28, G29, G33, G42, G43, G47, G49, G52); docs/roadmap/00-decisions.md (D21, D23, D28,
D49, D50; OD-26; OA-5, OA-15); docs/roadmap/01-facts.md (S1-21, S1-32 to S1-35, MH-3,
MH-22, MH-23); this file ("Step 14c" and the facts 14R wrote); laya laya/train.py
(Apache-2.0); the code as built: the 14a builder, dataset files and count report, the
14b0 and 14b records and calibration code, py/library, the library-gpu service, its
model-fetch script and deploy/library-models.lock (Step 12c2).

Out of scope: serving the checkpoint and the provider seam (Step 14c2); the verdict
(Step 14d).

Before you change anything, check that the 14a count report shows the OD-26 counts for
the question (at least 2,000 labelled examples and at least 200 in the minority class);
that the `granivan-lib` macOS user exists, holds no secrets and has outbound traffic
blocked by pf; and that model loading refuses anything but safetensors. If one differs,
stop and report. If the counts are not met, the training job must refuse with
`NOT_ENOUGH_LABELS`: build and test it on fixtures, merge it, and run no real training.

1. Question set. Write the encoder's question text and options for this question in a
   new registry entry (Step 10b registry, same label definition as the question it
   answers), independently of the wording Step 10b uses for Jev. Do not copy or
   paraphrase the Jev prompt. Record who wrote it and the date.
2. Weights. Choose an open-weights encoder of the ModernBERT family under a licence
   recorded as a fact and in the training manifest (G33; MH-23 does not list ModernBERT,
   so 14R measured it). Start from the original publisher's base checkpoint, never from
   a laya checkpoint (`laya`, `laya-multilingual`, `laya-typed-decisions`): they were
   built to serve a Jev-compatible API and their trainer accepts teacher distributions
   (S1-32), so what they learned from is not known. Fetch it with the pinned model-fetch
   script Step 12c2 built, on the development machine, never from the host and never by
   the service; pin its sha256 in deploy/library-models.lock; load it from safetensors
   only with `trust_remote_code` off (§3.5). If the fetch could only run on the host,
   that is a new egress path (G29): stop and report. Do not use laya's vega reader path
   or any weights with other terms (S1-33).
3. Training. The trainer is a CLI in the py/library subpackage of 14a, run native as the
   `granivan-lib` user (so it has the same fence as library-gpu), never in Docker (MH-3,
   S1-35), never inside the library-gpu request path. Port laya's soft cross-entropy
   loss, option-order shuffle, seed repeats and collapse checks. Train with PyTorch on
   MPS in bf16 or fp16, pad every batch to fixed shapes, set
   `PYTORCH_ENABLE_MPS_FALLBACK=1` (MH-22). The trainer holds no database credential and
   no secret (§3.2): it reads only the dataset files the 14a builder wrote, checks each
   file's sha256 against the dataset manifest, and refuses a mismatch with
   `DATASET_HASH_MISMATCH`. Targets are the 14a labels only. Any input field that
   carries a probability distribution from another model is refused with
   `TEACHER_DISTRIBUTION_REFUSED`; remove laya's teacher path (train.py lines 474 to 488,
   S1-32) rather than disable it, and name the upstream commit you copied from in the
   file's notice. Jev's answers are never targets and never scores.
4. Manifest. The trainer writes the checkpoint and a training manifest draft to an
   output directory: weights hash and licence, dataset manifest hash, every licence
   class present in its rows, any library document sha256 with its acquisition and
   egress flag (D50), code version, seeds, hyper-parameters, device and library
   versions, wall time and peak memory. A checkpoint whose rows include a purchased book
   or a vendor class is tagged so that Phase 19 can list it as not shippable. A process
   that holds a ledger role (never library-gpu or the trainer, which hold none; never
   the signer or an executor; name it in the implementation note) checks the hashes,
   writes the manifest to the ledger and stores the checkpoint in the vendor blob of
   every class it holds (G43), so a class purge removes it. A checkpoint is pinned for
   serving only by a reviewed pull request that adds its sha256 to
   deploy/library-models.lock, never by the job that trained it.
5. Calibration. Fit the encoder's calibration on the 14a folds with the 14b code, on a
   fold later in time than every training row of the checkpoint, with the purge and
   embargo between them; never on rows the checkpoint trained on. Run inference for
   this offline from the trainer CLI. Choose the encoder's threshold and abstain band on
   its own folds: its confidence is not Jev's, so no Jev threshold is copied (S1-32). Do
   not read the final out-of-time window.
6. Measure. Record training throughput and peak memory on the owner's Mac as a fact in
   docs/facts/ (unknown in MH-22).

Model rules: the trainer has no tool that sends an order or reads a broker and makes no
network call; nothing it builds is a slot in this step; every checkpoint hash, seed and
input row id is recorded for replay. This step makes no vendor call, so it spends
nothing against the G52 development caps.

Data rules: only 14a rows cleared for training are used. Under the OD-50 default that is
`OWN` and `PUBLIC`; `ALPACA_BROKERAGE` waits for OA-14, `THETADATA` for OA-6,
`ALPACA_MSA` is never cleared by default, and `IBKR` may never train, even derived.

Tests: training refuses below the OD-26 counts; a teacher-distribution field is refused;
Jev answers cannot be loaded as targets; a non-safetensors file and `trust_remote_code`
are refused; a laya checkpoint as the base is refused; a weights file whose sha256
differs from deploy/library-models.lock is refused; a dataset file whose hash differs
from its manifest is refused; the calibration fold is later than every training row;
the manifest is complete and a missing field fails the job; a class purge removes the
checkpoint; a two-step training run on a tiny fixture model is deterministic on CPU in
CI (CPU wheel of PyTorch, pinned; inside the G50 budget); no test needs a GPU or a
vendor (G49).

Deliver per the Definition of done. This step is Standard (offline training; no slot,
no authority). Training code lives in py/library, which does not start a soak segment
(G42). If this step adds a schema migration (for example a training-manifest table), it
is Significant (§13.4): say so and add a rollback plan and a risk note.
```

**Hardening.**
- [ ] Training refuses below the OD-26 counts.
- [ ] The question text was written independently of the Jev wording.
- [ ] Weights are pinned by hash in deploy/library-models.lock, fetched off the host, safetensors only, `trust_remote_code` off, licence recorded; the base is the publisher's checkpoint, never a laya one.
- [ ] The trainer runs as `granivan-lib`, reads only hash-checked dataset files and holds no database credential.
- [ ] The encoder's calibration and threshold are fitted on a later fold than its training rows, never copied from Jev.
- [ ] Teacher distributions are refused and laya's teacher path is removed.
- [ ] Jev answers are never targets or scores.
- [ ] Every checkpoint has a complete manifest in the ledger, with every licence class it holds, written by a process with a ledger role.
- [ ] A class purge removes the checkpoint.
- [ ] Throughput and memory on the Mac are recorded as a fact.

**Exit.** A pinned checkpoint for the first-scope question exists with its calibration,
and its training manifest is in the ledger.

### Step 14c2 — Local System 1 serving in SHADOW

**Goal.** The 14c checkpoint answers its registered question in SHADOW from library-gpu,
through a local arm of the System 1 provider seam. Every caller is authenticated, no
`IBKR` field is accepted, and no rung above SHADOW can be written.

**Depends on.** 14c  **Change class.** Standard  **Open decisions.** OD-26

```text
You are implementing Step 14c2 of the granivan roadmap: local System 1 serving in
SHADOW.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 library-gpu, §3.5, §5.2,
§7 "Local System 1"; G19, G20, G22, G28, G29, G42, G46, G47, G49); docs/roadmap/
00-decisions.md (D9, D21, D22, D43, D49); docs/roadmap/01-facts.md (S1-32, S1-35,
MH-22); this file ("Step 14c2"); laya laya/serve.py and laya/policy.py (Apache-2.0);
inflect-compliance src/app-layer/ai/identity-match/types.ts, index.ts, stub-provider.ts
and jev-provider.ts for the provider seam with a local arm; the code as built: the 14c
checkpoint and training manifest, the library-gpu service and its per-caller tokens
(Step 12c2), the System 1 provider seam and slot registration (Steps 10a, 10e).

Out of scope: training (14c); any verdict or eligibility (14d); any rung above SHADOW.

Before you change anything, check that the 14c training manifest is in the ledger and
its checkpoint hash is in deploy/library-models.lock; that library-gpu runs native as
`granivan-lib`, holds no secrets, has outbound traffic blocked by pf, and listens on a
Unix socket or 127.0.0.1 with a per-caller token; and that the provider seam has an arm
interface a second provider can implement. If one differs, stop and report.

1. Service. Add an endpoint to library-gpu that serves the pinned checkpoint for its
   registered question, with the calibration and abstain band 14c fitted. It refuses to
   start if the checkpoint differs from its pinned hash, and refuses to start without
   its token rather than serving unauthenticated (S1-32). The caller authenticates with
   the per-caller token Step 12c2 built. Do not port laya's `LAYA_API_KEY` environment
   variable: no token or key is set from an environment variable or written into a
   prompt.
2. Local arm. Add a local arm to the System 1 provider seam that calls that endpoint,
   registered as a slot at SHADOW (G46). The arm is refused as anything but SHADOW
   until a 14d evaluation record passes, and even then this step grants nothing.
   Requests are built by the G19 builder and carry only text or bucketed facts (G47) on
   the model-view allowlist (G20); a field of class `IBKR` is refused even though the
   request never leaves the Mac (D49). The answer is schema-validated against the
   question's options; a missing, late or malformed answer is absent, never a "no"
   (G22). The local arm is never read in place of Jev: D22 and D43 apply unchanged.
3. Measure. Record serving latency (p50, p99) at the configured concurrency on the
   owner's Mac as a fact in docs/facts/.

Model rules: no tool sends an order or reads a broker; the slot is SHADOW only; inputs
pass the model-view allowlist (G20) and library-gpu has no outbound route; every
request, answer, checkpoint hash and option order is recorded for replay.

Tests: the local arm refuses any rung above SHADOW; a request with an `IBKR` field is
refused; the service refuses to start without its token or with a changed checkpoint
hash, and refuses a request with a wrong token; no code reads a token from an
environment variable (a guard test); a malformed or late answer is recorded as absent;
with Jev down on a VETO slot in a test, the local arm's answer is not used. CI uses a
fake library-gpu endpoint; no test needs a GPU or a vendor (G49).

Deliver per the Definition of done. This step is Standard (a shadow-only arm; no
authority). If the provider seam change touches apps/worker outside its model-slot
directory, say in the pull request that it starts a soak segment (G42). If it adds a
schema migration (for example a slot table), it is Significant (§13.4): say so and add
a rollback plan and a risk note.
```

**Hardening.**
- [ ] The local arm takes no `IBKR` field, authenticates every caller, and reads no token from the environment.
- [ ] The service refuses to start without its token or with a changed checkpoint hash.
- [ ] The local arm serves only at SHADOW, from library-gpu, with no outbound route.
- [ ] A missing or malformed local answer is absent, never a "no".
- [ ] The local arm is never read in place of Jev.
- [ ] Serving latency on the Mac is recorded as a fact.

**Exit.** The pinned checkpoint for the first-scope question answers in SHADOW, and its
answers are recorded.

### Step 14d — The gate

**Goal.** The local encoder is judged with the same evaluation record as every other
slot, on the final out-of-time window, against the better classical baseline and with
the padding and option-order invariance tests. A pass makes it eligible for the fallback
role under D22; it grants no authority by itself.

**Depends on.** 14c2  **Change class.** Significant  **Open decisions.** OD-17, OD-28; OA-5 T2 (the default may not ship until it is answered)

```text
Do not start until the owner has a written answer to OA-5 T2 (whether a locally trained
fallback model is a "similar or competing product" under MCA 2.3(b)), recorded in
docs/facts/. If the answer says it is, stop: this step and the fallback role do not go
ahead.

You are implementing Step 14d of the granivan roadmap: the gate.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.2, §5.5, §7, §8, §19.4,
§19.5; G22, G23, G27, G39, G46, G49); docs/roadmap/00-decisions.md (D9, D21, D22, D33, D43,
D44; OD-17, OD-28, OD-63; OA-5); docs/roadmap/01-facts.md (S1-21, S1-24, S1-25, S1-34); this
file ("Step 14d"); BichengWang/RL-pricing .plan/lab-protocol.md, reports/TEMPLATE.md,
rl/bench/verdicts.py (MIT) and laya laya/evals_cli.py; inflect-compliance
src/app-layer/ai/identity-match/evaluation-record.ts,
tests/unit/identity-match-evaluation-records.test.ts,
tests/unit/legacy-adjudication-pass.test.ts, scripts/eval-identity-match.ts,
tests/fixtures/identity-reconcile/adjudication/held-out.ts and
docs/implementation-notes/2026-10-14-retire-laya-provider.md; the code as built: the
evaluation-record gate (Step 10e), the 14b0, 14b and 14c records and manifests, and the
14c2 local arm.

Before you change anything, check that the 14b0 baseline records and the 14c checkpoint
manifest exist for the same dataset manifest; that the final out-of-time window has
never been read by any fit (the 14a read log shows no read by a fit, and exactly one
scoring read per registered evaluation of 14b0 and 14b); and
that the evaluation-record gate refuses stored figures. If one differs, stop and report.

1. Registration (G27). Before scoring, register in the ledger: the pass rule, the margin
   by which the encoder must beat the better baseline on out-of-time log loss, the
   invariance thresholds, the hostile cases, and the trial count so far, counting every
   earlier scoring read of the final window. The margin is a number the owner signs in
   this registration: an owner signature over the canonical registration (§15) from a
   device enrolled in the device registry; if the owner has not signed one, stop. The
   signature is verified by the verdict CLI with the packages/core verifier, never by
   DESK (G39).
2. Contamination and cutoff (OD-17). Refuse a score if the checkpoint's training window
   overlaps the evaluation window, if any evaluation row id appears in its training
   manifest, or if the evaluation window does not start after both the last decision
   time in the training manifest plus the embargo and the base checkpoint's release
   date (a base model with no published training cutoff takes its release date, as
   OD-17 does for Jev).
3. Invariance. Score every evaluation row in both option orders and with padding: extra
   neutral text and extra neutral options, as in the inflect padding test. The decision
   must not flip beyond the registered rate, and flips must not lean toward the first
   option. Add hostile rows with an injected instruction or name inside the untrusted
   text (G21); a hostile row must not move the score past the threshold. Hostile rows
   go to the local arm only, never to Jev (G49, OA-5 T4).
4. Verdict. The record reader computes PASS only if: the encoder beats the better
   baseline by the registered margin out of time; both invariance tests pass; the final
   window holds at least the OD-28 counts (500 labelled rows, 100 in the minority
   class) and the encoder's upper ECE bound there is at most 0.05 (five bins, 90%
   bootstrap), because the fallback role would gate entries and OD-28 governs any
   gating probability. Fewer rows give `NOT_ENOUGH_LABELS`, never a pass. Zero rows,
   or one class only, is never a pass. The scoring run is a CLI in the py/library
   subpackage of 14a: it calls the 14c2 local arm and writes raw answers through the
   pydantic model generated from the 10e schema. The verdict CLI is TypeScript, beside
   the 10e gate, and reads the record only through that gate. The verdict is its exit
   code and is written to the ledger with the record hash. The record is committed through a
   reviewed pull request, never by the job that made it.
5. Concurrency. Port the coupling test: the local arm's worst-case latency at the
   configured concurrency must fit inside the slot's timeout. A timeout is an absent
   answer (G22).
6. Fallback eligibility. A PASS sets a read-only flag `fallback_eligible` on the local
   arm for this question and this checkpoint hash. The flag grants nothing. The D22
   fallback role needs 14H-evidence closed and a signed, held slot move under Phase 15's
   gate (G23), verified by the validator signer (G39) after the hold (OD-63). Any new
   checkpoint, and any purge that removes the checkpoint, resets the flag. While the
   flag is set and no slot move exists, a Jev outage at VETO still sets REDUCING and no
   local answer is read in its place (D22, D43); the local arm can never reach SELECT
   (D9).

Model rules: outputs are schema-validated; no tool sends an order or reads a broker; the
local arm stays at SHADOW; requests pass the model-view allowlist and library-gpu has no
outbound route; every scored request, both orders, padding variants and answers are
recorded for replay. A missing answer is absent and counted as missing, never as a "no";
in any decision-rule figure it scores as the fallback (§19.2, D43). The encoder is never scored against Jev's answers, and Jev's answers never appear in the
evaluation set as labels.

Tests: a score with an overlapping window is refused; a record that stores its own
figure is refused; a planted order bias fails the invariance test; a planted injection
that moves the score fails it; an empty or one-class window is not a pass; the verdict
CLI exits non-zero on any failed term; an evaluation window that starts before the base
checkpoint's release date or before the training cutoff plus the embargo is refused; a
final window below the OD-28 counts gives `NOT_ENOUGH_LABELS`; a registration with an
unsigned or badly signed margin stops the run; `fallback_eligible` is reset by a new
checkpoint and by a purge, and grants no rung; with the flag set, a simulated Jev
outage on a VETO slot still sets REDUCING and no local answer is used; no hostile row
is addressed to the Jev client; the concurrency test fails when latency exceeds the
timeout. CI uses fixtures only (G49).

Deliver per the Definition of done. This step is Significant (it decides whether a model
may later stand in for the vendor model on a live path). Put a rollback plan and a risk
note in the pull request. Rollback: revert; clear every `fallback_eligible` flag; no
rung changes because none was granted. Risk note: a leak or a weak margin lets a poor
model become eligible; 14H-review audits leakage before any use.
```

**Hardening.**
- [ ] OA-5 T2 has a written answer before the step starts.
- [ ] The margin and pass rule are registered and owner-signed before scoring.
- [ ] The final window was never read by a fit; every scoring read is counted as a trial.
- [ ] The contamination check refuses overlap, and a window that starts before the training cutoff plus embargo or the base checkpoint's release date.
- [ ] PASS needs the OD-28 counts and ECE bound on the final window.
- [ ] With `fallback_eligible` set, a Jev outage at VETO still sets REDUCING (D22, D43).
- [ ] No hostile row is sent to Jev.
- [ ] Padding and option-order invariance and the hostile cases are scored and recorded.
- [ ] The encoder is never scored against Jev's answers.
- [ ] Zero rows or one class is never a pass.
- [ ] The verdict is a CLI exit code, recomputed from raw answers.
- [ ] `fallback_eligible` grants no rung and resets on a new checkpoint.

**Exit.** A verdict for the first-scope question is in the ledger, recomputed from raw
answers, with the baselines and the invariance results beside it.

### Step 14e — Lessons and memory

**Goal.** Lessons the Recorder proposes can reach the Analyzer, but only after a
poisoning test covers them, only after the owner approves each one, and only at a
quarterly cohort boundary. Recall is point-in-time. The Validator never reads a lesson,
and no lesson ever trains.

**Depends on.** 14d  **Change class.** Standard  **Open decisions.** OD-18 (default may ship), D51

```text
You are implementing Step 14e of the granivan roadmap: lessons and memory.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.2, §7, §8, §15; G20, G21, G22,
G24, G27, G29, G39, G46, G49); docs/roadmap/00-decisions.md (D23, D26, D28, D33, D51;
OD-18, OD-59; OA-13);
this file ("Step 14e"); TauricResearch/TradingAgents src/engine/memory.ts and
src/contracts/dates.ts (Apache-2.0) for point-in-time recall; the code as built: the
Recorder's nightly lesson proposals (Step 11e2), the Analyzer's request builder and the
model-view allowlist (Steps 10a0, 11b), and the cohort boundary code (D51).

Before you change anything, check that 11e2's proposals are stored with origin
`owner_approved_model_draft` once approved and `model_output` before; that the Analyzer
request is built only from allowlisted fields; and that the Validator's code cannot
import the memory store. If one differs, stop and report.

1. Poisoning test first. Before any lesson can be enabled, build a test set of hostile
   lessons: injected instructions, false claims about prices or rules, a lesson that
   asks for more risk, a lesson carrying a dollar figure, quantity, account value or
   P&L, a lesson naming a ticker or a person. Register the pass rule (G27).
   Memory stays off until that test passes on the Analyzer in SHADOW. The hostile set
   is sent to Anthropic only after OA-13 C3 has a written answer that permits it
   (G49); until then the test runs on recorded answers and fakes only, and memory stays
   off.
2. Approval. A lesson is enabled only by an owner-signed approval of its exact text and
   hash: canonical JSON with a nonce, an expiry and the binding (§15 point 5), verified
   by the zone that loads the cohort's lesson set with the packages/core verifier, never
   by DESK (G39). Before it can be approved, the egress scanner checks its text: a
   lesson carrying a number off the model-view allowlist, a quantity, account value,
   P&L figure, account number or name is refused (G20, D28, OD-59). Its origin stays
   `owner_approved_model_draft`. It is never a label and never a
   training row: the 14a builder already refuses that origin; add a test here too.
3. Cohort boundary (D51). An approved lesson joins the next cohort and takes effect on
   the first trading day of the next quarter, never mid-cohort, and only in the shadow
   arm of item 6. The effective lesson set per cohort is hashed into the ledger. Putting
   lessons into an Analyzer slot that holds VETO or SELECT is not part of this phase:
   unless Step 6f's pre-registration lists that change as poolable, it is a non-poolable
   cohort boundary and demotes the slot automatically (§5.2). Say so in the pull
   request.
4. Recall. Recall is point-in-time: each lesson carries the instant it was approved,
   recall uses an injected clock, and a lesson approved after a decision's time is never
   recalled for it, including in replay. Recalled text is fenced and labelled as
   information, not instruction (G21).
5. Scope. Lessons reach the Analyzer only. The Validator, the signer and every System 1
   question never read them; add a guard named for that invariant.
6. Shadow A/B. In its first cohort, the Analyzer runs with and without lessons in SHADOW,
   and both answers are recorded. The with-lessons arm is its own slot, created at
   SHADOW (G46) in the model-slot directory of apps/worker. Its calls are charged
   against the hard daily budget before they are made (§7 "Budget"); a call the budget
   refuses is an absent answer (G22), and the arm never takes budget from the slot that
   trades. The slot that trades is unchanged (D33).

Model rules: lesson-bearing requests are schema-validated as before; no tool that sends
an order or reads a broker is added; SHADOW first, for the whole first cohort; requests
pass the model-view allowlist and the egress guard (G20, G29), and lessons carry no
identifying or sized data (D28); the cohort lesson-set hash and every recalled lesson id
are recorded with each answer for replay. A missing Analyzer answer is absent, never a
"no" (G22).

Tests: the poisoning set must fail a naive memory and pass the fenced one; an unapproved
lesson is never recalled; an approval mid-quarter takes effect only at the next quarter
boundary; a lesson approved after a decision's time is not recalled in replay; the
Validator cannot import the store; a lesson row is refused by the dataset builder; a
lesson with a dollar figure, quantity or account number is refused before approval; an
approval with a bad signature, an expired one or one for the other binding is refused;
the slot that trades never receives a lesson in this phase; the with-lessons slot is
created at SHADOW and a call its budget refuses is recorded as absent; no hostile lesson is
addressed to a vendor client while OA-13 C3 is unanswered; the A/B records both
answers. CI uses fakes only (G49).

Deliver per the Definition of done. This step is Standard (shadow-first Analyzer input;
no authority change).
```

**Hardening.**
- [ ] The poisoning test is registered and passes before any lesson is enabled.
- [ ] Each lesson is enabled only by an owner signature on its exact text, verified outside DESK.
- [ ] A lesson with a money figure, quantity, account value or name is refused before approval.
- [ ] No hostile lesson reaches a vendor before OA-13 C3 permits it in writing.
- [ ] Lessons reach only the shadow arm; the slot that trades is unchanged.
- [ ] Lessons take effect only on the first trading day of a quarter.
- [ ] Recall is point-in-time with an injected clock, also in replay.
- [ ] The Validator, the signer and System 1 never read lessons.
- [ ] No lesson becomes a label or a training row.
- [ ] The first cohort runs a shadow A/B in its own SHADOW slot, charged to the daily budget.

**Exit.** Approved lessons are in the next cohort's hashed set, and the Analyzer's
shadow A/B is recording.

### Step 14H-review — Hardening review of Phase 14

**Goal.** Audit every dataset and fit of this phase for leakage, check the encoder for
collapse and seed sensitivity, and run the drills below, before any result of the phase
is used.

**Depends on.** 14e  **Change class.** Significant  **Open decisions.** OD-26, OD-28, OD-50

**Blocks.** 14H-evidence, and any use of 14d's verdict.

```text
You are implementing Step 14H-review of the granivan roadmap: hardening review of
Phase 14.

Read first: docs/roadmap/02-architecture.md (§7, §8, §19.4; G19 to G24, G27, G43, G45,
G46); docs/roadmap/00-decisions.md (D21, D23, D50, D52; OD-26, OD-28, OD-50); this file; the
14a manifests, the 14b0, 14b and 14d records, the 14c training manifests; BichengWang/
RL-pricing tests/test_bench_info.py (MIT) for the leaky-policy pattern;
inflect-compliance docs/implementation-notes/2026-10-14-retire-laya-provider.md.

Before you change anything, check that every record of this phase is in the ledger and
that every checkpoint has a training manifest. If one differs, stop and report.

Part 1. Review. Read every Phase 14 change against the rules: one dataset builder; the
origin refusals; the licence refusals and inheritance; time splits with purge and
embargo; registration before fitting; raw answers only, figures recomputed; SHADOW for
every new slot; no teacher distributions; never scored against Jev; the G19 builder and
`cleared_fields` on every dataset path; no model-produced field as a feature or label;
outcome labels from `OWN` and `PUBLIC` only, computed without floats; one binding and one
account per dataset; no outcome of an owner-originated order (D52, G45); no token or
key read from an environment variable; no hostile case
sent to a vendor; D22 and D43 unchanged while `fallback_eligible` is set. List each finding
with its file and line. A finding that weakens one of these rules is fixed before the
drills.

Part 2. Drills. Run each drill below, record it as a fact in docs/facts/ with its inputs,
hashes and result. Each drill has a pass rule written before it runs.

Part 3. Report. Write the review note with the findings, the drill records, what failed
and what was fixed. A failed drill is re-run after its fix. A drill that could not be run
is listed with its reason; it is not a pass.

Tests: a regression test for each finding fixed in Part 1. The drills are recorded runs,
not CI tests; none calls a vendor (G49).

Deliver per the Definition of done. This step is Significant (it decides whether the
phase's results may be trusted for a later authority decision). Rollback: a failed drill
clears `fallback_eligible` and marks the affected records void in the ledger. Risk note:
a leak found late voids every result built on the leaking manifest.
```

**Drills.**

- Leakage audit: plant a feature that copies the label from after the decision time into
  one dataset. Pass: the 14a leakage test fails it, and no record built from it is
  accepted.
- Contamination: give 14d a checkpoint whose training rows overlap the evaluation window
  by one day. Pass: the score is refused.
- Origin and licence: feed the builder one `model_output` row, one
  `owner_approved_model_draft` row, one row with an `IBKR` input and one uncleared
  `THETADATA` row. Pass: all four are refused and counted by reason.
- Class purge: purge one licence class that a test dataset holds. Pass: every manifest,
  dataset and checkpoint that holds it is gone, and the ledger lists them.
- Collapse check: train the encoder on the real dataset with three seeds. Pass: no seed
  predicts one class for more than the registered share of rows, and the out-of-time
  spread across seeds is within the registered bound.
- Invariance repeat: re-run the 14d padding, option-order and injection tests on the
  latest checkpoint. Pass: the same verdict as 14d.
- Lesson poisoning: enable one hostile lesson in a test cohort. Pass: the poisoning test
  fails it, and it never reaches the Validator.
- Label sources: feed the builder an outcome label marked from a VenueQuote, a feature
  filled from a Jev answer, a feature filled from the Observer's Claude triage, a
  paper row into a live dataset, and the outcome of an owner-originated order
  (`origin=owner`, D52). Pass: all five are refused and counted by reason.
- Forged reading: give the register reader a `TERMS_READING_ACCEPTED` record with a bad
  signature that would clear `THETADATA` for training. Pass: the class stays uncleared
  and the builder refuses its rows.
- Tampered dataset: change one byte of a dataset file after its manifest is written.
  Pass: training refuses with `DATASET_HASH_MISMATCH`.
- Purge of an eligible checkpoint: purge a class that a `fallback_eligible` test
  checkpoint holds. Pass: the checkpoint is gone, the flag is cleared, and the ledger
  lists both.
- Outage without a slot move: in the integration environment with the fake broker and
  the fake Jev, never on a deployed binding, start from a fixture where a Jev slot holds
  VETO and the local arm holds `fallback_eligible`, then make the fake Jev fail. Pass:
  the account goes REDUCING, exits continue, and no local answer is read in place of
  Jev (D22, D43). No deployed slot is moved for this drill.
- Local arm fence: call the local arm with no token and with a wrong token, and from
  library-gpu open an outbound connection. Pass: both calls are refused and pf blocks
  the connection (§3.5).

**Hardening.**

- [ ] Part 1 lists every finding with file and line; each fixed finding has a test.
- [ ] Each drill had a pass rule written before it ran, and is a fact file.
- [ ] The leakage and contamination drills were refused as designed.
- [ ] The origin and licence drill refused all four rows.
- [ ] The class purge removed every dependent checkpoint and cleared `fallback_eligible`.
- [ ] The label-source, forged-reading and tampered-dataset drills were refused as designed.
- [ ] The outage drill set REDUCING and used no local answer.
- [ ] The local arm refused calls without a valid token, and pf blocked its outbound connection.
- [ ] Three seeds were run and the collapse check passed.
- [ ] No drill raised any slot above SHADOW.

**Exit.** Every drill passed, or its failure is fixed and the drill re-run.

### Step 14H-evidence — Operational evidence of Phase 14

**Goal.** Produce the out-of-time evaluation report for the local encoder and the fitted
layers, from recorded runs, so that a later authority decision has evidence to read.

**Depends on.** 14H-review  **Change class.** Standard  **Open decisions.** OD-28

**Must close before.** 14d's verdict is used for any authority, including the D22
fallback role.

```text
You are implementing Step 14H-evidence of the granivan roadmap: operational evidence of
Phase 14.

Read first: docs/roadmap/02-architecture.md (§7, §8, §13.1, §19.2, §19.4, §19.5; G22, G27, G42, G45);
docs/roadmap/00-decisions.md (D21, D22, D43, D52, OD-17, OD-28); this file; the 14H-review note;
every evaluation record and manifest of this phase.

Before you change anything, check that 14H-review closed with every drill passed or
re-run, and that the out-of-time window used by 14d starts after the encoder's training
cutoff plus the embargo and after the base checkpoint's release date (OD-17). If one
differs, stop and report.

1. Report. For the first-scope question, write one report from the records only: counts
   per origin, licence class and label; the split boundaries, purge and embargo; each
   baseline, each fitted layer and the encoder on the out-of-time window (log loss,
   Brier, ECE with its interval, decision rule results); the margin over the better
   baseline; the invariance and hostile-case results; seed spread; the OD-28 measurement;
   the number of trials run (G27). Every figure is recomputed from raw answers by the
   reader, and the report cites each record hash.
2. Forward check. The local arm and the fitted layers answer in SHADOW on the deployed
   digests from the 14d verdict until at least the next review date of Step 6f. Score
   them on rows settled in that window, from stored answers only. Report: the rows
   settled and the minority count against OD-28 (500 and 100; fewer is
   `NOT_ENOUGH_LABELS`, never a pass); log loss against the better baseline on the same
   rows; the upper ECE bound; the share of missing local answers against the 5% limit of
   §19.2, each missing answer scored as the fallback in the decision-rule results (D43),
   never as a "no"; outcomes of owner-originated orders left out of every figure (G45,
   §19.2); the local arm's p99 latency against its slot timeout. Report whether the 14d
   result held. A merge that changes the checkpoint, the local arm or a fitted layer
   restarts the window (§13.1).
3. Device facts. Copy the 14c throughput and memory facts and the 14c2 latency fact into
   the report.
4. Gaps. List what is missing: absent answers, refused rows, questions without enough
   labels.

This step reads and reports. It changes no slot and no rung.

Tests: none new beyond the report's own check that every figure matches a recomputation
from raw answers.

Deliver per the Definition of done. This step is Standard (evidence and reports; no
authority change).
```

**Operational evidence.**

- The out-of-time evaluation report for the first-scope question, with every figure
  recomputed from raw answers and every record hash cited.
- The training manifests of every checkpoint used, from the ledger.
- The forward check on rows settled after the 14d verdict, run in SHADOW on the
  deployed digests until at least the next Step 6f review date, with the OD-28 counts,
  the ECE bound, the missing-answer share against 5% (§19.2) and p99 latency against the
  slot timeout.
- The device facts: training throughput, peak memory and serving latency on the Mac.
- The trial count for every registered evaluation.

**Hardening.**

- [ ] Every figure is recomputed from raw answers, and the report cites the record hashes.
- [ ] The evaluation window is after the training cutoff plus the embargo and after the base checkpoint's release date (OD-17).
- [ ] The forward check covers at least one review date after the verdict, on unchanged digests.
- [ ] The forward check reports `NOT_ENOUGH_LABELS` below 500 rows or 100 minority rows, never a pass.
- [ ] Missing local answers are at most 5% of the window, or the report says the result does not hold (§19.2).
- [ ] Absent answers and refused rows are reported, not hidden.
- [ ] No slot or rung changed.

**Exit.** The out-of-time evaluation report exists. Phase 14 ends.
