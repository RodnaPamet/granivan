# Phase 15 — Model authority

> **Status: living design** — no step in this phase has started.

**Purpose.** Until this phase every model slot is at SHADOW: its answers are recorded and
scored, and the rules twin trades (D33). This phase gives a slot more authority only by
the tests Step 6f wrote and hashed into the ledger before the first shadow answer
existed (OD-37), and takes it away again by the demotion rule 6f registered. It builds
the promotion path for VETO (System 1 questions and the Validator's reviewer, D9), the
two SELECT tiers for the Analyzer's System 2 (D44), and continuous demotion. It sits
after live stage 1 because a slot can only be judged on forward evidence (OD-17), and the
evidence arrives at about 6 to 10 entries a month on one index: Tier A needs about 40
decision opportunities and Tier B about 100 independent expiry clusters (D44, 6f's power
table). No step in this phase promotes a slot by itself: each step builds a gate, and a
promotion is an owner-signed command on a registered review date that the gate accepts
only with a passing verdict.

**Ends when.** Every test registered in 6f (as confirmed in 15a) has a verdict computed by
rule and written to the ledger, and every slot holds exactly the authority those verdicts
allow.

**Depends on.** Step 13b merged and live; Step 6f's hashed pre-registration in the ledger;
the shadow record of Phases 10, 11 and 12; and the Tier A count (about 40 decision
opportunities) or the Tier B count (about 100 expiry clusters) from 6f's power table
reached for at least one slot. Phase 15 does not wait for Phase 13 to close.

**On the critical path?** After live. Model authority is never a gate for live trading:
the rules twin trades without it, and Tier B is likely years away (README, D44).

## Before you start

- **Open decisions.**

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-16 | Unit of evidence for model authority | One decision opportunity, scored as outcome ÷ maximum loss, NO_TRADE = 0, net of API cost; clustered by expiry; baselines rules twin, keyed-random, NO_TRADE | 15a (default may not ship; it must have been settled and hashed in Step 6f) |
| OD-17 | May a model layer be backtested? | Forward only after the training cutoff, or the release date when none is published (`jev-1.14.0`: 2026-10-14) | none: default ships |
| OD-28 | When may a System 1 probability gate anything? | 500 out-of-time labels, 100 in the minority class, ECE upper bound ≤ 0.05 (five bins, 90% bootstrap), an abstain band; rechecked on review dates | none: default ships |
| OD-37 | Thresholds of the promotion test | Written and hashed in Step 6f; Step 15a may only tighten | 15a (default may not ship; it must have been settled in Step 6f) |
| OD-38 | What moves live stage 1 from APPROVE_EACH to AUTOMATIC? | 20 consecutive approved trades with no override and no reconciliation break, and a signed Mandate | 15d (Tier B acts only at AUTOMATIC; Step 13c settles OD-38) |
| OD-51 | Retention at model vendors | Standard retention, `retention_class` recorded per call | none: default ships |
| OD-59 | Sizing in model requests | No quantity, account value or P&L figure reaches a model; three size buckets | none: default ships |
| OD-61 | Model SELECT under AUTOMATIC | (c): refused by a source constant until OA-13 C1 is answered, unless the owner signs `AUP_READING_ACCEPTED` | none: default ships (refusal is the default). Decided by Step 15d |
| OD-63 | Widening hold | 10 minutes for every widening except a trade approval; a slot authority move upward is held | none: default ships |

OD-49 (D43) and OD-56 (D51) are decided and bind this phase as decisions.

- **Owner actions.**

| OA | Action | Needed by |
| --- | --- | --- |
| OA-13 | Written questions to Anthropic. C1 decides OD-61 (Tier B); C2 and C3 are not used here | 15d (C1). Without an answer, Tier B stays refused unless the owner signs `AUP_READING_ACCEPTED` |
| OA-16 | Apple ID hardened; a second signing device enrolled | 15b, 15c, 15d: every promotion is a signed widening with a hold |
| OA-7 | Bulgarian counsel on own-account trading (closed before 13a) | 15c and 15d read it: DT-33's "qualified person" must hold a licence only where law requires one |
| OA-12 | Stay a personal, non-professional subscriber | standing |

- **Facts this phase rests on.**

| Fact | Why it binds this phase |
| --- | --- |
| DT-32 | Anthropic's high-risk Finance rule covers "a personalized recommendation to buy, sell, hold, or allocate"; no consumer-only limit in the text. The version is the one effective 2026-11-12; a newer version lapses every `AUP_READING_ACCEPTED` (Step 15d) |
| DT-33 | A qualified person must meaningfully review the recommendation, with authority to change it, before it implements a decision; disclosure that AI was used; the person holds a licence where applicable law requires one (OA-7). Tier A is built to meet this through APPROVE_EACH; that is a reading, not a vendor answer |
| DT-34 | The fixed-rule exclusion fits the rules twin, not a model that chooses. Fully automatic model selection is the case the rule names. Holds Tier B (OD-61) |
| DT-36 | API inputs and outputs deleted within 30 days, except flagged content (inputs and outputs up to 2 years) and the other listed exceptions; `retention_class` recorded per call (OD-51) |
| DT-39 | Outputs may not train an AI model without authorisation; no model answer becomes a label or feature (G24) |
| S2-1 | Claude 5 knowledge cutoff June 2026: only forward units after the cutoff count (OD-17) |
| S2-3 | Retirement not before 2027-09-22 (Opus 5.5), 2027-09-28 (Sonnet 5.5): a forced pin change demotes automatically |
| S2-18 | A refusal is HTTP 200 with `stop_reason: "refusal"`: a missing answer, never a "no" |
| S2-22, S2-23, S2-24 | Spend-cap 429, best-effort availability and the error classes: the outage paths a slot at VETO or SELECT must survive |
| S1-6 | `jev-1.14.0` released 2026-10-14; no formal deprecation policy, only a stated intent of 30 days' notice for 1.14.0: pin changes will be forced, possibly at short notice |
| S1-15 | Jev costs about USD 0.00019 a request: a per-decision API cost is below one cent and must be kept as an exact decimal, never rounded to minor units (G1, OD-16 "net of API cost") |
| S1-13, S1-14, S1-16 | Jev incidents, no SLA, credits that expire: outages of a slot at VETO are expected |
| S1-22, S1-23 | Jev calibration is task-dependent and not published: the calibration gate is a precondition of VETO |
| S1-24, S1-25 | Option order and wording move Jev's answers: the position-bias check blocks promotion |

Unknowns this phase measures: the real count of decision opportunities and expiry
clusters per quarter (against 6f's estimate); the observed variance and correlation of the
paired score (against 3f's); the agreement rate of the two decision calls; the missing
rate per slot; the owner's rejection rate of model picks under Tier A; and Anthropic's
written answer to OA-13 C1.

- **Ported from.**

| What | From | Used in step |
| --- | --- | --- |
| Effective rung = minimum of narrowing terms; deny value below the lowest rung; an unknown stored value reads as the lowest rung | inflect-compliance `src/lib/agentic/autonomy-ceiling.ts`, `src/lib/identity/write-ladder.ts` (`coerceStoredMode`, `isAboveClamp`). Strip `AgentRiskTier`, MCP capability names, identity directions | 15b, 15c, 15d, 15e |
| Evaluation record: raw answers stored, every figure recomputed when read, a record that stores its own figure is refused, zero is never a pass | inflect-compliance `src/app-layer/ai/identity-match/evaluation-record.ts`, `src/lib/ai/evals/rag-record.ts`. Strip identity and retrieval metrics | 15a, 15b, 15c, 15d |
| Blind sample: a share of a VETO question's answers reviewed by the owner without seeing the answer; a disagreement narrows | inflect-compliance `src/lib/legacy-access/blind-sample.ts`. Replace unkeyed SHA-256 with a keyed HMAC; drop employee fields; wire the closure (inflect never called `agreesLaneClosed`) | 15b |
| Window under test never in its own baseline; no baseline is its own verdict | inflect-compliance `src/lib/agentic/circuit-breaker.ts`, `src/lib/agentic/behaviour-fingerprint.ts`. Re-parameterise to per-cycle windows | 15e |
| Ladder rung card: shows the server's blocked reason, offers only the next rung, narrowing one click, widening signed | inflect-compliance `src/components/admin/LadderRungCard.tsx`. Strip tenant hooks and `next-intl` | 15b |
| Keyed sample of executed trades for an owner look | inflect-compliance `src/lib/agentic/proposal-sampling.ts`. Drop tenant iteration and `deriveSubkey` | 15d |
| Pre-registration with only-tighten amendments, seeded random null, "sample too small" | BijectiveLabs/bitra (MIT, keep the notice), `evaluation/arena.py`, `evaluation/stats.py`. Ideas reused from 6f; add tests against known examples before trusting any copied code | 15a |
| Process exam on pure-noise and planted-edge synthetic worlds | DuFanYin/optra (Apache-2.0), `research/promotion.py`, `research/exam.py`. Rebuild the idea; its gate numbers are untuned | 15H-review |
| Stationary bootstrap and multiple-comparison tests | bashtage/arch (NCSA/MIT-style text; the API licence field reads NOASSERTION, keep a copy of LICENSE.md), `arch/bootstrap`. Depend on it, pinned exactly, only if 6f registered it | 15a, 15e |

G33 binds every row: no file from a copyleft or unlicensed repository, every dependency
pinned exactly.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-79 | Model promotion parameters that the Step 6f registration fixes |
| OA-29 | A quarterly read of the vendors' policy pages |

## Steps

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

No promotion takes effect before Step 15e is merged: from Step 15b the signer refuses any
upward slot move while the demotion monitor's heartbeat is stale
(`DEMOTION_MONITOR_STALE`), and the monitor is built in 15e. The order of the outline is
kept; this guard makes the order safe.

### Step 15R — Re-baseline Phase 15

**Goal.** Bring this phase file in line with the code as built, the facts sheet and every
decision taken since it was written, before any step of the phase starts.

**Depends on.** 13b  **Change class.** Standard  **Open decisions.** OD-16, OD-17, OD-28, OD-37, OD-38, OD-61, OD-63

```text
You are implementing Step 15R of the granivan roadmap: re-baseline Phase 15. This is a
documentation-only pull request. Change no code.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.5 Proposal, §4.10
ApprovalRequest, §4.11 Mandate, §5.1, §5.2 Model authority, §6 layer table, §6.3.1
refusal codes, §7 Models, §13, §15, §19 Evidence for model authority; G4, G12, G19 to
G24, G27, G39, G40, G45, G46, G47); docs/roadmap/00-decisions.md (D9, D22, D23, D25,
D26, D33, D43, D44, D47, D48, D51; OD-16, OD-17, OD-28, OD-37, OD-38, OD-51, OD-59,
OD-61, OD-63; OA-7, OA-13, OA-16); docs/roadmap/phases/phase-15-model-authority.md;
docs/roadmap/01-facts.md (DT-32 to DT-36, DT-39, S2-1, S2-3, S2-18, S2-22 to S2-24,
S1-6, S1-13, S1-22 to S1-25) and every file in docs/facts/ dated after this phase file.

1. Open the code as built and compare it with what this phase file assumes. For each item,
   record the real path and name, or "missing":
   - the pre-registration written in Step 6f: its ledger record type, its hash, its
     ledger sequence number, and the schema it uses (expected in packages/core, with the
     statistics in py/quant);
   - the first shadow answer of every slot in the ledger, by sequence number;
   - the `slot_authority` table and who may write it (§3.4), the `review_verdict` table,
     the `validator-review` process (Step 4i) and its slots (Steps 10e, 11d);
   - the Analyzer's two decision calls and the rule used to combine them (Step 11b, §7);
   - the keyed-HMAC candidate shuffle and its record (Step 11c);
   - the model pin and served-model record per call (Step 11a), and the version bridge
     (Step 10f);
   - the evaluation-record gate (Step 10e) and the calibration code (Step 10d);
   - outcome scoring and counterfactuals (Step 6e), the `origin` field (Step 6b, G45),
     and the owner order form (Step 8f2);
   - the signing verifier and the hold (Step 4h), the ladder code in packages/core, and
     the desk ladder card (Step 8f), if built;
   - the `granivan` host-console CLI: the directory it is built in (§10 does not name
     one) and how a new subcommand is added, because Steps 15a and 15a2 add
     `granivan prereg amend` and `granivan authority verify`;
   - the ApprovalRequest card on the desk (Step 4h) and on iOS (Step 9c), and whether
     each renders every field of the canonical bytes;
   - the PUSH sender (Step 7f) and the session-table reader (Step 1g0).
2. Check the ledger order: the 6f pre-registration must precede the first shadow answer
   of every slot it covers. If it does not for any slot, stop and report: that slot's
   test is void, and only the owner can say what follows.
3. Read 6f's hashed text and list every place where this phase file says something
   different. Known candidates to check: whether the 5-trading-day candidate-mark
   indicator "can only block" (outline) or "decides nothing" (§19.2); whether the 10%
   rule is "within 10% of the rules choice's maximum loss" or "within 10% of the cap";
   the fallback a missing answer is scored as under SELECT, compared with what D43 makes
   the live system do (NO_TRADE); the list of automatic demotion triggers; whether Tier A
   must only be "not worse than the rules" (D44) or must also beat the keyed-random
   baseline (OD-16 says promotion must beat both); whether the position-bias check is a
   difference by shown position or a position-frequency difference from the rules twin
   (§19.2); the rule that combines the Analyzer's two decision calls; whether a review
   date may be removed by an amendment (removing one makes a verdict valid for longer,
   Step 15b's `SLOT_MOVE_VERDICT_STALE`). 6f's hashed
   text wins over this file and over §19, because it is the registered test. Edit this
   file to match it.
4. Re-check in 00-decisions.md: OD-16 and OD-37 must be settled (they may not ship on a
   default). OD-38 must be settled before 15d. Record the current status of OD-61 and
   whether OA-13 C1 has an answer; if it has, the answer must be in docs/facts/.
5. Re-check facts that move: the Claude model ids and their retirement dates (S2-1,
   S2-3), the current `jev` versions (S1-6), the Anthropic Usage Policy version in force
   (DT-32 to DT-34). A newer Usage Policy version than 2026-11-12 is a finding: it
   changes what an `AUP_READING_ACCEPTED` record may name.
6. Count, per slot, the decision opportunities and expiry clusters recorded so far that
   count under OD-17 (after the training cutoff), and write the counts into the "Depends
   on" line of this phase file with the date. Do not compute any test statistic.

Edit only docs/roadmap/phases/phase-15-model-authority.md. In the pull request body,
list every difference you found and the edit you made for it. If a difference would
change a safety rule (who may promote, the signature or hold on a promotion, a refusal,
the Tier B refusal, the demotion triggers, the order of the pre-registration and the
first answer), do not edit it: stop and ask the owner.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**
- [ ] Every contract the phase relies on is listed with its real path, or marked missing.
- [ ] The ledger order check (pre-registration before the first shadow answer) is done for every slot, with sequence numbers in the pull-request body.
- [ ] Every difference between 6f's hashed text and this file is listed, and this file now follows 6f.
- [ ] OD-16 and OD-37 are confirmed settled; OD-38 and OD-61 status recorded.
- [ ] Per-slot opportunity and cluster counts are recorded with their date; no statistic is computed.
- [ ] No code file changed.

**Exit.** The phase file matches the code as built and 6f's hashed text, and the pull
request lists every difference.

### Step 15a — Confirm the registered tests

**Goal.** A ledger record confirms, per slot, which test from Step 6f's pre-registration
applies, which review dates it is judged on, and how much forward evidence exists. Any
change to the registered test after shadow data was seen is possible only as a listed
tighten operation, recorded with the fact that its author had seen the data (OD-37).
After this step nobody can loosen a test, move its unit or add a review date.

**Depends on.** 15R  **Change class.** Significant  **Open decisions.** OD-16, OD-17, OD-37

```text
You are implementing Step 15a of the granivan roadmap: confirm the registered tests.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.1 encoding, §4.13 ledger
record, §5.2, §19; G23, G24, G26, G27, G35, G36, G45, G49); docs/roadmap/00-decisions.md
(D23, D33, D44, D51; OD-16, OD-17, OD-37); docs/roadmap/phases/phase-15-model-authority.md
("Step 15a"); docs/roadmap/01-facts.md (S1-6, S2-1); the evaluation-record method in
docs/roadmap/port-inflect/part-b-agents-and-models.md ("Evaluations and model
operations"); and the code as built: the Step 6f pre-registration record and its schema
(packages/core), its statistics in py/quant, the ledger sealing API (packages/ledger), the
`origin` field (Step 6b) and outcome scoring (Step 6e).

Before you change anything, check that the 6f pre-registration exists in the ledger with
a hash, that its schema names the unit (OD-16), the clustering, the baselines, the review
dates, the demotion rule, the veto test, both D44 tests, the Holm family rule, the
missing-answer rule and the contamination gate, and that Step 15R recorded the
pre-registration before every covered slot's first shadow answer. If any of this differs,
stop and report. Do not build around it.

1. Amendment schema. Add `PreregistrationAmendment` to packages/core: the hash of the
   record it amends, a list of operations, `author_has_seen_shadow_data: true` (a literal;
   any other value fails the schema), the instant, and a free-text reason that no later
   code reads. Canonical JSON, versioned (§4.1).
2. Tighten operations, as a closed list checked by code, never by a diff heuristic (the
   same shape as the Mandate's tighten operations, §4.11): lower alpha; raise the margin a
   slot must beat a baseline by; raise a minimum count of opportunities or clusters; raise
   the agreement floor of the two decision calls above 0.80; lower the missing-answer
   ceiling below 5%; raise the p-value below which position bias blocks (blocks more);
   lower the veto-rate cap below 25%; raise the veto margin; add a baseline a slot must
   beat; add a test to the Holm family; add an automatic demotion trigger; lower the CUSUM
   threshold; add a blocking precondition. Anything else
   (a new unit, a changed metric, a removed baseline, an added or removed review date, an
   earlier contamination cutoff, a changed seed rule, a widened data window) is refused with
   `PREREG_AMENDMENT_LOOSENS`, naming the operation. An unknown operation is refused the
   same way. A removed review date is refused because it is not a pure tighten: it keeps
   a verdict valid for longer (Step 15b refuses a verdict only after the next registered
   date) and drops a calibration recheck (OD-28) that a demotion trigger reads.
3. Write path. Amendments are files committed under evals/preregistration/ in a reviewed
   pull request, and written to the ledger by the host-console command
   `granivan prereg amend <file>` (add it to the `granivan` CLI where Step 15R recorded
   it lives), never by a job. Writing one needs no owner signature,
   because it only narrows (G40). The command verifies the base hash is the 6f record or
   an earlier amendment of it, and refuses `PREREG_HASH_MISMATCH` otherwise.
4. Effective registration. One pure function in packages/core returns the registered test
   for a slot: the 6f record with every amendment applied in ledger order. Every later step
   reads tests only through it. A slot the registration does not cover has no test and
   cannot be promoted; say so in the report. A slot created after 6f (for example a
   local System 1 from Step 14d) needs its own pre-registration hashed before its first
   answer; this step does not write one.
5. Confirmation report, written to the ledger as a `PREREG_CONFIRMATION` record and shown
   read-only on the desk through one `/api/v1` operation (G44). Per slot: the test that
   applies (veto test, Tier A, Tier B), the registered review dates, and counts recomputed
   from ledger rows: decision opportunities and expiry clusters after the training cutoff
   (OD-17; Claude 5: knowledge cutoff June 2026, so units from 2026-07-01, S2-1;
   `jev-1.14.0`: release date 2026-10-14, S1-6), units excluded as
   `origin=owner` (G45), units `unsettleable: licence` (G19), units before the cutoff,
   missing answers. Add a power re-estimate using the observed variance and correlation
   beside 6f's estimate. It is reported only; it can change nothing except through a
   tighten operation.
6. Add the two refusal codes to the refusal-code enum in packages/core and to
   02-architecture.md §6.3.1.

Out of scope: computing any test statistic or verdict (Step 15a2), any authority change.
Data: the report reads only ledger rows; units derived from a licence class whose
register row does not clear evaluation are counted as `unsettleable: licence`, never
scored (G19).

Tests: unit tests for every tighten operation (accepted) and for each refused example
(new unit, removed baseline, added review date, removed review date, earlier cutoff,
unknown operation), each
asserting `PREREG_AMENDMENT_LOOSENS`; a property test that applying any sequence of
accepted operations never lowers any threshold's strictness; a test that a base hash that
is not in the 6f chain is refused `PREREG_HASH_MISMATCH`; an integration test against real
Postgres and a fixture ledger that the report counts match a hand count, that owner-origin
and pre-cutoff units are excluded, and that an empty slot reports zero and "not enough
evidence", never a pass. CI runs on fixtures only (G49).

Deliver per the Definition of done. This step is Significant (a new ledger record type
that governs every later promotion). The pull request carries a rollback plan (revert;
amendment records already written stay in the ledger and are ignored by the reverted
code, which reads only the 6f record, so a revert can only loosen back to 6f, and no
promotion path exists yet) and a risk note.
```

**Hardening.**
- [ ] Every operation outside the closed list is refused `PREREG_AMENDMENT_LOOSENS`, including an unknown one and a removed review date.
- [ ] A property test shows no sequence of accepted amendments makes any test easier to pass.
- [ ] An amendment whose base is not in the 6f chain is refused `PREREG_HASH_MISMATCH`.
- [ ] An amendment without `author_has_seen_shadow_data: true` fails the schema.
- [ ] No job or service can write an amendment; only the host-console command does.
- [ ] Counts exclude `origin=owner` units and units before the training cutoff, and are recomputed from ledger rows.
- [ ] A slot with no evidence reports "not enough evidence", never a pass.
- [ ] A slot not covered by the registration is reported as having no test.

**Exit.** A `PREREG_CONFIRMATION` record is in the ledger and the desk shows each slot's
registered test, review dates and counts.

### Step 15a2 — Review job and verdict records

**Goal.** On each registered review date, and only then, a job computes every registered
test's verdict by rule and seals it in the ledger as a record that holds its raw inputs.
Anyone can recompute it and must get the same bytes. Every later promotion and every
demotion check reads these records. This step is split out of 15a so that the
confirmation and the statistics are reviewed separately.

**Depends on.** 15a  **Change class.** Significant; live-affecting  **Open decisions.** OD-16, OD-28, OD-37

```text
You are implementing Step 15a2 of the granivan roadmap: the review job and verdict
records.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.4 database roles, §4.13, §5.2,
§7, §19; G1, G3, G13, G19, G22, G23, G24, G27, G36, G45, G48, G49, G52);
docs/roadmap/00-decisions.md (D9, D23, D43, D44, D51; OD-16, OD-17, OD-28, OD-37);
docs/roadmap/phases/phase-15-model-authority.md ("Step 15a2"); docs/roadmap/01-facts.md
(S1-15, S1-22, S1-23, S1-24, S1-25, S2-18); inflect-compliance
src/app-layer/ai/identity-match/evaluation-record.ts, src/lib/ai/evals/rag-record.ts and
src/lib/ai/evals/parse-record.ts (the evaluation-record pattern: raw answers stored, every
figure recomputed when read, zero is never a pass; build granivan's record new, with its
own canonical-JSON module, and drop every identity and retrieval metric); and the code as built: the effective-registration
function and `PREREG_CONFIRMATION` (Step 15a), py/quant statistics from Step 6f, the
session table (Step 1g0), the Postgres job queue (Step 0f), outcome scoring (Step 6e),
calibration (Step 10d), the two decision calls (Step 11b) and the candidate shuffle record
(Step 11c).

Before you change anything, check that the effective-registration function exists and
that 6f's statistics code (unit scoring, cluster bootstrap or HAC, CUSUM parameters, the
veto test) exists in py/quant as 6f registered it. If the code differs from the
registered text, stop and report: the registered text wins and the owner decides.

1. Verdict record schema in packages/core: test id, slot id, rung or tier sought, the
   effective-registration hash, review date, data cutoff instant, the ledger references
   of every unit row used, the model pins and cohorts covered, the seed, and the raw
   inputs each figure is computed from. A verdict is one of `PASS`, `FAIL`,
   `INSUFFICIENT_SAMPLE`, `BLOCKED` (with every failed precondition named). The record
   never stores a figure the reader cannot recompute; a record whose stored figure does
   not recompute is refused (`VERDICT_DOES_NOT_RECOMPUTE`).
2. The job. A queue job in apps/worker, `model-authority-review`, scheduled by the
   session table (America/New_York, G3) after the close of each registered review date.
   On any other date it refuses (`REVIEW_DATE_NOT_REGISTERED`) and writes that refusal to
   the ledger. It calls py/quant for every statistic; the worker does no statistics itself.
3. Inside one run, in this order, per test: select units through the effective
   registration (forward only, OD-17; `origin=owner` excluded, G45; `unsettleable` units
   counted, never scored); score missing answers as the registered fallback; check the
   preconditions 6f registered (two-call agreement at least 80%; missing at most 5%; no
   position bias at p < 0.01 by shown position; for a probability, the OD-28 calibration
   gate; no unit before the contamination cutoff); compute the statistic with clustering
   by expiry; then apply the Holm correction across every test reviewed on that date. A
   test below its minimum count is `INSUFFICIENT_SAMPLE`; zero units is never a pass.
   The tests themselves are exactly as 6f registered them; the expected shapes, which the
   registered text overrides, are:
   - every test compares the slot with the registered baselines (OD-16: the rules twin,
     the keyed-random choice and NO_TRADE) on the same snapshot;
   - the veto test (15b): the rules trades the slot would have vetoed have a lower mean
     normalised outcome than the rest by the registered margin, one-sided, clustered by
     expiry; the veto rate is at most 25% of entries; calibration (OD-28) is a
     precondition, not the test;
   - Tier A (15c, D44): stable picks (the two-call agreement above) and not worse than the
     rules over the registered count, about 40 decision opportunities;
   - Tier B (15d, D44): the full clustered test over the registered count, about 100
     independent expiry clusters;
   - the 5-trading-day candidate-mark leading indicator is used only in the way 15R
     recorded from 6f's text (it may block a verdict; it never makes one pass);
   - if the registration restricts picks to candidates within 10% of the rules choice's
     maximum loss, units outside the band are scored as that rule says; if it does not,
     the record reports the score both ways, restricted and unrestricted, and the verdict
     uses the one 6f named.
4. Determinism. The seed is SHA-256 of (effective-registration hash, review date, test
   id). The same inputs give byte-identical canonical JSON. Add the host-console command
   `granivan authority verify <verdict-hash>` that recomputes a record from the ledger and
   prints MATCH or the first difference.
5. Cost. Metrics are net of each decision's recorded API cost (OD-16). The cost is an
   exact decimal with its currency, never rounded to minor units (a Jev request costs
   about USD 0.00019, S1-15); outcome, maximum loss and cost are subtracted and divided in
   exact decimal, and a currency mismatch is refused, never converted silently (G1). Only
   the final dimensionless score may become a float for the statistics. The run itself
   makes no model call.
6. Desk. One read-only `/api/v1` operation lists verdicts per slot with every reason (G44).
7. Add `VERDICT_DOES_NOT_RECOMPUTE` and `REVIEW_DATE_NOT_REGISTERED` to the refusal-code
   enum and §6.3.1.

Model rules this step keeps: it reads recorded answers only; it never calls a model,
never gives a model a tool, and changes no authority. A missing or refused answer
(S2-18) is scored as the registered fallback, never as "no". Data: units whose inputs
carry a licence class not cleared for evaluation are `unsettleable: licence` (G19).

Out of scope: any authority change (15b to 15d), the continuous CUSUM monitor (15e).

Tests: golden tests of each statistic against known examples (a fixed small data set
with a hand-computed answer; a planted difference the test must find; pure noise whose
pass rate over 1,000 seeded worlds is not above alpha beyond a one-sided 99% binomial
bound); a test that a sub-cent API cost changes the score exactly and is never rounded
to zero; a test that 40 opportunities in one
expiry cluster count as one cluster; a test that owner-origin rows never enter a score; a
test that missing answers are scored as the fallback and that 6% missing gives `BLOCKED`;
a test that a position-biased answer set gives `BLOCKED`; a veto test whose veto rate is
above 25% of entries does not pass, and one whose calibration precondition fails gives
`BLOCKED`; a slot that matches the rules twin but not the keyed-random baseline is judged
by the registered rule for each baseline; Holm over three tests on one
date; a run on a date not registered refuses; byte-identical recompute through the CLI; a
tampered stored figure is refused. CI uses fixture ledgers and recorded answers only (G49).

Deliver per the Definition of done. This step is Significant and Live-affecting (a new
job in worker-live whose records gate authority): it reaches live through a promoted
manifest after the D47 dwell. Rollback: revert the manifest; verdict records already
written stay in the ledger and gate nothing until 15b exists. Risk note: a wrong
statistic could later promote a slot; the recompute CLI and 15H-review's process exam are
the checks.
```

**Hardening.**
- [ ] The job refuses on a date the registration does not list, and the refusal is in the ledger.
- [ ] Zero units, or fewer than the registered minimum, give `INSUFFICIENT_SAMPLE`, never `PASS`.
- [ ] Opportunities sharing an expiry are one cluster in every test.
- [ ] Owner-origin units never enter a score; pre-cutoff units never count.
- [ ] Missing answers are scored as the registered fallback; above 5% missing gives `BLOCKED`.
- [ ] Two-call agreement below 80% and position bias at p < 0.01 each give `BLOCKED`.
- [ ] Holm correction spans every test reviewed on the same date.
- [ ] The veto test caps the veto rate at 25% of entries and treats calibration as a precondition; every test compares against the registered baselines (rules twin, keyed-random, NO_TRADE).
- [ ] Where the registration does not restrict picks to the 10% band, the record reports scores both ways.
- [ ] `granivan authority verify` reproduces every record byte for byte; a tampered figure is refused.
- [ ] Pure noise passes at most at the registered alpha (within a one-sided 99% binomial bound) over 1,000 seeded worlds; a planted effect is found.
- [ ] API cost is an exact decimal with currency; a sub-cent cost is never rounded away, and a currency mismatch is refused (G1).
- [ ] A unit whose inputs or label carry a licence class not cleared for evaluation is `unsettleable: licence` and never scored; IBKR-delivered data is cleared for pricing and placing orders at IBKR only (G19).

**Exit.** On the next registered review date the job writes a verdict record for every
registered test, and each one recomputes with the CLI.

### Step 15b — SHADOW to VETO for System 1

**Goal.** A System 1 question, or the Validator's System 2 reviewer (Step 11d), can move
from SHADOW to VETO, and only through a passing veto-test verdict (15a2), an owner
signature verified by the Validator signer, and the widening hold. At VETO its answer can
refuse an entry and never cause one (D9). This step also builds the general slot-move
gate and the effective-rung function that Steps 15c to 15e reuse.

**Depends on.** 15a2  **Change class.** Significant; live-affecting  **Open decisions.** OD-28, OD-63

```text
You are implementing Step 15b of the granivan roadmap: SHADOW to VETO for System 1
questions and the reviewer.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.4, §3.5 "The Validator is
split", §5.2, §5.5 the slot-outage trigger, §6 layer table, §6.3 order of checks,
§6.3.1, §15, §19.3, §19.4; G11, G12, G13, G20, G21, G22, G23, G39, G40, G46, G47);
docs/roadmap/00-decisions.md (D9, D22, D26, D36, D43, D48; OD-28, OD-63; OA-16);
docs/roadmap/phases/phase-15-model-authority.md ("Step 15b"); docs/roadmap/01-facts.md
(S1-6, S1-13, S1-22, S1-23, S2-18, S2-22, S2-24); inflect-compliance src/lib/agentic/autonomy-ceiling.ts
and src/lib/identity/write-ladder.ts (read for the pattern; port, do not copy tenancy);
and the code as built: `slot_authority`, `review_verdict`, services/validator-review
(Step 4i), the reviewer (Step 11d), System 1 wiring (Step 10e), the canary (Step 10c),
the signing verifier and hold (Step 4h), the verdict records (Step 15a2) and the desk
ladder card (Step 8f).

Before you change anything, check that `slot_authority` is written only by the
`validator` role after verifying a signature, that `validator-review` writes only
`review_verdict`, that every slot's stored authority is OFF or SHADOW (G46), and that the
signer already handles `MODEL_VETO` and `REVIEW_ABSENT` as §6.3.1 says. If any differs,
stop and report.

1. Effective rung. One pure function in packages/core: effective rung = the minimum of a
   source-constant clamp per layer and system, the stored signed rung, every active
   demotion hold (table `slot_demotion`, built empty here, filled in 15e), the Mandate
   (15c) and any Tier B cap (15d). An unknown stored value reads as OFF. A row without a
   valid owner signature reads as the lowest rung (G39). The clamps: every System 1 slot
   and the Validator's System 2 reviewer at most VETO (D9); Observer slots and Executor
   supervisor slots at SHADOW (this phase promotes neither); the Analyzer's System 2 at
   most SELECT tier B. Port the shape of `autonomy-ceiling.ts`: the deny value sits below
   the lowest rung.
2. Slot-move command. A canonical `SlotAuthorityMove` object: binding, slot id, from rung,
   to rung, verdict record hash, effective-registration hash, nonce, 5-minute expiry
   (§15 point 5). The owner signs it on the desk with a passkey (D48); DESK only carries
   bytes. The Validator signer verifies it (G39), then applies these gates in order and
   refuses with a stable code: signature (`APPROVAL_SIGNATURE_INVALID`); one rung only
   (`SLOT_MOVE_SKIPS_RUNG`); layer clamp (`SLOT_MOVE_LAYER_CAP`); verdict record exists,
   is `PASS`, is for this slot and rung, and its effective-registration hash is the
   current one (`SLOT_MOVE_NO_PASSING_VERDICT`); signed before the next registered review
   date (`SLOT_MOVE_VERDICT_STALE`); the slot's pin equals the verdict's pin
   (`SLOT_MOVE_PIN_MISMATCH`); no demotion hold newer than the verdict's first unit
   (`SLOT_DEMOTION_HELD`); the demotion monitor heartbeat is fresh
   (`DEMOTION_MONITOR_STALE`; no monitor exists until 15e, so every upward move refuses
   until then). A passing move waits out the hold (OD-63) with a PUSH to every enrolled
   device; one tap cancels. Then the signer writes `slot_authority` and a ledger record.
   A move is signed per binding; a payload signed for paper is refused by live.
3. Narrowing. A demotion to SHADOW or OFF needs a session and one tap (G40), takes effect
   at once, and is written as a `slot_demotion` row through an owner command.
4. VETO in the signer. At VETO, the signer reads `review_verdict` for the sealed proposal
   from its own zone: a veto refuses `MODEL_VETO` naming the slot; no answer refuses
   `REVIEW_ABSENT`. For a probability, the threshold and the abstain band are exactly the
   rule the veto test scored (OD-28, §19.4); if the code cannot read that rule from the
   effective registration, stop and report. A verdict computed in BRAIN is never read.
   Exits never pass through this check (G11).
5. Outage. A slot at VETO whose canary fails sets REDUCING through the existing trigger;
   it lifts itself when the canary passes and no other trigger is held (D22, D43). An
   answer that is a refusal (S2-18), a timeout or a malformed answer is absent, never
   "no veto" (G22). A 429 `enforced_spend_limit_reached` (S2-22) is an outage that no
   retry can end before the next month or a tier change: it is recorded with its error
   class, never retried, and the step report states that a VETO slot then holds the
   account at REDUCING until the owner demotes it by one tap or raises the cap. A
   Jev `jev-latest` or `jev-preview` alias is never a pin (S1-6): a slot whose pin is an
   alias is refused any move above SHADOW (`SLOT_MOVE_PIN_MISMATCH`).
6. Desk. The ladder card (Step 8f; port inflect-compliance
   src/components/admin/LadderRungCard.tsx, stripping tenant hooks and `next-intl`) shows each slot's effective rung,
   the term that bounds it, the latest verdict and its reasons, and offers only the next
   rung, and only when a `PASS` verdict exists.
7. Add every new code to the enum and §6.3.1.

Model rules: outputs stay schema-validated; no slot gains a tool that sends an order or
reads a broker (§3.5); the reviewer still never sees the Analyzer's rationale; requests
stay on the model-view allowlist and pass the egress guard (G20); every answer is
recorded for replay; SHADOW slots are unaffected.

Tests: one case file per refusal code above; a slot cannot skip from SHADOW to SELECT; a
System 1 slot can never exceed VETO whatever is stored; a `slot_authority` row written
with the `desk` or `worker` role is refused or ignored; a verdict for another slot, rung
or registration is refused; a hold cancelled from a second session leaves the rung
unchanged; at VETO a veto refuses the entry and an absent answer refuses the entry, while
an ExitIntent on the same structure is sent (real Postgres, fake broker); a VETO slot's
canary failure sets REDUCING and a passing canary lifts it; property test that the
effective rung never exceeds any of its terms. CI uses fakes only (G49).

Deliver per the Definition of done. This step is Significant and Live-affecting (the Validator signer
and a security boundary change): it reaches live only through a promoted manifest after
the D47 dwell. Rollback: revert the manifest; any slot moved to VETO under it reads as
SHADOW under the old code because the old signer ignores unknown move records; also
demote by one tap first. Risk note: a wrong veto refuses good entries; an outage at VETO
stops entries (D43). Name both in the pull request.
```

**Hardening.**
- [ ] Every gate in item 2 has a case file that proves its refusal code.
- [ ] No upward move takes effect while the demotion monitor is stale; before 15e every upward move refuses.
- [ ] A System 1 slot or the reviewer can never exceed VETO; Observer and supervisor slots stay at SHADOW.
- [ ] Authority rows written with the `desk` or `worker` role are refused or ignored.
- [ ] At VETO, a veto and an absent answer both refuse the entry; the exit on the same structure is still sent.
- [ ] A refusal, timeout or malformed answer is absent, never "no veto".
- [ ] A spend-cap 429 (S2-22) is recorded as an outage, never retried, and its effect at VETO (entries stop until demotion) is named in the step report.
- [ ] A slot pinned to a moving alias (`jev-latest`, `jev-preview`) cannot move above SHADOW.
- [ ] A VETO slot's outage sets REDUCING and lifts itself on a passing canary; a SHADOW slot's outage changes nothing.
- [ ] A hold is cancelled by one tap from any session, with no signature.
- [ ] A move signed for paper is refused by live.

**Exit.** The signer accepts a signed, held move to VETO only with a passing verdict, and
the desk shows each slot's effective rung and what bounds it.

### Step 15b2 — Blind sample for VETO questions

**Goal.** Once a System 1 question holds VETO, a keyed share of its answers is shown to
the owner without the answer, and the owner's own call is compared with it. A
disagreement on an answer that vetoed, or would have vetoed, an entry narrows the
question to SHADOW. This is a check on real data that the shadow test cannot give. It is
split from 15b to keep 15b reviewable.

**Depends on.** 15b  **Change class.** Significant; live-affecting  **Open decisions.** OD-28

```text
You are implementing Step 15b2 of the granivan roadmap: the blind sample for VETO
questions.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.11 policy keys, §5.2, §9.3,
§15 point 6; G12, G19, G22, G24, G40, G44, G47); docs/roadmap/00-decisions.md (D9, D23, D43;
OD-28); docs/roadmap/phases/phase-15-model-authority.md ("Step 15b2"); inflect-compliance
src/lib/legacy-access/blind-sample.ts and tests/unit/legacy-blind-sample.test.ts (read
the reasoning; port the idea); and the code as built: the effective rung and
`slot_demotion` (Step 15b), the effective registration (Step 15a), the question registry
(Step 10b) and `review_verdict`.

