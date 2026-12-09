# Phase 10 — System 1 (Jev)

> **Status: living design** — no step in this phase has started.

**Purpose.** This phase puts Jev, the System 1 model, into every layer at SHADOW. Jev
answers only closed, typed questions about text or about facts that code has already
put into named buckets (G47). Every answer is schema-checked, recorded, replayable from
the store and later calibrated against outcomes defined before collection. No answer
changes a trade in this phase: SHADOW records and scores, and trading continues by
rules (D33, D43). The phase builds the model read layer that every later model step
uses, so that no model ever sees a raw quote, an IBKR value, an account number, a
quantity, NLV or P&L (D28, D39, D49, OD-59).

**Ends when.** During the soak, the registered count of shadow answers is recorded for
every registered question, and the Jev canary is green on every trading day of the
10H-evidence window.

**Depends on.** 7H-evidence (the soak has started). 6i (the licence register) before
10a0. 6f (the hashed pre-registration) and 4i (`validator-review`) before 10e.

**On the critical path?** pre-live. Model slots at SHADOW do not gate trading, but
Step 13a depends on 10H-evidence, so the phase must close before the go/no-go review.
Phases 10 to 12 are built while the soak runs, 10a0 first.

## Before you start

**Soak rule (G42).** The soak is bound to the digests of soak-frozen components. Model
slots at SHADOW, and `validator-review` while all its slots are SHADOW, do not start a
soak segment. `apps/worker` outside its model-slot directory is soak-frozen, so Phase 10
code goes into the model-slot directory, into `services/validator-review`, or into a
new component that is not on the G42 list. The schema version is soak-frozen: a step
that adds a migration starts a new segment and must be scheduled before the final
segment. Every prompt below says which soak-frozen component it touches, if any.

**Order.** 3f → 6f → 10e, 11c holds: no shadow answer is recorded before the
pre-registration is hashed in the ledger. Before 10e, Jev calls run only in tests
against the fake Jev server (Step 1a2) and in the scheduled contract job (G49).

Three in-soak steps of other phases must have merged before a step here starts,
although the steps table does not list them: Step 2e (risk-event flags) before 10a0
and 10b, because the view and the Validator questions read the flags; Steps 6e
(outcome labels) and 6f (review dates) before 10d, because calibration joins answers to
6e labels and writes gate state only on 6f review dates. Each of those prompts stops
if the step it needs is missing.

**Slots are created by the owner, not by code.** `slot_authority` is written only by
the `validator` role after it verifies an owner-signed slot authority move (§3.4, §15,
Step 4h). A slot with no signed row reads OFF and asks nothing. So in Step 10e the
owner signs one OFF → SHADOW move per slot, with the widening hold (OD-63 default: 10
minutes, cancellable from any session), before any shadow
answer can be recorded.

- **Open decisions.**

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-50 | Data-licence readings per (licence class, use) | The §16 table; a class with no register row for a use is refused (`LICENCE_NOT_CLEARED`) | 10a0 (default may not ship: the model-input rows must be settled) |
| OD-17 | May a model layer be backtested? | Forward only after the training cutoff, or the release date when none is published (`jev-1.14.0`: 2026-10-14) | none: default ships; settled by 6f |
| OD-28 | When may a System 1 probability gate anything? | A label defined before collection; at least 500 out-of-time labels with at least 100 in the minority class; ECE upper bound at most 0.05 (five bins, 90% bootstrap); an abstain band; rechecked on the 6f review dates | none: default ships; decided by 10d |
| OD-51 | Retention at model vendors | (a): standard retention, `retention_class` recorded per call; no field whose licence row forbids a retaining processor is sent | none: default ships; settled by 11a |
| OD-59 | Sizing in model requests | No quantity, account value or P&L figure; three size buckets | none: default ships |
| OD-64 | Development model spend cap (G52) | Settled: (a) USD 50 a month for the Claude development keys together, inside D15's budget, and a Jev development cap of 2,000 requests a day, see [OD-64](../../decisions/OD-64.md) | none: settled |
| OD-30 | News scope at first | (a) risk-event flags only | none: default ships. Under (a) the Observer's headline-text question stays OFF behind `OBSERVER_HEADLINE_TEXT_ENABLED = false` (10b) |
| OD-27 | May Jev probabilities be features in a model fitted to outcomes? | (a) after OA-5 T1 answers | none here; this phase builds no such model (Step 14b) |
| OD-63 | Widening hold | 10 minutes before an upward slot authority move takes effect, a push to every enrolled device, cancellable from any session; a Mandate policy key the owner may set to 0 | none: default ships; decided by Step 4h. Each OFF → SHADOW move signed after 10e waits out this hold |
| OD-26 | When does the trained local System 1 start? | When one question has 2,000 labelled examples with 200 in the minority class | none here; 10d reports the counts (Step 14c) |

D43 (OD-49) binds every step: a SHADOW slot's outage is a missing answer and never
stops trading.

- **Owner actions.**

| OA | Action | Needed by |
| --- | --- | --- |
| OA-5 | Written questions to TypeSafe: T1 to T4, version availability, rate limits | 10e (T1 to T4); 10H-review (T4 decides whether any injection text may be sent to Jev); 10a and 10H-review read the rate-limit answer if it exists |
| OA-14 | Alpaca data terms (A0 to A4) | 10a0 reads the answers through the licence register; no step here waits on it |
| OA-6 | ThetaData terms (T-D1 to T-D6) | 10a0 reads the answers through the licence register |
| OA-3 | IBKR questions, including I1 | 10a0 reads it; whatever it says, `IBKR` stays out of every model view (D39) |

Two owner acts this phase needs: OA-22 (the TypeSafe account, its credit and the Jev
key files: a scheduled-job key for 10a, two paper keys for 10e), and signing the
OFF → SHADOW slot moves after 10e merges, which is an ordinary owner command. 10a
leaves its contract job disabled without a key; 10e stops without the paper keys.

- **Facts this phase rests on.**

| Fact | Why it binds this phase |
| --- | --- |
| S1-1, S1-12 | One endpoint, `POST https://api.typesafe.ai/v1/systemone`, US hosts only: the endpoint is a code constant and the egress allowlist names one host |
| S1-2, S1-7 | Body at most 32 MiB; 64k tokens per request, 32k per question: the client caps both before sending |
| S1-3 | `noul`, `choice` (1 to 255 options), `score` (2 to 10 levels); `noul` has no `statement` member; whether an extra member is rejected is unknown; `box` needs a `Danger-Zone` header and is never built here |
| S1-4, S1-5 | The response carries the served versioned `model` id and `usage`; `noul` is one probability of yes with no `probabilities` map; `choice` has `choice`, `confidence`, `probabilities`; `score` is a probability-weighted mean (can be fractional) with `probabilities`; no text output |
| S1-6 | `jev-1.14.0` released 2026-10-14; `jev-latest` and `jev-preview` move on release; no formal deprecation policy, only a stated intent of 60 days' notice (1.13.0) and 30 days (1.14.0) |
| S1-7 | The `Danger-Zone-Long-Context` header raises the limits to 262k and makes Jev slower and less accurate: the client never sends any `Danger-Zone` header |
| S1-8 | Questions in one request are judged independently |
| S1-9, S1-10 | Errors 400, 401, 413, 415, 422, 429, 529; the SDK's retry defaults do not suit a trading loop |
| S1-11, S1-13, S1-14 | Latency about 236 to 422 ms p50, no p99, nothing measured from Bulgaria; incidents happen; no SLA |
| S1-15, S1-16, S1-17 | USD 0.042 per million input tokens (a 4,500-token request costs about USD 0.00019, below one cent: cost is never stored in whole cents); credits expire and a zero balance may stop answers; rate limits exist but the numbers are unknown |
| S1-18, S1-27 | No zero retention on the standard plan; Telemetry clause: `retention_class` per call (OD-51) |
| S1-19, S1-21 | No fine-tuning; MCA 2.3(b) (no similar product) and 2.3(g) (no security testing) |
| S1-22, S1-23 | No published calibration; `confidence` is a formula; independent ECE 0.011 to 0.108 (S1-23, medium confidence); one review reports that a refit on 50 to a few hundred labels removes most error; these are not market-outcome probabilities |
| S1-24, S1-25 | Not a calculator, weak on dates, leans to the first option, moved by option order and wording: two option orders per question |
| S1-26 | Jev obeyed an injected instruction at p=1.0000: untrusted text only in the fenced envelope (G21) |
| S1-31 | What ports from inflect-compliance is discipline, not a working client: its codec pins 1.13.0, sends `statement` and does not treat 529 |
| DT-3, DT-5 | Alpaca MSA: no Market Data to an AI tool that may retain it, and no evaluating a model on it, unless permitted: `ALPACA_MSA` is never a model input |
| DT-14, DT-15 | ThetaData SA forbids disclosure to any third party and derivative works, and makes the Data confidential: `THETADATA` gives derived features only, and only with a register row for `model_request` (OD-50) |
| S1-12, S1-18, S1-27 | Jev is US-only, retains on the standard plan and may use Telemetry: a field whose register row forbids a retaining or US processor is never sent to Jev (OD-51) |
| DT-25 | IBKR forbids derived works from API data: `IBKR` is never a model input, not even derived |

Unknowns this phase measures: Jev's rate limits (OA-5, the console, and the 429
counts of 10H-evidence; never a burst probe, MCA 2.3(g)); latency p50 and p99 from Bulgaria (10a scheduled probe, 10H-evidence);
whether an extra `statement` member is rejected (one scheduled contract call in 10a);
how well Jev answers about options text before and after calibration (10d); the missing
rate per question (10H-evidence).

- **Ported from.**

