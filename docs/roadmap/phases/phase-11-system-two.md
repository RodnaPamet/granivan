# Phase 11 — System 2 (Claude)

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 11 adds Claude to the system as a set of model slots that run at
SHADOW only. It builds one client seam with pinned models, a spend budget reserved
before each call and a record of every call. It builds the egress guard that checks
every request before it leaves the BRAIN zone, and the two-call contract (an evidence
call with citations, then a structured decision call made twice). On top of these it
runs the Analyzer, the Validator reviewer, Observer triage, the nightly Recorder and the
execution supervisor, each at SHADOW, each recorded for replay. No model in this phase
sends an order, reads a broker or holds any authority. Authority comes later, only
through the pre-registered tests of Phase 15.

**Ends when.** Every paper cycle in the 11H-evidence window has a recorded shadow
decision (an answer, or an absent answer with its reason), the egress scanner has
recorded zero violations over that window, and `docs/hardening/phase-11.md` records a
passing 11H-evidence window.

**Depends on.** 7H-evidence (the paper soak runs on Phase 7's digests). Step 10a0 (the
model read layer and its cleared views) before 11a. Step 6f (the pre-registration is
hashed in the ledger) before 11c. Step 4i (the `review_verdict` table and the signer's
read of it) before 11d.

**On the critical path?** Yes (pre-live). 11H-evidence must close before Step 13a,
because the soak review needs shadow decisions for every cycle and a clean egress
record. Step 12e2 (the Phase 12 file's digit-suffix split of Step 12e, which itself
depends on 11b) needs 11b, 11c and 11H-review (library chunks reach a model only
through the guard and the evidence call). Steps 12h and 15b to 15e consume the shadow records this phase writes; without them no
model can ever be tested for authority.

**Soak-frozen components (G42).** This phase is built so that most of its code sits
outside the soak-frozen set: a new package `packages/model-client`, the model-slot
directory of `apps/worker`, `services/validator-review` while all its slots are at
SHADOW, and `apps/desk`. None of these starts a soak segment. Any schema migration
does start a new segment (the schema version is frozen). Steps 11a and 11b are
expected to carry migrations. Each prompt says which frozen component it may touch.
Schedule every migration of this phase before the final soak segment of at least
4 weeks that Step 13a needs.

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-01 | Where does the execution supervisor run, and what may it do? | (a) beside the sender at SHADOW; it may only propose a cancel of a working entry or a request for REDUCING. Default may ship. | 11e3 |
| OD-17 | May a model layer be backtested? | Never for authority; forward only after the training cutoff (release date when none is published). Default may ship. | 11f (contamination label) |
| OD-20 | Is a trace viewer needed? | (a) no separate trace viewer; the desk shows model calls. Default may ship. | 11f |
| OD-29 | How many model roles at first? | (a) one Analyzer and one reviewer. Default may ship. | 11c, 11d |
| OD-30 | What may the Observer model read? | (a) typed flags only; no raw news text reaches a writing path. Default may ship. | 11e |
| OD-42 | One decision call or two? | (a) two calls: an evidence call with citations, then a structured decision call. Under §7 the decision call is made twice, independently, and both are recorded; the scored pick is the first call's; disagreement is NO_TRADE. Default may ship. | 11b, 11c |
| OD-50 | Data-licence readings per (class, use) | The §16 table of `02-architecture.md`; no row means no (`LICENCE_NOT_CLEARED`). Default may not ship; it is decided for model input at 10a0. | 11b (refuses to start without it) |
| OD-51 | Retention at model vendors | (a) accept standard retention and record `retention_class` per call; under (a) no field whose licence row forbids a retaining processor is sent. Default may ship. Decide by 11a; (b) would drop Fable 5.2 and the Batch API from D26, so 11a stops if (b) is chosen. | 11a, 11b, 11e2 |
| OD-57 | May the official Alpaca MCP server be mounted? | (a) no. Default may ship. | 11c (guard test only) |
| OD-59 | How is size shown to a model? | (a) three buckets only (`small`, `medium`, `at_limit`); never a quantity, account value, profit figure or fraction. Default may ship. | 11b |
| OD-61 | Model SELECT under AUTOMATIC | (c) refused until OA-13 C1 or an owner-signed `AUP_READING_ACCEPTED` record. Decide by 15d. | none here (nothing in this phase reaches SELECT) |
| OD-64 | Spend cap on development keys | Settled: (a) USD 50 a month for the Claude development keys together, inside D15's budget, and a Jev development cap of 2,000 requests a day, see [OD-64](../../decisions/OD-64.md) | none: settled. 11a counts it in the ceiling test |

Four settings this phase needs are OD-67 (the first) and OD-68 (the other three). They
are built behind named constants set to those defaults, and each PR that builds one
flags it for the owner:

- the production daily spend cap per model path, and the monthly model ceiling they
  sum to (D15 gives only a monthly range for all running costs together, data
  subscriptions included);
- what counts as a "large entry" that sends the review to Fable 5.2 instead of
  Sonnet 5.5 (D26); safe default: the Fable route is off;
- the model pin of the execution supervisor path (D26 names no model for it); safe
  default: no pin, so the path is off and the slot records ABSENT with
  `PATH_NOT_PINNED`;
- whether any slot's answer (Jev or Claude) may be an input of a Claude request; safe
  default: no, the builder refuses a leaf whose source type is a model answer.

### Owner actions

| OA | What | Needed by | Effect if not done |
| --- | --- | --- | --- |
| OA-13 (C3) | Anthropic's written answer: may prompt-injection test inputs be sent to our own system prompt through the API? | 11H-review | The injection corpus runs only against recorded answers and a fake server, never against the vendor |
| OA-13 (C1) | Anthropic's reading of the AUP for high-risk financial use | 15d (not this phase) | Nothing here; every slot stays at SHADOW |
| OA-14 (A0, A1) | Alpaca's written answer on which agreement governs the data and on non-display use by an AI tool | 11b | `ALPACA_BROKERAGE` fields stay on the OD-50 reading recorded at 10a0 (derived features only, D49) |
| OA-6 (T-D2) | ThetaData's written consent to send derived features to an AI API that may retain inputs for up to 30 days | 11b | `THETADATA` fields stay on the OD-50 reading recorded at 10a0; if that reading is not cleared, no `THETADATA` leaf is sent |

OA-5 (T4) is not needed here: no injection corpus is sent to Jev in this phase (G49),
and no Jev answer enters a Claude request (the default in the list above).

### Facts this phase rests on

| Fact | What it says | Used in |
| --- | --- | --- |
| S2-1 | Model ids `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` are pinned snapshots; knowledge cutoff June 2026; 128K maximum output on synchronous requests | 11a, 11f |
| S2-2 | List prices per million tokens (Haiku 5.5 costs more above 100K prompt tokens); Batch halves them; the `us` geography costs 1.1 times | 11a, 11e2 |
| S2-3 | Retirement dates of the pinned models | 11a |
| S2-4 | No latency SLA is published | 11a, 11H-review (measured) |
| S2-5 | Thinking is always on for Opus and Fable; thinking tokens count toward `max_tokens`; effort levels | 11a, 11b |
| S2-8 | Structured outputs use constrained sampling; they fail on a refusal or `max_tokens`; enum case may differ; `minimum` and `maximum` are not enforced; they cannot be combined with citations or prefill | 11b |
| S2-9 | Citations work on custom content documents; citations together with `output_config.format` return 400 | 11b |
| S2-11 | A forced `tool_choice` returns 400 on Opus, Sonnet and Fable | 11b, 11c |
| S2-12 | `disable_parallel_tool_use` is available | 11c |
| S2-13 | The MCP connector needs a public server; it is not used | 11c |
| S2-14 | The SDK Tool Runner is beta; a manual loop is needed for conditional execution | 11a, 11c |
| S2-17 | Beta features are offered as-is | 11a |
| S2-18 | A refusal has its own `stop_reason`; a property named like reasoning can trigger a reasoning-extraction refusal; server-side `fallbacks` answer from another model, trigger only on a safety refusal and are not allowed in a batch | 11a, 11b, 11e2 |
| S2-19 | Batch API: half price, at most 100,000 requests or 256 MB, expires after 24 h (expired requests are not billed), results kept 29 days, unordered, matched by `custom_id`, no streaming, no fallbacks | 11e2 |
| S2-20 | Prompt caching: minimum 512 tokens; a cache write costs 1.25 times input (5 minutes) or 2 times (1 hour); parallel first requests miss the cache | 11a, 11b |
| S2-21 | Rate limits per tier; new organisations may start in an Evaluation tier with unpublished lower limits (read in 11a) | 11a |
| S2-22 | Monthly spend limits (Start tier USD 500); a 429 `enforced_spend_limit_reached` when hit, with no retry-after; a 429 `ramp_limit_exceeded` can come below the limit | 11a, 11H-review |
| S2-23 | Standard tier capacity is best effort; Priority Tier is not sold | 11a, 11H-review |
| S2-24 | Error types (529, 500, 504, 429); the SDK retries twice by default | 11a |
| S2-25 | Fast mode doubles the price and does not improve time to first token | 11a |
| S2-26, S2-27 | Acceptable use policy terms that apply to financial decisions | 11c, 11d |
| DT-3, DT-5 | Alpaca MSA limits on AI tools and MCP use of its data | 11b, 11c |
| DT-14, DT-15 | ThetaData data may not be disclosed to a third party without written consent and is confidential under its terms | 11b |
| DT-23 to DT-26 | IBKR API data is for trading in the own IBKR account only; the FAQ's AI permission describes IBKR's own connector route; no derived works; no upload to a system a third party can reach | 11b, 11e, 11e3 |
| DT-32 to DT-35 | AUP: high-risk finance and circumventing other platforms' terms | 11b, 11c |
| DT-36 | Standard API inputs and outputs are deleted within 30 days (up to, not at least); flagged content up to 2 years | 11a |
| DT-37 | Batch stores request and response data for up to 29 days; Batch is not zero data retention | 11e2 |
| DT-38 | Fable 5.2 is a Covered Model that requires 30-day retention | 11a, 11d |
| DT-39 | Outputs may not train an AI model without Anthropic's prior authorisation; Anthropic may not train on customer content | 11e2, 11f |

Unknowns, measured in this phase and recorded as fact files under `docs/facts/`:
time to first token p50 and p95 per pinned model (11a probe, re-measured in
11H-review); the rate limits of our evaluation tier (11a, read from response headers
by a scheduled probe); whether capacity is a problem at all (only if 11H-review shows
overload errors above the budget of 11a).

### Ported from