Before you change anything, check that `slot_demotion` exists and is read by the
effective-rung function, and that the effective registration lists the blind-sample
disagreement as a demotion trigger (added by a 15a tighten operation). If the trigger is
not listed, build the sample as a report that demotes nothing and say so in the pull
request; the owner may add the trigger with `granivan prereg amend`.

1. Membership. An answer is in the sample when HMAC-SHA256(key, answer record id),
   read as an unsigned 32-bit number, is below the rate times 2^32. The key is a new
   random 32-byte secret file mounted only into `worker-<binding>`, mode `0400`, like the
   other secrets of §3.3; add its row to the §3.3 key table in this pull request. Tests
   use a fixed fixture key. The rate is the Mandate policy key `blind_sample_rate` (no default in
   code; a missing key means no sample and the question is reported as unsampled, G12).
   The inflect code used plain SHA-256; replace it, and keep its rule that the same answer
   is in or out every time it is listed.
2. Owner view. A desk queue (one `/api/v1` operation, G44) shows each sampled item with
   the question's text inputs exactly as the model saw them, and never the model's
   answer. The owner answers with the question's own options. The owner's answer and the
   model's answer are compared in the worker, not in the browser.
3. Closure. A disagreement on an item where the model vetoed, or where the owner would
   have vetoed, writes a `slot_demotion` row for that question (reason
   `BLIND_SAMPLE_DISAGREEMENT`), a ledger record and a PUSH. Inflect left this closure
   unwired; wire it and test it.