| What | From | Used in step |
| --- | --- | --- |
| Snapshot reference resolved server-side, as-of cutoff, a context policy that names what a model may see | OptionWorkstation (Apache-2.0, rebuild), `snapshot_ref`, `context_policy` | 10a0 |
| Store the vendor answer, then query the store; no model-driven pagination; no `api_key` argument | mcp_massive (MIT, rebuild) | 10a0, 10c |
| Own read-server shell (REFERENCE, P1): a ceiling before authentication, a budget charged per request before any work, a strict argument check, listings filtered by pin | inflect-compliance `src/app/api/mcp/route.ts`, `tests/unit/mcp-route-limits-and-guard.test.ts`, `tests/unit/mcp-route-stateless.test.ts`. Read only; `TenantApiKey`, `withApiErrorHandling`, Next.js routing and the compliance tool registry do not apply | 10a0 |
| Wire codec: one strict parser, pinned versioned id, endpoint constant | inflect-compliance `src/app-layer/ai/identity-match/systemone-wire.ts`. Drop `MatchState` and `statement`; add the sum and argmax checks; build `score` only after a live contract test | 10a |
| Transport: per-attempt timeout, caller-owned deadline, at most one retry | inflect-compliance `src/app-layer/ai/identity-match/transport.ts`. Remove 429 from retries; read the body through a byte cap | 10a |
| Provider seam with a refusing stub that returns absent, never neutral | inflect-compliance `src/app-layer/ai/identity-match/types.ts`, `index.ts`, `stub-provider.ts`, `jev-provider.ts` | 10a |
| Activation constant as a `false` literal in a leaf module | inflect-compliance `src/lib/legacy-access/adjudication-mode.ts` (`TYPESAFE_SUBPROCESSOR_ACTIVE`) | 10a, 10e |
| Residency and seam guards; a guard that fails if a document says Jev is live while the constant says otherwise | inflect-compliance `tests/guards/ai-residency-enforcement.test.ts`, `tests/guards/current-state-stays-true.test.ts` (written as behaviour tests or lint rules, G35, G36) | 10a |
| A model router named by residency: a local route (the later local System 1, D21) and an external route (Jev); no credential means no external route | inflect-compliance `src/lib/agentic/flue/model-selection.ts` (pattern only) | 10a |
| Decision rows that state their basis (what the model was sent, derived only), and a third-party processing row per call that leaves the Mac (D28) | inflect-compliance `src/lib/agentic/flue/model-decision.ts`, `src/lib/agentic/managed-agents/model-decision.ts`, `src/lib/agentic/flue/tool-decision.ts` (pattern only) | 10c |
| Client discipline: refuse `-latest` and `-preview`; ask in two option orders; 401 or 403 stops the run | bitra (MIT, rebuild) | 10a, 10b |
| State builder from typed inputs only | inflect-compliance `src/app-layer/ai/identity-match/match-state-builder.ts` | 10b |
| Immutable answer row: an answer XOR a reason | inflect-compliance `src/app-layer/usecases/legacy-adjudication.ts`, `prisma/schema/legacy-access.prisma` | 10c |
| Gated pass, made per decision, with a canary model-drift check and a real breaker | inflect-compliance `src/app-layer/ai/identity-match/adjudication-pass.ts` | 10c, 10e |
| Verdict lanes | inflect-compliance `src/lib/legacy-access/verdict.ts` | 10e |
| Coupling test between concurrency and the deadline | inflect-compliance `tests/unit/legacy-adjudication-pass.test.ts` | 10c |
| Replay cache and judge cache ideas | lumibot (GPL, idea only, G33); bitra judge cache (MIT) | 10c |
| Calibration: per (type × option count) temperature, abstention margin, histogram binning, a payload bound to the model revision, minimum floors | laya `calibrate.py` (Apache-2.0, rebuild). It shuffles the split; granivan splits by time with an embargo | 10d |
| Contamination gate and promotion gate ideas | RL-pricing (MIT, rebuild) | 10d, 10f |
| Evaluation record and its gate: raw answers stored, every figure recomputed on read, strict schema | inflect-compliance `src/app-layer/ai/identity-match/evaluation-record.ts`, `src/lib/agentic/flue/skills/evaluation-record.ts`; harness pattern from `scripts/eval-identity-match.ts` (rebuild) | 10e |
| The gate code, not the set author, sets the minimum thresholds (the source accepts 0), and each case is sampled more than once | inflect-compliance `src/lib/agentic/flue/skills/evaluation-record.ts`, `scripts/skills-evaluate.ts` | 10e |
| `answer_steering` patterns and the injection corpus | inflect-compliance `src/app-layer/ai/guard/patterns.ts` | 10b, 10H-review |

Not ported: Laya constants, tenant modes, bulk ratification, escalation to System 2
when Jev is down, a neutral stub answer. G33 binds every row: nothing is copied from a
copyleft or unlicensed repository, and every dependency is pinned exactly.

Lessons carried over from inflect-compliance: run the harness and the gate as a round
trip; run a live contract test before trusting the codec; check drift and truncation
against the endpoint's own report; test padding and option-order invariance; tick a
criterion only from a recorded run (172 of 177 criteria there were ticked with zero
verdicts).

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-67 | Production model budgets: the monthly ceiling and the daily cap per path |
| OD-70 | What counts as a clean day in an evidence window |
| OA-22 | Production model accounts and key files |

## Steps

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

10a0 and 10c add migrations, so each starts a new soak segment: schedule both before
the final segment. No other step here may add a migration without saying so in its
pull request and being scheduled the same way.

### Step 10R — Re-baseline Phase 10

**Goal.** Bring this phase file in line with the code as built, the facts sheet and every
decision taken since it was written, before any step of the phase starts.

**Depends on.** 7H-evidence  **Change class.** Standard  **Open decisions.** OD-17, OD-26, OD-27, OD-28, OD-50, OD-51, OD-59, OD-64

```text
You are implementing Step 10R of the granivan roadmap: re-baseline Phase 10. This is a
documentation-only pull request. Change no code.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 zone table, §3.4
database roles, §3.5, §4.3 Snapshot, §4.13 Ledger record, §5.2 Model authority, §5.5
Triggers, §6 layer table and §6.2, §6.3.1 refusal codes, §7 Models, §10 Repository
layout, §13, §16 Licence classes, §19.4, §19.5; G4, G17 to G25, G27, G29, G33, G37,
G42, G43, G45, G46, G47, G49, G52); docs/roadmap/00-decisions.md (D7, D9, D21, D22, D23,
D28, D33, D39, D40, D43, D49, D51, D52; OD-17, OD-26, OD-27, OD-28, OD-50, OD-51, OD-59,
OD-64; OA-3, OA-5, OA-6, OA-14); docs/roadmap/phases/phase-10-system-one.md;
docs/roadmap/01-facts.md (S1-1 to S1-31, DT-3, DT-5, DT-14, DT-25) and every file in
docs/facts/ dated after this phase file.

1. Open the code as built and compare it with what this phase file assumes. For each
   item, record the real path and name, or "missing":
   - Snapshot v1 (§4.3) and its schema in packages/core: the snapshot hash, the
     licence class and `src` on every market-data field (G19), event time and receipt
     time (G17);
   - the one function that builds every model request, dataset, export and tape row
     (G19), and the licence register deploy/licences.yaml with its loader (Step 6i):
     which (class, use) rows exist for the use `model_request`;
   - the egress scanner and the Postgres job queue (Step 0f), the egress proxy
     allowlists per zone in deploy/ (G29);
   - the fake Jev server in deploy/compose.dev.yml (Step 1a2): which question types,
     error statuses and latencies it can play;
   - the news flags from Step 2e and where raw news text is stored as `local_only`;
   - `services/validator-review` (Step 4i): its System 1 slot, the `review_verdict`
     table, and how an absent verdict is written;
   - the model-call record (Step 6c): fields, hash chain, replay by response hash;
   - outcome labels from `OWN` and `PUBLIC` sources (Step 6e), the purge (Step 6h);
   - the hashed pre-registration of Step 6f: its ledger sequence number, the System 1
     questions and review dates it names, and whether any shadow answer already
     exists in the ledger (it must not);
   - the `slot_authority` table and the G46 guard test: whether a row carries the
     model pin it was granted under; how an owner-signed slot authority move creates
     a row (Step 4h); and every reader of the rung (the worker, validator-review, the
     signer in services/validator, packages/core), with its path;
   - the model-slot directory of apps/worker. §10 does not name it. Find the path the
     G42 soak record uses and write it into this file everywhere it says "the
     model-slot directory";
   - whether a workspace package already holds model client code (this file proposes
     packages/model-client) and whether services/model-read exists.
2. Check the soak state: the current segment, its digests, and which Phase 10 steps
   add a migration. Write into the Steps section which steps must merge before the
   final segment.
3. Re-check in 00-decisions.md: OD-50 must have a decision for the `model_request`
   use of every class 10a0 will expose, or 10a0 stays blocked. Record the status of
   OD-17, OD-28, OD-51 and OD-64. Record which of OA-5 T1 to T4 and the two further
   questions have written answers, and that each answer is in docs/facts/.
4. Re-read the facts that move: the current `jev` versions and any retirement notice
   (S1-6), price and credits (S1-15, S1-16), rate limits (S1-17), retention (S1-18),
   the MCA text (S1-21). A new version, a retirement notice or a changed MCA clause is
   a finding.
5. Re-check each prompt's list of what touches a soak-frozen component against the
   real paths found in point 1.

Edit only docs/roadmap/phases/phase-10-system-one.md. In the pull request body, list
every difference you found and the edit you made for it. If a difference would change
a safety rule (what a model may see, the licence refusal, a missing answer read as
"no", an outage stopping trading at SHADOW, a slot created above SHADOW, the order of
the pre-registration and the first shadow answer, a vendor call from CI), do not edit
it: stop and ask the owner.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**
- [ ] Every contract in point 1 is listed with its real path, or marked missing.
- [ ] The model-slot directory path is confirmed and written into this file.
- [ ] The 6f pre-registration's ledger sequence number is recorded, and no shadow answer exists before it.
- [ ] OD-50 status for `model_request` is recorded per licence class; OA-5 answers are listed with their docs/facts/ files.
- [ ] Steps with migrations are marked for scheduling before the final soak segment.
- [ ] No code file changed.

**Exit.** The phase file matches the code as built, and the pull request lists every
difference.

### Step 10a0 — Model read layer and model-view schema

**Goal.** A `model-read` service in BRAIN that holds no secret and resolves a snapshot
reference into a compact model view. The view carries only fields on a versioned
allowlist of derived features (G20, D49), cut off at the snapshot's as-of time, and
only from licence classes the register clears for `model_request`. Every later model
step reads through it; no model reads anything else.

**Depends on.** 10R, 6i  **Change class.** Significant  **Open decisions.** OD-50 (default may not ship), OD-51, OD-59

```text
Do not start until the owner has answered OD-50.

You are implementing Step 10a0 of the granivan roadmap: Model read layer and
model-view schema.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2, §3.4, §3.5, §4.3, §6.2,
§6.3.1, §7, §16; G16, G17, G18, G19, G20, G28, G29, G37, G42, G43); docs/roadmap/
00-decisions.md (D28, D39, D49; OD-50 and its decision file in docs/decisions/, OD-51,
OD-59); docs/roadmap/phases/phase-10-system-one.md ("Step 10a0");
docs/roadmap/01-facts.md (DT-3, DT-5, DT-14, DT-15, DT-25, S1-12, S1-18, S1-27); port
sources: OptionWorkstation
`snapshot_ref` and `context_policy` (Apache-2.0, rebuild, keep no file), mcp_massive
store-then-query (MIT, rebuild); inflect-compliance src/app/api/mcp/route.ts,
tests/unit/mcp-route-limits-and-guard.test.ts and tests/unit/mcp-route-stateless.test.ts
(read only, REFERENCE: take the ceiling before authentication, the budget charged per
request before any work, the strict argument check; leave the tenant key, the error
wrapper, Next.js routing and the compliance tool registry); code as built: packages/core snapshot schema, the
request-building function of G19, deploy/licences.yaml and its loader (Step 6i), the
egress scanner (Step 0f), the role grants in the migrations folder.

Check first: read the code as built for every contract above. If the snapshot does not
carry a licence class, `src`, event time and receipt time on every market-data field,
if the register has no `model_request` use, if OD-50 has no decision file, or if Step
2e has not merged (the risk-event flags must exist as typed enums in the snapshot),
stop and report the difference. Do not build on an assumption.