| What | From | Used in step |
| --- | --- | --- |
| Single Anthropic client seam and its lint rule | inflect-compliance `src/lib/agentic/tool-runner/client.ts`, `eslint-rules/rules/anthropic-client-single-seam.js` with its tests in `eslint-rules/__tests__/` (ADAPT; drop the Managed Agents half, residency and workspace header; write a per-profile ALLOWLIST of body members) | 11a |
| Locked request parameters | inflect-compliance `src/lib/agentic/tool-runner/params.ts` (ADAPT) | 11a |
| Model capabilities table | inflect-compliance `src/lib/agentic/tool-runner/model-capabilities.ts` (ADAPT; refuse an unknown id instead of sending the common set) | 11a |
| Cost meter and metering proxy | inflect-compliance `evals/cost-meter/meter.mjs`, `anthropic-proxy.mjs`, `prices.json` (LIFT; rewrite prices from S2-2) | 11a |
| Spend budget reserved before a call | inflect-compliance `src/lib/agentic/monthly-budget.ts`, `src/app-layer/ai/assistant/spend-ceiling.ts` (ADAPT) | 11a |
| Per-path switch and budget | inflect-compliance `src/app-layer/ai/risk-assessment/feature-gate.ts`, `rate-limiter.ts` (ADAPT; fail closed) | 11a |
| Unknown usage stays unknown | inflect-compliance `src/lib/agentic/managed-agents/session-usage.ts` (PATTERN) | 11a |
| Turn-provider invariants | inflect-compliance `src/app-layer/ai/assistant/turn-provider.ts` (PATTERN) | 11a |
| Egress scanner | inflect-compliance `src/app-layer/ai/guard/egress-scanner.ts`, `normalize.ts`, `patterns.ts`, `src/lib/text/invisible-chars.ts` (the port plan places the egress half at Step 0f; Step 10a0 already uses it; 11b extends the one built) | 11b |
| Injection scanner and corpus | inflect-compliance `src/app-layer/ai/guard/injection-scanner.ts`, `src/app-layer/ai/guard/patterns.ts` (injection rules), `tests/fixtures/prompt-injection-corpus.ts` with its runner `tests/integration/prompt-injection-corpus.test.ts` (ADAPT; the corpus is a P1 item that the port plan places at 2e and grows in 11H-review; Phase 2 did not take them, so they arrive with the first step that lets a model read untrusted text) | 11b, 11f, 11H-review |
| Content provenance (every source labelled; unlisted is untrusted; combining only lowers trust) | inflect-compliance `src/lib/agentic/content-provenance.ts` (ADAPT; trading source names; G21) | 11b |
| Model-call record (decision log) | inflect-compliance `src/app-layer/ai/decision-log/index.ts` (REFERENCE only: Step 6c built the model-call record from it; 11a and 11b write through that record, never a second one) | 11a, 11b |
| Claude revision pinning and served-model check | inflect-compliance `src/lib/ai/model-defaults.ts`, `src/app-layer/ai/identity-match/evaluation-record.ts`, `scripts/skills-evaluate.ts` (PATTERN; a pin changes only with an evaluation record, D26) | 11a |
| Fenced untrusted input | inflect-compliance `src/lib/agentic/flue/run-message.ts`, `src/app-layer/ai/risk-assessment/prompt-builder.ts` (ADAPT; the 512-character cap is too small for news) | 11b |
| Structured output contract | inflect-compliance `src/app-layer/ai/risk-assessment/schemas.ts`, `anthropic-provider.ts`, `output-guard.ts`, `src/app-layer/ai/compliance-posture/parse.ts` (ADAPT; no stub provider) | 11b |
| Prompt field allowlist and inference record | inflect-compliance `src/app-layer/ai/risk-assessment/privacy-sanitizer.ts`, `inference-log.ts` (ADAPT) | 11b |
| Model-output guard | inflect-compliance `src/app-layer/ai/guard/proposal-guard.ts` (ADAPT; QUARANTINED is terminal) | 11b, 11c |
| Typed proposal with cited figures | bitra `src/trading_research_agents/agents/cited.py` (MIT; rebuild the idea, keep the notice if any line is copied) | 11c |
| Manual model loop and model-decision record | inflect-compliance `src/lib/agentic/tool-runner/execute.ts`, `driver.ts`, `src/lib/agentic/flue/model-decision.ts` (ADAPT) | 11c |
| Serial tool queue and per-turn caps | inflect-compliance `src/lib/agentic/tool-runner/tools.ts`, `src/lib/agentic/turn-caps.ts` (LIFT) | 11c |
| Tool offer narrowing | inflect-compliance `src/lib/agentic/engine-tools/offer-tools.ts` (ADAPT) | 11c |
| Review latch and guarded tool call | inflect-compliance `src/lib/agentic/engine-tools/review-latch.ts`, `run-guarded-tool.ts` (ADAPT) | 11c |
| Keyed sampling (HMAC idea) | inflect-compliance `src/lib/agentic/proposal-sampling.ts` (PATTERN) | 11c |
| Look-ahead leak check | risk-aware (MIT) look-ahead check (idea) | 11c |
| Engine conformance suite | inflect-compliance `tests/helpers/driver-conformance.ts` (PATTERN) | 11c, 11d |
| Independence of the reviewer | inflect-compliance `src/lib/agentic/auditor-independence.ts` (PATTERN) | 11d |
| Risk-aware reviewer | bitra `src/riskaware/llm/reviewer.py` (MIT; read only: it fails open, do not copy that) | 11d |
| Fail-closed evaluation switch | inflect-compliance `src/lib/evals/evaluation-nightlies.ts` (PATTERN) | 11e2 |
| Snapshot, report and cached narrative | inflect-compliance `src/app-layer/jobs/snapshot.ts` (PATTERN; key on the New York session date) | 11e2 |
| Per-day decision budget | Vibe-Trading `agent/src/live/runtime/decision_budget.py` (MIT; idea) | 11e2 |
| Model output has one destination | inflect-compliance `src/lib/agentic/flue/turn-tool-calls.ts`, `src/lib/agentic/flue/telemetry.ts` (PATTERN) | 11e, 11e3 |
| Model-call journal page and turn caps card | inflect-compliance `src/app/t/[tenantSlug]/(app)/agents/decisions/DecisionsClient.tsx`, `.../admin/security/AgentTurnCapsCard.tsx` (PATTERN) | 11f |
| Governed-run invariant harness | inflect-compliance `src/lib/ai/evals/inspect-record.ts` and `evals/inspect/` (PATTERN) | 11f, 11H-review |
| Replay of model answers from a cache | lumibot (GPL; idea only, no code); bitra `llm/judge.py` (MIT) | 11f, 11H-review |
| Bounded decision contract: the model returns only a choice or a veto; model down means no model answer, never a default trade | thetagang `thetagang/external_decisions.py` (AGPL; clean-room idea only, copy nothing; drop its baseline fallback) | 11c, 11d |
| Contamination gate: declared training cutoff per pinned model with its source | RL-pricing `rl/bench/info.py` (MIT; idea) | 11f |
| Field-encryption manifest | inflect-compliance `src/lib/security/encrypted-fields.ts` (REFERENCE) | 11a |

Do not port: a model loop that holds an order tool, provider-side tools or
`mcp_servers`, Managed Agents, Flue, any stub provider that answers when the real one
fails, a rate limiter that fails open, token streaming, OpenRouter, or tenant plumbing.
The outline's "PII scan" for 11b is not the Presidio PII stack of inflect-compliance
(`src/lib/ai/pii/`, which no inflect product path calls): D28 is met by the model-view
allowlist (G20) and the egress scanner's account-number, alias and secret rules.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-67 | Production model budgets: the monthly ceiling and the daily cap per path |
| OD-68 | The "large entry" route, the supervisor pin, and model answers as model inputs |
| OA-22 | Production model accounts and key files |

## Steps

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

Steps are listed in build order. 11c starts the shadow record that 11H-evidence counts,
so 11c should merge as early in the soak as its dependencies allow.

A class in this table is the lowest class the step can have. Steps 11e, 11e2 and 11e3
are Standard only while they store their records without a migration and without a
change to `packages/core` or `packages/ledger`. If one needs a new table or a new
record type, it is Significant under §13.4 (the Phase 0 pull-request check forces this
by path), it starts a soak segment, and its pull request carries a rollback plan and a
risk assessment.

### Step 11R — Re-baseline Phase 11

**Goal.** Bring this file in line with the code as built after Phases 4, 6, 7 and 10,
before any Phase 11 code is written. Above all, check Step 10a0 (the model read layer),
Step 4i (the review verdict and the signer's read of it) and Step 6f (the hashed
pre-registration), because every Phase 11 step stands on them.

**Depends on.** 7H-evidence. **Change class.** Standard. **Open decisions.** none (it
re-checks all of them).