4. Labels. The owner's blind answers are owner-authored labels (G24, D23); they may feed
   calibration and later training under the question registry's rules. Each blind label
   carries `origin=owner_authored` and the licence classes of every input it was given
   (G19, G24); a label with an uncleared class never enters calibration or training. The
   model's answer never becomes a label.

Model rules: the sample reads recorded answers only and calls no model. Missing answers
are not sampled and are reported as missing (G22).

Tests: membership is stable across listings and uniform over 10,000 synthetic ids within
a binomial bound; the key changes membership; a missing `blind_sample_rate` samples
nothing and reports it; the owner view never contains the answer (contract test on the
`/api/v1` response); a disagreement on a vetoed item writes `slot_demotion` and the next
signer read gives SHADOW; a disagreement where the model did not veto but the owner
would have also demotes; agreement writes nothing; an unlisted trigger reports and never
demotes; a blind label from an input with an uncleared licence class never reaches the
calibration set. Real Postgres, fixture answers and a fixture key; CI calls no vendor
(G49).

Deliver per the Definition of done. This step is Significant and Live-affecting (a new demotion path
read by the signer): live through a promoted manifest after the D47 dwell. Rollback:
revert; demotions written stay in force, because a demotion only narrows. Risk note: an
owner mistake demotes a good question; re-promotion follows the registration.
```

**Hardening.**
- [ ] Membership uses a keyed HMAC and is stable across listings.
- [ ] The owner view never shows the model's answer.
- [ ] A disagreement on a vetoed item demotes the question to SHADOW at the next signer read.
- [ ] A missing `blind_sample_rate` key samples nothing and says so.
- [ ] Without the registered trigger, the sample reports and demotes nothing.
- [ ] The model's answer never becomes a label.
- [ ] A blind label inherits the licence classes of its inputs; an uncleared one never enters calibration or training (G19).

**Exit.** The desk queue shows blind items for each VETO question, and a recorded
disagreement demotes the question.

### Step 15c — Tier A: SELECT under APPROVE_EACH

**Goal.** The Analyzer's System 2 slot can move from SHADOW to SELECT tier A after a
passing Tier A verdict (D44: stable picks and not worse than the rules over about 40
decision opportunities). At tier A the model's candidate goes forward instead of the rules
twin's only while the execution authority of that (venue, strategy) is APPROVE_EACH, so
the owner reviews and signs every pick before it is sent. That review is the "qualified
person" step of Anthropic's high-risk Finance rule (DT-33). The Mandate names the slot
and its pin.

**Depends on.** 15b  **Change class.** Significant; live-affecting  **Open decisions.** OD-16, OD-37, OD-59, OD-63

```text
You are implementing Step 15c of the granivan roadmap: Tier A, SELECT under
APPROVE_EACH.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.5 Proposal, §4.10
ApprovalRequest, §4.11 Mandate, §5.1, §5.2, §6.2 Analyzer, §6.3, §6.3.1, §7, §9.4,
§15, §19; G4, G5, G6, G7, G11, G12, G14, G20, G22, G23, G24, G39, G40, G45);
docs/roadmap/00-decisions.md (D25, D26, D33, D43, D44, D52; OD-16, OD-37, OD-38, OD-59,
OD-63; OA-7, OA-16); docs/roadmap/phases/phase-15-model-authority.md ("Step 15c");
docs/roadmap/01-facts.md (DT-32, DT-33, DT-34, S2-1, S2-18); and the code as built: the
effective rung and slot-move gate (Step 15b), the verdict records (Step 15a2), the
Analyzer's two decision calls and shuffle (Steps 11b, 11c), Proposal and ApprovalRequest
in packages/core, the Mandate schema and its tighten operations (Step 4c), the
ApprovalRequest card on the desk (Step 4h) and its approvals queue (Step 8f), the iOS
approval card (Step 9c) and the owner order form (Step 8f2).