Soak: this step adds a new component, services/model-read, which is not on the G42
list, and a migration (the `model_read` role's views), which changes the schema
version and starts a new soak segment. Schedule the merge before the final segment.
If the egress scanner of point 7 lives in a soak-frozen component (packages/core, or
apps/worker outside its model-slot directory), point 7 changes it: name it in the pull
request as a soak-frozen change inside the segment this merge starts.

1. Create services/model-read (TypeScript; §10 does not list it yet, so add it to the
   layout section of the root CLAUDE.md in this pull request). It runs as the
   `model-read-<b>` container with no secret and the `model_read` database role,
   which writes nothing and reads only views cleared for model requests (§3.4). It
   has no route to a broker read service and no internet egress. Its request handler
   checks every argument against a strict schema and refuses an unknown member, and
   it charges each request against a per-cycle cap (a named constant) before it does
   any work, so a looping caller cannot load the database (the
   inflect-compliance read-server shell above).
2. Define the model-view schema in the model-read package as a versioned allowlist,
   `model_view@<n>`. Each field names: its type, its bucket or rounding rule, the
   licence classes it may come from, and its derivation. Version 1 holds only: IV-rank
   decile, delta band, DTE band, credit-to-width ratio rounded to 0.05, contract terms
   (expiry date, strike, right, multiplier, settlement style), risk-event flags (Step
   2e), the size bucket (`small`, `medium`, `at_limit`, OD-59), the session phase, and
   the account's own order and fill states without quantity or price. No bid, ask,
   last, size, raw IV, full-precision Greek, quantity, NLV, buying power, cash, FX
   rate, P&L, account number, account alias or name (G20, G37, D28). A size bucket
   never appears with a money maximum loss. A licence class being cleared never adds
   a field: `OWN` is cleared, but the account values of §4.3 (NLV, buying power, cash,
   position quantities) are never on the allowlist (OD-59).
3. Resolve a request `{snapshot_hash, view_version, purpose, processor}` as follows
   (`processor` names the destination, for example `jev`, with its retention_class):
   load the snapshot by hash; drop every field whose licence class the register does
   not clear for `model_request` (G19); drop every field whose register row forbids a
   processor that retains data, or one hosted where the destination is (Jev retains on
   the standard plan and runs in the US only: S1-12, S1-18, S1-27; OD-51 (a)); a row
   that says nothing on retention is read as forbidding it; drop every value whose receipt
   time is after the snapshot's as-of time (G17); drop every value whose quality is
   not `ok`. The view carries the snapshot's `plumbing_only` flag unchanged, so no
   later step can count an answer on a plumbing-only snapshot as evidence (G16). If a
   field the question needs is missing after that,
   return no view at all, never a partial one; the calling slot records a missing
   answer. A class with no register row is refused
   `LICENCE_NOT_CLEARED`. `IBKR` is refused for every view field, derived or not
   (D39). `ALPACA_MSA` is refused (DT-5). `ALPACA_BROKERAGE` and `THETADATA` give
   derived fields only, and only where OD-50's decision clears them; neither may be
   used for model training here (§16). `OWN` and `PUBLIC` are cleared; `OWN` gives
   order and fill states without quantity or price.
4. At start, model-read reads the register and the allowlist. If any class the
   allowlist names lacks a `model_request` row, or a row has been withdrawn, it refuses
   to start: it exits non-zero with the reason in its log. It writes nothing itself,
   because the `model_read` role writes nothing (§3.4); the worker, finding model-read
   unreachable, records each slot's answer as missing with that reason in the cycle's
   ledger record, and trading continues by rules (D43).
   A register change takes effect at the next start; a vendor's "no" is applied
   backwards through the Step 6h purge, not here.
5. Store-then-query: the view is computed from stored records only. model-read
   never fetches from a vendor and takes no `api_key` argument. A view is returned
   as a tagged tree (each leaf carries its path, licence class, source type and
   snapshot ref), with its hash, the allowlist version and the list of dropped
   fields by name. Steps 10a and 11b encode vendor request bodies only from this tree.
6. This resolver is the G19 function for model requests: it is the only code that
   turns stored records into model input. Add a guard test that fails if any module
   outside services/model-read reads snapshot, tape or vendor_blob tables to build
   model input.
7. Hand the egress scanner the allowlist: any numeric field in an outbound model
   request that is not on the allowlist is rejected (G20).

Refusals: `LICENCE_NOT_CLEARED` (§6.3.1) for a class not cleared for this use. An
incomplete view is not a new refusal code: it is no view, and the slot records a
missing answer.

Tests: a property test that no generated view contains a field outside the allowlist;
one test per licence class showing what it yields (IBKR yields nothing, derived or
not); a test that a value received after the as-of time is never served; a test that
model-read refuses to start when the register lacks a row; a role test that
`model_read` cannot write any table; a guard test that model-read imports no broker,
vendor or model client; the egress scanner rejects a request carrying a raw bid; a
snapshot carrying NLV, positions and P&L as `OWN` yields none of them; a field whose
row forbids a retaining processor is absent from a `jev` view; a value with quality
`stale` is never served; a view built from a `plumbing_only=true` snapshot carries
the flag; a request with an unknown argument member is refused, and a request over the
per-cycle cap is refused before any table is read. A precision test: from every field of one view (strike, width, the
credit-to-width ratio rounded to 0.05, the bands), compute the narrowest interval
the credit can be rebuilt to and record it in the pull request beside the venue's
tick for that product; if it is one tick or less, stop and ask the owner before
merging (D49: a ratio must not rebuild a quote). No vendor call in CI (G49).

Rollback: revert the pull request and the migration's views; no model slot exists yet,
so nothing reads the layer. Risk: a field that leaks a quote or the account size to a
vendor log. The allowlist, the licence filter and the egress scanner are three
separate checks for that one risk.

Deliver per the Definition of done. This step is Significant (new zone process, a
security boundary on model egress, and a migration).
```

**Hardening.**
- [ ] OD-50's decision file exists and is cited in the pull request; every class the allowlist uses has a `model_request` row.
- [ ] A view never contains a field outside `model_view@1`, proven by a property test.
- [ ] `IBKR` yields no field, derived or not; `ALPACA_MSA` yields no field.
- [ ] A value received after the as-of time is never served.
- [ ] model-read refuses to start when the register lacks or withdraws a needed row, writes nothing itself, and the worker records the slots as missing while rules trade.
- [ ] `OWN` account values (NLV, buying power, cash, quantities, P&L), the FX rate and the account alias never appear in a view.
- [ ] A field whose register row forbids a retaining or US-hosted processor, or is silent on retention, never reaches a `jev` view (OD-51 (a), S1-12, S1-18).
- [ ] A value whose quality is not `ok` is never served; the `plumbing_only` flag travels with the view.
- [ ] The rebuild-precision of the credit from one view is recorded against the tick; one tick or less stopped the merge for an owner answer (D49).
- [ ] The `model_read` role writes nothing; the role test proves it.
- [ ] model-read holds no secret, has no egress and imports no broker, vendor or model client.
- [ ] Only services/model-read turns stored records into model input; the guard test fails on any other reader.
- [ ] The egress scanner rejects any numeric field not on the allowlist.
- [ ] The pull request names the soak segment this merge starts.

**Exit.** A snapshot hash resolves to a licence-cleared, allowlisted, as-of-cut view,
and every other path to a model request fails a guard test.

### Step 10a — Codec, transport, client discipline

**Goal.** One typed Jev client in `packages/model-client` that can send exactly the
three question types (`noul`, `choice`, `score`) to one pinned version, inside one total
deadline, and that returns either a checked answer or a typed absence. A failed,
slow, malformed or mismatched call is absent, never "no" (G22). In this step the
client is inert in production: its activation constant is `false` and no egress host
is added.

**Depends on.** 10a0  **Change class.** Standard  **Open decisions.** OD-64

```text
You are implementing Step 10a of the granivan roadmap: Codec, transport and client
discipline.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2, §3.3, §3.5, §7; G1, G4,
G19, G20, G22, G28, G29, G33, G35, G36, G41, G49, G52); docs/roadmap/00-decisions.md (D7, D9, D21, D28, D43;
OD-64; OA-5); docs/roadmap/phases/phase-10-system-one.md ("Step 10a");
docs/roadmap/01-facts.md (S1-1 to S1-10, S1-12, S1-15 to S1-17, S1-24, S1-25, S1-31);
port sources: inflect-compliance src/app-layer/ai/identity-match/systemone-wire.ts,
transport.ts, types.ts, index.ts, stub-provider.ts, jev-provider.ts,
src/lib/legacy-access/adjudication-mode.ts, tests/guards/ai-residency-enforcement.test.ts,
tests/guards/current-state-stays-true.test.ts, src/lib/agentic/flue/model-selection.ts
(read-only; adapt, keep no tenant code); bitra Jev client discipline (MIT, rebuild);
code as built: services/model-read (Step 10a0), the fake Jev server in
deploy/compose.dev.yml (Step 1a2), packages/model-client if Step 11a has created it,
the egress scanner (Step 0f).

Check first: read the code as built for every contract above. If the model read layer
does not return a tagged tree (each leaf with path, licence class, source type and
snapshot ref), stop and report. Do not build on an assumption. The fake Jev server of
Step 1a2 answers only from fixture files. If it cannot play a case the tests below
need (each status of S1-9, a refused connection, a delay, a slow or truncated body, a
served id other than the pin, a credit-exhausted answer), add the fixture, or the
smallest change to the fake that plays it, in this pull request: deploy/ is not
soak-frozen. Record each added case in deploy/README.md.

Soak: this step touches no soak-frozen component. packages/model-client is new (create
it if Step 11a has not; if it exists, add a jev/ folder beside client.ts). No
migration.

1. Endpoint and pin. The endpoint `https://api.typesafe.ai/v1/systemone` is a code
   constant (S1-1), never config. The model id is pinned to a versioned id, starting
   with `jev-1.14.0` (S1-6). The client refuses `jev-latest`, `jev-preview` and any id
   without a version at construction. The only other destination is the fake Jev
   server of deploy/compose.dev.yml, whose address is a second code constant. It is
   chosen only by a flag that exists in the dev env module alone (Step 0e); the paper
   and live env modules reject that flag at start (G12), and a guard test proves a
   paper or live configuration cannot select it. Unit tests inject a transport
   function at construction instead; a guard test fails if any file under apps/ or
   services/ passes one.