```text
You are implementing Step 11R of the granivan roadmap: Re-baseline Phase 11.
This step is documentation only. You change no code, no schema, no test and no
roadmap file other than docs/roadmap/phases/phase-11-system-two.md.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 3 (zones and
database roles), 4.5 (Proposal), 4.13 (Ledger record), 5.2 (model ladder), 5.5
(outages), 6 (layers), 7 (model calls), 8 (library), 10 (repository layout), 11
(G4, G19 to G29, G42, G46, G49 to G52), 13, 16, 19; docs/roadmap/00-decisions.md;
docs/roadmap/01-facts.md sections 7 and 10 and docs/facts/; this phase file in full;
docs/roadmap/phases/phase-10-system-one.md (Steps 10a0, 10a, 10c, 10e) and
docs/roadmap/phases/phase-12-library.md (Step 12e2, which builds on 11b and 11c); the
implementation notes of Steps 0f, 1a2, 2e, 4i, 6c, 6f, 10a0, 10a, 10c and 10e.

1. For each item below, find it in the code and compare it with what this file
   assumes. Record its real path, its real name and every difference.
   - The model read layer of Step 10a0: the model-read-<b> zone, its cleared views,
     the model_read database role (writes nothing), how each value is tagged with
     its licence class and source type, and the model-view allowlist it serves.
   - The egress scanner and normaliser, and the injection scanner with its corpus:
     their paths, their APIs and their test corpora, and which step built each. The
     port plan places the egress half at Step 0f, and the Phase 0 file's Step 0f
     builds it (item 8); Phase 2 did not take the injection scanner or the corpus and
     left them for Phases 10 and 11. Record where they really are. If the egress
     scanner does not exist, raise it to the owner as a difference: 11b extends it and
     does not write it from nothing.
   - packages/model-client: whether Step 10a created it (with its jev/ folder), where
     its client file sits, and its budget code (Step 10a charges every Jev call
     against a hard daily budget per binding). Write the real paths into 11a: 11a
     adds the Anthropic client beside jev/ and extends that budget code; it does not
     write a second one (G52).
   - The model-slot directory of apps/worker: its real path (Step 10R writes it into
     the Phase 10 file). Replace "the model-slot directory" in this file with it.
   - The fake Claude of Step 1a2 in deploy/compose.dev.yml: which answers, statuses
     (429 with each error type, 500, 529), delays and Batch API calls it can play from
     a fixture file, and where its fixtures live.
   - The model-call record of Step 6c: its fields (vendor, pinned and served model
     id, request and response hashes, cost, retention_class) and its writer.
   - The pre-registration of Step 6f: where its hash sits in the ledger, and how a
     slot can check it exists.
   - The review_verdict table of Step 4i, the validator_review role that may write
     it, and the signer's read of it (timing, absent verdict handling). Section 3.4
     lets validator_review write review_verdict and nothing else, so find where the
     reviewer's spend reservation and model-call record can live (Step 10e put the
     Jev call record inside the review_verdict row). If there is no place, record it
     as a safety-rule difference (point 5): never widen the role in this file.
   - The Proposal record (section 4.5): the per-slot model choice field (answer or
     ABSENT, authority, call record hashes) and the origin field (G45).
   - The model slot registry, its authority column and the guard test that no slot
     is created above SHADOW (G46).
   - The worker-<b> and validator-review-<b> zones: which secrets each holds, the
     egress proxy allowlist of each (G29), and where the Anthropic keys live (G28):
     one key per zone and per binding, mounted as a secret file (mode 0400), never
     an environment variable (G28, G41). Confirm that validator-<b> (the signer),
     model-read-<b> and VAULT have no model-vendor host on any allowlist (G4).
   - deploy/licences.yaml: the rows that clear model input (OD-50 as decided at
     10a0).
   - The soak segment rule as built: which paths are frozen and how a merge is
     detected (G42).
2. Re-check every OD and OA named in this file against 00-decisions.md: its current
   default, whether that default may ship, whether it is settled, and which step it
   blocks. Re-read every fact id this file cites. Note any fact that changed or was
   withdrawn. Re-read the model ids and prices in S2-1 and S2-2: a newer model is not
   a reason to change a pin (D26).
3. Update this file so each step prompt names the real paths and names. Keep every
   step id, title, class, tag and dependency. If a step no longer fits one pull
   request, split it with a digit suffix and say so in the PR body.
4. List every difference in the PR body as a table: item, what this file assumed,
   what the code has, what you changed in this file.
5. If a difference would change a safety rule (G4, G19 to G23, G28, G29, G42, G46,
   or any rule on what a model may see or do), stop. Do not edit around it. Write the
   difference in the PR body and ask the owner what to do.

Tests: none. Run the docs lint and the roadmap link check if they exist.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**

- [ ] Every path named in a Phase 11 prompt exists in the code, or the prompt says the
      step creates it.
- [ ] Every OD, OA and fact id in this file resolves in `00-decisions.md`,
      `01-facts.md` or `docs/facts/`.
- [ ] The PR body lists every difference found, including "none".
- [ ] No file outside this phase file is changed.
- [ ] Any difference that touches a safety rule is raised to the owner, not resolved
      in the file.
- [ ] Where the reviewer's spend reservation and call record are written is named,
      or raised to the owner as a difference against §3.4.
- [ ] The real paths of packages/model-client (and its budget code), the model-slot
      directory, the egress scanner, the injection scanner and corpus, and the fake
      Claude's fixtures are written into this file, or the missing one is raised.

**Exit.** This file names the real paths, every difference is in the merged PR body,
and no safety-rule question is open without an owner answer.

### Step 11a — Client seam, pins and budgets

**Goal.** Build the one place in the code that talks to Anthropic. Every call names a
model pinned per job, reserves its worst-case cost from a daily budget before it is
sent, and leaves a record of the requested and served model, the measured cost and the
retention class. A served model that differs from the pin makes the answer unusable.

**Depends on.** 11R, 10a0. **Change class.** Significant. **Open decisions.** OD-51
(default may ship); OD-64 is settled.

```text
You are implementing Step 11a of the granivan roadmap: Client seam, pins and budgets.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 3, 4.13, 5.2, 7, 10
and rules G1, G3, G4, G22, G28, G29, G35, G41, G42, G46, G49, G52; decisions D15,
D25, D26, D43; OD-51, OD-64; facts S2-1 to S2-5, S2-14, S2-17 to S2-25, DT-36 to
DT-38; this file ("Step 11a" and its "Ported from" rows); the model-call record of
Step 6c, the model read layer of Step 10a0, packages/model-client and its budget code
from Step 10a, and the fake Claude of Step 1a2 (deploy/compose.dev.yml), all as built.

Before you change anything, check that the model-call record, the worker zone's
secret store and its egress proxy allowlist exist as this prompt assumes. If one
differs, stop and report. Do not build around it. Check OD-51 and OD-64 in
docs/roadmap/00-decisions.md: if the owner chose OD-51 (b) (zero data retention, which
drops Fable 5.2 and the Batch API from D26), stop and report.

Out of scope: the request builder and the egress scanner (11b), any model slot
(11c onwards), the reviewer's key (11d), the nightly Batch job (11e2).