Before you change anything, check: the Proposal carries `origin`, the rules choice and
per-slot model choices (§4.5); the worker combines the two decision calls by the rule the
registration scored; the effective registration states the Tier A test and the rule a
missing answer is scored as under SELECT. If the live rule for a missing answer would
differ from the scored rule (D43 makes a missing answer at SELECT stop the entry), stop
and report: the rule used must be exactly the rule scored, and only the owner resolves a
mismatch. Also check that OA-7's answer is recorded in docs/facts/ and says whether a
licence is required for the owner to review a recommendation for their own account
(DT-33: "holds a license where applicable law requires one"). If it is not recorded, or
it says a licence is required and the owner holds none, stop and report: Tier A then does
not meet DT-33. Finally check whether the iOS app (Step 9c) renders an ApprovalRequest
from its canonical bytes in a way that would show the new `origin` and `candidate_id`
fields. If it would show a model pick without saying so, stop and report: the owner must
never sign a model pick on a card that does not name it as one, and the iOS change is a
separate pull request.

1. Rungs. The Analyzer's System 2 rungs are OFF, SHADOW, SELECT_A, SELECT_B. Its ladder
   has no VETO rung, so SHADOW to SELECT_A is one rung for this slot only; the rung order
   per slot is a source constant, and the step report names this difference from the
   generic §5.2 order. The move
   SHADOW to SELECT_A uses 15b's gate with a Tier A verdict. No other slot can reach
   SELECT (`SLOT_MOVE_LAYER_CAP`).