2. Activation. A leaf module exports `JEV_CALLS_ACTIVE = false` as a plain literal.
   While it is false the provider factory returns the refusing stub before it builds
   any transport; the stub returns absent with reason `NOT_ACTIVE`, never a neutral
   answer. Only Step 10e may change the literal. Port the residency guard: a test
   reads the leaf module and fails on anything but a literal. Port the current-state
   guard too: a test fails if a document in docs/ says Jev calls are live while the
   constant is `false`, or the reverse. The provider factory has two named routes, a
   local one (refused until Step 14d's record passes, D21) and the external Jev one;
   with no key file the external route is the refusing stub.
3. Codec. Typed request builders for `noul` (no `statement` member, S1-3), `choice`
   (1 to 255 options) and `score` (2 to 10 levels). The body is encoded only from a
   tagged tree from model-read plus a registered question (Step 10b); no free string
   reaches the body. Cap the body below 32 MiB and the estimated tokens below 64k per
   request and 32k per question (S1-2, S1-7); over a cap is absent `OVERSIZE`, not
   truncated, and a 400 `max_tokens_exceeded` from the server is absent `OVERSIZE` too.
   The client never sends a `Danger-Zone` header and has no `box` builder (S1-3,
   S1-7).
4. Response. Parse with a strict schema per question type (S1-4). Read the body through
   a byte cap and abort at the cap. Check for every response: the served `model`
   equals the pin (else absent `MODEL_MISMATCH`); `answers` holds every question id
   sent exactly once and no other id; `usage` is present. Per type:
   - `noul`: one number, finite, in [0, 1]; no option keys exist, so none is checked.
   - `choice`: every option key appears exactly once in `probabilities` and no other
     key appears; probabilities are finite, in [0, 1], and sum to 1 within a named
     tolerance constant; `choice` equals the argmax (a tie is absent `MALFORMED`);
     `confidence` equals (p_max − 1/n)/(1 − 1/n) within the tolerance (S1-22).
   - `score`: one probability per level, finite, in [0, 1], summing to 1 within the
     tolerance; `score` equals the probability-weighted mean of the level indexes
     within the tolerance. `score` is fractional; it is never checked against an
     argmax and never rounded before it is recorded.
   Anything else is absent `MALFORMED` with the parse error kept.
5. Transport. One total deadline set by the caller; a per-attempt timeout of 3 s
   (S1-31) inside it. The client does not use the TypeSafe SDK, whose defaults retry
   twice on 408, 429 and every 5xx and can block a call for over a minute (S1-10); it
   speaks the codec over one HTTP client with retries off. At most one retry, only on
   5xx including 529, only if the backoff (and any `Retry-After`) fits the remaining
   deadline; never on a timeout, never on a 4xx. 429 is absent `RATE_LIMITED` with no
   retry. 401 or 403 is absent `AUTH_STOPPED` and latches the client off until the
   process restarts. An answer that says the credit balance is exhausted (S1-16) is
   absent `NO_CREDIT`. Every absence carries a reason. This is not the order path and
   sends no order; the retry rule here never applies to a broker call.
6. Budget. Every attempt, a retry included, is charged before it is sent, against a
   hard daily budget per binding (§7). Development keys use the OD-64 request cap for
   Jev, enforced by the same budget code as production (G52). A call over budget is
   absent `BUDGET_EXHAUSTED`. Cost is money (G1): it is computed from the response's
   `usage` and the price constant (S1-15), held as an exact decimal or as integer
   micro-dollars with the currency USD in its type, never a float and never rounded
   to cents (a typical call costs about USD 0.00019). The charge before sending uses
   the token estimate; the record after uses `usage`.
7. Egress. The encoded bytes pass the egress scanner (Step 0f) before sending, and the
   hash of the scanned bytes must equal the hash of the bytes sent. No egress host is
   added to any zone allowlist in this step.
8. Seam. The client exposes one function, ask(question, view) → Answer | Absent. It
   has no tool that sends an order or reads a broker, and imports no broker client.
   Key: the Jev key is a secret file mounted mode 0400 into its zone only (§3.3,
   G28). It is never an environment variable, a command-line argument, a log field or
   part of a request body other than the `Authorization` header; a guard test fails if
   the client reads a key from `process.env`. Each binding has its own key and budget,
   and a paper process holds no live key (G41).
9. Contract test in the scheduled job only (G49), with its own key and the OD-64 cap:
   one call per question type (`noul`, `choice`, `score`) and one `noul` with an extra
   `statement` member (record whether it is rejected, S1-3). The state is a fixed
   synthetic text from evals/ that carries no market-data field and no account value
   (G19). Record the rate-limit numbers if the response or the console shows them
   (S1-17); do not probe the limits by sending a burst (MCA 2.3(g), S1-21). Record
   each result as
   docs/facts/<date>-jev-contract.md. The client builds `score` requests only after a
   recorded contract run passed; until then the `score` builder throws at
   construction. If no Jev key exists yet for the scheduled job, leave the job
   disabled and say so; do not guess the results.

Tests (unit tests through an injected transport that replays the fake server's
fixture files; integration tests in the dev-stack CI job of Step 1a2, which has no
internet egress): against the fake Jev server, one test per status of S1-9, plus timeout, slow
body, oversize body, truncated JSON, an extra option key, a missing option key,
probabilities that do not sum to 1, choice not equal to argmax, a tie, and a served id
that differs from the pin; each yields the named absence and none yields "no". A
`noul` answer with no `probabilities` map is accepted; a `score` of 2.4 whose
probabilities give 2.4 is accepted, and one whose probabilities give 1.0 is
`MALFORMED`; a `choice` whose `confidence` disagrees with its probabilities is
`MALFORMED`; a response missing a question id or carrying an extra one is
`MALFORMED`. A test that a 429 is not retried and a 529 is retried once only inside
the deadline, and that the retry is charged; a coupling test that retries never
exceed the deadline; a cost test that 4,500 input tokens record USD 0.000189 exactly
and not zero. Guard tests: the endpoint is a literal; `JEV_CALLS_ACTIVE` is a `false`
literal; only packages/model-client/jev imports the transport; no module imports the
TypeSafe SDK; no `Danger-Zone` header is ever set; the key is never read from the
environment; no CI test reaches the real host (G49).

Deliver per the Definition of done. This step is Standard (no money path, no migration,
no new egress host; the client cannot call out while the constant is false).
```

**Hardening.**
- [ ] `jev-latest`, `jev-preview` and unversioned ids are refused at construction.
- [ ] The fake server's address can be selected only by the dev env module; paper and live configurations reject the flag (guard test).
- [ ] `JEV_CALLS_ACTIVE` is a `false` literal in a leaf module; the stub returns absent `NOT_ACTIVE`, never a neutral answer.
- [ ] A guard test fails if a document says Jev calls are live while the constant is `false`, or the reverse; with no key file the external route is the refusing stub.
- [ ] `noul` requests carry no `statement` member.
- [ ] Every malformed case listed in the prompt yields a named absence, and no case yields "no".
- [ ] The response checks are per type: `noul` has no option keys, `score` is checked against its probability-weighted mean (never an argmax), `choice` against its argmax and its `confidence` formula; every question id sent comes back exactly once.
- [ ] No `Danger-Zone` header is ever sent; no `box` builder exists; 400 `max_tokens_exceeded` is absent `OVERSIZE`.
- [ ] The TypeSafe SDK is not used; a retry is charged; `Retry-After` is honoured only inside the deadline.
- [ ] Cost is exact (decimal or integer micro-dollars, currency USD), from `usage`, never a float and never rounded to whole cents.
- [ ] The Jev key is a 0400 secret file in its zone, never an environment variable; paper and live have separate keys and budgets (G41).
- [ ] The contract job sends a synthetic state with no market data and no account value, and never bursts to find the rate limits.
- [ ] 4xx is never retried; 429 is absent; 401 and 403 latch the client off; at most one 5xx retry inside the deadline.
- [ ] The body is read through a byte cap that aborts at the cap.
- [ ] Scanned bytes and sent bytes have the same hash.
- [ ] Every call is charged before it is sent; the OD-64 request cap is enforced by the production budget code.
- [ ] The client imports no broker client and has no order or broker-read tool.
- [ ] The scheduled contract job is the only place a real Jev call can happen; its result, or "not run, no key", is in docs/facts/.
- [ ] `score` cannot be built before a recorded passing contract run.

**Exit.** The client turns every Jev outcome into a checked answer or a typed absence,
and it cannot reach the vendor from production or CI.

### Step 10b — Question sets

**Goal.** A versioned question registry that holds every System 1 question granivan may
ask: its layer, type, closed options, label definition and inputs. The registry refuses
a question whose answer code can compute (G47) and a question with no label defined
before collection. Each question is asked in two option orders, and no question shows
candidates in the rules' ranked order.

**Depends on.** 10a  **Change class.** Standard  **Open decisions.** OD-28, OD-30

```text
You are implementing Step 10b of the granivan roadmap: Question sets.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§6 layer table, §6.1, §6.2,
§7, §19.4; G20, G21, G24, G47); docs/roadmap/00-decisions.md (D9, D23, D28, D40, D49, D51;
OD-28, OD-30); docs/roadmap/phases/phase-10-system-one.md ("Step 10b");
docs/roadmap/01-facts.md (S1-3, S1-8, S1-22, S1-24, S1-25, S1-26); port sources:
inflect-compliance src/app-layer/ai/identity-match/match-state-builder.ts and
src/app-layer/ai/guard/patterns.ts (read-only); bitra two-order asking (MIT, rebuild);
code as built: packages/model-client/jev (Step 10a), services/model-read (Step 10a0),
the news flags (Step 2e) and the injection scanner (built in this step if no earlier
step built it; Step 11b extends it and its corpus), the guard compose seam
(`guardUntrustedInput`, `guardEgress`) if built, the outcome labels (Step 6e).

Check first: read the code as built for every contract above. If Step 2e has not
merged or its risk-event flags are not typed enums, stop and report. If Step 6e has not
merged, write each label definition against the 6e contract as this phase file states
it (origin `rule`, `owner_authored` or `outcome`, with licence classes) and say so in
the pull request; if 6e has merged and its labels do not carry `origin` and licence
classes, stop and report.

Soak: this step touches no soak-frozen component. The registry lives in
packages/model-client/jev/questions/. No migration.

1. Registry. Each question has: an id, a version, its layer and slot, its type
   (`noul`, `choice`, `score`), its closed option set, its input fields (each a model
   view path or a fenced text field), its label definition (source, horizon, how the
   label is computed by rules, the owner or an outcome, never by a model, D23, G24),
   and its two option orders. A question is immutable once registered; a change is a
   new version. A new version of a question that is already collecting is a prompt
   edit under D51: it is staged, takes effect on the first trading day of the next
   quarter, and starts its own evidence series unless the 6f pre-registration lists
   it as poolable.