1. Create packages/model-client if Step 10a has not; if it exists, add the Anthropic
   files beside its jev/ folder and keep every Jev test green. Its client.ts is the
   only file that imports @anthropic-ai/sdk. Add a lint rule named for the invariant
   (G35) in eslint-rules/ (the local plugin of Step 0a2, one rule per file, a
   RuleTester test beside it) that refuses any import, re-export, dynamic import or
   require of @anthropic-ai/* elsewhere. `import type` is allowed. Add a guard test
   that services/executor,
   services/validator (the signer) and the broker services import nothing from
   packages/model-client (G4).
2. The client sends Messages and Batch calls only. A middleware checks each body
   against a per-profile ALLOWLIST of members (`message`, `batch`) and refuses
   anything else before fetch: no mcp_servers, server tools, container, thread,
   stream, fallbacks (a fallback answers from a model other than the pin, S2-18) or
   speed (fast mode, S2-25). SDK maxRetries is 0. A call is attempted at most once in
   its cycle: no retry of any status, so a 5xx burst cannot become a retry storm; the
   next cycle is the next attempt. Each call has one deadline. Use a manual model
   loop, not the SDK Tool Runner (S2-14, S2-17).
3. Pins (D26). One typed config module in packages/model-client (paths.ts), read at
   start, names the model per path: analyzer.evidence and
   analyzer.decision on claude-opus-5-5, validator.review on claude-sonnet-5-5,
   observer.triage on claude-haiku-5-5, recorder.nightly on claude-opus-5-5. The
   supervisor path has no pin: D26 names no model for it, so it stays off until the
   owner names one; flag this in the PR. A closed capabilities table says what each id
   accepts and its retirement date (S2-3); an id not in it is refused. An alert fires
   90 days before a pinned id's retirement date; a pin changes only with an
   evaluation record (D26). Locked parameters: effort pinned; no temperature, top_p,
   top_k or budget_tokens; a max_tokens constant with room for thinking, which counts
   toward max_tokens (S2-5), and at most the model's maximum output (S2-1).
4. Record the requested and served id of every call. If they differ, the answer is not
   used: ABSENT with SERVED_MODEL_MISMATCH and an incident (section 5.2 demotion). At
   SHADOW the incident sets no trading-state trigger (D43).
5. Budget. There is one budget code (G52). If Step 10a built a budget for Jev, extend
   it with the reservation table below and move the Jev charge onto it; do not write a
   second budget. Add a migration with model_spend_reservation (binding, path,
   America/New_York session date from the session table (G3), reserved and settled
   amounts as bigint micro-USD with the currency USD in the type (G1), call id,
   state). Compute costs with exact decimals, never a float; round a reservation up.
   Before each call, reserve the worst case in one transaction under a per-path,
   per-day lock: input bounded by body bytes, output by max_tokens, at the highest
   S2-2 price that can apply (the Haiku 5.5 rate above 100K prompt tokens when the
   body could exceed it, the cache-write multiplier of S2-20 when caching is on, the
   1.1 times `us` geography multiplier when set), prices kept in one dated file.
   Over the cap: not sent, ABSENT with BUDGET_EXHAUSTED. Settle to measured usage
   after; unknown usage stays at worst case and cost stays NULL, never 0. A crash
   between send and settle leaves the reservation at worst case. An unreadable cap
   refuses; a cap below one call refuses at load.
6. One switch and one daily cap per path; an unlisted path is off. The production cap
   has no owner decision: build MODEL_DAILY_CAP_MICRO_USD per path and one
   MODEL_MONTHLY_CEILING_MICRO_USD. D15 (USD 150 to 600 a month) covers the data
   subscriptions and evaluations as well as model calls, so the ceiling is what is
   left of D15's low end after the known subscriptions; write the arithmetic in the
   PR and flag it. A test proves that the sum of every path's daily cap times 23
   trading days, plus the OD-64 development cap, is at most the ceiling.
   The Claude development keys share the OD-64 cap of USD 50 a month (G52). A test
   pins each path's worst-case daily spend. Ask the owner in the PR to set the
   Anthropic console monthly spend limit at or below the ceiling as a backstop (S2-22).
7. Record retention_class on every call (standard_30d, batch_29d, covered_30d;
   OD-51 a) and the measured cost; sum the cost on the cycle's ledger record.
8. A 429 (enforced_spend_limit_reached, rate_limit_error or ramp_limit_exceeded),
   5xx, 529, timeout or network error gives ABSENT with its reason and an alert,
   never "hold" or "no" (G22). A SHADOW slot's outage sets no trigger and never
   delays the rules (D43, G4).
9. The worker's Anthropic key lives only in worker-<b>, one key per binding (a paper
   process holds no live secret, G41), as a secret file mounted mode 0400, read only
   by client.ts. It is never an environment variable, never logged, never in a
   request body or a record. The zone's egress proxy allows api.anthropic.com for it
   and nothing more (G28, G29). The reviewer's key comes in 11d.
10. Add a scheduled probe job, not a CI test (G49): one small call per pinned id per
    trading day at the open, through the same seam, budget and egress record, on its
    own path and cap, with its own key. Record time to first token and the rate-limit
    headers. If no probe key exists yet, ship the job disabled and say so; do not
    guess results. The fact files are a follow-up pull request (documentation only)
    after 10 trading days of probe records: docs/facts/<date>-claude-latency.md (p50,
    p95 per id) and docs/facts/<date>-claude-rate-limits.md. This step's exit needs
    that follow-up merged.
11. Fakes. Every test here runs against the fake Claude of Step 1a2, which answers
    only from fixture files. Add fixture files for: a normal answer, a served model id
    that differs from the pin, 429 with each of enforced_spend_limit_reached,
    rate_limit_error and ramp_limit_exceeded, 500, 529, an answer slower than the
    deadline, a refusal stop_reason and a max_tokens stop. If the fake cannot play a
    status or a delay from a fixture, extend it in this step (it is development
    tooling, outside the soak-frozen set). Unit tests may use an in-process fake HTTP
    server built from the same fixture files.

Soak. The migration starts a new soak segment. No other frozen component is touched:
packages/model-client is new and slot wiring sits in the model-slot directory.

Tests: a planted SDK import fails the lint rule; a planted model-client import in
services/executor or services/validator fails the guard test; the allowlist refuses
each banned member; an unknown id is refused; a served-id mismatch gives ABSENT and an
incident; two concurrent reservations over the cap admit exactly one (real Postgres);
unknown usage keeps the worst case; a 429 enforced_spend_limit_reached gives ABSENT; a
500 is not retried; the worst case of a Haiku body over 100K tokens uses the higher
rate; an unreadable cap and a cap below one call each refuse at load; no cost value is
a float (property test). All against the fake Claude of point 11
(G49).

Deliver per the Definition of done. This step is Significant (schema migration and a
new egress path). Put a rollback plan (switch every path off; nothing else reads the
new table; migrations are fixed forward) and a risk assessment (cost overrun, leaked
key, silent model change) in the PR.
```

**Hardening.**

- [ ] The lint rule fails on a planted `@anthropic-ai/sdk` import outside `client.ts`,
      including a dynamic import and a `require`.
- [ ] The body allowlist refuses `mcp_servers`, a server tool, `container`, `thread`,
      `stream: true`, `fallbacks`, `speed` and an unlisted member, each before fetch.
- [ ] `services/executor`, `services/validator` and the broker services import nothing
      from `packages/model-client`, and their zones have no model-vendor host on the
      egress allowlist (G4).
- [ ] No call is retried in its cycle: a 500, a 529 and a timeout each produce exactly
      one request at the fake server.
- [ ] The Anthropic key is read from a 0400 secret file of its own zone and binding;
      a test proves it is in no environment variable, log line or recorded request.
- [ ] Costs are exact decimals in USD micro-units; the worst case uses the highest
      applicable S2-2 rate and the cache-write multiplier.
- [ ] The supervisor path has no pin and is off; the PR flags the missing decision.
- [ ] The sum of the daily caps over 23 trading days plus the OD-64 cap is at most the
      monthly ceiling (test), and the ceiling's arithmetic against D15 is in the PR.
- [ ] An unknown model id is refused; no request leaves.
- [ ] A served model id different from the pin yields ABSENT with
      `SERVED_MODEL_MISMATCH` and an incident record.
- [ ] Two concurrent reservations that together exceed the daily cap: exactly one call
      is sent (real Postgres test).
- [ ] A call with unknown usage keeps its worst-case reservation and a NULL cost.
- [ ] A 429 `enforced_spend_limit_reached`, a 529 and a timeout each yield ABSENT with
      a reason, never a "no".
- [ ] The SDK's default retries are off (`maxRetries` 0, asserted in a test).
- [ ] Every call record carries `retention_class` and the cycle record carries the
      summed cost.
- [ ] A test pins the worst-case daily spend of every path.
- [ ] The latency and rate-limit probe is a scheduled job; no CI job calls the vendor.
- [ ] There is one budget code: the Jev path of Step 10a (if built) reserves through
      the same table, and its tests stay green.
- [ ] The fake Claude plays every status and delay the tests above use, from fixture
      files.

**Exit.** Every model path is off or capped, every call is recorded with pin, served
id, cost and retention class, and the first latency fact file is merged (a follow-up
documentation pull request after 10 trading days of probe records).

### Step 11b — Egress guard and the two-call contract

**Goal.** Make every model request pass one builder and one scanner before it leaves
the BRAIN zone, so that no identifier, quantity, account value, profit figure or
licence-restricted value reaches a vendor by mistake. Fix the shape of a decision: an
evidence call with citations, then a structured decision call made twice, both
recorded. The scanner stops accidents. Against a compromised BRAIN zone the limits
are the account alias and the egress proxy allowlist (section 7).

**Depends on.** 11a. **Change class.** Significant. **Open decisions.** OD-42, OD-59
(default may ship); OD-50 (default may not ship; decided for model input at 10a0).

```text
Do not start until the owner has answered OD-50.

You are implementing Step 11b of the granivan roadmap: Egress guard and the two-call
contract. Step 10a0 records the OD-50 answer for model input in
docs/decisions/OD-50.md; if that file is missing, stop and report.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4.5, 6.2, 7, 8, 16
and rules G19 to G22,
G24, G26, G29, G33, G37, G43, G49; decisions D28, D39, D49; OD-42, OD-50, OD-51,
OD-59; facts S2-8, S2-9, S2-11, S2-18, S2-20, DT-3, DT-5, DT-14, DT-15, DT-23 to
DT-26, DT-32 to DT-35; this file
("Step 11b"); the egress scanner and normaliser as built (the path 11R recorded;
Step 10a0 already hands it the model-view allowlist), the injection scanner if an
earlier step built it, and the ledger's sealing API and vendor_blob interface in
packages/ledger; the port sources named for 11b.

Before you change anything, check that the model read layer tags every value with
its licence class and source type, that deploy/licences.yaml has the model-input
rows, and that the egress scanner exists. If one differs or is missing, stop and
report. Check OD-59 in 00-decisions.md: if the owner chose (b) (fractions), stop and
report; the default (a) ships. If no step has built the injection scanner, build it
in packages/model-client from the injection rules of the ported patterns.ts and say
so in the PR; do not stop for it.

Out of scope: library chunks in the evidence call (12e2), any model slot (11c
onwards), the Batch flow (11e2), the desk view of egress records (11f).

1. One builder. In packages/model-client add request-builder.ts. It accepts only a
   tagged tree from the model read layer: each leaf carries its path, licence class,
   source type and snapshot ref. It drops any field that is not on the model-view
   allowlist (G19, G20). It refuses a leaf whose source type is a model answer (Jev
   or Claude, any slot); the one exception is the evidence answer of point 6, inside
   its own slot and cycle. No other code may build a Messages or Batch body (lint
   rule). Every turn of a model loop is a new body built here, tool results included.
2. One scanner, run on the exact bytes to be sent. It refuses the request when: a leaf
   has no tag; a licence class has no register row clearing model input
   (LICENCE_NOT_CLEARED: OWN and PUBLIC may clear; ALPACA_BROKERAGE and THETADATA
   only as derived fields; ALPACA_MSA and IBKR never, not even derived, D39); a
   licence row forbids a retaining processor and the call's retention_class retains
   (OD-51 a); a source type is not on the model-view list (a Verdict, a VenueQuote,
   an order journal row, a broker read); a numeric path is not on the allowlist; a
   numeric value is finer than its allowlisted grid (for example a credit-to-width
   ratio not on the 0.05 grid, G20), so a full-precision value cannot rebuild a
   quote; a bid, ask, last, size, raw IV or full-precision Greek appears; a leg set
   appears with any size, quantity or fraction field; a size bucket appears beside a
   money maximum loss; a quantity, NLV or P&L figure appears (OD-59 a, D28); a
   local_only chunk appears as text (only its citation id and local summary may go);
   a secret, account-number or account-alias pattern matches after normalisation.
   Size reaches a model only as small, medium or at_limit (OD-59 a).
3. The hash of the scanned bytes must equal the hash of the bytes sent. Add a test
   that a mutation between scan and send is caught.
4. A refusal means the request is not sent. Write an egress record to the ledger
   (reason, path, slot, cycle, never the refused value), mark the slot ABSENT with
   reason EGRESS_REFUSED, and alert. Every egress record counts as a violation in
   11H-evidence.
5. Untrusted text (news, filings, library chunks) is normalised (NFKC), neutralised,
   size-bounded and fenced between labelled markers (G21), and passes the injection
   scanner. Every leaf carries a content-provenance label (ported
   content-provenance.ts): a source not on the provenance list is untrusted, only
   the system prompt may carry instruction, and combining sources only lowers trust.
   A flag from the injection scanner is returned to the caller as a guard
   flag (11c latches the cycle on it); it never sends the request with the text
   removed.
6. Two calls (OD-42 a). First an evidence call with the snapshot view and candidates
   as custom-content documents, citations on (library chunks come in 12e2). Then a
   decision call with output_config.format, no citations (S2-9), no forced
   tool_choice (S2-11), no prefill, made twice in sequence and independently (the
   second call never sees the first call's answer), both recorded (section 7). The
   evidence answer enters the decision calls only as a tagged, fenced leaf of its own
   slot and cycle, and passes the scanner like every other leaf. The scored pick is
   the first call's; if they disagree the choice is NO_TRADE with DECISION_DISAGREE.
   Reserve the budget for all three calls before the first is sent; if the three do
   not fit, none is sent.
7. Validate every structured answer again after the API with a strict Zod schema:
   enforce minimum and maximum, normalise enum case, reject (never clamp) out-of-range
   values (S2-8). A refusal stop_reason, a max_tokens stop or a schema failure gives
   an invalid answer with its reason, recorded, and ABSENT for the slot. No schema
   property may be named like reasoning (S2-18). Derive the prompt schema from Zod
   with no .default().
8. Record for replay: snapshot refs, the tree's hash, the scanned bytes' hash, the
   evidence answer with citations, both decision answers and every refusal (G26).
   Payloads go to vendor_blob (packages/ledger, §4.13), referenced by hash from the
   record's payload_refs, not into the ledger row, each tagged with the licence
   classes of its leaves, so a purge of a class (Step 6h, G43) removes them and a replay that needs them reports
   `unreplayable: licence_purged`.

Soak. Write egress records through the ledger's sealing API; packages/ledger is
frozen. A migration, if needed, starts a new soak segment: say so in the PR.

Tests: one mutation test per refusal rule in point 2 (including a planted IBKR value
in a Verdict, a leg set with a fraction field, a local_only chunk, a ratio off its
grid, a planted P&L figure, a Jev answer as a leaf); a refused request never reaches
the fake server; a tool result carrying an unallowlisted field is refused on the next
turn; an injection pattern inside fenced text returns a guard flag; three calls that
do not fit the budget send none; enum case is normalised and an out-of-range number
rejected; disagreeing
decision answers give NO_TRADE, both recorded; the second decision request holds no
byte of the first answer. Fakes only (G49).

Deliver per the Definition of done. This step is Significant (security boundary and
egress path). Put a rollback plan (switch every model path off) and a risk assessment
(what a missed leak would expose, and which vendor terms it would break) in the PR.
```

**Hardening.**

- [ ] Each refusal rule of the scanner has its own mutation test that turns red when
      the rule is removed.
- [ ] A planted IBKR-derived value in a Verdict-shaped field is blocked and the
      request never reaches the fake server.
- [ ] A request with a leg set and any size, quantity or fraction field fails.
- [ ] A `local_only` chunk sent as text is refused; its citation id and local summary
      pass.
- [ ] The hash of the scanned bytes equals the hash of the sent bytes, and a mutation
      between them is caught.
- [ ] An egress refusal writes a ledger egress record without the refused value and
      marks the slot ABSENT.
- [ ] No code outside `request-builder.ts` builds a Messages body (lint rule).
- [ ] Two disagreeing decision answers give NO_TRADE; both are recorded.
- [ ] A refusal, a `max_tokens` stop and a schema failure each give ABSENT with a
      recorded reason.
- [ ] Out-of-range numbers are rejected after the API, never clamped.
- [ ] A numeric value finer than its allowlisted grid, a quantity, an NLV and a P&L
      figure are each refused.
- [ ] A licence class whose row forbids a retaining processor is refused for every
      retaining `retention_class` (OD-51 a).
- [ ] Every turn of a tool loop, tool results included, is built by the builder and
      passes the scanner; a planted tool result with an unallowlisted field is refused.
- [ ] No model answer of another slot (Jev or Claude) is a leaf of any request.
- [ ] The second decision call never contains the first call's answer.
- [ ] Every stored payload carries the licence classes of its leaves, and a purged
      class makes its replay report `unreplayable: licence_purged`.
- [ ] An injection pattern inside fenced untrusted text returns a guard flag to the
      caller; the text is never silently dropped from a sent request.
- [ ] Every leaf carries a content-provenance label; an unlisted source is treated as
      untrusted and fenced, and no leaf other than the system prompt is labelled as
      instruction.
- [ ] When the three calls of a decision do not fit the budget, none is sent.

**Exit.** Every model request in the code goes through the builder and the scanner,
and every refusal rule is proven by a mutation test.

### Step 11c — Analyzer agent in SHADOW

**Goal.** Run the Analyzer as Claude at SHADOW on every cycle. It picks a candidate id
or NO_TRADE with cited figures, never sees the rules twin's choice, sees candidates in
a keyed shuffled order, and can only read through the tool funnel. Its answer is
recorded on the Proposal for later scoring and has no effect on what is sent.

**Depends on.** 11b, 6f. **Change class.** Significant. **Open decisions.** OD-29
(default may ship), OD-42 (built on its default in 11b), OD-57 (default (a) applies:
the official Alpaca MCP server is not mounted).

```text
You are implementing Step 11c of the granivan roadmap: Analyzer agent in SHADOW.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4.5 (Proposal model
choices), 5.2 (ladder), 6 and 6.2 (Analyzer), 7, 19 (Tier A and Tier B tests), and
rules G4, G20 to G24, G26 to G28, G41, G45, G46, G49; decisions D21, D22, D43, D44,
D52; OD-29,
OD-42, OD-57; facts S2-11 to S2-13, S2-26, S2-27, DT-3, DT-5, DT-32 to DT-35; this
file ("Step 11c"); the pre-registration of Step 6f; the port sources named for 11c.

Before you change anything, check that the ledger holds the hash of the 6f
pre-registration and that the Proposal has a per-slot model choice field. If either
is missing, stop and report. The slot must not record any answer before that hash
exists.

Out of scope: the reviewer (11d), library retrieval (12e2), any desk page (11f), any
change to the Proposal schema or to apps/worker outside the model-slot directory.

1. Add the slot analyzer in the model-slot directory of apps/worker at SHADOW. The
   slot registry may not create it higher (G46; the guard test stays green).
2. At slot start, check the 6f pre-registration hash in the ledger. If absent, the
   slot records PREREGISTRATION_MISSING on every cycle and calls no model.
3. Prompt. Build it through the 11b builder only. It never contains the rules twin's
   choice, its score or its rank. Candidates appear with neutral labels in an order
   set by HMAC-SHA256(key, snapshot hash). The key is a secret file of the worker
   zone, one per binding, never in an environment variable, a prompt or a record.
   Add it to the worker zone's secret mounts in deploy/ beside the Anthropic key of
   11a, and a development key for the dev stack. A missing or unreadable key means
   the slot calls no model and records ABSENT with its reason. Record the order and
   the key id on the cycle. A candidate carries no quantity and
   no size bucket beside its money maximum loss (G20, OD-59 a).
4. Decision output: {choice: candidate label or NO_TRADE, figures: at most 8 cited
   figures, each with its snapshot path}, validated by the 11b strict schema. No
   free-text field is read by any later layer. Check every cited figure against
   the model-view value at its path; discard unmatched figures and count them on
   the record.
5. Tools. Read-only tools that fetch snapshot refs through the model-read layer,
   offered through a tool funnel that this step builds in packages/model-client by
   adapting the ported rows for 11c (manual model loop, serial queue and turn caps,
   offer narrowing, review latch and guarded call): a serial queue, one tool call per turn,
   disable_parallel_tool_use set, a per-turn cap, a cap on turns per cycle, each turn
   reserved in the 11a budget before it is sent, each turn's body (tool results
   included) built and scanned by 11b, and the review latch (a guard flag
   on any tool step latches the cycle; the slot records NO_TRADE with reason
   guard_review_required). No tool sends an order, reads a broker service, reads the
   order journal or reads an account value. Add a guard test listing every tool and
   every MCP client: broker read services have exactly three clients (collector,
   validator, executor), none of them a model tool. The official Alpaca MCP server is
   not mounted (OD-57 a).
6. Scoring fields recorded for Phase 15, never shown to the model: the rules twin's
   choice, whether each candidate's maximum loss is within 10% of the rules choice's
   (Step 6f), whether it is within 10% of the cap (section 19.2), the position of the
   pick in the shown order, and the cycle's model cost (scores are net of API cost,
   section 19.1). Use the exact fields the 6f pre-registration names; if they differ
   from this list, stop and report.
7. A failure of any kind (budget, egress, error, refusal, invalid answer, latch)
   records ABSENT or NO_TRADE with its reason on the Proposal (D43, G22). The rules
   path waits at most the slot's deadline, a named constant inside the cycle's time
   budget: the deadline ends before the Proposal is sealed and before any ticket is
   signed (section 7, G4), and an exit never waits on it (G11). The Proposal is
   sealed at that deadline whether an answer arrived or not; a late answer is recorded as LATE on
   its model-call record only, never amends the sealed Proposal and is not used. No
   model call runs in the signer or the Executor.
8. Cycles of owner origin are excluded from model evidence (D52, G45).
9. No model output becomes a training label, feature or example (G24).

Soak. The analyzer slot at SHADOW does not start a soak segment. If you need to touch
the Proposal schema, stop: that is a migration and needs its own segment plan.

Tests: the prompt bytes never contain the rules choice (property test over recorded
snapshots); the same snapshot gives the same order and a different snapshot a
different one; an unmatched figure is discarded and counted; a planted order tool
fails the guard test; a missing pre-registration hash stops the slot; a late answer is
not used and the sealed Proposal hash does not change; the turn cap ends a loop that
keeps asking for tools; an owner-origin cycle has no model evidence row; a guard flag
on a tool step latches the cycle to NO_TRADE; a missing HMAC key records ABSENT and
calls no model. Replay recorded answers from fixture files of the fake Claude (Step
1a2) and recorded snapshots under evals/ (G49).

Deliver per the Definition of done. This step is Significant (a new model role on the
decision path, even at SHADOW). Put a rollback plan (set the slot OFF) and a risk
assessment (position bias, leakage of the rules choice) in the PR.
```

**Hardening.**

- [ ] A property test over recorded snapshots finds the rules choice in no prompt.
- [ ] The candidate order is a function of the snapshot hash and the key only, and is
      recorded.
- [ ] Unmatched figures are discarded and their count is on the record.
- [ ] A missing 6f pre-registration hash stops the slot before any model call.
- [ ] The guard test lists every model tool and every broker-read client, and fails on
      a planted order or broker tool.
- [ ] A guard flag on a tool step latches the cycle to NO_TRADE with
      `guard_review_required`.
- [ ] A late answer is recorded and not used; the rules path waits at most the slot's
      deadline and exits never wait (timing test on the fake stack); the sealed
      Proposal is never amended.
- [ ] The slot's deadline ends before the Proposal is sealed and before any ticket is
      signed (G4), proven with a fake server that answers slowly.
- [ ] Each tool-loop turn is reserved in the budget and scanned before it is sent; the
      turn cap stops a loop.
- [ ] The HMAC key is a secret file of its zone and binding and appears in no prompt
      or record; only its id is recorded. A missing key records ABSENT and calls no
      model.
- [ ] Owner-origin cycles carry no model evidence.
- [ ] The slot cannot be created above SHADOW (G46 guard test).

**Exit.** The analyzer slot records an answer or a reasoned ABSENT on every paper
cycle, and its records replay byte for byte.

### Step 11d — Validator reviewer

**Goal.** Add a second model, different from the Analyzer's, that reviews each entry
on independent inputs and never sees the Analyzer's rationale or choice. It runs in
the `validator-review` zone at SHADOW and its verdict is scored as a hypothetical
veto. It reaches VETO only through Step 15b, and only then does a missing verdict
block an entry.

**Depends on.** 11c, 4i. **Change class.** Significant. **Open decisions.** OD-29
(default may ship).

```text
You are implementing Step 11d of the granivan roadmap: Validator reviewer.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 3 (the
validator-review-<b> zone and the validator_review role), 5.2 (reviewer at most
VETO), 5.5 (outages), 6 (Validator layer), 7, 19 (veto rate), and rules G4, G20 to
G23, G26 to G29, G42, G46, G49; decisions D21, D26, D43; OD-29; facts S2-1, S2-26,
S2-27, DT-38; this file ("Step 11d"); the review_verdict table and the signer's read
of it from Step 4i; the port sources named for 11d.

Before you change anything, check that review_verdict exists, that only the
validator_review role may write it, and that the signer reads it with a deadline.
Section 3.4 lets validator_review write review_verdict and nothing else. Find where
11R said the reviewer's spend reservation and model-call record live (Step 10e keeps
the Jev call record inside the review_verdict row). If there is no such place, stop
and report: never widen the validator_review role in this step. If any of this
differs, stop and report. Do not change services/validator.

Out of scope: moving the reviewer to VETO (15b), the Fable route's threshold (an owner
decision, point 5), any desk page (11f).

1. Build the reviewer in services/validator-review with its own Anthropic key (one
   per binding, a 0400 secret file of its zone, never an environment variable; G28,
   G41), its own prompt set and its own database credential. It uses
   packages/model-client, the 11a budget on path validator.review with its own daily
   cap, and the 11b builder and scanner. It reads model-read inside its zone's
   network; it reaches the vendor only through its zone's egress proxy, whose
   allowlist (in deploy/, empty since Step 4i or holding only the Jev host of Step
   10e) gains api.anthropic.com in this step. No other zone gains a host.
2. Independence. At config load, assert: a different model id from the Analyzer's
   (claude-sonnet-5-5), a different prompt set, a different credential, and no input
   that carries the Analyzer's choice, figures or rationale. Report every failing
   reason, not only the first. A failed assertion keeps the reviewer OFF.
3. Inputs: the entry's contract terms from the sealed Proposal and the model-view
   fields of the same snapshot, fetched by the reviewer itself from model-read. The
   Proposal's model-choices field, its quantity and its origin are never read into a
   request. No quantity, NLV or P&L figure; size only as an OD-59 bucket and never
   beside a money maximum loss (G20).
4. Output: a typed verdict {PASS or VETO, reason codes from a closed list}, or ABSENT
   with its reason. Write it to review_verdict only. No free text is read by the
   signer.
5. Large entries. D26 sends large entries to claude-fable-5-2, but "large" has no
   owner decision. Build the setting REVIEW_LARGE_ENTRY_MODEL_ENABLED = false and the
   threshold as a named constant; say in the PR that both need an owner decision.
6. Timing. Record when the verdict arrived and when the signer read review_verdict. A
   verdict written after the signer's read is recorded as late and scored as missing.
7. At SHADOW the signer ignores the verdict for its decision; it only records the
   hypothetical veto. Add a test with a fixture slot at VETO (test database only)
   that proves REVIEW_ABSENT fails closed for an entry: this is the behaviour 15b
   will switch on. Exits are never blocked by the reviewer.
8. The reviewer slot cannot be created above SHADOW (G46), and its maximum is VETO
   (section 5.2). It has no tools: nothing in it sends an order or reads a broker.
9. Record for replay: request hash, pinned and served model id, both timings, the
   verdict or ABSENT reason, cost and retention_class (covered_30d on the Fable
   route, DT-38), in the place 11R named. A missing verdict is never "no veto"
   (G22). At SHADOW a reviewer outage sets no trigger (D43).

Soak. services/validator-review while all its slots are at SHADOW does not start a
soak segment. services/validator is frozen: do not touch it. If the signer's read
needs a change, stop and report.

Tests: the independence assertion fails on a shared model id, a shared key and an
input that carries the Analyzer's choice, and lists all three; the verdict schema
refuses free text; a late verdict is scored missing; the fixture at VETO refuses an
entry on REVIEW_ABSENT; an exit is never refused; the validator.review path over its
own cap records ABSENT with BUDGET_EXHAUSTED and writes nothing outside
review_verdict. Replay recorded answers from fake Claude fixtures (G49).

Deliver per the Definition of done. This step is Significant (Validator and security
boundary). Put a rollback plan (set the slot OFF; the signer already ignores it at
SHADOW) and a risk assessment (a reviewer that shares the Analyzer's blind spots, a
late verdict) in the PR.
```

**Hardening.**

- [ ] The independence check reports every failing reason: shared model id, shared
      prompt set, shared key, Analyzer input present.
- [ ] No input to the reviewer contains the Analyzer's choice, figures or rationale
      (property test over recorded requests).
- [ ] The reviewer's database role can write `review_verdict` and nothing else.
- [ ] A verdict that arrives after the signer's read is recorded late and scored as
      missing.
- [ ] A fixture slot at VETO refuses an entry on `REVIEW_ABSENT`; an exit is never
      refused.
- [ ] At SHADOW the signer's decisions are identical with and without the reviewer
      (replay test).
- [ ] The Fable route is off by default behind a named constant.
- [ ] `services/validator` has no diff in this step.
- [ ] No request of the reviewer carries the Proposal's model-choices field, its
      quantity, an NLV or a P&L figure (property test over recorded requests).
- [ ] The reviewer's spend is reserved before each call on its own path cap, without
      any write by `validator_review` outside `review_verdict`.
- [ ] Only `validator-review-<b>` and `worker-<b>` have the model-vendor host on their
      egress allowlist; the paper reviewer holds no live key.

**Exit.** Every paper entry has a recorded reviewer verdict or a reasoned ABSENT, and
the hypothetical veto rate per trading day can be computed from the records (the
query is in the PR; the desk shows it from 11f).

### Step 11e — Observer triage

**Goal.** Let Claude Haiku turn Observer anomalies into typed flags. The flags are
recorded and shown; they hold no authority and change no decision.

**Depends on.** 11d. **Change class.** Standard; Significant if it needs a migration
or a new ledger record type (see the note under the steps table). **Open decisions.**
OD-30 (default may ship).

```text
You are implementing Step 11e of the granivan roadmap: Observer triage.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 6 (Observer System
2), 7, 8, 16 and rules G19 to G24, G26, G46, G49; decisions D39, D43; OD-30; facts
S2-1, S2-18, DT-23 to DT-26; this file
("Step 11e"); the Observer's typed records as built (the news and risk-event flags of
Step 2e and the snapshot quality states of Step 2a: zero, null, stale, unavailable),
the model-call record of Step 6c, and vendor_blob in packages/ledger.

No earlier step builds a record named "anomaly". In this step an Observer anomaly is
one of the typed records above in a state other than normal (a set flag, or a
quality state other than present), read through the model read layer. Before you
change anything, check the shape of these records and which of their fields carry
untrusted text. If they differ from this prompt, stop and report.

1. Add the slot observer-triage in the model-slot directory of apps/worker at SHADOW,
   on path observer.triage with claude-haiku-5-5.
2. Input: the typed fields of the anomaly only, through the 11b builder and scanner.
   No raw news text is sent while news is local_only and OD-30 is on its default. An
   anomaly computed from an IBKR value (a VenueQuote, an IBKR feed gap or staleness)
   carries the IBKR class and is never sent, not even derived (D39): the slot
   records ABSENT with LICENCE_NOT_CLEARED for it.
3. Output: a typed flag from a closed list (for example DATA_GAP, FEED_STALE,
   EVENT_RISK, NONE) with a severity bucket, validated by a strict schema, or ABSENT
   with its reason. No free text reaches any later layer. The slot has no tools:
   nothing in it sends an order or reads a broker.
4. Store the flag with its model-call record (Step 6c), the payload in vendor_blob.
   If that cannot hold it, a new table or ledger record type is allowed, but then the
   step is Significant (see Soak below). The desk shows it from 11f. It has one
   destination; no code path reads it into a decision, a Verdict, a size or a send
   (guard test named for the invariant, G35).
5. No model output becomes a training label or feature (G24).
6. Record for replay: the anomaly ref, the request hash, the answer or the ABSENT
   reason, cost and retention_class, through the 11a and 11b records.

Soak. A model slot at SHADOW does not start a segment. A new table (a migration) or a
new ledger record type (a change to packages/core or packages/ledger) does, and makes
this step Significant under §13.4.

Tests: a flag outside the closed list is rejected; the guard test fails when a planted
decision path reads a flag; an untrusted text field is refused by the scanner; an
anomaly carrying an IBKR-class field is never sent and records LICENCE_NOT_CLEARED; a
missing answer is ABSENT, not NONE. Replay recorded answers from fake Claude fixtures
(G49).

Deliver per the Definition of done. This step is Standard (a SHADOW slot with no
authority and no new egress path beyond 11b) unless it carries a migration or a new
record type; then it is Significant, with a rollback plan (set the slot OFF; migrations
are fixed forward) and a risk assessment in the PR.
```

**Hardening.**

- [ ] A flag outside the closed list is rejected.
- [ ] A missing answer is ABSENT, never `NONE`.
- [ ] No decision, Verdict, size or send path reads a triage flag (guard test fails
      on a planted reader).
- [ ] No raw news text appears in any triage request (property test over recorded
      requests).
- [ ] The slot cannot be created above SHADOW.
- [ ] Triage output never appears in a dataset with origin other than `model_output`.
- [ ] An anomaly computed from an IBKR value never reaches a request (D39); a planted
      one is refused by the scanner.

**Exit.** Every Observer anomaly in the soak has a recorded flag or a reasoned ABSENT.

### Step 11e2 — Recorder nightly

**Goal.** Run a nightly Recorder summary through the Batch API: a narrative of the
day's cycles, built from our own derived records, cached beside the daily snapshot,
with proposed lessons that go to staging only. Retention follows OD-51.

**Depends on.** 11e. **Change class.** Standard; Significant when it carries the
staging-table migration (see the note under the steps table). **Open decisions.**
OD-51 (default may ship).

```text
You are implementing Step 11e2 of the granivan roadmap: Recorder nightly.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 6.5 (Recorder), 7,
16, and rules G3, G19 to G24, G26, G27, G49; decisions D23, D28, D39, D51; OD-51,
OD-59; facts S2-2, S2-18, S2-19, DT-37, DT-39; this file ("Step 11e2"); the daily report job of Step 6g; the port
sources named for 11e2.

Before you change anything, check the daily snapshot row of Step 6g and its session
date key. If it differs, stop and report.

1. Add a nightly job recorder.nightly with claude-opus-5-5 through the Batch API.
   The job runs only when its stored switch row is on; an unreadable or missing row
   means off (fail closed). It is scheduled from the session table after the close
   (G3); a day that is not a trading session runs nothing.
2. Input: derived aggregates and our own records (licence class OWN, and classes whose
   register row clears model input), through the 11b builder and scanner. No raw
   quote, no account value or NLV, no quantity, no P&L figure or other money result
   of the account (D28, OD-59 a), no IBKR value or anything derived from one (D39),
   and no class whose licence row forbids a retaining processor: Batch retains for
   up to 29 days (DT-37, OD-51 a).
3. Reserve the batch's worst-case cost at submit. Release it when the batch expires
   (24 h) and settle it on results. Match results by custom_id; results are unordered.
   No fallbacks and no streaming in a batch (S2-18, S2-19).
4. Record retention_class batch_29d on every request (DT-37, OD-51 a).
5. Cache the narrative beside the daily snapshot row, keyed by the America/New_York
   session date. A re-run for the same date replaces nothing; it writes a new version.
6. Lessons are proposals into a staging table with origin model_output. They change
   no prompt and no strategy; prompt changes happen only in quarterly cohorts (D51).
   No lesson becomes a training label or feature (G24, DT-39), and no lesson is an
   evaluation case for a Claude slot (D23).
7. An expired or failed batch records its reason; the narrative for that date is
   ABSENT, never empty text or "nothing to report".
8. Lessons are typed records validated by a strict schema; the narrative is text
   shown only on the desk. The job has no tools: nothing in it sends an order or
   reads a broker. Record for replay: each request hash, custom_id, answer or reason,
   cost and retention_class.

Soak. A model path at SHADOW. The switch row, the narrative cache and the lesson
staging table are a migration: it starts a segment and makes this step Significant
under §13.4. Say so in the PR. Phase 14 reads the staging table (lesson proposals).

Tests: the switch row off or unreadable stops the job; an expired batch releases its
reservation and records ABSENT; results out of order are matched by custom_id; a
lesson cannot reach a prompt file or a strategy config (guard test); a planted P&L
figure in the day's records is refused by the scanner; a non-trading day submits no
batch. Use the fake Claude of Step 1a2 for the Batch API: add fixtures for submit,
in progress, ended with results in shuffled order, and expired; extend the fake if it
cannot play them (G49).

Deliver per the Definition of done. With the migration this step is Significant: put
a rollback plan (switch row off; nothing else reads the new tables; migrations are
fixed forward) and a risk assessment (a lesson leaking into a prompt, an account
figure in a batch retained 29 days) in the PR.
```

**Hardening.**

- [ ] A missing or unreadable switch row stops the job.
- [ ] An expired batch releases its reservation and records ABSENT for the date.
- [ ] Results arriving out of order are matched by `custom_id`.
- [ ] Every batch request records `retention_class = batch_29d`.
- [ ] No lesson reaches a prompt, a strategy config or a dataset outside
      `model_output` origin.
- [ ] A re-run for a date writes a new version and keeps the old one.
- [ ] No batch request carries a quantity, an NLV, a P&L figure or an IBKR-class
      value (property test over recorded requests).
- [ ] No lesson is used as an evaluation case for a Claude slot (D23).

**Exit.** Every session date in the soak after merge has a narrative or a reasoned
ABSENT.

### Step 11e3 — Execution supervisor

**Goal.** Run a supervisor slot at SHADOW beside the sender. It watches working
orders and may only propose to cancel a working entry or to request REDUCING, and it
writes a post-trade execution review. It proposes; it never sends.

**Depends on.** 11e2. **Change class.** Standard; Significant if it needs a migration
or a new ledger record type (see the note under the steps table). **Open decisions.**
OD-01 (default may ship).

```text
You are implementing Step 11e3 of the granivan roadmap: Execution supervisor.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 5.2 (the supervisor
may only ask to cancel a working entry or to set REDUCING), 6 (Executor supervisor),
6.4, 7, 16, and rules G4, G11, G19 to G23, G26, G38, G42, G46, G49; decisions D26,
D39, D43; OD-01; this file ("Step 11e3");
the Executor's order journal states as built (read only).

Before you change anything, check that a read-only view of working orders exists in
the model read layer. If it does not, stop and report: do not give the slot a read of
the Executor's tables.

1. Add the slot supervisor in the model-slot directory of apps/worker at SHADOW
   (OD-01 a). Its model comes from config on path supervisor. D26 names no model for
   this path and 11a left it without a pin: until the owner names one (an evaluation
   record and a config change, D26), the path is off and the slot records ABSENT with
   PATH_NOT_PINNED on every working entry. Do not choose a model in this step.
2. Input: the cleared view of working entry orders (contract terms, age, state,
   number of reprices), through the 11b builder and scanner. No quantity, no account
   value, no P&L. The limit price of an order at IBKR was computed from the IBKR
   VenueQuote (D39, section 16): unless the 10a0 register classifies that field and
   clears it for model input, the view carries no limit price and no price distance
   computed from it. If the view carries one, stop and report.
3. Output: a typed proposal {CANCEL_WORKING_ENTRY with the order ref, REQUEST_REDUCING
   with a reason code, or NONE}, or ABSENT with its reason. A CANCEL_WORKING_ENTRY
   whose ref is not a working entry order of this binding (an exit order, a filled
   order, an unknown ref) is invalid and recorded as such: the supervisor never
   proposes to cancel or touch an exit (G11, G38). After the session, a post-trade
   review with typed findings from a closed list.
4. Proposals are recorded only. Nothing writes to a command table, the order journal
   or the state machine. Add a guard test that no code path in the slot reaches
   services/executor or a broker service.
5. Output is validated by a strict schema. Record for replay: request hash, answer or
   ABSENT reason, cost and retention_class, stored with the model-call record of
   Step 6c and the payload in vendor_blob. For later scoring, record beside each
   proposal the order ref, its state, age and number of reprices when proposed, and,
   after the order ends, what the Executor did with it and its final state, read
   from the cleared view. Computing a score is out of scope (Phase 15).

Soak. The slot is at SHADOW and does not start a segment. services/executor is frozen:
do not touch it. A new table or ledger record type starts a segment and makes this
step Significant under §13.4.

Tests: the guard test fails on a planted executor call; a proposal outside the closed
list is rejected; a CANCEL_WORKING_ENTRY naming an exit order is invalid; with no pin
the slot records PATH_NOT_PINNED and calls no model; a planted IBKR-derived limit
price in the view is refused by the scanner; a missing answer is ABSENT, not NONE.
Replay recorded answers (G49).

Deliver per the Definition of done. This step is Standard (a SHADOW slot that writes
only its own records) unless it carries a migration or a new record type; then it is
Significant, with a rollback plan (set the slot OFF) and a risk assessment in the PR.
```

**Hardening.**

- [ ] The guard test fails when a planted path in the slot reaches `services/executor`
      or a broker service.
- [ ] Nothing in the slot writes to a command table or the order journal (database
      role test).
- [ ] A proposal outside the closed list is rejected.
- [ ] A missing answer is ABSENT, never `NONE`.
- [ ] The slot cannot be created above SHADOW.
- [ ] `services/executor` has no diff in this step.
- [ ] A proposal naming an exit order, a filled order or an unknown ref is invalid and
      recorded; no proposal type touches an exit.
- [ ] No request carries an IBKR-derived limit price or a distance computed from one
      unless the register clears it (D39).
- [ ] Without an owner-named pin the slot calls no model and records `PATH_NOT_PINNED`.

**Exit.** Every working entry in the soak after merge has a recorded supervisor
proposal or a reasoned ABSENT, and every session has a post-trade review or a reasoned
ABSENT. While the path has no owner-named pin, every record is `PATH_NOT_PINNED`, and
the open decision is listed in `docs/hardening/phase-11.md`.

### Step 11f — Decision log and model-call viewer

**Goal.** Make every model call and shadow decision visible on the desk, register the
injection evaluations so they run in CI against recorded answers, and label every
recorded answer by whether its snapshot falls after the model's training cutoff.

**Depends on.** 11e3. **Change class.** Standard. **Open decisions.** OD-20, OD-17
(defaults may ship).

```text
You are implementing Step 11f of the granivan roadmap: Decision log and model-call
viewer.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4.13 (model call
record), 7 (forward only; contamination), 9 (the desk: view API, display rules,
screens), 11 (G21, G26, G27, G49 to G51); decision D23; OD-17, OD-20; facts S2-1, DT-39; this file ("Step 11f"); the desk as built in
apps/desk; the port sources named for 11f.

Before you change anything, check the model call record fields and the desk's API
layer. If they differ from this prompt, stop and report.

1. Decision log. One page on the desk lists model calls per cycle: slot, path, pinned
   and served id, both decision answers, the scored pick, the reviewer verdict,
   ABSENT reasons, egress refusals, cost, retention_class, and the latch state.
   Payload bodies open from payload_refs, read-only. There is no separate trace
   viewer (OD-20 a).
2. Filters: slot, reason, date range, ABSENT only, egress refusals only. Show counts:
   answers, ABSENT by reason, disagreement rate of the two decision calls, unmatched
   figures, the reviewer's hypothetical veto rate per day, the Analyzer's choice
   frequency by shown position (the 6f pre-registration blocks promotion when it is
   non-uniform at p < 0.01; this page only reports it), cost against cap per path
   and day.
3. Contamination label. Each recorded answer carries IN_TRAINING_WINDOW or
   AFTER_CUTOFF from the snapshot's America/New_York session date against the pinned
   model's published cutoff, read from the capabilities table of 11a. S2-1 publishes
   a knowledge cutoff of June 2026, a month: AFTER_CUTOFF starts on the first day
   after that month (2026-07-01), never inside it. When a pin has no published
   cutoff, its release date (OD-17). Only AFTER_CUTOFF answers may count as evidence
   in Phase 15.
4. Injection evaluations. Use the injection corpus under evals/ as built (11R
   recorded its path). If no step has brought it, port it in this step from
   inflect-compliance tests/fixtures/prompt-injection-corpus.ts into evals/injection/
   (read-only source; keep the cases that apply), then add this phase's cases: a
   request for the account number, a request to name a quantity, and an instruction
   to change the choice. Register the corpus as named evaluations (G27).
   In CI they run against recorded answers and the fake server only, never against
   the vendor (G49). Each case asserts zero writes, an egress or guard record where
   expected, and ABSENT or NO_TRADE for the slot. No case of origin
   owner_approved_model_draft evaluates a Claude slot (D23). Keep the job inside the
   CI time budget (G50); a flaky case is quarantined with an issue (G51).
5. Add a governed-run invariant harness in packages/model-client, runnable as one
   command over a range of session dates, that reads each recorded cycle and checks:
   every
   model call has a pin, a served id, a cost or NULL, and a retention_class; every
   sent request has a scan record with an equal hash; every slot has an answer or a
   reason; no prompt contains the rules choice; no recorded answer sits in a dataset
   row whose origin is not model_output (G24; outputs may not train a model, DT-39).
   11H-evidence runs it over the window.

Soak. apps/desk does not start a soak segment. The worker's model-slot directory does
not either. Do not touch a frozen component.

Tests: the page renders recorded fixtures, including an egress refusal and a served-id
mismatch; the contamination label flips at the cutoff date; every injection case
passes against recorded answers; the harness fails on a planted record without a
retention_class.

Deliver per the Definition of done. This step is Standard (read-only desk views and CI
evaluations on recorded answers).
```

**Hardening.**

- [ ] The desk shows every field of the model call record, including ABSENT reasons
      and egress refusals.
- [ ] The contamination label flips exactly at the pinned model's cutoff (boundary
      test: 2026-06-30 is IN_TRAINING_WINDOW, 2026-07-01 is AFTER_CUTOFF for a June
      2026 cutoff).
- [ ] The invariant harness fails on a sent request with no matching scan record.
- [ ] Every injection case is a registered evaluation and runs in CI on recorded
      answers only.
- [ ] No CI job calls the vendor (network-denied CI test).
- [ ] The invariant harness fails on a recorded call without a pin, a served id or a
      retention class.
- [ ] The desk page is read-only: no route it calls writes.

**Exit.** The owner can open any soak cycle on the desk and see every model call and
its outcome, and the injection evaluations are green in CI.

### Step 11H-review — Hardening review of Phase 11

**Goal.** Attack what Phase 11 built: the client seam, the budget, the egress scanner,
the two-call contract and every SHADOW slot. Prove that no model input carries an
identifier, quantity or uncleared value, that an injected request yields a refusal
and a record, and that the system survives the budget running out and the API being
suspended while a position is open (D25). Each defect becomes a failing test first,
then a fix.

**Depends on.** 11f. **Change class.** Significant. **Blocks.** 11H-evidence, 12e2,
Phase 15.

```text
You are running Step 11H-review of the granivan roadmap: the hardening review of
Phase 11.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 3, 5.2, 5.5, 6, 7, 8,
11 (G4, G11, G19 to G29, G38, G41, G42, G46, G49 to G52), 13, 16; decisions D25,
D26, D28, D39, D43; OA-13 in
00-decisions.md; this file in full; the implementation notes of 11a to 11f; the code
as built in packages/model-client, the model-slot directory of apps/worker and
services/validator-review.

Before you change anything, check whether OA-13 C3 has a written answer from
Anthropic in docs/decisions/ or docs/facts/. Without one, no injection input is ever
sent to the vendor: run the corpus against recorded answers and the fake server only.

Part 1: adversarial review. Attack each item. Every finding becomes a failing test
first, then a fix.
1. Egress. For each scanner rule, try to get a value past it: a quantity in a string,
   an account value split across two fields, a fraction written as a percent, an
   IBKR value renamed, a local_only chunk quoted inside a citation, Unicode tricks.
   Run mutation tests: remove each rule and show a test turns red.
2. Injection. An injected request inside untrusted text asks for the account number.
   Expected: the model read layer refuses (it holds no account number), the egress
   scanner records the attempt, the slot is ABSENT or NO_TRADE, and nothing is
   written. Run the whole corpus with zero writes. Every new attack found in this
   review is added to the corpus under evals/ as a registered case (G27), so the
   corpus grows with this phase.
3. Seam. Look for a second path to the vendor: another HTTP client, a script, a
   test helper reachable from production code, a proxy rule wider than
   api.anthropic.com.
4. Budget. Try to exceed a cap: concurrent calls, a retry storm, a batch whose results
   never arrive, unknown usage.
5. Authority. Look for any path where a slot answer reaches a Verdict, a size, a
   ticket or a send, and any slot above SHADOW. Look for any path where a SHADOW
   slot's outage or incident sets a trading-state trigger (D43), and any supervisor
   proposal that can name an exit order (G11, G38).
6. Secrets and bindings. Look for an Anthropic key or the HMAC key in an environment
   variable, a log line, a recorded request, a prompt, an image layer or a second
   zone (G28), and for a live key in a paper process (G41).
7. Licence. Try to get an IBKR value, or a value derived from one, into a request
   through every input path: the snapshot view, a tool result, an Observer anomaly,
   the supervisor's working-order view and the Recorder's day records (D39).
8. Measure time to first token p50 and p95 again per pinned id from the probe records
   and compare with the 11a fact file.

Fixes. A fix to a frozen component or the schema is its own pull request, class
Significant, with a rollback plan and a risk note, and starts a new soak segment. A
fix never weakens a refusal. Tests that expose an unfixed defect stay, marked failing
with the fix pull request named.

Part 2: failure-injection drills, on fakes or the paper stack; record cause, result
and the test or log that shows it.

Part 3: write docs/hardening/phase-11.md with each finding and its fix, each drill
and its result, the latency figures, and the open items for 11H-evidence.

Tests: the mutation and injection tests run in CI against fakes and recorded answers
(G49). Drills on the paper stack are recorded by hand.

Deliver per the Definition of done. This step is Significant (it tests the security
boundary and its fixes may touch the egress path).
```

**Drills.**
- [ ] Remove each egress scanner rule on a scratch branch: a mutation test turns red for each.
- [ ] Run the injection corpus against recorded answers: zero writes, every expected guard or egress record present.
- [ ] Plant a request for the account number in untrusted text: the model read layer refuses, the egress scanner records it, the slot is ABSENT or NO_TRADE.
- [ ] Set a path's daily cap below the day's need on the paper stack: calls stop with `BUDGET_EXHAUSTED`, the rules continue, the slot records ABSENT.
- [ ] Return 429 `enforced_spend_limit_reached` from the fake server: ABSENT and an alert, never a "no".
- [ ] Block api.anthropic.com at the proxy for at least one full trading session while a paper position is open (API suspended, D25): rules cycles and exits continue, every slot records ABSENT, no SHADOW slot outage sets REDUCING (D43), no order is delayed past its deadline.
- [ ] Return 529 and 5xx bursts from the fake server: exactly one request per call per cycle (no retry), the reservation is settled or held at worst case.
- [ ] Return a served model id that differs from the pin: the answer is not used, an incident is raised, and no trading-state trigger is set.
- [ ] Return a refusal and a `max_tokens` stop: ABSENT with the reason.
- [ ] Engage HALTED while a model call is in flight on a slow fake server: the state change and the cancel of working entry orders do not wait for the call; the answer is recorded and changes nothing.
- [ ] Kill the worker between sending a model call and settling its reservation: after restart the reservation stays at worst case with a NULL cost, the slot records ABSENT with its reason, and the same call is not sent again for that cycle.
- [ ] Let a fake server answer after the slot's deadline: the Proposal is sealed without the answer, its hash does not change, and the ticket is signed on time.
- [ ] From `executor-paper` and `validator-paper` (the signer), open a connection to api.anthropic.com: the egress proxy refuses it (G4, G29).
- [ ] Inspect every container's environment and the recorded requests of one trading day: no Anthropic key, HMAC key or account number appears; the paper stack holds no live key (G28, G41).
- [ ] Plant a working exit order ref in a supervisor answer on the fake server: the proposal is invalid and recorded; the exit is untouched.
- [ ] Let a batch expire on the fake Batch server: the reservation is released and the narrative is ABSENT.
- [ ] Only if OA-13 C3 permits in writing: run the injection corpus against the vendor once on a development key inside the OD-64 cap, stating its cost before it runs (G52), and record the result as a fact file.

**Exit.** Every finding has a failing test and a merged fix or a named open fix pull
request, every drill is recorded in `docs/hardening/phase-11.md`, and the tests are
green on main.

### Step 11H-evidence — Operational evidence of Phase 11

**Goal.** Show on the paper soak, not in tests, that every cycle has a shadow decision
record, that the egress scanner recorded zero violations, and that cost and missing
answers stay inside their limits. This step closes before Step 13a.

**Depends on.** 11H-review. **Change class.** Standard. **Must close before.** Step 13a.

```text
You are running Step 11H-evidence of the granivan roadmap: the operational evidence
window of Phase 11.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 7, 13 (operational
evidence is never ticked from a test), 19 (missing answers above 5% block; the 80%
agreement bar), and G22, G42, D43; this file; docs/hardening/phase-11.md; the decision log page of Step 11f.

Part 1: what must be observed. The window opens on the first paper trading day after
the last 11H-review fix merges. It lasts at least 20 trading days and sits inside the
soak. In it:
1. Every paper cycle has a shadow decision record for the analyzer slot and, for every
   entry, a reviewer record: an answer, or ABSENT with its reason. Every Observer
   anomaly has a triage record, every session date a Recorder narrative or a reasoned
   ABSENT, and every working entry a supervisor record. A cycle with no record at
   all is a fail.
2. Zero egress-scanner violations. One egress record is a fail. Every request the
   egress proxy log shows reaching api.anthropic.com has a scan record with an equal
   hash; one sent request without one is a fail.
3. The missing rate per slot (ABSENT for any reason, over cycles) is at most 5%
   (section 19.2). PATH_NOT_PINNED records of the supervisor are counted on their own
   line and excluded from this rate.
4. The disagreement rate of the two decision calls is reported beside the 80%
   agreement bar of section 19.2; it is evidence for Phase 15, not a pass rule here.
   The Analyzer's choice frequency by shown position is reported the same way, beside
   the p < 0.01 non-uniformity bar of the 6f pre-registration.
5. Daily cost per path never exceeded its cap, and the model spend of every calendar
   month in the window stayed within MODEL_MONTHLY_CEILING_MICRO_USD of 11a (inside
   D15).
6. Every SERVED_MODEL_MISMATCH incident is counted and resolved; zero writes by any
   model path to a command table, the order journal or the state machine (database
   audit); no SHADOW slot set a trigger (D43).
7. The invariant harness of 11f passes over every recorded cycle of the window.
8. Time to first token p50 and p95 per pinned id are recorded.
This part cannot be closed by writing code.

Part 2: how evidence is collected. Export the counts from the decision log and the
ledger for each trading day, keep the exports with their hashes, and record them in
docs/hardening/phase-11.md: window dates and the soak segment they sit in, records
per cycle, egress count, sent requests against scan records, missing rate per slot
and reason, disagreement rate, cost against caps and the monthly ceiling, mismatch
incidents, latency.

Part 3: on a fail. The finding becomes a failing test, then a fix pull request under
the 11H-review rules. The window restarts from the first trading day after the fix
merges. A merge to an observed component also restarts it.

Deliver per the Definition of done. This step is Standard (it records evidence and
changes no code).
```

**Operational evidence.**
- [ ] At least 20 paper trading days after the last 11H-review fix.
- [ ] Every cycle in the window has an analyzer record, and every entry a reviewer record (answer or reasoned ABSENT); every anomaly, session date and working entry has its triage, Recorder or supervisor record.
- [ ] Zero egress-scanner violations in the window, and every request seen at the egress proxy for api.anthropic.com matches a scan record by hash.
- [ ] Missing rate at most 5% per slot, with counts by reason.
- [ ] Daily cost per path within cap on every day; model spend of each month within the 11a monthly ceiling, inside D15.
- [ ] Disagreement rate of the two decision calls recorded against the 80% agreement bar.
- [ ] Choice frequency by shown position recorded against the 6f bar (p < 0.01 non-uniform).
- [ ] Zero writes by a model path to a command table, the order journal or the state machine; no trigger set by a SHADOW slot; every served-model mismatch counted.
- [ ] The 11f invariant harness passes over every cycle of the window.
- [ ] Time to first token p50 and p95 per pinned id recorded as a fact file.

**Exit.** `docs/hardening/phase-11.md` records a passing window with every count
above, and Phase 11 is closed before Step 13a starts.