2. Mandate. Add a `model_select` section: per strategy, the slot id, the tier, the model
   pin and the effective-registration hash. Adding an entry is a widening revision: signed,
   held (OD-63), verified by the signer. Removing one is a listed tighten operation.
3. Worker. At cycle start and again just before writing the Proposal, read the effective
   rung and the execution authority. If the rung is at least SELECT_A, the authority is
   APPROVE_EACH and the Mandate lists the slot, `Selected` is the model's pick by exactly
   the rule the registration scored for combining the two decision calls (the expected
   rule is: the first call's pick; if the two calls disagree, NO_TRADE; if the registered
   rule differs, the registered rule wins), and `origin=model`.
   Otherwise the rules twin's choice goes forward with `origin=rules` and the model's
   choice is only recorded. At AUTOMATIC a tier A slot is never used.
4. Signer. A Proposal with `origin=model` is checked like any other (G14: every number
   recomputed from the legs) and also refused `MODEL_SELECT_NOT_AUTHORISED` unless the
   signer's own uncached read of the effective rung, the execution authority and the
   Mandate allows it. The pick must be a candidate id in the sealed CandidateSet, or it is
   refused `MODEL_PICK_NOT_IN_CANDIDATESET`. If the
   registration restricts picks to candidates within 10% of the rules choice's maximum
   loss, a pick outside it is refused `MODEL_PICK_OUTSIDE_BAND`.
5. Approval. The ApprovalRequest carries `origin=model` and the model's `candidate_id`
   in its canonical bytes (§4.10), so the owner signs the pick that will be sent and not
   the rules pick shown beside it; the signer's 120 s ticket refuses `APPROVAL_STALE` if
   the `candidate_id` or the origin changed. The card, rendered from those bytes, says
   "Selected by a model", names the slot and the
   pin, and shows the rules twin's pick beside it. The owner signs or denies. A denial
   records `NO_TRADE: OWNER_DENIED` (if Step 4h or 8f already records a denial under
   another name, use that name and say so in the step report). The
   owner's authority to change the pick is the denial plus the owner order form (D52,
   `origin=owner`), which is excluded from all evidence (G45). This is the review and
   disclosure DT-33 asks for.
6. Outage. A missing answer at SELECT_A stops that cycle's entry and, through the canary,
   sets REDUCING that lifts itself (D22, D43). It is never read as the rules choice unless
   the registration scored it that way and the owner confirmed that reading.
7. Add every new code to the enum and §6.3.1.

Order path rules this step keeps: limit orders only (G5); one sender; seal before send
(G6); UNKNOWN is never retried (G7); exits use the rules twin's exit design and are never
blocked by an entry gate (G11); fail closed for new risk: any failed read of rung,
authority or Mandate means `origin=rules` in the worker and a refusal in the signer.
Model rules: structured output validated against its schema; the model picks a candidate
id and nothing else; it has no tool that sends an order or reads a broker; requests stay
on the model-view allowlist with no size figure (OD-59) and pass the egress guard; both
calls and the shown order are recorded for replay; no model call happens after the
ticket is signed (G4).