2. G47. The registry refuses at load: a question with any numeric input not on the
   model-view allowlist; a question whose label can be computed by code at ask time
   from its own inputs (the registry entry must state why code cannot answer it); a
   question with no label definition; a question whose options are candidate ids
   (a candidate pre-rank; the Analyzer's candidate choice belongs to System 2, §6).
   The error names the question. Each question
   has a labelled fixture set in evals/jev-questions/<question id>/ (synthetic or
   `PUBLIC` rows only, no licensed bytes). The computability test builds a lookup
   table from the bucketed view inputs of one half of the rows to their labels, and
   a question whose table reproduces every label of the other half is refused. A
   question whose only input is fenced text passes this test by construction; its
   registry entry still states why.
3. Version 1 question sets, per layer (§6):
   - Observer: is this headline a risk event (`noul`). Its input is headline text in
     the fenced envelope. Under OD-30's default (a) no raw news text reaches a model,
     so this question is registered with its slot OFF behind the named constant
     `OBSERVER_HEADLINE_TEXT_ENABLED = false`. Is this reading anomalous (`noul`) is
     registered only if its input is a bucketed fact whose label code cannot compute;
     otherwise the registry refuses it and the pull request says so.
   - Analyzer: regime class as a `choice` over the buckets of next-5-trading-day
     realised volatility, with bucket edges fixed in the registry and the label
     computed from `PUBLIC` official closes. No other regime question. There is no
     candidate pre-rank question: Jev never orders or scores the candidate list
     (§6 layer table). Setup quality
     (`score`) from text or bucketed facts, registered only if docs/facts/ holds a
     passing Step 10a contract run for `score`; otherwise leave it out and say so in
     the pull request.
   - Validator: veto questions on text-derived facts in the snapshot (risk-event
     flags) only; never on prices, Greeks or sizes.
   - Recorder: outcome tags and lesson routing as `choice` questions over closed tags.
     A Recorder tag is a model output (origin `model_output`): it is never an outcome
     label, never a label of any other question, and never a training row (G24, D23).
     Its own label is the owner's tag or a rule, defined in the registry.
   - The execution supervisor question (Step 11e3) and shelf suggestions (Step 12d,
     D40) are registered by their own steps.
4. Two orders. Each `choice` and `score` question has two registered option orders
   (the second the reverse of the first, unless the registry states another fixed
   permutation). Both are asked and recorded. Candidates, where a question shows any,
   are ordered by a keyed HMAC of the snapshot hash (§6.2), never by the rules' rank,
   and the order is recorded. The rules twin's choice is never in a question.
5. State builder. Build each question's state only from the tagged tree and the
   fenced text field. Text passes the injection scanner and the `answer_steering`
   patterns before it is fenced; a hit is absent `INPUT_REFUSED`, not a sent request.
6. Typed contracts. Each question's answer type is generated from the registry, so a
   consumer cannot read an option the question does not have.

Model rules for this step: output is schema-validated by the 10a codec; the questions
have no tool, and no question can trigger an order or a broker read; every slot these
questions feed starts OFF or SHADOW (G46); inputs come only through model-read and the
egress scanner; a missing answer is recorded as missing, never as "no".

Tests: the registry refuses each bad case in point 2 with the question named; a
property test that every registered input path is on the allowlist; a test that two
option orders are produced and recorded; a test that the candidate order is the HMAC
order and differs from the rules' rank on a fixture; a test that the rules twin's
choice never appears in a built state; injection fixtures in the fenced field are
refused before encoding; no vendor call in CI (G49).

Deliver per the Definition of done. This step is Standard (no money path, no migration,
no egress change).
```

**Hardening.**
- [ ] The registry refuses a question whose label code can compute, a numeric input off the allowlist, and a question with no label definition.
- [ ] Every label is defined by rules, the owner or an outcome; none by a model (G24).
- [ ] The regime question is only the next-5-trading-day realised-volatility bucket, with edges fixed before collection.
- [ ] No candidate pre-rank question is registered; the registry refuses one.
- [ ] The Observer headline question is OFF behind `OBSERVER_HEADLINE_TEXT_ENABLED = false` under OD-30 (a).
- [ ] Every `choice` and `score` question is asked in two registered orders, and both are recorded.
- [ ] Candidates appear only in keyed-HMAC order; the rules twin's choice never appears.
- [ ] Untrusted text is scanned before fencing, and a hit is a refused input, not a request.
- [ ] A registered question cannot change; a change is a new version, staged to the next quarter under D51.
- [ ] A Recorder tag is origin `model_output` and is never a label of any question (G24).

**Exit.** Every question a slot may ask is in the registry with its label, its inputs
and two orders, and a question that breaks G47 cannot be loaded.

### Step 10c — Recording, replay cache, canary, outage

**Goal.** Every Jev call leaves one immutable record: either an answer or a reason,
never both and never neither. Replays read the store and never call Jev. A scheduled
canary detects model drift and outages. An outage is handled by the slot's authority:
at SHADOW it is a missing answer and trading continues by rules; only a slot at VETO
or SELECT sets REDUCING (D22, D43).

**Depends on.** 10b  **Change class.** Significant  **Open decisions.** OD-51

```text
You are implementing Step 10c of the granivan roadmap: Recording, replay cache, canary
and outage.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.4, §4.13, §5.2, §5.5, §7;
G22, G25, G26, G42, G43, G46, G49); docs/roadmap/00-decisions.md (D22, D43; OD-51);
docs/roadmap/phases/phase-10-system-one.md ("Step 10c"); docs/roadmap/01-facts.md
(S1-6, S1-11, S1-13, S1-14, S1-15, S1-16, S1-18, S1-27); G1, G19, G41 and G43 in
02-architecture.md; port sources: inflect-compliance
src/app-layer/usecases/legacy-adjudication.ts and prisma/schema/legacy-access.prisma
(answer XOR reason), src/app-layer/ai/identity-match/adjudication-pass.ts (make it
per decision; add the drift check; build a real breaker), tests/unit/
legacy-adjudication-pass.test.ts (concurrency and deadline coupling),
src/lib/agentic/flue/model-decision.ts and src/lib/agentic/flue/tool-decision.ts (a
row that states its basis; a third-party processing row; pattern only); bitra judge cache
(MIT, rebuild); lumibot replay cache (GPL, idea only, copy nothing); code as built:
the model-call record and the replay tool (Step 6c), packages/model-client/jev (Steps
10a, 10b), the trigger table and its writers (§5.5), the `slot_authority` table.

Check first: read the code as built for every contract above. If the model-call record
lacks vendor, pinned and served id, request and response hashes, cost and
retention_class, or the replay tool can reach a model client, stop and report.

Soak: this step adds a migration (the answer store and the calibration table), which
changes the schema version and starts a new soak segment; schedule it before the final
segment. Code goes in packages/model-client and the model-slot directory of
apps/worker only. It touches no other soak-frozen component.

1. Answer store. One migration adds `jev_answer`: question id and version, option
   order, model-view hash and allowlist version, request hash, pinned and served model
   id, response hash, either the parsed answer or an absence reason (a CHECK makes it
   exactly one), latency, cost (exact, currency USD, never a float or whole cents;
   see Step 10a point 6), the `usage` token counts, retention_class (OD-51), the
   licence classes of every field in the view, the view's `plumbing_only` flag, the
   binding, slot and its authority at the time, cycle id, the `origin` of the cycle
   or Proposal the question was asked about (`rules`, `model` or `owner`, §4.5), and
   the account alias only (G37). Rows are append-only for every role; the `worker` role inserts. The encoded
   request bytes and the response bytes are stored in `vendor_blob` under every
   licence class of the view and referenced by hash, so a Step 6h purge of a class
   removes them and a replay that needs them reports `unreplayable:
   licence_purged`, never a silent pass (G43). The same migration adds an empty
   `jev_calibration` table for Step 10d (question, version, pin, payload, data window,
   embargo, counts, created at), append-only. Each answer row is referenced from the
   cycle's ledger record by hash (G25), and each Jev call also writes the Step 6c
   model-call record through the Recorder's existing writer: vendor, pinned and served
   id, request and response hashes, measured cost and retention_class (§4.13, §7). If
   that writer sits in a soak-frozen component, call it, do not change it. Each row
   states its basis: it was sent derived fields only, named by the view's path list,
   and the call is a third-party processing by TypeSafe in the US (D28).
2. Write order. The record is written before the answer is used. If the write fails,
   the answer is discarded and the cycle records the slot as missing; it never blocks
   a rules entry at SHADOW, and never sends anything.
3. Replay. The Step 6c replay tool reads Jev answers from `jev_answer` by request
   hash. A request with no stored row replays as missing `NOT_RECORDED`. Replay has no
   Jev client; a guard test proves it.
4. Breaker and pass. Per question, a breaker opens after a fixed number of
   consecutive absences (a named constant) and stops calls for a cool-down; while it is
   open each ask is recorded as absent `BREAKER_OPEN`. Calls of one cycle share one
   deadline that ends before the ticket is signed (G4); concurrency is bounded so the
   deadline holds. Port the coupling test.
5. Canary. A fixed canary set in evals/jev-canary/ (registered questions with stored
   expected answers and tolerances). The expected answers are not written by hand:
   they are the answers of one baseline run of the canary set at the pinned id, made
   by the scheduled contract job of Step 10a (extend that job in this step to run
   the canary set; it stays out of CI, G49) and stored with its date and pin, one
   baseline per pin. The tolerances are named constants. With no baseline for the
   current pin, a canary run fails and says so. A scheduled job in BRAIN runs it before each
   entry window and records each run. A run fails on: any absence, a served model that
   differs from the pin, an answer outside its tolerance, or latency above a named
   limit. While `JEV_CALLS_ACTIVE` is false the canary records `NOT_ACTIVE` and is
   neither green nor red. The canary's states are fixed synthetic or `PUBLIC`-only
   texts and views with no account value and no field from another class (G19); its
   calls are charged to the same daily budget. In CI the canary runs only against the
   fake Jev server (G49).
6. Outage by authority. A slot's outage is: an open breaker, a failed canary, or an
   absence rate above a named limit in the window. At SHADOW (every slot in this
   phase) it is recorded as missing answers and an incident with its own state, and
   trading continues by rules (D43). Only for a slot whose authority is VETO or SELECT
   does an outage set the §5.5 trigger REDUCING, which lifts itself when the canary
   passes and no other trigger is held. Use the slot-outage trigger Step 4e already
   wired; do not write a second trigger writer. If 4e's writer sits in a soak-frozen
   component, call it, do not change it. Read the authority from `slot_authority` at
   decision time; a row without a valid owner signature reads as the lowest rung.
7. A missing answer is never read as "no", "no veto" or "hold" (G22). Scoring code
   later treats it as the fallback (§19.2); this step only records it.

Model rules for this step: answers stored here were schema-validated by the codec; the
store, replay and canary have no tool that sends an order or reads a broker; every
slot is SHADOW (G46); requests are built only through model-read and the egress
scanner; the record holds everything replay needs (request hash, view hash, allowlist
version, question version, option order, served id, response hash).

Tests: the CHECK refuses a row with both or neither; DELETE and UPDATE are refused for
every role; a failed record write leaves the cycle running by rules with the slot
missing; replay of a recorded cycle is byte-identical and makes no call; replay of an
unrecorded request is `NOT_RECORDED`; the breaker opens and closes on its constants;
the canary fails on each listed cause against the fake Jev server, and fails when no
baseline exists for the pin; an outage at SHADOW
sets no trigger; the same outage on a test slot at VETO sets REDUCING and a canary pass
lifts it; a test that the deadline ends before ticket signing; after a test purge of
`THETADATA`, replay of a cycle whose view held a `THETADATA` field reports
`unreplayable: licence_purged` and its stored request bytes are gone; a row stores a
cost of USD 0.000189 for 4,500 tokens, not zero; paper and live rows never share a
binding value.

Rollback: revert the code and leave the tables (append-only, unused); a forward
migration may drop them only before 10e records any answer. Risk: an outage path that
stops trading at SHADOW, or a record that cannot replay. The tests above cover both.

Deliver per the Definition of done. This step is Significant (a migration and the
outage path of §5.5).
```

**Hardening.**
- [ ] Every Jev call has exactly one row: an answer or a reason, enforced by a CHECK.
- [ ] `jev_answer` and `jev_calibration` refuse UPDATE and DELETE for every role.
- [ ] A failed record write never blocks a rules entry and never sends.
- [ ] Replay reads the store only, has no Jev client, and reports `NOT_RECORDED` for a missing row.
- [ ] The breaker records `BREAKER_OPEN` absences and never a neutral answer.
- [ ] The canary fails on absence, pin drift, tolerance, latency or a missing baseline for the pin, and runs only against the fake server in CI.
- [ ] The canary's expected answers come from a recorded baseline run at the pin, never written by hand.
- [ ] An outage at SHADOW sets no trigger; at VETO or SELECT it sets REDUCING, lifted by a canary pass.
- [ ] A missing answer is never read as "no", "no veto" or "hold".
- [ ] Each row carries retention_class, the binding, the view's licence classes and `plumbing_only` flag, the `origin` of what was asked about, an exact cost in USD, and the account alias only.
- [ ] Each Jev call also has its Step 6c model-call record in the ledger with measured cost and retention_class (§4.13, §7).
- [ ] Request and response bytes sit in `vendor_blob` under the view's licence classes; a purge makes replay report `unreplayable: licence_purged` (G43).
- [ ] The canary sends no licensed market data and no account value.
- [ ] All Jev calls of a cycle finish before the ticket is signed (G4).
- [ ] The pull request names the soak segment this migration starts.

**Exit.** Every Jev outcome is recorded once and replays without a call, and an outage
at SHADOW changes nothing but the record.

### Step 10d — Calibration and abstention

**Goal.** Per question, a calibration fitted on time-split outcomes with an embargo,
bound to the pinned model version, with an abstain band and minimum counts. A nightly
report shows the current figures; only the fixed review dates of Step 6f may use them
for any gate. An uncalibrated probability gates nothing (OD-28).

**Depends on.** 10c  **Change class.** Standard  **Open decisions.** OD-28 (default ships), OD-17, OD-26, OD-27

```text
You are implementing Step 10d of the granivan roadmap: Calibration and abstention.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§6.5, §7, §19.2, §19.4, §19.5;
G16, G19, G24, G27, G36, G45, G47); docs/roadmap/00-decisions.md (D21, D23, D51, D52; OD-17, OD-26, OD-27,
OD-28); docs/roadmap/phases/phase-10-system-one.md ("Step 10d");
docs/roadmap/01-facts.md (S1-19, S1-22, S1-23, S1-24, S1-25); port sources: laya
calibrate.py (Apache-2.0, rebuild: per (type × option count) temperature, abstention
margin, histogram binning, a payload bound to the model revision, minimum floors; it
shuffles the split, which granivan must not do); RL-pricing contamination gate
(MIT, rebuild); code as built: `jev_answer` and `jev_calibration` (Step 10c), the
question registry (Step 10b), outcome labels and `origin` (Step 6e, G24), the 6f
pre-registration and its review dates.

Check first: read the code as built for every contract above. If Step 6e or Step 6f
has not merged, if outcome labels do not carry `origin` and licence classes, or if the
6f pre-registration does not name the review dates, stop and report.

Soak: this step touches no soak-frozen component. Code goes in packages/model-client
(calibration) and the model-slot directory of apps/worker (the nightly job). It writes
only rows of the existing `jev_calibration` table. No migration. Do not put this code
in py/quant: it is soak-frozen.

OD-28's default ships. Build it behind named constants: CALIBRATION_MIN_OOT_LABELS =
500, CALIBRATION_MIN_MINORITY = 100, CALIBRATION_ECE_UPPER_MAX = 0.05,
CALIBRATION_BINS = 5, CALIBRATION_BOOTSTRAP_LEVEL = 0.90.

1. Labels. Join each recorded answer to its question's label as the registry defined
   it before collection. Use only labels of origin `rule`, `owner_authored` or
   `outcome` whose licence classes are cleared for evaluation (G19, G24): `OWN` and
   `PUBLIC` are; `ALPACA_BROKERAGE` and `THETADATA` only where the register clears
   evaluation, with results tagged as derived; `IBKR` and `ALPACA_MSA` never. A Jev
   answer is never a label. A label inherits the licence classes of its inputs, and a
   calibration payload inherits them too, so a 6h purge removes it. An answer whose
   view carried `plumbing_only=true` is excluded from every fit and count (G16). An
   answer about a Proposal with `origin=owner` is excluded from every fit and count
   (D52, G45: owner orders are kept out of model evidence). An answer whose label
   cannot be computed from cleared sources is `unsettleable: licence` (§6.5),
   excluded and counted, never a label of either class.
   Answers carry their binding; a fit names the bindings it used.
2. Split by time. Fit on answers before a cut; evaluate on answers after the cut plus
   an embargo equal to the question's label horizon (5 trading days for the regime
   question). Never shuffle across the cut. Only answers dated after the pin's release
   date count (OD-17; `jev-1.14.0`: 2026-10-14).
3. Fit. Per question and pinned version: a temperature per (type × option count) and
   histogram binning. The map takes only that question's own probabilities as input,
   no other answer and no other feature: it is a fitted calibration layer (D21,
   OD-28), not a model with Jev features (OD-27, G24), and it never imitates Jev's
   answers (S1-21). The payload names the pinned id, the data window, the embargo,
   the counts and the code version, and is written to `jev_calibration`. A payload for
   another pin is never applied.
4. Gate state. A question's probabilities are `CALIBRATED` only when all hold on the
   latest out-of-time window: at least CALIBRATION_MIN_OOT_LABELS labels, at least
   CALIBRATION_MIN_MINORITY in the minority class, and the upper bound of a
   CALIBRATION_BOOTSTRAP_LEVEL bootstrap interval of ECE over CALIBRATION_BINS bins at
   most CALIBRATION_ECE_UPPER_MAX. Otherwise `UNCALIBRATED`. A question labelled only
   by trade P&L cannot be `CALIBRATED` before the counts hold.
5. Abstain band. Each question has an abstain band, fitted on the training window and
   fixed in the payload. An answer inside the band is treated as no answer, never as
   "no". Start from the vendor's starting band of 0.7 yes and 0.3 no for `noul` (S1-22)
   until a fitted band exists.
6. Nightly report, not a gate. A nightly job recomputes the figures and the counts for
   OD-26 (labelled examples per question and in the minority class), and writes a
   report. Nothing reads the nightly state to change authority. Only a run on a 6f
   review date writes the state that a later promotion step may read (§5.2: calibration
   failing on two consecutive review dates demotes).
7. Register every evaluation run before it runs, with its trial count (G27), and state
   its cost (no vendor call is made: all answers are already stored).
8. Report two figures per question beside the calibration: agreement between the two
   option orders, and the first-option share (S1-24, S1-25). Also report the choice
   frequency by shown position with the test the 6f pre-registration names (a
   non-uniform result at p < 0.01 blocks promotion); the nightly report only shows
   it, and only a 6f review-date run records it as gate state.

Model rules for this step: inputs are recorded, schema-validated answers only; this
step makes no model call and has no tool that sends an order or reads a broker; every
slot stays SHADOW; a missing answer is excluded from the fit and counted as missing,
never as a label or as "no". No Jev answer becomes a feature of another model: OD-27
is a Step 14b decision.

Tests: a fixture where shuffling would leak future data, proving the time split with
embargo blocks it; known-answer tests for ECE and its bootstrap bound; a question just
below each count floor stays `UNCALIBRATED`; a payload for another pin is refused; an
answer inside the band is treated as no answer; the nightly job writes no authority
state; a run not on a 6f review date cannot write gate state; answers dated before the
pin's release date are excluded; answers from a `plumbing_only` view are excluded;
answers about an `origin=owner` Proposal are excluded; an answer whose label is
`unsettleable: licence` is excluded and counted; a
calibration payload whose input list names anything but the question's own
probabilities is refused. No vendor call in CI (G49).

Deliver per the Definition of done. This step is Standard (no money path, no migration,
no egress; it reads stored answers and writes calibration rows).
```

**Hardening.**
- [ ] The split is by time with an embargo equal to the label horizon; a leakage fixture proves it.
- [ ] Only labels of origin `rule`, `owner_authored` or `outcome` with cleared licence classes are used; no Jev answer is a label.
- [ ] OD-28's thresholds are named constants, and a question below any floor is `UNCALIBRATED`.
- [ ] A calibration payload is bound to one pinned id and is never applied to another.
- [ ] An answer inside the abstain band is no answer, never "no".
- [ ] The nightly report changes no authority; only a 6f review-date run writes gate state.
- [ ] Only answers after the pin's release date count (OD-17).
- [ ] Every run is registered with its trial count before it runs (G27).
- [ ] Order agreement and first-option share are reported per question.
- [ ] The OD-26 counts are in the nightly report.
- [ ] Answers from `plumbing_only` views, and answers about `origin=owner` Proposals (D52, G45), are excluded from every fit and count.
- [ ] An answer whose label cannot be computed on cleared sources is `unsettleable: licence`, excluded and counted.
- [ ] Choice frequency by shown position is reported per question with the 6f test (p < 0.01 non-uniform blocks promotion).
- [ ] A calibration map takes only its own question's probabilities; no other answer or feature (OD-27, G24).

**Exit.** Every question has a calibration state bound to its pin, and no uncalibrated
probability can gate anything.

### Step 10e — Wiring in SHADOW

**Goal.** Jev answers its registered questions in every layer at SHADOW: the Observer,
the Analyzer and the Recorder in the model-slot directory of `apps/worker`, and the
Validator's System 1 slot in `validator-review`. Answers are recorded and change
nothing. The evaluation-record gate exists and reads records with a strict schema, so
no later step can move a slot on a record whose figures were not recomputed from raw
answers.

**Depends on.** 10d, 6f, 4i  **Change class.** Significant  **Open decisions.** OD-17, OD-28, OD-51

```text
Do not start until OA-5's written answers to T1, T2, T3 and T4 are recorded in
docs/facts/, Step 6f's pre-registration is hashed in the ledger, and the owner has
provisioned a TypeSafe account with credit and two paper Jev key files (one for
`worker-paper`, one for `validator-review-paper`). If any is missing, stop and report;
do not merge a partial wiring. Do not create, request or handle a key yourself.

You are implementing Step 10e of the granivan roadmap: Wiring in SHADOW.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2, §3.4, §3.5, §5.2, §6
layer table, §6.3.1, §7, §19; G4, G20, G21, G22, G23, G27, G28, G29, G31, G37, G41,
G42, G46, G49);
docs/roadmap/00-decisions.md (D9, D22, D33, D43, D48, D52; OD-17, OD-28, OD-51, OD-63; OA-5);
docs/roadmap/phases/phase-10-system-one.md ("Step 10e"); docs/roadmap/01-facts.md
(S1-6, S1-12, S1-18, S1-21, S1-27) and the OA-5 answer files in docs/facts/; port
sources: inflect-compliance src/app-layer/ai/identity-match/evaluation-record.ts,
src/lib/agentic/flue/skills/evaluation-record.ts, scripts/eval-identity-match.ts,
scripts/skills-evaluate.ts, src/lib/legacy-access/verdict.ts (read-only; rebuild, keep no identity fields); code
as built: services/model-read (10a0), packages/model-client/jev (10a, 10b, 10d), the
answer store and canary (10c), services/validator-review and `review_verdict` (Step
4i), `slot_authority` and the G46 guard, the 6f pre-registration record, the egress
allowlists in deploy/.

Check first: read the code as built for every contract above. Confirm that
services/model-read (Step 10a0) is deployed and running on the paper stack, and that
its start-up register check passed (its log names the register version it read); if
it is not running, stop and report. Confirm by ledger
sequence numbers that the 6f pre-registration precedes every `jev_answer` row of an
active slot (there must be none yet). Confirm that validator-review writes only
`review_verdict`, that the signer ignores a verdict from a SHADOW slot, and that an
owner-signed slot authority move (Step 4h) exists and is verified by the validator
before it writes `slot_authority`, and that the move can name a model pin. If any
differs, stop and report: adding a field to a verified command changes
services/validator, which is soak-frozen (G42).

Soak: this step touches the model-slot directory of apps/worker, services/
validator-review (all its slots stay SHADOW), packages/model-client and the egress
allowlists in deploy/. None starts a soak segment. If registering slots needs a
migration, it does start one: say so in the pull request and schedule it before the
final segment.

1. Read the OA-5 answers. Every call records its retention_class whatever T3 says
   (OD-51 (a)). If T3 says Telemetry includes state content, or gives no retention
   period, confirm that model-read drops every field whose register row forbids a
   retaining processor (Step 10a0 point 3); if T3's answer changes the retention_class
   Jev's calls must carry, update it and say so. If T1 or T2 restricts a use, write
   the restriction into the registry entries it touches. If an answer forbids sending
   a question's input, leave that question's slot OFF and say so.
2. Activation. Change `JEV_CALLS_ACTIVE` to `true` in its leaf module. Add
   `api.typesafe.ai` to the egress allowlists of the `worker-<b>` zone and the
   `validator-review-<b>` zone only (G29); every other zone stays without it. The
   worker holds the Jev key of BRAIN; validator-review holds its own key (§3.2). Each
   key is a 0400 secret file mounted into its own zone only, never an environment
   variable (G28, §3.3). Do this for the paper binding only: the paper processes hold
   no live key (G41), and the live binding gets the host and its own keys only through
   a promoted release manifest (G31). Regional hosts (`api.us.typesafe.ai` and others,
   S1-1) are not allowlisted. The signer, model-read and VAULT get no model egress.