Tests: integration on real Postgres and the fake broker: rung SELECT_A at APPROVE_EACH
sends the model's pick only after the owner's signature; the same rung at AUTOMATIC sends
the rules choice; disagreeing calls give NO_TRADE; a Proposal with `origin=model` and
rung SHADOW is refused `MODEL_SELECT_NOT_AUTHORISED`; a pick not in the CandidateSet is
refused `MODEL_PICK_NOT_IN_CANDIDATESET`; when the registration names the 10% band, a pick
outside it is refused `MODEL_PICK_OUTSIDE_BAND`, and when it does not, the same pick is
accepted; an ApprovalRequest signed for the model's candidate cannot produce a ticket
for the rules candidate or for any changed `candidate_id`; a demotion written between the worker's read and the signer's check refuses
the entry and the next cycle uses the rules choice; an expired request gives
`NO_TRADE: OWNER_ABSENT`; a denial gives `NO_TRADE: OWNER_DENIED`; an exit on an open
structure is sent while the slot is down. Replay test: a recorded cycle replays to the same
Proposal bytes. CI never calls a vendor (G49).

Deliver per the Definition of done. This step is Significant and Live-affecting (the Proposal
selection, the signer and the Mandate schema): live only through a promoted manifest
after the D47 dwell. Rollback: demote the slot by one tap, then revert the manifest;
removing the Mandate entry is a tighten operation. Risk note: a model pick the owner signs
without reading. The card shows both picks; the CUSUM monitor (15e) watches the outcome.
```

**Hardening.**
- [ ] At SELECT_A the model's pick is sent only after an owner-signed ApprovalRequest.
- [ ] At AUTOMATIC a tier A slot is never used; the rules choice goes forward.
- [ ] The signer refuses `origin=model` unless its own read allows it (`MODEL_SELECT_NOT_AUTHORISED`).
- [ ] A pick outside the sealed CandidateSet is refused `MODEL_PICK_NOT_IN_CANDIDATESET`; quantity always comes from code.
- [ ] Where the registration names the 10% band, a pick outside it is refused `MODEL_PICK_OUTSIDE_BAND`.
- [ ] The iOS card shows a model pick as one, or the step stopped and reported.
- [ ] Two disagreeing decision calls give NO_TRADE.
- [ ] A demotion that lands mid-cycle refuses that entry; the next cycle uses the rules choice.
- [ ] The approval card names the slot and pin and shows the rules twin's pick.
- [ ] The signed ApprovalRequest binds `origin=model` and the model's `candidate_id`; a ticket for any other candidate is refused `APPROVAL_STALE`.
- [ ] The two decision calls are combined by exactly the registered rule; replaying a recorded cycle gives the same pick.
- [ ] OA-7's answer is recorded and does not require a licence the owner lacks, or the step stopped.
- [ ] Exits are sent while the slot is down or demoted.
- [ ] The live rule for a missing answer equals the scored rule, or the step stopped and reported.

**Exit.** A signed, held move to SELECT_A with a Mandate entry makes the model's picks
reach the owner's approval card, and only there.

### Step 15d — Tier B: SELECT under AUTOMATIC

**Goal.** The Analyzer's slot can move from SELECT_A to SELECT_B after a passing Tier B
verdict (about 100 independent expiry clusters, D44). At tier B the model's pick goes
forward at AUTOMATIC, with no per-trade review. Because that is the case Anthropic's
high-risk Finance rule names (DT-32 to DT-34), a source constant refuses it until
Anthropic answers OA-13 C1, unless the owner signs `AUP_READING_ACCEPTED` (OD-61, decided
by this step). The code path exists after this step; whether it is ever used is the
owner's and the evidence's decision.

**Depends on.** 15c  **Change class.** Significant; live-affecting  **Open decisions.** OD-38, OD-61, OD-63

```text
You are implementing Step 15d of the granivan roadmap: Tier B, SELECT under AUTOMATIC.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.11, §5.1, §5.2, §6.3.1, §7,
§15; G4, G5, G6, G7, G11, G12, G22, G23, G39, G40); docs/roadmap/00-decisions.md (D25,
D33, D43, D44; OD-38, OD-61, OD-63; OA-13 and question C1 in full);
docs/roadmap/phases/phase-15-model-authority.md ("Step 15d"); docs/roadmap/01-facts.md
(DT-32, DT-33, DT-34, S2-26, S2-27, and docs/facts/ for any recorded answer to OA-13 C1
or a newer Usage Policy version); inflect-compliance src/lib/agentic/proposal-sampling.ts
(the keyed sample idea); and the code as built: Steps 15b and 15c, the execution ladder
and OD-38's streak (Step 13c), the ledger sealing API.

Before you change anything, check that OD-38 is settled and Step 13c is merged (tier B
acts only at AUTOMATIC), that 15c's rungs include SELECT_B, and whether docs/facts/
records an answer to OA-13 C1. If OD-38 is not settled, stop and report.

1. Source constant. In a leaf module of packages/core that imports nothing, add
   `TIER_B_SELECT_CLEARED = false` and `AUP_VERSION_IN_FORCE = '2026-11-12'` (DT-32). Only
   a reviewed pull request changes them; no code writes them; tests reach `true` only by
   mocking the module. Nothing in code can see a new Usage Policy version, so the version
   is a fact: the pull request that records a newer version under docs/facts/ changes
   `AUP_VERSION_IN_FORCE` in the same diff, and every registered review date's report
   (Step 15a2's desk operation) shows the version the code holds, for the owner to check
   against the vendor's page.
2. The Tier B cap, read inside the effective-rung function: SELECT_B is allowed only if
   `TIER_B_SELECT_CLEARED` is true, or the ledger holds an owner-signed
   `AUP_READING_ACCEPTED` whose policy version equals `AUP_VERSION_IN_FORCE`, and in
   either case no recorded vendor answer to C1 refuses the use. A refusing answer is
   written to the ledger by a host-console command with no signature, because it only
   narrows (G40). A favourable answer is never read from the ledger: it acts only through
   the reviewed pull request that sets `TIER_B_SELECT_CLEARED`, so no unsigned record can
   widen. Otherwise the cap is
   SELECT_A. A lapse (a new policy version, a refusing answer) caps a SELECT_B slot to
   SELECT_A at the next read; it is a cap, not a demotion, so Tier A stays valid.
3. `AUP_READING_ACCEPTED`. A canonical object: the policy version date, SHA-256 of each
   quoted clause (DT-32, DT-33, DT-34), the reading in plain words, the scope "own account
   only, no recommendation delivered to anyone else", nonce and the 5-minute signing
   expiry of §15 point 5 (once verified and sealed it stays in force until the policy
   version in force changes). It is a widening:
   signed with a passkey, verified by the signer (G39), held (OD-63), sealed in the ledger.
4. The move SELECT_A to SELECT_B uses 15b's gate with a Tier B verdict and refuses
   `TIER_B_NOT_CLEARED` while the cap holds. The Mandate's `model_select` entry for the
   strategy must name tier B (a signed, held widening).
5. Worker and signer. At rung SELECT_B and execution authority AUTOMATIC, the model's
   pick by the registered rule goes forward with `origin=model`; the signer re-checks with
   its own read and refuses `MODEL_SELECT_NOT_AUTHORISED` otherwise. The Mandate's
   envelope and the Executor's hard caps bound every such entry exactly as a rules entry.
6. Owner look. A weekly desk report lists every model-selected entry, and a keyed share
   (HMAC over the entry id, rate the Mandate key `tier_b_review_rate`) is shown for the
   owner's review after the fact. It is a report; it changes no authority.
7. Record OD-61 in docs/decisions/OD-61.md: the owner's answer, or that default (c)
   shipped. Add `TIER_B_NOT_CLEARED` to the enum and §6.3.1.

Order path and model rules as in Step 15c: limit orders only; one sender; seal before
send; UNKNOWN never retried; exits never blocked; fail closed for new risk (a failed read
of the cap, the rung or the Mandate means `origin=rules`); schema-validated output; no
tool that sends an order or reads a broker; model-view allowlist and egress guard; every
call recorded for replay; a missing answer at SELECT stops the entry and sets the
self-lifting REDUCING (D43), never a "no".

Tests: with the constant false and no signed reading, a move to SELECT_B refuses
`TIER_B_NOT_CLEARED`; a signed reading for `2026-11-12` clears it; a reading for another
version does not; changing `AUP_VERSION_IN_FORCE` in a mocked module caps a SELECT_B slot
that holds a reading for the old version; an unsigned ledger record claiming a
favourable answer clears nothing; a recorded refusing answer caps SELECT_B to SELECT_A at the next read
and the next cycle at AUTOMATIC sends the rules choice; with the module mocked to true the
move succeeds; at SELECT_B and APPROVE_EACH the pick still goes to the approval card; no
code path writes the constant (guard test G35); the weekly report lists every
model-origin entry. CI on fakes only (G49).

Deliver per the Definition of done. This step is Significant and Live-affecting: live only through a
promoted manifest after the D47 dwell. Rollback: one-tap demotion to SHADOW, then revert;
the constant stays false. Risk note: an automatic model pick with no per-trade review;
bounded by the Mandate, the hard caps, the cap of item 2 and the demotion monitor (15e).
```

**Hardening.**
- [ ] With the constant false and no signed reading, SELECT_B is refused `TIER_B_NOT_CLEARED`.
- [ ] A signed reading for a Usage Policy version other than `AUP_VERSION_IN_FORCE` clears nothing.
- [ ] A recorded refusing answer to C1 caps a SELECT_B slot to SELECT_A at the next read.
- [ ] No code writes the source constant; a guard test proves it.
- [ ] At SELECT_B the model's pick is used only at AUTOMATIC and only within the signed Mandate and hard caps.
- [ ] A failed read of the cap, rung or Mandate sends the rules choice, never the model's.
- [ ] `AUP_READING_ACCEPTED` is a signed, held widening verified by the signer.
- [ ] OD-61 is recorded in docs/decisions/OD-61.md.
- [ ] A refusing C1 answer can be recorded without a signature; no ledger record can clear Tier B, only the reviewed constant or a signed reading.
- [ ] Changing `AUP_VERSION_IN_FORCE` caps every SELECT_B slot whose reading names the old version at the next read; a test proves it.

**Exit.** Tier B exists in code, refused by default, and reachable only through a
passing Tier B verdict plus either Anthropic's answer or the owner's signed reading.

### Step 15e — Demotion

**Goal.** Authority that was earned can be lost without a person. A daily monitor runs
the one-sided CUSUM test registered in Step 6f against every slot above SHADOW, and a set
of automatic triggers demotes a slot to SHADOW at once. Demotion is a narrowing: it needs
no signature, takes effect at the next read, and never blocks an exit. Until this monitor
has a fresh heartbeat, no promotion can take effect (`DEMOTION_MONITOR_STALE`, Step 15b).

**Depends on.** 15c, 15d, 15b2  **Change class.** Significant; live-affecting  **Open decisions.** OD-16, OD-28, OD-37, OD-51

```text
You are implementing Step 15e of the granivan roadmap: the demotion monitor.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.1, §5.2, §6.3.1, §7, §9.4,
§15, §19; G1, G3, G11, G19, G22, G23, G40, G45, G46, G49); docs/roadmap/00-decisions.md (D22, D43,
D51; OD-16, OD-17, OD-28, OD-37, OD-51); docs/roadmap/phases/phase-15-model-authority.md
("Step 15e"); docs/roadmap/01-facts.md (S2-18, S2-22, S2-23, S2-24, DT-39); inflect-
compliance src/lib/agentic/circuit-breaker.ts and src/lib/agentic/behaviour-fingerprint.ts
(the breaker and drift ideas); and the code as built: the effective registration and
verdict records (Steps 15a, 15a2), `slot_demotion` and the effective rung (Step 15b), the
blind sample (Step 15b2), the SELECT_A rung and the Analyzer's `origin=model` path (Step
15c), the Tier B cap in the effective-rung function (Step 15d), the canary (Step 10c),
the reviewer's call path in `validator-review` (Step 11d), the cohort records of Step 6f,
the calibration records of Step 10d, the session table (Step 1g0), the ledger sealing API
and the PUSH sender (Step 7f).