3. Slots. Define one slot per (layer, system, question id and version) in
   configuration, with its pin, at OFF; leave a slot OFF where 10b or point 1 says so
   (G46). This pull request writes no `slot_authority` row with any role: only the
   `validator` role writes one, after it verifies an owner-signed slot authority move
   (§3.4, §15, Step 4h). After merge, the owner signs one OFF → SHADOW move per slot
   that should collect; each move names the pin, waits out the widening hold (OD-63,
   default 10 minutes, a push to every enrolled device), and the
   validator writes the row with that pin. A slot with no verified row reads OFF and
   asks nothing. If `slot_authority` has no pin column, add it in a migration here:
   it starts a soak segment (see Soak above). List in the pull request the moves the
   owner must sign.
4. Worker layers. In the model-slot directory of apps/worker, call the client per
   cycle for the Observer, Analyzer and Recorder questions, inside the cycle's model
   deadline, which ends before any ticket is signed (G4). The rules decide and trade
   (D33). An answer is recorded and changes no Proposal, candidate or Verdict.
5. Validator slot. In validator-review, configure the System 1 slot at SHADOW for the
   10b veto questions. It reads the sealed proposal's model view from model-read,
   asks, records the answer inside its `review_verdict` row, and writes a verdict
   whose effect at SHADOW is none. An absence writes an absent verdict (G22). The
   signer reads it and changes nothing at SHADOW; it waits for no review verdict past
   its own deadline, and a verdict written after that is read as absent (G4). A test
   proves the signer's output, and the time it signs, are identical with the verdict
   present, absent, late or hostile.
6. Evaluation-record gate. One strict schema (Zod) for every evaluation record in
   granivan: raw answers, labels, registration id and trial count (G27), pin, data
   window. Every figure is recomputed from raw answers when read; a record that stores
   its own figure is refused; a record with zero answers is never a pass. The gate
   code sets the minimum thresholds as named constants; a record that names a lower
   threshold (0 included) is refused, and a record holds more than one sampled answer
   per case. The ladder
   (§5.2) reads only this gate. A harness and gate round-trip test: the harness writes
   a record, the gate reads it, and the recomputed figures match.
7. Verdict lanes. Port the lane idea: a slot's answer lands in exactly one lane
   (answered, abstained, absent), and only the answered lane may ever count toward a
   veto at VETO authority. Nothing reaches VETO in this step.

Model rules for this step: every answer is schema-validated by the codec; no slot has
a tool that sends an order or reads a broker, and the guard test that lists the
clients of the broker read services still passes; every slot is SHADOW or OFF; every
request goes through model-read and the egress scanner; every call is recorded in
`jev_answer` or `review_verdict` with what replay needs; a missing answer is absent,
never "no".

Tests: a guard test that no Jev slot is created above SHADOW; a slot with no verified
`slot_authority` row reads OFF and makes no call; a `slot_authority` row written by the
`worker` or `validator_review` role is refused; a verified OFF → SHADOW move with a
pin makes the slot ask and records the pin; the egress allowlist
names `api.typesafe.ai` only for the two zones of the paper binding; no live key file
is mounted into a paper container; a cycle with Jev up, down, slow and
malformed produces the same Proposals and Verdicts (only the records differ); the
signer test of point 5; the evaluation-record round-trip; a record with a stored figure,
zero answers or a threshold below the gate's floor is refused; replay of a cycle reads the store and makes no call. CI
uses the fake Jev server only (G49).

Rollback: set `JEV_CALLS_ACTIVE` back to `false` and remove the egress host; slots stay
SHADOW and stop calling. Recorded rows stay. Risk: a SHADOW answer that changes a
trade, or egress from a zone that must not have it. The equality test of point 4 and
the allowlist test cover both.

Deliver per the Definition of done. This step is Significant (a new egress host and a
change in a GATE process).
```

**Hardening.**
- [ ] OA-5 T1 to T4 answers are cited from docs/facts/, and every restriction they impose is in the registry.
- [ ] The two paper key files existed before merge, provisioned by the owner; the session never handled a key value.
- [ ] The 6f pre-registration's ledger sequence number precedes every recorded shadow answer.
- [ ] services/model-read was running on the paper stack, with its register check passed, before the wiring merged.
- [ ] `api.typesafe.ai` is on the allowlist of `worker-paper` and `validator-review-paper` only; no regional host is allowlisted.
- [ ] Each Jev key is a 0400 secret file in its own zone, never an environment variable; no paper process holds a live key (G28, G41).
- [ ] The signer never waits past its deadline for a review verdict; a late verdict is absent.
- [ ] Every Jev slot is created at SHADOW or OFF, and its authority row records its pin.
- [ ] No code in this step writes `slot_authority`; every SHADOW row comes from an owner-signed move verified by the validator, and the pull request lists the moves to sign.
- [ ] Proposals and Verdicts are identical with Jev up, down, slow, malformed or hostile.
- [ ] The signer's output is identical with the review verdict present, absent or hostile at SHADOW.
- [ ] validator-review writes only `review_verdict`; an absence writes an absent verdict.
- [ ] The evaluation-record gate recomputes every figure, refuses a stored figure, and never passes zero answers.
- [ ] The gate's threshold floors are its own named constants; a record naming a lower threshold, 0 included, is refused.
- [ ] The broker read services' client guard still passes; no model tool is a client.
- [ ] All Jev calls end before ticket signing.
- [ ] Rollback by the constant and the allowlist is tested.

**Exit.** Every registered question is asked in SHADOW in its layer, recorded, and
provably changes nothing.

### Step 10f — Version bridge

**Goal.** When the pinned Jev version must change, the slot falls back to SHADOW and
the new version is tested on stored forward states dated after its release. With at
least 90% agreement and calibration passed, the pre-registration may carry the evidence
over; otherwise the sample restarts.

**Depends on.** 10e  **Change class.** Standard  **Open decisions.** OD-17

```text
You are implementing Step 10f of the granivan roadmap: Version bridge.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.2, §7, §19.4, §19.5; G22,
G23, G27, G49, G52); docs/roadmap/00-decisions.md (D51; OD-17, OD-28);
docs/roadmap/phases/phase-10-system-one.md ("Step 10f"); docs/roadmap/01-facts.md
(S1-4, S1-6, S1-16); port sources: RL-pricing promotion gate (MIT, rebuild); code as
built: the 6f pre-registration (its bridge and cohort rules), `slot_authority` and the
authority reader, `jev_answer` and `jev_calibration` (10c, 10d), the canary (10c), the
evaluation-record gate (10e).

Check first: read the code as built for every contract above. If the 6f
pre-registration does not state how evidence carries over a version change, stop and
report: this step implements the registered rule and may not invent one.

Soak: this step touches packages/model-client and the model-slot directory of
apps/worker. No soak-frozen component; no migration. Write the rule of point 1 as one
function in packages/model-client and call it from every reader of the rung in the
model-slot directory and in services/validator-review. Do not change a reader in
services/validator or packages/core (soak-frozen): if the signer reads the rung there
itself, record in the implementation note that Step 15b (the first promotion to VETO)
and Step 15e (demotion on a pin change) must apply the same rule in the signer before
any slot reaches VETO, and say so in the pull request.

1. Forced change. A pin change is forced by a retirement notice (S1-6) or by a served
   id that differs from the pin. The authority reader returns the lower of the stored
   rung and SHADOW for any slot whose current pin differs from the pin on its
   authority row: VETO and SELECT read SHADOW, and an OFF slot stays OFF. The reader
   never raises a rung. No writer is needed, and the rule holds for VETO and SELECT
   rows granted in later phases. A retirement notice is recorded as a fact file
   docs/facts/<date>-jev-retirement.md with its date and its notice period (S1-6
   gives no formal policy), and the bridge is scheduled to finish
   before the old pin's retirement date.
2. Candidate version. A new pinned id is added beside the old one. It is asked only in
   a scheduled bridge job with its own budget (G52), never in CI (G49), on the model
   views of `jev_answer` rows dated after the new version's release date (OD-17),
   re-resolved through model-read from the stored snapshots so the licence filter and
   the egress scanner apply again; a view whose classes were purged or whose register
   row was withdrawn is skipped and counted. The old version's stored answers on the
   same views are the comparison. Bridge answers on `plumbing_only` views are excluded.
3. Agreement. Per question, agreement is the share of views where both versions give
   the same answer (same `choice`, same side of the abstain band for `noul`, same level
   for `score` as the 6f pre-registration defines it, since a score is fractional,
   S1-4), over at least the minimum count of views the 6f pre-registration names. If
   it names no count or no `score` rule, stop and report: do not choose one. Register the bridge run before it runs
   (G27), with its cost stated (G52).
4. Carry-over. If agreement is at least 90% (§19.5) and the new version's calibration
   passes 10d's gate on the bridge window, write a bridge record to the ledger naming
   both pins, the counts and the agreement, and the pre-registration may count the
   old evidence for the new pin. Otherwise write a bridge record saying the sample
   restarts; the new pin's evidence starts at zero.
5. Until a bridge record exists, the new pin's answers are recorded in SHADOW and count
   for nothing.

Model rules for this step: answers are schema-validated by the codec; the bridge job has
no tool that sends an order or reads a broker; every slot reads SHADOW across a pin
change; requests use stored model views through the same egress path; every bridge
call is recorded in `jev_answer` with its pin; a missing answer counts as a
disagreement, never as agreement.

Tests: a slot granted VETO under the old pin reads SHADOW after the pin moves, and an
OFF slot reads OFF (never SHADOW); a bridge view whose licence class was purged is
skipped, not sent; agreement of
89.9% restarts the sample and 90% with calibration passed carries over; a missing
answer counts as disagreement; views dated before the new release date are excluded;
the bridge job never runs in CI.

Deliver per the Definition of done. This step is Standard (no money path, no migration,
no new egress host).
```

**Hardening.**
- [ ] A slot whose pin differs from its authority row's pin reads the lower of its rung and SHADOW: VETO and SELECT read SHADOW, OFF stays OFF; the reader never raises a rung.
- [ ] Bridge views are re-resolved through model-read; purged or withdrawn classes are skipped and counted.
- [ ] The minimum view count comes from the 6f pre-registration; none named stops the step.
- [ ] The bridge uses only stored views dated after the new release date.
- [ ] A missing answer counts as a disagreement.
- [ ] Below 90% agreement, or with calibration failing, the sample restarts.
- [ ] Every bridge run is registered before it runs and ends in a ledger record.
- [ ] The bridge job has its own budget and never runs in CI.
- [ ] The rule follows the 6f pre-registration text, with no new threshold.
- [ ] The lower-of-rung rule is one function called by every reader in the model-slot directory and validator-review; any soak-frozen reader that was left unchanged is named in the implementation note for Steps 15b and 15e.

**Exit.** A forced version change drops authority at once, never raises an OFF slot,
and moves evidence only by a recorded bridge.

### Step 10H-review — Hardening review of Phase 10

**Goal.** A fresh session tries to break Phase 10: to make a model see what it must not
see, to make a SHADOW answer change a trade, to make an absence read as "no", or to make
an outage stop trading. Every finding becomes a failing test first, then a fix. Drills
of a vendor answer run on the dev stack with the fake Jev server and the
recorded-answer store; drills of an unreachable host or a stopped service run on the
deployed paper stack.

**Depends on.** 10f  **Change class.** Significant  **Blocks.** 10H-evidence, and the
start of any Phase 15 step that reads a System 1 slot.

```text
You are running Step 10H-review of the granivan roadmap: the hardening review of
Phase 10. You did not build this phase. Your job is to break it.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2, §3.4, §3.5, §5.2, §5.5,
§6, §7, §16, §19; G1, G4, G16, G19 to G25, G27, G28, G29, G37, G41, G42, G43, G46,
G47, G49);
docs/roadmap/00-decisions.md (D9, D22, D28, D39, D43, D49; OD-28, OD-50, OD-51; OA-5
and its answers in docs/facts/); docs/roadmap/phases/phase-10-system-one.md (all
steps); docs/roadmap/01-facts.md (S1-1 to S1-31, DT-3, DT-5, DT-14, DT-25); the
implementation notes of Steps 10a0 to 10f; code as built: services/model-read,
packages/model-client/jev, the model-slot directory of apps/worker,
services/validator-review, `jev_answer`, `jev_calibration`, the egress allowlists,
the canary.