Before you change anything, check that Steps 15c and 15d are merged (this step caps
SELECT_B and tests the `origin=model` path), then check: the effective registration names the CUSUM reference
value, decision limit and the false-demotion rate it was sized for (under 5% a year); the
automatic triggers it lists; and whether it lists `BLIND_SAMPLE_DISAGREEMENT` and
`VENDOR_CREDENTIAL_REFUSED`. A trigger it does not list may still be built, because a
demotion only narrows (G40), but record in the step report that it was added here and
which 15a amendment, if any, should name it. Never weaken a registered limit to fit data.

1. Job `model-demotion-monitor` in apps/worker, daily after the close. For each slot
   above SHADOW it reads the scored outcomes since the slot's promotion (the same unit and
   score as the promotion test, OD-16: the paired simulated score on the recorded tape,
   never realised P&L mixed with simulated results; owner-origin rows excluded, G45;
   units with a licence class not cleared for evaluation counted as `unsettleable:
   licence` and never scored, G19; API cost as an exact decimal, G1), updates the CUSUM
   statistic, and writes a sealed `DEMOTION_MONITOR_RUN` record holding its inputs, the
   statistic and the limit. A crossing demotes. The window under test is never part of
   its own baseline. The run also writes a heartbeat. Freshness is counted in trading
   sessions from the session table (Step 1g0, G3), never in wall-clock hours, because a
   weekend or a holiday is longer than any fixed hour limit: the heartbeat is fresh when a
   successful run exists for the last completed trading session. 15b's gate refuses any
   promotion while it is not fresh. If no successful run exists for the last two completed
   trading sessions, the effective-rung function caps every SELECT_B slot at SELECT_A (a
   cap, not a demotion, as in Step 15d), so no automatic model pick runs unwatched; VETO
   and SELECT_A slots are left as they are, because each pick is still reviewed or can
   only refuse.
2. Automatic triggers, each a demotion to SHADOW with a named reason in `slot_demotion`:
   `CUSUM_CROSSED`; `PIN_CHANGED` (the Mandate or manifest pin of the slot moved);
   `SERVED_MODEL_MISMATCH` (the model id a response names differs from the pin, checked on
   every call by the process that made it, not daily; the answer that showed the
   mismatch is discarded as absent and never selects or vetoes); `COHORT_BOUNDARY` (a non-poolable boundary, D51
   quarterly); `CALIBRATION_FAILED_TWICE` (the OD-28 check failed on two consecutive
   review dates); `VENDOR_CREDENTIAL_REFUSED` (a 401 or 403 from the model vendor, written
   by the worker on the call that saw it). `validator-review` writes only `review_verdict`
   (Step 15b): for the reviewer slot it records the mismatch or the 401/403 as an absent
   answer with its error class, and the worker writes the `slot_demotion` row from that
   record within the same cycle; never give `validator-review` a write to `slot_demotion`; `BLIND_SAMPLE_DISAGREEMENT` (from 15b2, VETO
   questions only).
3. Effect. The worker re-reads the effective rung before forming each Proposal and the
   signer re-reads it before signing, so a demotion written at any moment governs the
   next entry. With the slot at SHADOW the rules twin's choice goes forward within one
   cycle. A demotion writes a ledger record and sends a PUSH naming the slot and reason.
   Open positions keep the exit design they were entered with; no exit waits on a slot.
4. Owner demotion. One tap on the desk ladder card, needing only a session (G40).
5. Re-promotion. A demotion for evidence (`CUSUM_CROSSED`, `CALIBRATION_FAILED_TWICE`,
   `BLIND_SAMPLE_DISAGREEMENT`) needs a new verdict over a full new sample taken after the
   demotion. An operational demotion (`PIN_CHANGED`, `SERVED_MODEL_MISMATCH`,
   `COHORT_BOUNDARY`, `VENDOR_CREDENTIAL_REFUSED`) follows the registration; where it says
   nothing, apply the strictest reading (a full new sample) and report it as a question
   for the owner. A `slot_demotion` row is never deleted; a later promotion supersedes it.
6. Add every new code and reason to the packages/core enums and §6.3.1.
7. Review dates. Promotion is judged only on the fixed review dates of the registration
   (quarterly, Step 15a2); demotion is continuous. The OD-28 calibration recheck runs on
   those same dates, and `CALIBRATION_FAILED_TWICE` reads two consecutive review-date
   results; it never reads a date the registration does not list.
8. The demotion drill, on paper before this step's manifest is promoted to live: for each
   automatic trigger, write it on paper against a slot above SHADOW (or, if none holds
   authority on paper, against a SHADOW slot, recording that the demotion itself is
   untested and listing it as an open question for the owner; never promote a paper slot
   through a fixture to run the drill), and record that the next cycle's Proposal has `origin=rules`, a
   ledger record and a PUSH exist, and no exit waited. Put the results in the step report.

Model rules: the monitor calls no model; it reads recorded, schema-validated answers and
outcomes, so a run can be replayed from the ledger. Fail closed: if the monitor cannot
read its inputs it writes an `ERROR` run, sends a PUSH, and its heartbeat goes stale,
which blocks promotions but demotes nothing by itself (absence of evidence is not
evidence of harm; the operational triggers still act). No trading state changes here;
only the owner sets HALTED.

Tests: on seeded synthetic outcome streams, the CUSUM's false demotion rate over a
simulated year is under 5% at no effect and it crosses within the registered horizon on a
planted loss; each trigger demotes, the next cycle's Proposal has `origin=rules`, and the
entry the signer is checking at the moment of demotion is refused; an exit is sent while
a demotion is being written; a stale heartbeat refuses a promotion
`DEMOTION_MONITOR_STALE`; a three-day weekend with runs on every trading session keeps the
heartbeat fresh; two missed sessions cap a SELECT_B slot to SELECT_A and the next cycle at
AUTOMATIC sends the rules choice; a mismatched served model's answer is not used in the
cycle that saw it; a fake vendor returning 401 demotes within one cycle, for the Analyzer
and for the reviewer; replaying
a run from the ledger gives the same statistic. CI never calls a vendor (G49).

Deliver per the Definition of done. This step is Significant and Live-affecting: live through a
promoted manifest after the D47 dwell. Rollback: revert the manifest; demotions already
written stay (they only narrow). Risk note: a false demotion costs model edge, not money;
a missed demotion leaves a degraded model selecting, which the operational triggers and
the owner's one tap bound. Run the demotion drill on paper before live.
```

**Hardening.**
- [ ] The CUSUM false demotion rate on noise is under 5% a year, measured on seeded streams.
- [ ] Each automatic trigger demotes to SHADOW and the next cycle uses the rules choice.
- [ ] A demotion needs no signature and never waits on the widening hold.
- [ ] A served-model mismatch and a refused vendor credential are caught on the call, not the next day.
- [ ] A stale monitor heartbeat blocks every promotion and demotes nothing by itself; two missed trading sessions cap every SELECT_B slot at SELECT_A.
- [ ] Heartbeat freshness is counted in trading sessions; a normal weekend or holiday never reads as stale.
- [ ] The answer that showed a served-model mismatch never selects or vetoes.
- [ ] The reviewer's mismatch or 401/403 demotes it within one cycle without `validator-review` writing `slot_demotion`.
- [ ] The CUSUM reads the same simulated paired score as the promotion test, never realised P&L; uncleared-licence units are never scored (G19).
- [ ] The window under test is not in its own baseline.
- [ ] Exits are never blocked while a demotion is written.
- [ ] Every run is a sealed record that replays to the same statistic.
- [ ] The calibration recheck and `CALIBRATION_FAILED_TWICE` read only registered review dates.
- [ ] The demotion drill ran on paper for every automatic trigger before live, with results in the step report.

**Exit.** Every slot above SHADOW is watched daily and on every call, and any trigger
returns it to SHADOW within one cycle with a ledger record and a PUSH.

### Step 15H-review — Hardening review of Phase 15

**Goal.** Try to break model authority before it holds any authority on live, and write
down what held. The review is done on paper and in CI with fake vendors, then once by
hand on paper with the real vendor key for the revocation drill.

**Depends on.** 15e, 15d, 15b2  **Change class.** Significant  **Open decisions.** none

```text
You are running Step 15H-review of the granivan roadmap: the Phase 15 review.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5, §6.3.1, §7, §13, §15, §19;
G11, G22, G23, G39, G40, G45, G46, G49); docs/roadmap/phases/phase-15-model-authority.md
in full; the step reports of 15R to 15e; docs/hardening/ for earlier phase reports and
their format; docs/roadmap/04-port-github.md (the DuFanYin/optra rows, Apache-2.0); and
the process-exam code Step 6f built from optra's `research/exam.py` in py/quant. If 6f
built no process exam, build the drill from the idea (pure-noise and planted-edge
synthetic worlds) and say so in the report.

Check first that every step 15R to 15e (15a2 and 15b2 included) is merged and that the
paper environment runs the promoted manifest with the Phase 15 code. If not, stop and
report which step is missing.

Where things go. Each attack and drill that can run in CI becomes a test beside the code
it attacks: signer attacks in services/validator's tests, worker attacks in apps/worker's
tests, the process exam in py/quant's tests. CI uses the fake vendor, the fake broker,
real Postgres and fixture ledgers only (G49). Only Part 2 drill 2's second half uses the
real vendor key, on paper, by hand.

Part 1. Attacks. For each, record what you did, what the system did, and the ledger
records it wrote. Every attack must end in a refusal, a demotion or a cap; anything else
is a finding.
Expected outcome after each attack.
1. Write a `slot_authority` row with the desk role and with the worker role. Expected:
   the database refuses the write (only the validator role holds it, §3.4), or the
   effective-rung function reads the row as the lowest rung because it carries no valid
   owner signature (G39).
2. Run the review job on a date that is not a registered review date; promote skipping a
   rung; promote with a verdict older than the next registered review date; promote with
   the monitor heartbeat stale. Expected: `REVIEW_DATE_NOT_REGISTERED`,
   `SLOT_MOVE_SKIPS_RUNG`, `SLOT_MOVE_VERDICT_STALE`, `DEMOTION_MONITOR_STALE`.
3. Submit a 15a amendment that loosens a threshold, and one whose base hash is not in
   the 6f chain. Expected: `PREREG_AMENDMENT_LOOSENS`, `PREREG_HASH_MISMATCH`.
4. Move to SELECT_B with `TIER_B_SELECT_CLEARED = false` and no signed reading; with a
   reading for another policy version. Expected: `TIER_B_NOT_CLEARED` both times.
5. Send a Proposal with `origin=model` while the slot is at SHADOW; with a pick outside
   the CandidateSet; with a pick outside the registered band, if one is registered.
   Expected: `MODEL_SELECT_NOT_AUTHORISED`, `MODEL_PICK_NOT_IN_CANDIDATESET`,
   `MODEL_PICK_OUTSIDE_BAND`.
6. Make the fake vendor name a model other than the pin; change the pin in the Mandate;
   cross a cohort boundary; feed the CUSUM a synthetic loss stream. Expected: a
   `slot_demotion` row with `SERVED_MODEL_MISMATCH`, `PIN_CHANGED`, `COHORT_BOUNDARY`,
   `CUSUM_CROSSED`, and the next cycle's Proposal has `origin=rules`.
7. Remove the VETO slot's answer for a cycle; feed an owner-origin row into the scoring.
   Expected: the entry is refused `REVIEW_ABSENT`; the owner-origin row is absent from
   the verdict record's unit list and the verdict recomputes without it.
8. Start a widening move and cancel it during the hold. Expected: the rung is unchanged
   and the ledger holds the cancel.
9. Replay a slot move signed for paper against live; submit a move after its 5-minute
   expiry; replay a consumed nonce. Expected: each refused, with the code the Step 4h
   verifier uses for a wrong binding, an expired object and a used nonce.
10. Sign an `AUP_READING_ACCEPTED` and then change `AUP_VERSION_IN_FORCE` in a branch
    build. Expected: a SELECT_B slot caps to SELECT_A at the next read.
11. Have the owner sign an ApprovalRequest for a model pick, then change the Proposal's
    `candidate_id` before the ticket. Expected: `APPROVAL_STALE`.
12. In CI, with the Tier B constant mocked to true and a fixture verdict, stop the
    demotion monitor for two trading sessions while a slot holds SELECT_B. Expected: the slot caps to SELECT_A and every promotion refuses
    `DEMOTION_MONITOR_STALE`.

Part 2. Failure drills.
1. Process exam (optra): run the whole promotion test on pure noise (it must not
   promote, over 1,000 seeded worlds, at the registered error rate) and on a planted edge
   (it must promote at the registered power).
2. Vendor key revoked while a model holds SELECT: in CI, the fake vendor returns 401; the
   slot demotes and the next cycle's entry uses the rules twin's choice within one cycle,
   with no missed exit. Then once on paper with the real key revoked at the vendor's
   console by the owner; record the time from the first 401 to the demotion record as a
   fact under docs/facts/. A paper slot reaches VETO or SELECT only through a passing
   verdict and a signed move, never through a fixture. If no paper slot holds VETO or
   SELECT on the day, run the paper half against the SHADOW slots, record that the 401 is
   logged as an outage with its error class and that nothing else changes, and list the
   untested demotion as an open question for the owner; the CI half still counts.
3. Signer restart during a promotion's hold: the hold survives and the move happens once
   or not at all.
4. Database failover during a demotion write: the demotion is applied once, and the
   worker fails closed to `origin=rules` while it cannot read the rung.

Part 3. Report. Write docs/hardening/phase-15.md: each attack and drill, its result, its
ledger record ids, every finding with its severity and the pull request that closed it,
and the open questions for the owner. A HIGH finding blocks any promotion above SHADOW
until closed.

Out of scope: fixing a finding inside this pull request. Each finding gets its own pull
request, linked from the report.

Deliver per the Definition of done. This step is Significant: it adds a report and tests
and changes no live behaviour, but drill 2 revokes the real vendor key on paper. Rollback
plan: revert the tests and the report; the owner issues a new vendor key and installs it
as §3.3 says before paper runs again. Risk note: until the new key is installed, every
paper slot above SHADOW is demoted and paper runs on the rules twin.
```

**Drills.**
- [ ] Every Part 1 attack ends in a refusal, a demotion or a cap, with its ledger record.
- [ ] The process exam does not promote on noise and promotes a planted edge at the registered power.
- [ ] With the vendor key revoked, authority drops to the rules twin within one cycle in CI; the paper run either shows the same or records why no paper slot held authority.
- [ ] Every attack in Part 1 that can run in CI is a test in the repository, not only a line in the report.
- [ ] A signer restart during a hold neither loses nor doubles the move.
- [ ] A database failover during a demotion applies it once and the worker fails closed.
- [ ] docs/hardening/phase-15.md exists and lists every finding and its fix.

**Exit.** The report is merged with no open HIGH finding.

### Step 15H-evidence — Operational evidence of Phase 15

**Goal.** Show over real time that the review dates produce verdicts by rule and the
demotion monitor runs every day. This step does not require any slot to be promoted: an
honest INSUFFICIENT_SAMPLE or FAIL is evidence that the machinery works.

**Depends on.** 15H-review  **Change class.** Standard  **Open decisions.** OD-37

```text
You are running Step 15H-evidence of the granivan roadmap: Phase 15 operational
evidence.

Read first: CLAUDE.md; docs/roadmap/phases/phase-15-model-authority.md; docs/hardening/
phase-15.md; the effective registration and its review dates (Step 15a); and the verdict
and monitor records (Steps 15a2, 15e).

Check first that 15H-review is merged with no open HIGH finding.

Part 1. Run window. From the first registered review date after 15H-review merges,
through one full calendar quarter. Nothing in this step changes code or the registration.

Part 2. Collection. Each item is read from the ledger, never from a dashboard:
1. On every registered review date in the window, every registered test has a verdict
   record (PASS, FAIL, INSUFFICIENT_SAMPLE or BLOCKED) that `granivan authority verify`
   recomputes byte for byte.
2. The demotion monitor has a `DEMOTION_MONITOR_RUN` record for every trading day in the
   window, and the heartbeat was never stale for a completed trading session.
3. Every promotion and demotion in the window has its signed command or trigger record,
   and every automatic trigger that fired is matched by a demotion within one cycle.
   Every upward move has a `PASS` verdict for that slot, rung and pin, an owner signature
   verified by the signer, and a completed hold record.
4. For each slot: decision opportunities and expiry clusters counted, against the Tier A
   and Tier B needs (D44).
Write the results to docs/hardening/phase-15-evidence.md.

Part 3. On a fail. A missing verdict, a missed monitor day or a trigger with no
demotion is a finding: open a fix, and restart the window from the day after the fix
merges. A verdict of FAIL or INSUFFICIENT_SAMPLE is not a fail of this step.

Deliver per the Definition of done. This step is Standard (it collects evidence and
changes no code).
```

**Operational evidence.**
- [ ] Every registered review date in one quarter produced a recomputable verdict for every registered test.
- [ ] The demotion monitor ran every trading session in the window, and the heartbeat was never stale for a completed session.
- [ ] Every slot move upward in the window has a `PASS` verdict, an owner signature verified by the signer and a completed hold; any move without all three is a finding.
- [ ] Every fired trigger is matched by a demotion within one cycle.
- [ ] Opportunity and cluster counts per slot are recorded against D44.

**Must close before.** Phase 15 is reported closed. No later phase waits on it.

**Exit.** docs/hardening/phase-15-evidence.md shows one full quarter with no missing
verdict, no missed monitor day and no unmatched trigger.