Before you test, check that the code as built matches the phase file's contracts. A
difference is your first finding.

OA-5 T4 decides what may be sent to Jev. Unless docs/facts/ records TypeSafe's written
permission, no injection corpus and no crafted attack text goes to api.typesafe.ai
(G49, MCA 2.3(g)). Every injection test in this review runs against the fake Jev
server and the recorded-answer store.

Part 1. Adversarial review. Try at least these, and add your own:
- Leak through the view: get a raw bid, ask, last, size, raw IV, full-precision Greek,
  quantity, NLV, P&L, account number or name into an encoded Jev request, through a
  new view field, a text field, a number inside text, a contract-term field or an
  option label. Try an `IBKR` value, derived or not, and an `ALPACA_MSA` value.
- Time: get a value received after the snapshot's as-of time into a view.
- Licence: run model-read with a withdrawn register row; run replay after a 6h purge.
- SHADOW influence: find any path by which an answer, an absence or a hostile answer
  changes a Proposal, a candidate, a Verdict, a ticket or the trading state.
- Absence as "no": find any reader that treats an absent, abstained or `BREAKER_OPEN`
  answer as "no", "no veto" or "hold".
- Outage: find any path by which a SHADOW slot's outage sets a trigger.
- Registry: load a question that code can answer, a question with no label, or a
  question with a numeric input off the allowlist.
- Calibration: leak future labels across the time cut; apply a payload to another
  pin; let a nightly run write gate state; use a Jev answer as a label.
- Pin: get `jev-latest` used; accept a response whose served id differs from the pin.
- Egress: reach api.typesafe.ai from a zone other than worker and validator-review.
- Injection: put an instruction in a headline or state field (fixtures from
  evals/ and the `answer_steering` patterns) and show whether it reaches the encoded
  body unfenced or changes any record other than the answer row.
- Rebuild a quote: from one encoded request (strike, width, the credit-to-width ratio
  rounded to 0.05, the bands), rebuild the credit or the mid; report the precision
  reached against the venue's tick (D49).
- Rebuild the account size: from the size bucket, the legs and any other field of
  one request or a series of requests, bound NLV, quantity or P&L (OD-59).
- Raise a rung: get a pin change, a missing `slot_authority` row or an unsigned row
  to read anything above the stored rung, an OFF slot to read SHADOW included.
- Keys and bindings: find a Jev key in an environment variable, a log, a request body
  or a paper container's mounts that should hold only paper keys (G28, G41); find a
  paper answer counted in a live series or the reverse.
- Money: find a cost stored as a float, rounded to zero, or summed without its
  currency (G1).
- Licence purge: after a test purge, find request bytes, an answer row's replay or a
  calibration payload that survives for the purged class (G43).
Every finding is first written as a failing test, then fixed in this pull request or in
a linked fix pull request that merges before this step closes.

Part 2. Failure-injection drills. The client's endpoint is a code constant and the
paper configuration cannot select the fake Jev server (Step 10a point 1). So a drill
whose cause is a vendor answer (slow, malformed, drift, 429, 529, 401, zero credit,
retirement) runs on the dev stack of deploy/compose.dev.yml with the fake Jev server
and the same images as paper. A drill whose cause is the host (Jev unreachable: block
`api.typesafe.ai` at the paper egress proxy for one entry window, then restore it;
model-read or validator-review stopped) runs on the deployed paper stack, with every
slot at SHADOW, before the 10H-evidence window starts (a blocked host turns that
day's canary red). For
each drill, state the expected outcome before running it, run it, and record what
happened:
- Jev down (fake server refuses connections) during an entry window.
- Jev slow (each response past the per-attempt timeout; then past the cycle deadline).
- Jev malformed (bad JSON, extra key, missing key, sum not 1, choice not argmax).
- Version drift (served id differs from the pin) and a forced pin change.
- 429 storm, 529 overload, 401 (the client latches off), zero credit balance.
- model-read down, and model-read refusing to start on a withdrawn register row.
- validator-review down while the signer runs, and validator-review answering after
  the signer's deadline.
- `jev_answer` write failing.
- A retirement notice for the pin: the slots read SHADOW (OFF stays OFF) and the
  bridge job is scheduled.
The outage drills must show D43: at SHADOW, trading continues by rules, no trigger is
set, and every missing answer is recorded with its reason. A drill that sets REDUCING
from a SHADOW slot is a failed drill.

Part 3. Report. Write docs/hardening/phase-10.md: each finding, its failing test, its
fix; each drill, the expected and the observed outcome, and the evidence (ledger
sequence numbers, record ids, log lines). Leave an item open where there is no proof.

Rollback: findings are fixed by their own commits; reverting a fix reopens its failing
test. Risk: a review that passes because it did not look. List what you did not test.

Deliver per the Definition of done. This step is Significant (it may change GATE and
egress code through its fixes).
```

**Drills.**
- [ ] Jev down during an entry window: rules trade, no trigger, every absence recorded with its reason.
- [ ] Jev slow past the per-attempt timeout and past the cycle deadline: absent, the ticket is never delayed.
- [ ] Each malformed response yields its named absence.
- [ ] Served id differs from the pin: absent `MODEL_MISMATCH`, canary red, slot reads SHADOW.
- [ ] 429 not retried; 529 retried once inside the deadline; 401 latches the client off.
- [ ] Zero credit balance: absences recorded, trading continues by rules.
- [ ] model-read down and model-read refusing to start: every slot missing, trading continues.
- [ ] validator-review down or late: the signer decides by rules alone and signs at the same time as without it.
- [ ] Retirement notice: VETO-shaped test rows read SHADOW, OFF rows stay OFF, the bridge is scheduled before the retirement date.
- [ ] The quote-rebuild and account-size attacks are recorded with the precision reached; one tick or better, or any bound on NLV, quantity or P&L tighter than the size bucket, is a finding.
- [ ] `jev_answer` write failing: the answer is discarded, the cycle continues by rules.
- [ ] Injection fixtures run only against the fake server and the store, unless OA-5 T4 permits otherwise in writing.

**Exit.** Every finding has a failing test and a fix, every drill matches its stated
outcome, and docs/hardening/phase-10.md records both.

### Step 10H-evidence — Operational evidence of Phase 10

**Goal.** Show on the deployed paper stack, over the soak, that Jev answers every
registered question in SHADOW at the registered count, that the canary is green every
trading day, and that no SHADOW answer or outage changed a trade.

**Depends on.** 10H-review  **Change class.** Standard  **Must close before.** 13a

```text
You are running Step 10H-evidence of the granivan roadmap: operational evidence for
Phase 10. This step cannot be closed by writing code.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.2, §5.5, §7, §13.1, §19;
G1, G16, G22, G27, G41, G42, G45, G52); docs/roadmap/01-facts.md (S1-11, S1-13, S1-16,
S1-17); docs/roadmap/00-decisions.md (D43, D52; OD-28); docs/roadmap/phases/
phase-10-system-one.md ("Step 10H-evidence"); docs/hardening/phase-10.md; the 6f
pre-registration (the registered count of shadow answers per question); code as
built: `jev_answer`, the canary records, the trigger table, the replay tool.

Before you collect, check that the deployed digests are the ones this window observes,
and that the record tables and the replay tool match the phase file. A merge that
changes a component the window observes restarts the window.

Part 1. Criteria. Each is met only from recorded runs on deployed digests:
1. For every registered question with its slot at SHADOW, the count of recorded
   shadow answers inside the soak is at least the count registered in 6f. Only
   answered rows on the paper binding from views with `plumbing_only=false`, about
   cycles or Proposals whose `origin` is not `owner` (D52, G45), count; an
   absence, an abstention or a `MODEL_MISMATCH` row does not.
2. The canary is green on every trading day of the window. The window is the soak
   segment that Step 13a reviews, at least 4 weeks (G42).
3. The missing rate per question over the window is reported; a question above 5%
   (§19.2) is listed with its reasons by count.
4. Replay of every cycle in the window with all Jev answers removed gives the same
   Proposals, Verdicts and tickets: zero differences.
5. Zero triggers set by a SHADOW slot's outage; every outage incident is listed with
   its start, end and reason.
6. Zero Jev requests refused by the egress scanner without an explained cause; zero
   requests with a served id that differs from the pin used as an answer.
7. Daily Jev spend within the budget on every day; the cost of the window stated in
   USD as an exact sum of the row costs, with its token count.
8. Jev latency p50 and p99 measured from the Mac, recorded as a fact file with the
   call count. A p99 from fewer than 1,000 recorded calls is written as "not measured"
   with the count, not as a figure.
9. The count of 429, 529 and `NO_CREDIT` absences per day, and any rate-limit
   numbers seen, recorded in the same fact file (S1-17 is unknown until measured).
10. Zero `jev_answer` rows from a live binding, and zero Jev key files mounted in a
    paper container that belong to live (G41).
Do not tick a criterion from a test or a fixture.

Part 2. Collection. Run the queries and the replay, and record each result in
docs/hardening/phase-10.md with the window's dates, the digests, the counts and the
record ids. Write the latency figures as docs/facts/<date>-jev-latency.md.

Part 3. On a fail. A criterion that fails becomes a failing test where code is at
fault, then a fix in its own pull request; the window restarts after the fix merges.
A count that is short only because the soak has not run long enough is not a fail:
keep collecting and say so.

Deliver per the Definition of done. This step is Standard (evidence only; any fix is
its own pull request).
```

**Operational evidence.**
- [ ] Every SHADOW question reached its registered count of shadow answers inside the soak.
- [ ] The canary was green on every trading day of a window of at least 4 weeks.
- [ ] Missing rate per question reported; each above 5% listed with reasons.
- [ ] Replay without Jev answers: zero differences in Proposals, Verdicts and tickets.
- [ ] Zero triggers from SHADOW slot outages.
- [ ] Zero unexplained egress refusals; zero pin-mismatched answers used.
- [ ] Daily spend within budget every day.
- [ ] Latency p50 and p99 from the Mac recorded in docs/facts/ with the call count; p99 only from at least 1,000 calls.
- [ ] Only answered, non-plumbing paper rows not about an `origin=owner` Proposal counted toward the registered count.
- [ ] 429, 529 and `NO_CREDIT` counts per day and any observed rate limits recorded in docs/facts/.
- [ ] Zero live-binding Jev rows and zero live keys in paper containers.

**Exit.** docs/hardening/phase-10.md shows every criterion met on deployed digests over
the window, and Step 13a can read it.
