# Phase 0 — Foundation

> **Status: living design** — Steps 0-pre, 0a and 0b have merged (their notes are
> `docs/implementation-notes/2026-12-08-step-0-pre.md`, `2026-12-09-step-0a.md` and
> `2026-12-09-step-0b.md`); no other step of this phase has merged.

**Purpose.** Phase 0 builds a repository in which every later step can be one green pull
request. It sets up the TypeScript and Python toolchains, the repository rules that
fresh sessions read, the exact types every money path uses (canonical JSON, Money,
Quantity, ContractId, Clock), the database with its per-zone roles and a real-Postgres
test harness, the hash-chained ledger in both languages, the process skeletons with the
paper/live split declared in configuration, and the Postgres job queue. It comes first
because every order-path rule later in the roadmap (G1, G2, G6, G25, G37, G41, G48)
needs a type, a role or a table that only this phase provides. It also turns the
roadmap itself into files that can be checked: facts and decisions become one file
each, and a script fails when an id does not resolve.

**Ends when.** CI is green on `main` with lint, type check and tests in both languages;
a ledger record sealed from TypeScript and one sealed from Python verify in one chain
with both verifiers; the facts and settled decisions live as files and the roadmap id
check passes; and the paper and live process names, key paths and database names exist
in configuration and a paper process refuses any live value.

**Depends on.** Nothing. The owner actions OA-1 to OA-30 that can start on day one do so in parallel
(`00-decisions.md`, "Start on day one"). OA-6, OA-14, OA-3, OA-13, OA-5 and OA-15 have
long vendor and counsel waits and go first.

**On the critical path?** Pre-soak. Every step of every later phase depends on Phase 0,
and 0H-review blocks the money-path steps of Phase 1.

## Before you start

**Open decisions.**

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-32 | Container runtime on the Mac | Settled: Docker Desktop for Mac, see [OD-32](../../decisions/OD-32.md). The facts point to it: free for personal use and small businesses (MH-3); OrbStack needs a paid licence once the stack earns money (MH-4); Colima is flaky under `brew services` (MH-5); Apple `container` has no Compose support and does not return memory (MH-6); none starts before login (MH-7). Every image is built native `linux/arm64` (MH-1). | none: settled. Step 0a recorded the reading; Step 1i and Step 7a1 run on it. |
| OD-64 | Development model spend cap (G52) | Settled: (a) USD 50 a month for Claude, inside D15's budget, and a Jev cap of 2,000 requests a day, see [OD-64](../../decisions/OD-64.md) | none: settled. Step 0a wrote the cap as data (`deploy/dev-model-budget.yaml`). |
| OD-54 | Paper and live storage | Settled: (b) one Postgres cluster, two databases (`granivan_paper`, `granivan_live`), separate roles, separate migration runs; it can become (a), two clusters, if Step 7a2 shows memory headroom. See [OD-54](../../decisions/OD-54.md) | none: settled. Step 0c builds (b) so that (a) needs no schema change. |
| OD-43 | Job queue store | Decided: D45 (a Postgres-backed queue; Step 0f picks pg-boss or graphile-worker) | none: decided. |
| OD-36 | Shared types between the API and Swift | (a) OpenAPI generated from the Zod schemas | none: default ships. Decided by Step 1h. Step 0b only keeps every schema mappable by the Swift generator (UI-25). |
| OD-50 | Data-licence readings per (class, use) | The OD-50 default table | none in this phase. Step 0d only carries the licence class names in `payload_refs[]`; no use is cleared here. |
| OD-62 | Write every prompt now or one phase ahead | Decided by ruling: all now, with the read-as-built stop and the `NR` steps | none: decided. Step 0-pre makes the roadmap checkable. |
| OD-86 | Ledger writable status when several processes seal into one chain | Settled: one `ledger_status` row per (chain, sealing process), written only through its own SECURITY DEFINER function and updated in place, see [OD-86](../../decisions/OD-86.md) | none: settled. Step 0d builds the row and a sealer that can run as a child process; Step 0d2 reads the same row; Step 0e's readyz reads its own row on the `system` chain; Step 0H-review drills it. |
| OD-87 | The secret scanner's raw-hex Ed25519 rule | Settled: raw hex counts only next to a key-like name, plus every PEM and PKCS#8 form, see [OD-87](../../decisions/OD-87.md) | none: settled. Step 0a2 writes the pattern file and moves the RFC 8032 fixture to `tests/fixtures/secrets/`; Step 0f's logger and egress scanner inherit it. |
| OD-88 | May the worker insert trigger holds into `trading_trigger`? | Settled: the worker may INSERT a hold, never UPDATE (clear) one; desk may do neither, see [OD-88](../../decisions/OD-88.md) | none: settled. Step 0c's migration guard refuses UPDATE for desk and worker, and INSERT for desk only. |
| OD-89 | Is the live broker account number stored in `granivan_live`? | None yet: the owner answers before Step 5f writes the first live account. The Phase 0 part was ruled on 2026-12-09. | none in this phase: Step 0c keeps the `broker_account_number` column and no LIVE account row is written in Phase 0. Decide by Step 5f. |
| OD-90 | Which step retires `LIVE_BINDING_ENABLED`? | Settled: Step 7d's promoted-manifest check removes it, see [OD-90](../../decisions/OD-90.md) | none: settled. Step 0e builds the constant as specified. |
| OD-91 | How database LOGIN roles authenticate, and where their passwords live | Settled: SCRAM-SHA-256 passwords generated by the bootstrap, one secret file per role per binding (`db-<base>-<binding>`), see [OD-91](../../decisions/OD-91.md) | none: settled. Step 0c's bootstrap writes the files; Step 0e reads a database password from a secret-file path, never from a connection URL. |
| OD-92 | What gates the desk's live connection once `LIVE_BINDING_ENABLED` is gone? | Settled: the `desk` role's grants only, see [OD-92](../../decisions/OD-92.md) | none: settled. Step 0e item 2 cites it; Step 7d builds it. |
| OD-94 | Which tool applies the schema migrations? | Settled: (b) granivan's own runner over `pg`, one transaction per file, recorded in `granivan_migration`; Prisma's CLI only generates the client and drafts SQL, see [OD-94](../../decisions/OD-94.md) | none: settled. Step 0c builds the runner; Step 0c2 reads its history. |

**Owner actions.**

| OA | What | Needed by | In this phase |
| --- | --- | --- | --- |
| OA-1 to OA-30 | Every owner action | as listed in `00-decisions.md` | Start all of them on day one, in the order of "Start on day one". No Phase 0 step waits for one except on OA-30. |
| OA-10 | Hardware and a heartbeat service account | Step 1i | Not needed here. 0H-evidence measures on the CI runner; the Mac figure is taken in Step 7H-review. |
| OA-18 | Written relicence of inflect-compliance `packages/ui` | Step 8b1 | Not needed here. Phase 0 ports no file from `packages/ui`. |
| OA-19 | Create separate development keys for Claude and Jev with a monthly cap (G52, §3.3 "Model keys (development)") | Step 0a writes the cap; no Phase 0 test uses a key | The owner creates the keys in each vendor's console. They never enter CI (G49). |
| OA-30 | Protect `main`: require a pull request and the CI checks by name; block force pushes and deletion | Step 0a2 | After Step 0a's first green run, the owner turns on protection with the check names Step 0a's pull request lists. Every later Phase 0 step merges under it. |

**Facts this phase rests on.**

- MH-1: macOS 27 is the last release with Rosetta; build every image native `linux/arm64`.
- MH-3: Docker Desktop licence and autostart; Apple-GPU work runs outside containers.
- MH-4: OrbStack needs a paid licence for work that earns over USD 10,000 a year.
- MH-5: Colima is open source; `brew services` with vz is reported flaky.
- MH-6: Apple `container`: one VM per container, no Compose, keeps freed memory.
- MH-7: no surveyed Mac container runtime starts at boot without a logged-in user.
- MH-24: self-hosted runners are unsafe for a repository with secrets; artifact
  attestations on private repositories need GitHub Enterprise Cloud.
- MH-25: Compose secrets are single files mounted at `/run/secrets/<name>`, per service.
- UI-25: swift-openapi-generator maps `format: decimal` strings to `String` and `number`
  to `Double`; it supports `oneOf` with discriminators; OpenAPI 3.2 is not listed. The
  rule "no `oneOf` without a discriminator, no unbounded `anyOf`" is §4.1's, built on
  this fact; the fact itself does not say the generator refuses them.
- MK-1: XSP multiplier is USD 100, European, cash-settled, PM-settled at 1/10 of the
  official SPX close; tick 0.01 for all series only as long as SPY stays in the Penny
  Interval Program.
- MK-2: SPX monthly options are AM-settled and stop trading the business day before
  expiry. A contract type without a settlement-time field cannot tell XSP from SPX.
- MK-7: XSP, SPY, QQQ and IWM tick 0.01 at all prices; other classes follow Cboe Rule
  5.4; Penny Program membership is reviewed quarterly, so a tick table is dated data.

Unknowns this phase measures, each written as a new fact file
`docs/facts/<YYYY-MM-DD>-<slug>.md`:

- Step 0f: pg-boss against graphile-worker (licence, last release, transactional
  enqueue on the same connection as Prisma, supported Postgres versions).
- Step 0H-evidence: ledger verify time for 100,000 synthetic records on the CI runner.
- Step 0a and 0H-evidence: pull-request CI wall time at p90 (G50).

**Ported from.**

| What | From | Used in step |
| --- | --- | --- |
| Phase-file and step-prompt format; no derived status column; verification states (present, tested, run in reality) | inflect-compliance `docs/legacy-access-recertification-phases.md`; `tests/guards/recert-phases-no-derived-status.test.ts`; `docs/verification-policy.md` | 0-pre |
| Doc classes (authoritative, living, historical); notes classified by path | inflect-compliance `tests/guardrails/docs-accuracy.test.ts`, `docs/_status/doc-classification.json` (idea only: no per-file manifest, no counts header, never gate CI on prose) | 0-pre |
| Python boundary and pins; image digest pins | inflect-compliance `tests/guardrails/rag-eval-workflow-pinning.test.ts`, `tests/guardrails/runtime-image-pinning.test.ts` (swap pip locks for `uv.lock`) | 0a |
| Third-party Actions pinned by SHA; Dependabot; composite setup action; suite population pin; dated deferral markers and budget files | inflect-compliance `.github/dependabot.yml`, `.github/actions/setup-node-prisma`, `scripts/check-scan-population.mjs`, `tests/guardrails/source-scan-population.test.ts`, `tests/guardrails/agent-evals-workflow-pinning.test.ts`, `evals/inspect/budget.json` (inflect's own workflows are the counter-example for SHA pinning) | 0a |
| Skill packaging | inflect-compliance `.claude/skills/steward/SKILL.md`, `.claude/skills/VENDORED.md` (a skill holds no rule of its own) | 0a2 |
| Money discipline (reference) | inflect-compliance `src/lib/agentic/spending-authority.ts`, `tests/guards/tenant-money-formatter.test.ts`; MikeMcl/decimal.js, MIT (the TypeScript decimal candidate in `04-port-github.md`) | 0b2 |
| Repository conventions; schema rules (reference) | inflect-compliance `src/app-layer/repositories/FindingRepository.ts`, `src/app-layer/usecases/finding.ts`, `tests/unit/no-direct-prisma.test.ts`, `prisma/schema/agentic.prisma` | 0c |
| Required checks, change-class gate, PR template | inflect-compliance `.github/workflows/ci.yml`, `scripts/check-significant-change-analysis.mjs`, `.github/PULL_REQUEST_TEMPLATE.md` (new path rules; refuse an empty or "N/A" analysis) | 0a, 0a2 |
| CI security gates and their strictness ratchet | inflect-compliance `tests/guardrails/security-gate-strictness.test.ts` (drop the Next.js assertion; add `pip-audit`) | 0a |
| Secret detection from one pattern file | inflect-compliance `.secret-patterns`, `scripts/detect-secrets.sh`, `tests/guardrails/no-secrets.test.ts` (new patterns for Alpaca, IBKR, ThetaData, Jev; drop inflect skip paths) | 0a2 |
| Guard helpers | inflect-compliance `tests/helpers/repo-files.ts`, `tests/helpers/source-blocks.ts`, `tests/helpers/strict-mock.ts` (node built-ins only; lift as is) | 0a2 |
| Local ESLint plugin layout | inflect-compliance `eslint-rules/README.md`, `eslint-rules/index.js` (CommonJS `.js`, one rule per file, RuleTester test each; inflect rule bodies stay behind) | 0a2, 0b2 |
| CLAUDE.md working agreements and guard naming | inflect-compliance `CLAUDE.md` (shape only; cap at 300 lines), `tests/guards/no-epic-named-ratchets.test.ts` | 0a2 |
| RFC 8785 canonical hashing (reference only) | inflect-compliance `src/lib/audit/canonical-hash.ts` (it turns NaN and `undefined` into `null`; granivan refuses them) | 0b |
| Ed25519 signature suite | inflect-compliance `src/lib/security/signature-suite.ts` (drop ML-DSA and hybrid branches) | 0b |
| Multiplier in the type | clearfills/clearfills, Apache-2.0, `packages/risk-firewall/src/clearfills_firewall/policy.py` (idea: its 100x multiplier error is the lesson; no code) | 0b2 |
| Injected clock and relative fixture clocks | inflect-compliance `tests/guards/observation-clock-is-relative.test.ts` (idea; the `Clock` type is new) | 0b2 |
| Real-Postgres test harness | inflect-compliance `tests/setup/globalSetup.ts`, `tests/helpers/test-db-checkout.js`, `tests/helpers/resolve-test-database-url.js`, `scripts/reap-test-databases.ts` (the mechanism, not `tests/helpers/db.ts`) | 0c |
| Schema and query hygiene guards | inflect-compliance `tests/guardrails/schema-index-coverage.test.ts`, `tests/guardrails/query-shape-guardrails.test.ts` (`tenantId` becomes `account_id`; start with empty lists) | 0c2 |
| Migration safety | inflect-compliance `scripts/check-failed-migration.mjs`, `scripts/check-applied-migration-drift.mjs`, `scripts/check-fresh-db-schema-drift.mjs`, `tests/guardrails/enum-member-order-matches-migrations.test.ts` (never migrate on start) | 0c2 |
| Append-only trigger; per-role grant test | inflect-compliance `prisma/migrations/20260324010000_audit_log_immutable_trigger`, `tests/guardrails/rls-coverage.test.ts` (role setup and derived-list test only; no tenant policies) | 0c |
| Hash-chain writer, verifier, failed-append outbox | inflect-compliance `src/lib/audit/audit-writer.ts`, `src/lib/audit/verify.ts`, `scripts/verify-audit-chain.ts`, `src/lib/audit/audit-outbox.ts`, `src/lib/audit/event-schema.ts` (one paged verifier; spool id inside the hashed record; drop tenant, actor FK, erasure tolerance) | 0d, 0d2 |
| Ledger acceptance tests | inflect-compliance `tests/integration/audit-immutability.test.ts`, `tests/integration/audit-chain-stored-form-and-order.test.ts`, `tests/integration/audit-outbox-no-silent-drop.test.ts` | 0d |
| More than one chain, never amend, single writer, total order (reference) | inflect-compliance `src/lib/audit/org-audit-writer.ts`, `src/lib/audit/org-canonical-hash.ts`, `src/lib/audit/erasure-record.ts` (semantics do not apply), `tests/guards/audit-chain-order-is-total.test.ts`, `tests/guards/employee-status-single-write-seam.test.ts`; BichengWang/RL-pricing and mnemox-ai/tradememory-protocol, MIT (seal before send, hash over all fields; ideas only) | 0d |
| Crash-safe JSONL spool | TauricResearch/TradingAgents, Apache-2.0, `src/store/log.ts`, `src/store/lock.ts`, `src/store/private-file.ts` (copy with the SPDX headers and licence; add a per-line hash and schema check on read) | 0d |
| Recorder fail-stop; domain-separated, length-prefixed record hash | nautechsystems/nautilus_trader, LGPL-3.0, `crates/event_store/src/hash.rs`, `crates/event_store/src/writer/halt.rs` (idea only; no code) | 0d |
| Key-domain separation; per-process identity (reference) | inflect-compliance `src/lib/security/encryption.ts`, `src/lib/security/encryption-constants.ts`, `src/lib/auth/api-key-auth.ts`, `src/lib/auth/api-key-path-scope.ts`, `src/lib/agentic/agent-authority.ts`, `tests/guardrails/encryption-key-enforcement.test.ts` | 0e |
| Typed env per zone; boot refusal | inflect-compliance `src/env.ts`, `src/lib/security/startup-encryption-check.ts` (plain Zod and pydantic-settings; drop the 90 inflect variables) | 0e |
| Liveness and readiness probes | inflect-compliance `src/app/api/livez/route.ts`, `src/app/api/readyz/route.ts` (drop the legacy `health` route) | 0e |
| Typed errors with stable codes | inflect-compliance `src/lib/errors/types.ts` (drop the `@/env` read and compliance codes) | 0e |
| Job runner, executor registry, schedule table, runtime-wiring guard | inflect-compliance `src/lib/observability/job-runner.ts`, `src/app-layer/jobs/executor-registry.ts`, `src/app-layer/jobs/schedules.ts`, `src/app-layer/jobs/queue.ts`, `tests/guardrails/runtime-wiring-coverage.test.ts` (shapes only; no BullMQ binding, no compliance jobs) | 0f |
| Worker heartbeat by proof of work; fan-out and per-item failure isolation; schedule registration and orphan removal; retry-policy table; job trace carrier; outcome metrics; job contexts re-read at run time and per-zone import graph | inflect-compliance `src/app-layer/jobs/worker-heartbeat.ts`, `scripts/worker-healthcheck.ts`, `tests/guards/worker-heartbeat-wiring.test.ts`, `src/app-layer/jobs/drain-pages.ts`, `src/app-layer/jobs/fan-out.ts`, `src/lib/agentic/failure-isolation.ts`, `tests/guards/fan-out-bucket-matches-schedule.test.ts`, `src/app-layer/jobs/register-schedules.ts`, `tests/guards/scheduler-orphan-reconciliation.test.ts`, `src/app-layer/jobs/types.ts`, `src/lib/observability/job-trace.ts`, `src/lib/observability/instrumentation.ts`, `src/lib/observability/metrics.ts`, `src/app-layer/context-system.ts`, `tests/guards/worker-import-graph.test.ts` | 0f |
| Egress scanner and normaliser (egress half); no-raw-prompt-logging rule | inflect-compliance `src/app-layer/ai/guard/egress-scanner.ts`, `src/app-layer/ai/guard/normalize.ts`, `src/app-layer/ai/guard/patterns.ts`, `src/lib/text/invisible-chars.ts`, `tests/unit/egress-high-entropy-paths.test.ts`, `eslint-rules/rules/no-raw-prompt-logging.js` (replace the secret list and the scope globs) | 0f |
| Structured logging with redaction | inflect-compliance `src/lib/observability/logger.ts` (drop tenant enrichment) | 0f |
| Graceful shutdown with per-stage budget | inflect-compliance `src/lib/observability/shutdown.ts`, `src/lib/observability/shutdown-budget.ts`, `tests/guardrails/shutdown-budget-sanity.test.ts` | 0f |
| Mutation-proof harness | inflect-compliance `scripts/mutation-proof.ts` (add a pytest summary reader) | 0H-review |

Do not port: `src/lib/http/fetch-with-retry.ts` or any retrying HTTP helper on an order
path (G7); `src/lib/canonical-json.ts` and the `@rodnapamet/scanent-contract` package
(an outside package must not define the bytes the ledger hashes); `tests/helpers/db.ts`
(1,226 lines of compliance truncation and RLS); BullMQ and Redis code (D45), including
`src/lib/redis.ts` and its no-eviction start-up check (no Redis exists here); the
Sentry SDK of `src/lib/observability/sentry.ts` (its pinned-posture idea is read only;
the metrics and log store is Step 7f's); the `assertion-reach` ratchets; tenant and
organisation machinery (D1). Taken later, not here: the repo-canonical compose files
and zone networks (`deploy/docker-compose.prod.yml`, `deploy/check-drift.sh`) and zone
confinement behind an egress proxy (`deploy/docker-compose.harness-scanner.yml`) in
Step 7b, proved in Step 7H-review; third-party container hygiene
(`deploy/docker-compose.pipelock.yml`) with the IB Gateway container in Step 5a; the guard-coverage tests of model calls (`tests/guards/ai-guard-coverage.test.ts`)
with the first model call in Phase 10.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-64 | The Jev development request cap now has a default figure |
| OA-19 | Development model keys |
| OA-30 | Protecting `main` with the CI checks required by name |

## Steps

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

Steps 0c2 and 0d2 are split out of 0c and 0d while drafting this file (see the old-id
table under Step 0-pre). 0c keeps the databases, roles, the account seam and the test
harness; 0c2 adds the migration-safety checks and the schema and query guards. 0d stays
the TypeScript ledger core; 0d2 is the Python client and the test that one chain
carries records sealed from both languages.

Dependencies follow what each prompt reads, not only the outline: 0b2 uses the lint
plugin of 0a2; 0e reads `readLedgerWritable` of 0d. Step 0a2 and Step 0H-evidence are
Significant because they change `.github/workflows/`, which the path rule of Step 0a2
classes Significant; the outline lists both as Standard.

---

### Step 0-pre — Facts, decisions and phase files as repository files

**Goal.** The roadmap stays correct while the build runs: facts and settled decisions
are files, the step index is generated, and a script fails when a cited id does not
resolve.

**Depends on.** — · **Change class.** Standard (documentation and scripts only; no
product code, no money path, no schema) · **Open decisions.** None.

```text
You are implementing Step 0-pre of the granivan roadmap: Facts, decisions and phase files as repository files.

Read first: docs/roadmap/README.md; docs/roadmap/00-decisions.md; docs/roadmap/01-facts.md;
docs/roadmap/02-architecture.md sections 10, 11 (global rules G1 to G52) and 13 (step
format, read-as-built stop, change classes, definition of done); every file in
docs/roadmap/phases/; docs/roadmap/03-port-inflect.md and docs/roadmap/04-port-github.md.
Then check that these exist as this prompt assumes: 00-decisions.md holds tables of D,
OD and OA ids; 01-facts.md holds fact tables with an id column (MH-1, IB-17, ...) and
a "Binds" column; every phase file has a "## Steps" table with the columns Step,
Title, Depends on, Change class, Tag. If one differs, stop and report. Do not adapt
the documents to this prompt.

This step writes documentation and scripts only. It adds no product code, no package
outside scripts/roadmap/, and no CI job (Step 0a wires these scripts into CI).

1. Facts as files. Split docs/roadmap/01-facts.md into one file per fact group under
   docs/facts/ (one file per "## N." section, named docs/facts/<NN>-<slug>.md, the slug
   being the heading in lower case with spaces as hyphens, for example
   docs/facts/08-mac-host.md and docs/facts/03-options-market-rules.md). The text
   before "## 1." goes to docs/facts/00-preamble.md, and section 11, which has no
   table, is a group file like the others. Keep every fact row byte-identical. Write
   scripts/roadmap/build-facts.mjs that rebuilds docs/roadmap/01-facts.md from
   docs/facts/: the group files in name order, then every dated file
   docs/facts/<YYYY-MM-DD>-<slug>.md in date order. A dated file holds one fact: id,
   statement, confidence, source, date measured, "Binds" (step ids). Its id takes the
   prefix of the group it belongs to and the next free number (for example the next
   MH- number); the generator refuses a fact id used twice. After this step 01-facts.md
   carries a first line saying it is generated and must not be edited by hand.
   Running the generator on the new tree must reproduce 01-facts.md exactly apart from
   that first line; prove it in a test.
2. Decisions as files. Create docs/decisions/ with a README that states the rule: when
   an OD is settled, its answer is written to docs/decisions/<OD-id>.md (question,
   answer, who decided, date, the D id if one was issued, the steps it binds), and its
   row in 00-decisions.md reads "settled, see file". Move no OD in this step; OD-43 is
   decided as D45 and OD-62 by ruling, and they keep their rows as they are.
3. Step index. Write scripts/roadmap/build-step-index.mjs. It reads the "## Steps"
   table of every phase file and writes docs/roadmap/05-step-index.md: one row per
   step with phase, id, title, depends on, change class, tag. It refuses a duplicate
   step id, a dependency on an id that no phase defines, and a dependency cycle, each
   with a message naming the id. The index has no Status column and none may be added
   (status is derived from merged pull requests, never stored beside its source).
4. Roadmap id check. Write scripts/roadmap/check-ids.mjs. It scans every file under
   docs/roadmap/, docs/facts/ and docs/decisions/ for D, OD, OA and G ids, fact ids
   and step ids, and fails when one does not resolve to a definition. D, OD, OA and
   fact ids are defined in 00-decisions.md and the fact tables; G ids in
   02-architecture.md section 11. A step id is recognised only in backticks, after the
   word "Step" or "Steps", or in a "Depends on" or "Binds" cell, so that text such as
   "24h" is never read as a step id; write the recognition rule at the top of the
   script. The phase-shape placeholders of 02-architecture.md section 13.1 (NR, Na,
   Nb, NH-review, NH-evidence) are not step ids. Step ids resolve against
   05-step-index.md. Version-1 step ids are allowed only inside 03-port-inflect.md,
   04-port-github.md, docs/roadmap/port-inflect/, the "Old step ids" section of
   docs/roadmap/README.md, and the old-id table and its re-mapping paragraph in
   docs/roadmap/phases/phase-00-foundation.md, and only when the old-id table maps
   them; anywhere else an old id is an error. The "Binds"
   column of every fact must resolve to current step ids, or to a D or OD id (some
   rows bind a decision, for example MH-24 binds OD-33 and D19). The Binds cells were
   rewritten to current ids before this step. If the check still finds a version-1 id
   in one, rewrite it in a second commit, after the commit that proves the
   byte-identical split of item 1: change only the Binds cells, using the re-mapping
   notes under the table below, and list every changed cell (fact id, old value, new
   value) in the implementation note. The round-trip test then compares against the
   rewritten sheet. No other cell of a fact row may change in this step.
5. Doc classes. Write docs/_status/doc-classes.md listing three classes: authoritative
   (true today; the default), living (a design partly built; carries the "Status:
   living design" banner) and historical (a record of a moment). Files under
   docs/implementation-notes/ are historical by path and get no entry. Phase files are
   living. Do not build a per-file JSON manifest and do not store counts.
6. Copy the old-id to new-id table below into docs/roadmap/README.md under a heading
   "Old step ids", unchanged, so the id check has one source for it.

Scripts use Node built-ins only (no npm install), run with `node scripts/roadmap/<name>.mjs`,
and exit non-zero with one line per problem.

If the id check finds unresolved ids in the real tree (other than the Binds cells of
item 4), do not loosen the check and do not rewrite phase-file content to make it pass:
list each id with its file and line in the pull request, and stop and report.

Global rules that bind this step: G34 (one step, one pull request, one session), G35
(each check is named for what it protects), G36 (tests prove behaviour, not text).

Tests (node --test, under scripts/roadmap/test/): the facts round trip is exact; the
index generator refuses a duplicate id, an unknown dependency and a cycle, each on a
fixture; the id check fails on a fixture citing an unknown OD, an unknown fact id and a
version-1 step id outside the port documents, does not read "24h" in prose as a step
id, and passes on the real tree; a duplicate fact id is refused; a phase fixture with a
Status column is refused.

Deliver per the Definition of done. This step is Standard (documentation and scripts;
no product code, no schema, no money path).
```

**Old step id to new step id.** Copy into `docs/roadmap/README.md` in item 6.

| Version 1 | Version 2 | What changed |
| --- | --- | --- |
| (none) | 0-pre | New. Facts and decisions become files; the step-index generator and the roadmap id check are added. |
| (none) | 1R … 19R | New. One re-baseline step opens each phase from Phase 1 on. |
| 0a | 0a, 0a2 | Split: monorepo and toolchains / repository rules, guard helpers and CLAUDE.md. OD-32 stays in 0a. |
| 0b | 0b, 0b2 | Split: canonical JSON and the schema pipeline / money, quantity, contract id, clock and display vectors. |
| 0c | 0c, 0c2 | Split while drafting the Phase 0 file: database, roles, account seam and test harness / migration safety and schema hygiene guards. |
| 0d | 0d, 0d2 | Split while drafting the Phase 0 file: TypeScript ledger core / Python ledger client and the cross-language chain. |
| 0e (key generation) | 1d, 7c | Moved: the paper signing key is made in 1d; the live key and key custody in 7c. |
| 0e (compose zone networks) | 7b | Moved. |
| 0f (job queues) | 0f | Scope changed: a Postgres-backed queue (D45). |
| 0H | 0H-review, 0H-evidence | Split. The "20 consecutive green merges" criterion moved to 2H-evidence. |
| 1b | 1b, 1b2 | Split: alpaca-read / alpaca-orders. |
| 1e | 1e, 1e2 | Split: executor send path / reconciler v0. |
| 1g | 1g, 1g2 | Split: scheduler, ladders and trading state / exits v0 through ExitIntent. |
| 2d (exchange calendar) | 1g0 | Moved: the versioned session table is built in Phase 1. 2d keeps settlement, ticks, strikes, fees and corporate actions. |
| 1h | 1h | Renamed "View API v0 and desk v0". OpenAPI generation, the error envelope and the SSE ledger tail moved here from 8a. |
| (none) | 1a2, 1i | New: dev stack; minimal host. |
| 7a (operator account, runtime at login, sleep, time sync) | 1i, 7a1 | Moved: the minimum in 1i; hardening in 7a1. |
| 1H | 1H-review, 1H-evidence | Split. |
| 2c | 2c, 2c2 | Split: XSP coverage and cost report (before the soak) / full history ingest and cleaning (during the soak). |
| 2f | 10a0 | Moved to Phase 10: "Model read layer and model-view schema". |
| 2H | 2H-review, 2H-evidence | Split. |
| 3d | 3d, 3d2 | Split: event loop and expiry settlement / fill model, fees and parity test. Both now run during the soak. |
| 3e, 3f | 3e, 3f | Now run during the soak. |
| (none) | 3g | New: the edge verdict (D42). |
| 3H | 3H-review, 3H-evidence | Split. |
| 4b | 4b, 4b2 | Split: envelope and counters / market and order limits, meters. |
| 4d (IBKR WhatIf gate) | 5c | Moved. 4d keeps the preview interface, the Alpaca rule and the fake preview. |
| 4g (key rotation) | 13d | Moved. |
| 8g (passkey and verifier core) | 4h | Moved: owner signing v0 lands in Phase 4. 8g keeps sessions and device management. |
| (none) | 4i | New: GATE model slots in `validator-review`. |
| 4H | 4H-review, 4H-evidence | Split. |
| (none) | 5a0 | New: IBKR paper XSP probe; runs during Phase 2. |
| 5e | 5e, 5e2 | Split: entry supervision / exit supervision. |
| 5H | 5H-review, 5H-evidence | Split. |
| 6a (RFC 3161 timestamp) | 13d | Moved (OD-19). 6a keeps Merkle roots and the verifier. |
| 6d | 6d, 6d2 | Split: fees, lots, realised and unrealised / FX, tax export, statement reconciliation, retention table. |
| (none) | 6h, 6i | New: licence purge; data-use and licence register. |
| 6H | 6H-review, 6H-evidence | Split. |
| 7a | 7a1, 7a2 | Split: host power, login and restart routine / resource budget. |
| 7H | 7H-review, 7H-evidence | Split. The soak starts when 7H-evidence closes. |
| 8a (OpenAPI machinery) | 1h | Moved. 8a is now API v1 completion and the SSE rules. |
| 8b | 8b1, 8b2, 8b3 | Split: fork of the UI package and tokens / shells and navigation / DataTable subset and overlays. |
| (none) | 8f2 | New: owner order form (D52). |
| 8H | 8H-review, 8H-evidence | Split. |
| 9e | 9c | Merged: HALT and FLATTEN from the phone join the approvals step. |
| 9H | 9H-review, 9H-evidence | Split. Phase 9 leaves the critical path (D48). |
| (none) | 10f | New: version bridge. |
| 10H | 10H-review, 10H-evidence | Split. |
| 11e | 11e, 11e2, 11e3 | Split: Observer triage / Recorder nightly / execution supervisor. |
| 11H | 11H-review, 11H-evidence | Split. |
| 12c | 12c, 12c2 | Split: chunking / local embeddings and index. |
| 12f | 12f | Moved in time: built after Phase 13 (OD-25); tag post-live. |
| (none) | 12h | New: library ablation. |
| 12H | 12H-review, 12H-evidence | Split. |
| 13H | 13H-review, 13H-evidence | Split. |
| (none) | 14b0 | New: classical baselines on the same labels. |
| 14H | 14H-review, 14H-evidence | Split. |
| 15a | 6f, 15a | The promotion test is written and hashed in 6f. 15a only confirms it and may only tighten it. |
| 15c | 15c, 15d | Split by D44: Tier A (SELECT under APPROVE_EACH) / Tier B (SELECT under AUTOMATIC). |
| 15c (demotion rule) | 15e | Moved: demotion, review dates and the drill. |
| 15H | 15H-review, 15H-evidence | Split. |
| 16H, 17H, 18H | NH-review, NH-evidence | Split. |
| 19a, 19b | 19a | Merged. |
| 19H | 19H-review, 19H-evidence | Split. |
| 3d | 3d0, 3d | Split while the phase file was written: validator backtest instance / simulator: event loop and expiry settlement. |
| 5a | 5a, 5a2 | Split while the phase file was written: IB Gateway on the Mac / gateway restart window and weekly login. |
| 5c | 5c, 5c2 | Split while the phase file was written: IBKR order service / IBKR WhatIf gate. |
| 6f | 6f, 6f2 | Split while the phase file was written: cohorts and the pre-registered tests / the registered test engine. |
| 7d | 7d, 7d2 | Split while the phase file was written: releases: signed images, the manifest and the G31 check / releases: updater, promotion and rollback. |
| 7f | 7f, 7f2 | Split while the phase file was written: heartbeat, PAGE path and disk actions / notifier, DIGEST and runbooks. |
| 9a | 9a, 9a2 | Split while the phase file was written: project and API client / keys, enrolment and sessions. |
| 12a | 12a, 12a2 | Split while the phase file was written: upload, storage and the document record / antivirus scan and admission. |
| 12b | 12b, 12b2 | Split while the phase file was written: local parsing and page accounting / parser bake-off (OD-22, OD-24). |
| 12e | 12e, 12e2 | Split while the phase file was written: retrieval core / retrieval in the model calls. |
| 13c | 13c, 13c2 | Split while the phase file was written: fill calibration and live cost reconciliation / APPROVE_EACH to AUTOMATIC. |
| 13d | 13d, 13d2, 13d3 | Split while the phase file was written: live operations: routines, weekly review and monitors / live ticket key rotation / RFC 3161 anchor of the daily Merkle root. |
| 14c | 14c, 14c2 | Split while the phase file was written: local System 1 training / local System 1 serving in SHADOW. |
| 15a | 15a, 15a2 | Split while the phase file was written: confirm the registered tests / review job and verdict records. |
| 15b | 15b, 15b2 | Split while the phase file was written: SHADOW to VETO for System 1 / blind sample for VETO questions. |
| 16a | 16a, 16a2, 16a3 | Split while the phase file was written: scope and facts / american pricing with QuantLib / single-stock instruments and data. |
| 16b | 16b, 16b2, 16b3 | Split while the phase file was written: strategy: wheel structures and the assignment state / order path for the wheel / the wheel rules twin. |
| 16d | 16d0, 16d, 16d2 | Split while the phase file was written: simulator: American exercise, assignment and dividends / backtest, paper, promotion gate / live promotion at one lot. |
| 17a | 17a, 17a2 | Split while the phase file was written: probes and facts / alpaca margin gate and the shared order meter. |
| 17c | 17c, 17c2 | Split while the phase file was written: venue routing rules / paper dwell gate and promotion to live. |
| 18a | 18a, 18a2, 18a3 | Split while the phase file was written: facts and 0DTE scope in the Mandate and the Validator / latency instrumentation, latency report and the probe strategy / the first paper latency sample and the proposed budget. |
| 18b | 18b, 18b2, 18b3 | Split while the phase file was written: intraday pricer with second-resolution time / the 0DTE exit loop in the worker / executor side: fast exit pickup, 0DTE exit ladder, dead-man exit. |
| 18c | 18c, 18c2 | Split while the phase file was written: strategy: the XSP 0DTE rules twin v1 / registered backtest, edge verdict and paper start. |
| (none) | 8f3 | New: the stage-1 brakes and the go record, merged before the final soak segment (OD-65). |

Facts sheet "Binds" re-mapping for ids that no longer exist: `1b` binds 1b and 1b2;
`1e` binds 1e and 1e2; `1g` binds 1g0, 1g and 1g2; `2f` binds 10a0; the `4d` fact on
IBKR WhatIf (IB-15) binds 5c; `6a` OD-19 binds 13d; `7a` binds 1i, 7a1 and 7a2; `8b`
binds 8b1 to 8b3; `9e` binds 9c; `11e` binds 11e to 11e3; `12c` binds 12c and 12c2;
`0d` binds 0d and 0d2; `NH` binds NH-review (drills, probes) or NH-evidence (run
windows). Facts whose content moved to a split sibling: `4b` facts on order meters and
OER (IB-17, MK-20, AL-20, DT-11) bind 4b2; `2d` calendar facts (MK-8, MK-24) bind
1g0; `3d` fill facts (MK-21) bind 3d2.

**Hardening.**

- [ ] Running `build-facts.mjs` twice in a row gives the same bytes (idempotent).
- [ ] The facts round trip reproduces the old sheet exactly; no fact row changed in the split.
- [ ] The only cells changed after the split are "Binds" cells, each listed in the implementation note; a fixture that changes a statement or a source cell is caught by the round-trip test.
- [ ] The id check fails on a fixture citing an id that does not exist, and passes on the real tree.
- [ ] A number with a unit in prose ("24h") is not read as a step id; a fact id used twice is refused.
- [ ] The step-index generator refuses a cycle and an unknown dependency on fixtures.
- [ ] No Status column exists in `05-step-index.md` or any phase file, and a fixture with one is refused.

**Exit.** The facts, decision and index generators and the id check run green locally
on the real roadmap; CI wiring is left to Step 0a.

---

### Step 0a — Monorepo and toolchains

**Goal.** One repository that builds, lints, type-checks and tests TypeScript and
Python in CI, with exact pins and no vendor call.

**Depends on.** 0-pre · **Change class.** Standard (tooling and CI; no money path, no
schema, no security boundary) · **Open decisions.** OD-32 (default may ship), OD-64
(default may ship).

```text
You are implementing Step 0a of the granivan roadmap: Monorepo and toolchains.

Read first: docs/roadmap/02-architecture.md sections 10 (repository layout), 11 (G33,
G34, G49, G50, G51, G52) and 13; docs/roadmap/00-decisions.md rows OD-32, OD-64, D15;
docs/facts/08-mac-host.md (facts MH-1, MH-3 to MH-7); scripts/roadmap/ from Step 0-pre.
Then check that these exist as this prompt assumes: scripts/roadmap/build-facts.mjs,
build-step-index.mjs and check-ids.mjs run green on the tree. If one differs, stop
and report.

1. Layout. Create the directories of section 10: apps/desk, apps/worker,
   services/validator, services/validator-review, services/executor, services/notifier,
   packages/core, packages/ledger, packages/ui (empty, with a README saying it waits
   for OA-18 and Step 8b1), py/quant, py/broker_ibkr, py/broker_alpaca, py/collector,
   py/library, ios (README only), deploy, evals, docs. Add py/core (Python package
   granivan_core) for the Python halves of packages/core and packages/ledger; record
   this addition to section 10 in the implementation note. Each TS package has a
   placeholder module and one test; each Python package has a placeholder module and
   one test. No product code.
2. TypeScript. One Node LTS version pinned in .nvmrc and package.json "engines". npm
   workspaces. TypeScript strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes.
   ESLint flat config. Jest with ts-jest or SWC (pick one, record why).
3. Python. Python 3.12. One uv workspace over py/* with one uv.lock. ruff (lint and
   format), pyright strict, pytest. One Dockerfile per Python service, built FROM
   python:3.12-slim pinned by digest for linux/arm64 (MH-1). Write a guard test that
   every direct dependency pin in every pyproject equals the version in uv.lock, and
   that every Dockerfile base image carries an @sha256 digest.
4. Exact pins (G33). Every npm dependency exact (no ^ or ~); a guard test fails on a
   range. npm audit at moderate and above and pip-audit run in CI and block. A guard
   test pins the strictness of both gates so they cannot be lowered silently. Every
   third-party GitHub Action in a workflow is pinned by its full commit SHA, never a
   tag or a branch; a guard fails on a `uses:` line without a 40-character SHA.
   Dependabot (.github/dependabot.yml) covers npm, pip (uv), Docker and
   github-actions; it opens pull requests only, and the path rule of Step 0a2 classes
   a bump under a money-path directory Significant.
5. CI (.github/workflows/ci.yml), triggered on pull_request and push to main: jobs
   lint, typecheck, test-ts, test-py, roadmap (runs the three 0-pre scripts; any drift
   in 01-facts.md or 05-step-index.md fails). Required checks are listed by name in a
   guard test so a removed job fails CI; a required check that never ran counts as
   failed, never as passed. A failed run on main opens an issue (a small workflow on
   the main-branch run, after inflect-compliance
   .github/workflows/main-ci-failure-notice.yml). The pull request lists the exact
   check names the owner is to require when protecting main (OA-30); do not ask the
   owner to require a check before it has run once.
6. G49: CI never calls a broker, a data vendor or a model vendor. Enforce it twice:
   (a) the Jest and pytest setups refuse every outbound socket that is not loopback or
   the CI database service that Step 0c adds (a test proves that a connection attempt
   to a vendor host, for example api.alpaca.markets, is refused by the guard itself,
   with the guard's own error, before any DNS lookup; the test must not depend on the
   runner's DNS failing); (b) a guard test fails if any workflow triggered by pull_request
   references a secret whose name matches a vendor pattern (ALPACA, IBKR, IB_, THETA,
   ANTHROPIC, CLAUDE, JEV).
7. G50: pull-request CI at most 15 minutes at p90. Add a scheduled weekly workflow
   that reads the last 7 days of pull-request runs through the GitHub API (this job
   may use the GitHub token; GitHub is not a vendor under G49) and writes the p50 and
   p90 wall times to its summary. Put the reading in a script
   (scripts/ci/ci-wall-time.mjs) that the workflow calls, give the workflow a
   workflow_dispatch trigger too, and run the script once from this branch with the
   gh CLI token: the repository is new, so the first figure covers fewer than 7 days;
   record it as a fact file with the number of runs it covers. Step 0H-evidence reads
   a full week.
8. G51: tests/quarantine.json lists quarantined tests: name, issue link, expiry date
   at most 14 days after the entry date. Jest and pytest read it and skip only listed
   names. A guard test fails on an expired entry, a missing issue link, an expiry past
   14 days, or any entry under services/executor, services/validator, packages/ledger,
   py/broker_ibkr or py/broker_alpaca. The same dated-marker rule applies to any other
   deferred check: a deferral carries a date that a guard parses and fails after it.
   Suite population pin: each test job asserts that it ran a non-empty, expected set
   of test files, so a job that silently runs zero tests fails.
9. OD-32: write docs/decisions/OD-32.md with the default read from the facts: Docker
   Desktop (free for this use, MH-3; OrbStack paid once the stack earns, MH-4; Colima
   flaky under brew services, MH-5; Apple container has no Compose, MH-6; none starts
   before login, MH-7, which Step 1i handles). Mark it "default applied, owner may
   still answer". A default applied is not a settled OD: leave the OD-32 row in
   00-decisions.md as it is. Nothing in this step depends on the runtime.
10. OD-64 and G52: write the development model spend cap as data in
    deploy/dev-model-budget.yaml (Claude: USD 50 a month, written as a decimal string
    with its currency; Jev: a request cap a month; both required keys, no code
    default). The cap sits inside D15's operating budget (OD-64 default (a)); the file
    says so in a comment, and the development keys are separate from every
    production key (G52). OD-64's default gives the Jev cap as 2,000 requests a day; use
    the owner's figure instead if docs/decisions/OD-64.md holds one. Do not leave the
    key out to make the file load. The keys themselves are made by the owner
    and never stored in the repository or in CI. The enforcing budget code is built
    with the production budget code later; this step only stores the cap and a test
    that a missing key fails the loader.

Out of scope: secret scanning, the licence allowlist and CLAUDE.md (Step 0a2);
schemas and money types (0b, 0b2); the database (0c).

Ported from inflect-compliance (read, adapt, do not copy blindly):
tests/guardrails/rag-eval-workflow-pinning.test.ts (swap pip locks for uv.lock),
tests/guardrails/runtime-image-pinning.test.ts, tests/guardrails/security-gate-strictness.test.ts
(drop the Next.js assertion; add pip-audit), the required-check list of
.github/workflows/ci.yml, .github/dependabot.yml (add pip and Docker),
.github/actions/setup-node-prisma (reference for one composite setup action),
scripts/check-scan-population.mjs and tests/guardrails/source-scan-population.test.ts
(the population pin; jest.thresholds.json is reference only),
tests/guardrails/agent-evals-workflow-pinning.test.ts and evals/inspect/budget.json
(the dated-deferral and budget-file idea; write the guard for the invariant, G35).
Port nothing that calls a vendor.

Tests: every guard in items 3, 4, 5, 6, 8 and 10 has a planted failure that turns it
red (a range pin, an unpinned base image, a vendor secret in a pull_request workflow,
an expired quarantine entry, a quarantined money-path test, an Action pinned by tag,
a test job that ran zero files). CI is green on the
branch and its wall time is recorded.

Deliver per the Definition of done. This step is Standard (tooling and CI only; no
money path, schema or security boundary).
```

**Hardening.**

- [ ] A range pin in any `package.json` fails CI.
- [ ] A `pyproject.toml` pin that differs from `uv.lock` fails CI.
- [ ] A Dockerfile base image without a digest fails CI.
- [ ] An outbound connection to a non-loopback host inside Jest and inside pytest fails the test.
- [ ] A vendor-named secret in a `pull_request` workflow fails CI.
- [ ] An expired quarantine entry and a quarantined money-path test each fail CI.
- [ ] Removing a required job from `ci.yml` fails the required-check guard.
- [ ] `npm audit` and `pip-audit` block, and lowering their level fails the strictness guard.
- [ ] A third-party Action pinned by tag or branch, not by commit SHA, fails CI.
- [ ] A test job that runs zero test files, or fewer than its pinned population, fails CI.
- [ ] `deploy/dev-model-budget.yaml` without the Claude or the Jev cap fails the loader (OD-64, G52).
- [ ] The roadmap job fails when `01-facts.md` or `05-step-index.md` is edited by hand.
- [ ] The CI-time script runs once from the branch and its p90, with the number of runs it covers, is recorded as a fact file; the weekly workflow calls the same script.

**Exit.** CI on `main` runs lint, type check, both test suites and the roadmap check,
green, with no vendor reachable from a pull-request run.

---

### Step 0a2 — Repository rules, guard helpers and CLAUDE.md

**Goal.** Fresh sessions find the rules where they apply, secrets and wrong licences
cannot enter the repository, and later guards have one way to read the source tree.

**Depends on.** 0a · **Change class.** Significant (no money path and no schema, but it
changes `.github/workflows/`, `.secret-patterns`, `deploy/` and `packages/core` (the
fixture move of item 1), which its own path rule classes Significant: the secret scan
and the CI gates are security boundaries) · **Open decisions.** None (OD-87 settled).

```text
You are implementing Step 0a2 of the granivan roadmap: Repository rules, guard helpers and CLAUDE.md.

Read first: docs/roadmap/02-architecture.md sections 10, 11 (all G rules, especially
G28, G33, G35, G36) and 13.5; docs/roadmap/04-port-github.md (the repository list for
the similarity scan); docs/facts/08-mac-host.md fact MH-24; docs/roadmap/00-decisions.md
row OD-87. Then check that these exist as this prompt assumes: the workspace layout of
Step 0a, its CI jobs, tests/quarantine.json, and the RFC 8032 fixture of Step 0b,
packages/core/src/fixtures/rfc8032-ed25519.json, read by
packages/core/src/ed25519.test.ts. If one differs, stop and report.

1. Secret scanning from one pattern file, .secret-patterns. Patterns for Alpaca keys,
   IBKR usernames and account-number shapes, ThetaData, Anthropic and Jev keys, Ed25519
   private keys (every PEM and PKCS#8 form, and raw hex only next to a key-like name
   such as private_key, seed or secret: OD-87), APNs .p8 files and generic high-entropy
   assignments. A shared vector file proves no hit on SHA-256 values, content ids,
   public keys or signatures, and the RFC 8032 fixture moves from
   packages/core/src/fixtures/ to tests/fixtures/secrets/ (update
   packages/core/src/ed25519.test.ts, which reads it). The same file feeds a
   pre-commit hook (scripts/detect-secrets.sh, staged files with --diff-filter=ACMR)
   and a CI guard over every file git lists.
   Carve-outs: an inline "pragma: allowlist secret" on one line, and fixtures under
   tests/fixtures/secrets/. No other skip list.
2. Licence allowlist. deploy/licence-allowlist.yaml lists permitted SPDX ids
   (MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, PSF-2.0, MPL-2.0 as a
   dependency only). A CI check reads every installed npm and Python dependency and
   fails on an unlisted or unknown licence. An exception is an entry with package,
   version, licence, reason. G33.
3. Similarity scan (G33). Write deploy/similarity-sources.yaml: one entry (repository,
   licence, commit sha) for every repository in 04-port-github.md whose licence
   column reads GPL, AGPL, LGPL or no licence. 04-port-github.md names no commits:
   pin each to the default-branch commit you read when writing the file. The file
   also holds the token-run length that counts as a hit, a required key; state the
   value you chose and why in the implementation note. A scheduled weekly workflow
   (not on pull requests) clones those repositories at the pinned commits and
   reports any file in this repository that shares a token run of at least that
   length with one of them. It reports; a hit becomes an issue. It holds no vendor
   secret. Give it a workflow_dispatch trigger and run it once after merge.
4. Root CLAUDE.md: the G-rule index (one line per G1 to G52 with the guard or lint rule
   that enforces it, or "not yet enforced, Step <id>"), the working agreements (one
   step, one pull request, one session; read as built; merge every green pull request,
   a Significant change carries a rollback plan and a risk assessment), and the
   commands. A guard test fails when it passes 300 lines. Nested CLAUDE.md files in
   services/executor, services/validator, packages/ledger, packages/core,
   py/broker_ibkr and py/broker_alpaca, each naming the G rules that bind that
   directory. A new rule goes into the file of the directory it binds.
5. Skills under .claude/skills/: granivan-step (how to run one step: read the prompt,
   read as built, stop on a difference, one pull request, the Definition of done) and
   why-no-trade (how to read one cycle's records; it says plainly that the records do
   not exist until Phase 1 and lists the record types it will read).
6. Pull-request template with the change class, the hardening checklist (each item
   ticked beside its proof), and, for a Significant change, a rollback plan and a risk
   assessment. A CI check fails a Significant pull request whose rollback plan or risk
   assessment is empty or reads "N/A". Significant is decided by path: any change
   under services/validator, services/executor, packages/core, packages/ledger,
   py/broker_*, py/quant, apps/worker (G42 makes it soak-frozen outside its
   model-slot directory; until that directory exists, all of apps/worker counts),
   prisma/ (migrations), deploy/, .github/workflows/ and .secret-patterns (the last
   two are security boundaries: the CI gates and the secret scan). The path rule only
   forces the class up; an author may always mark a change Significant.
7. Guard helpers under tests/helpers/: repo-files (the file population from
   `git ls-files --cached --others --exclude-standard`, never a directory walk),
   source-blocks (declarationOf, functionBodyOf: read one declaration, never slice
   between two names or by byte offset) and strict-mock (a mock that throws on any
   call not set up). The same population helper for pytest in py/core.
8. Lint plugin. eslint-rules/ as a local plugin registered as "local", CommonJS .js,
   one rule per file, a RuleTester test beside each. First rule:
   local/no-retrying-http, which refuses importing or defining a retrying HTTP helper
   under services/executor, services/validator and packages/core (G7). A guard test
   fails when a test directory reads the repository root with a directory walk.
9. CI runners (MH-24). Every workflow runs on GitHub-hosted runners. A guard fails on
   any `runs-on` value that names a self-hosted runner or a runner label not on a
   short allowlist of GitHub-hosted labels.

G35: name every guard for the invariant it protects, never for a step. G36: every
guard has a planted failure that turns it red.

Ported from inflect-compliance: .secret-patterns, scripts/detect-secrets.sh,
tests/guardrails/no-secrets.test.ts (new patterns, inflect skip paths dropped);
tests/helpers/repo-files.ts, source-blocks.ts, strict-mock.ts (as is);
eslint-rules/README.md and index.js layout (inflect rule bodies stay behind);
scripts/check-significant-change-analysis.mjs and .github/PULL_REQUEST_TEMPLATE.md
(new path rules); the shape of CLAUDE.md, never its text;
.claude/skills/steward/SKILL.md and .claude/skills/VENDORED.md (reference for skill
packaging: a skill holds no rule of its own, it points at the G rule or CLAUDE.md
line; vendored skill text is pinned by commit and hash and checked in CI).

Tests: a planted fake key in each pattern family is caught by the hook and by CI; a
dependency with GPL-3.0 fails the licence check; CLAUDE.md at 301 lines fails; a
Significant pull-request body with "N/A" fails; a change under apps/worker with an
empty rollback plan fails; a planted `runs-on: self-hosted` fails; repo-files ignores
a file git ignores; RuleTester cases for local/no-retrying-http.

Rollback plan and risk note: the Significant-change check of item 6 runs on this pull
request too, so its body carries both. Rollback is a revert. Risks to state: a secret
pattern so broad that people learn to bypass the hook, and a path rule that misses a
money-path directory.

Deliver per the Definition of done. This step is Significant (repository rules, the
secret scan and CI gates; no money path, no schema).
```

**Hardening.**

- [ ] A planted key of each pattern family is caught by the pre-commit hook and by the CI guard.
- [ ] The shared vector file of SHA-256 values, content ids, public keys and signatures gives no hit (OD-87).
- [ ] A renamed file carrying a secret is still scanned.
- [ ] An unlisted dependency licence fails CI.
- [ ] The similarity scan runs only on a schedule and holds no vendor secret.
- [ ] Root `CLAUDE.md` over 300 lines fails CI.
- [ ] Every G id from G1 to G52 appears exactly once in the root index.
- [ ] A Significant pull request with an empty or "N/A" rollback plan fails CI.
- [ ] A change under `apps/worker`, `.github/workflows/` or `.secret-patterns` is classed Significant by path.
- [ ] A workflow with a self-hosted runner fails CI (MH-24).
- [ ] `repo-files` returns the git population and skips ignored and untracked-ignored files.
- [ ] `local/no-retrying-http` refuses a retrying helper under `services/executor`.

**Exit.** Secret scanning, licence check, the CLAUDE.md cap, the Significant-change
check and the guard helpers are green on `main`; the similarity scan has run once.

---

### Step 0b — Canonical JSON, content ids and the schema pipeline

**Goal.** TypeScript and Python produce the same bytes and the same SHA-256 id for
every hashed object, and every schema is written once.

**Depends on.** 0a · **Change class.** Significant (it defines the bytes the ticket,
the journal and the ledger will hash; `packages/core` is soak-frozen, G42) · **Open
decisions.** OD-36 (default may ship; decided in Step 1h; this step only keeps schemas
mappable).

```text
You are implementing Step 0b of the granivan roadmap: Canonical JSON, content ids and the schema pipeline.

Read first: docs/roadmap/02-architecture.md section 4.1 (hashed objects and decimal
strings), section 11 (G1, G33, G35, G36), section 13.6 (packages/core tests);
docs/roadmap/00-decisions.md row OD-36; fact UI-25 in docs/facts/09-desk-ui.md. Then check that
these exist as this prompt assumes: packages/core and py/core (package granivan_core)
from Step 0a with their test runners. Step 0a2 may run in parallel with this step: if
its guard helpers are merged, use them; if not, do not write your own copy. If one
differs, stop and report.

1. Canonical JSON (RFC 8785) in packages/core (canonicalJson(value): Uint8Array) and in
   py/core (canonical_json(value) -> bytes). Rules on top of RFC 8785:
   - Refuse, with a typed error and code CANONICAL_VALUE_REFUSED, any NaN, Infinity,
     -0, undefined, function, symbol, BigInt, Date, Map or Set, and in Python any
     float, Decimal, datetime, tuple or set. Never turn one into null.
   - Refuse a string holding a lone surrogate (an unpaired UTF-16 code unit in
     TypeScript, an unpaired surrogate code point in Python). UTF-8 encoding would turn
     it into U+FFFD, so two different strings would get one hash.
   - In Python, bool is a subclass of int: check bool before int, so True is written
     `true` and never `1`. A vector pins it.
   - JSON numbers are allowed only for integers with |n| < 2^53 (counts and enum
     codes). Anything else is refused.
   - Money, prices, quantities, rates and implied volatility are JSON strings matching
     -?(0|[1-9][0-9]*)(\.[0-9]+)? with no exponent, no leading plus and no trailing
     dot. A negative zero ("-0", "-0.00") is refused: it would give a second id for the
     value zero. The scale is fixed per type (Step 0b2 defines the types); this step
     provides the string grammar and its validator.
   - Keys sorted by UTF-16 code units in both languages; a test pins a pair of keys
     where UTF-16 and code-point order differ.
2. Content ids: contentId(domain, value) = SHA-256 over a domain tag, a zero byte and
   the canonical bytes, written as lowercase hex. The domain tag is a fixed string per
   object kind (for example "granivan.proposal/1"), so two kinds can never share an
   id. The tag "granivan.ledger-record/1" is reserved for the ledger record hash of
   Step 0d, which is built differently (length-prefixed fields); contentId refuses it.
   Both languages.
3. Golden vectors in evals/canonical/vectors.json: input JSON text, expected canonical
   bytes (hex), expected id per domain, and refused inputs with their code. At least
   40 vectors, including: a decimal whose float form differs from its decimal form
   (for example "0.1" plus "0.2" stored as "0.3", never 0.30000000000000004); a
   number at 2^53 - 1 (accepted) and 2^53 (refused); nested empty objects and arrays;
   non-ASCII keys; escaped control characters. Both test suites read the same file.
4. Ed25519 signature suite in packages/core: sign(privateKey, bytes) and
   verify(publicKey, bytes, signature) -> boolean. verify never throws: a wrong
   length key (not 32 bytes) or signature (not 64 bytes), a malformed input or any
   library error returns false. Test with the RFC 8032 section 7.1 vectors. No key is
   generated or stored in this step (paper key in Step 1d, live key in Step 7c).
5. Schema pipeline. Schemas are Zod in packages/core/schemas/. A script emits JSON
   Schema (draft 2020-12) to packages/core/schemas/generated/, then pydantic v2 models
   to py/core/granivan_core/generated/ through datamodel-code-generator pinned at an
   exact version. Generated files are committed; a CI job regenerates and fails on
   any difference. A guard refuses, in any emitted schema, oneOf or anyOf without a
   discriminator, an unbounded anyOf, and a number type on a field whose name or
   annotation marks it as money, price, quantity, rate or IV. The annotation is a
   keyword x-granivan-kind (money, price, quantity, rate, iv) that the Zod helper for
   decimal strings writes into the emitted schema; the name rule is a list of name
   parts written in the guard (amount, price, qty, quantity, notional, premium, rate,
   iv), matched on whole words of the field name. The reason is UI-25: the
   Swift generator maps `number` to Double, so a money field typed number would become
   a float in Swift; the discriminator rule is section 4.1's. One sample
   schema with a discriminated union proves the pipeline end to end.

Out of scope: Money, Quantity, ContractId and Clock (Step 0b2); OpenAPI generation
(Step 1h); any key material.

Global rules that bind this step: G1 (hashed objects carry decimal strings), G33
(exact pins; the reference code below is Apache-2.0 compatible only as an idea), G35,
G36.

Ported from inflect-compliance as reference only: src/lib/audit/canonical-hash.ts
(it turns NaN and undefined into null; granivan refuses them instead);
src/lib/security/signature-suite.ts (keep the never-throw verifier; drop the ML-DSA and
hybrid branches). Do not port src/lib/canonical-json.ts or the scanent package: an
outside package must not define the bytes the ledger hashes.

Tests: property tests (fast-check, hypothesis) that canonical output is stable under
key reordering and that parsing the output and re-canonicalising gives the same bytes;
both languages pass every golden vector; every refused input is refused with its code
in both languages; RFC 8032 vectors pass and a flipped bit, a 31-byte key and a 63-byte
signature each return false without an exception; the drift job fails on a hand-edited
generated file.

Rollback plan and risk note: the pull request must carry both. Rollback is a revert;
nothing has been hashed in production yet. The risk to state is a silent difference
between the two languages; the golden vectors are the control.

Deliver per the Definition of done. This step is Significant (it defines hashed bytes
for the ledger, the ticket and the journal, in soak-frozen packages/core).
```

**Hardening.**

- [ ] Both languages pass the same golden vector file, byte for byte.
- [ ] A float-versus-decimal vector proves no float formatting leaks into hashed bytes.
- [ ] NaN, Infinity, `-0`, `undefined` and Python floats are refused with `CANONICAL_VALUE_REFUSED`, never written as `null`.
- [ ] An integer at 2^53 is refused; 2^53 − 1 is accepted.
- [ ] A lone surrogate, a negative-zero decimal string ("-0.00") and, in Python, `True` read as an int are each covered by a vector: the first two refused, `True` written as `true`.
- [ ] Two object kinds with the same canonical bytes get different content ids.
- [ ] The Ed25519 verifier returns false, never throws, on every malformed input.
- [ ] A hand edit to a generated schema file fails CI.
- [ ] A `oneOf` without a discriminator and a number-typed money field each fail the schema guard.
- [ ] Mutating the key-sort comparator fails at least one vector.

**Exit.** Canonical JSON, content ids, the signature verifier and the schema pipeline
are merged with green cross-language vectors.

---

### Step 0b2 — Money, quantity, contract identity, clock and display vectors

**Goal.** A wrong currency, a missing multiplier or a direct wall-clock read does not
compile, and every client renders money the same way.

**Depends on.** 0b, 0a2 · **Change class.** Significant (money types on every order path;
`packages/core` is soak-frozen, G42) · **Open decisions.** None.

```text
You are implementing Step 0b2 of the granivan roadmap: Money, quantity, contract identity, clock and display vectors.

Read first: docs/roadmap/02-architecture.md sections 4.1, 11 (G1, G2, G3, G35, G36) and
13.6; facts MK-1, MK-2 and MK-7 in docs/facts/03-options-market-rules.md; the
canonical JSON and decimal-string grammar in packages/core and py/core from Step 0b. Then check that these exist as this
prompt assumes: canonicalJson, contentId and the decimal-string validator, with
golden vectors passing in both languages; the local ESLint plugin of Step 0a2
(eslint-rules/, registered as "local"), where the two lint rules below go. If one
differs, stop and report.

1. Decimal. Pick one TypeScript decimal library, pin it exactly, and wrap it in
   packages/core/decimal; no other module imports the library (a lint rule enforces
   it). Python uses decimal.Decimal with one module-level context: precision 34,
   rounding ROUND_HALF_EVEN, traps on InvalidOperation, DivisionByZero and Overflow.
   Every rounding names its mode; no implicit rounding.
2. Money<C> carries an ISO currency in its type (USD, EUR to start; the set is a
   closed union). Stored as integer minor units (bigint in TS, int in Python).
   Adding, subtracting or comparing Money<USD> with Money<EUR> does not compile in
   TypeScript and raises CURRENCY_MISMATCH in Python. Conversion takes an explicit
   FX rate object (rate as a decimal string, source, as-of instant) and nothing else.
   Serialised as {"currency": "USD", "amount": "<decimal string>"} at the fixed scale
   of the currency (2 for USD and EUR).
3. Price and Quantity. Price is a decimal at a stated scale with its currency.
   Quantity is a signed integer count of contracts or shares; a fractional quantity
   is refused for options.
4. ContractId: underlying, expiry (calendar date, America/New_York), strike (Price),
   right (CALL or PUT), multiplier (Money per point, required), style (EUROPEAN or
   AMERICAN), settlement (CASH or PHYSICAL), settlement time (AM or PM, required: SPX
   monthlies are AM-settled and stop trading the day before, XSP is PM-settled, MK-1,
   MK-2), tick table reference, broker ids (a map from broker name to that broker's
   id, may be empty). Every field is required at parse; there is no default for the
   multiplier, the style, the settlement or the settlement time.
   notional(contract, quantity, price) is the only way to get money from a price;
   quantity times price without the multiplier does not compile (G2). The tick table
   reference names a dated tick table, never a hard-coded tick: XSP's 0.01 at all
   prices holds only while SPY stays in the Penny Interval Program, and membership is
   reviewed quarterly (MK-1, MK-7). The tick tables themselves are built in Step 2d;
   this step ships the reference type and one test table. Fixtures: XSP (multiplier
   USD 100, European, cash-settled, PM, tick table with 0.01 at all prices) and SPX
   monthly (multiplier USD 100, European, cash-settled, AM; MK-2), and a test that the
   two differ in settlement time.
5. OCC symbol parser and formatter in both languages. 01-facts.md has no fact for the
   symbol format. Before coding, write the format you rely on as a fact file
   docs/facts/<YYYY-MM-DD>-occ-option-symbol.md citing its source (the OCC option
   symbology specification); the expected reading is: root padded to 6, YYMMDD, C or
   P, strike times 1000 in 8 digits. Brokers may send the root unpadded; the parser
   accepts the padded and the compact form only where the fact file says a source
   uses it. Round-trip property tests; refuse a bad length, a bad date and a bad right
   with OCC_SYMBOL_INVALID. The symbol never carries the multiplier: a ContractId is
   never built from a symbol alone.
6. Clock (G3): an injected Clock interface (now() returns a UTC instant). No module
   outside packages/core/clock may call Date.now, new Date() without arguments,
   performance.now for wall time, datetime.now or time.time. Enforce with an ESLint
   rule local/no-wall-clock and a ruff banned-api entry. A FixedClock and a
   SteppingClock for tests. Ticket and lease times will read the database clock
   (later steps); this step only provides the type.
7. Lint: local/no-float-money refuses Number arithmetic on a value typed as Money,
   Price or Quantity, and parseFloat or Number() on a decimal string, under packages/
   and services/. Python: a ruff banned-api entry for float() in py/core and
   py/broker_*.
8. Display vectors in evals/display/vectors.json: (value, instrument, kind, context)
   -> expected string. Rules: missing renders "—" with a reason code, never 0; a stale
   value shows its age; signed values carry + or −; losses in parentheses in tables;
   prices use the contract's tick and scale; figures are tabular. A TS formatter and a
   Python formatter both pass every vector; Swift will read the same file later.
   At least 30 vectors.

Out of scope: the database (Step 0c); session table and holidays (Step 1g0); FX
sources (later steps).

Decimal library: 04-port-github.md ("Added by the coverage critic") lists
MikeMcl/decimal.js (MIT) as the candidate for the TypeScript core. Check its licence
against the allowlist of Step 0a2 and its latest release, and record the choice in
the implementation note.

Ported from: clearfills/clearfills (Apache-2.0),
packages/risk-firewall/src/clearfills_firewall/policy.py, as a lesson only: its notional
ignored the 100x multiplier. No code is copied. The relative test clock follows the
idea of inflect-compliance tests/guards/observation-clock-is-relative.test.ts.
Reference only from inflect-compliance for money discipline:
src/lib/agentic/spending-authority.ts and tests/guards/tenant-money-formatter.test.ts
(inflect has no decimal library and no decimal column; granivan builds its own types
with shared golden vectors, G1, G2).

Tests: type tests (tsd or expect-type) proving the cross-currency add and the notional
without multiplier do not compile; fast-check and hypothesis properties for Money
arithmetic (associativity on minor units, no loss on round trip through the decimal
string); the XSP notional of 1 contract at 1.25 is USD 125.00; OCC round trips; the
wall-clock lint rule refuses each listed call; display vectors pass in both languages.

Rollback plan and risk note: the pull request carries both. Rollback is a revert. The
risks to state are a rounding mode that differs between the languages and a multiplier
taken from a default; the vectors and the type tests are the controls.

Deliver per the Definition of done. This step is Significant (money and contract types
on every order path, in soak-frozen packages/core).
```

**Hardening.**

- [ ] Adding `Money<USD>` to `Money<EUR>` does not compile; the type test proves it.
- [ ] A notional without the multiplier does not compile; the XSP fixture gives USD 125.00 for one contract at 1.25.
- [ ] A missing multiplier on a `ContractId` is refused at parse; there is no default.
- [ ] A missing settlement time is refused at parse, and the XSP (PM) and SPX monthly (AM) fixtures differ in it (MK-1, MK-2).
- [ ] No tick size is hard-coded outside a dated tick table; the XSP fixture reads its 0.01 from the table.
- [ ] A `ContractId` cannot be built from an OCC symbol alone; the OCC format is recorded as a fact file before the parser is merged.
- [ ] TS and Python round the same value the same way in every vector.
- [ ] `Date.now()` and `datetime.now()` outside the clock module fail lint.
- [ ] `parseFloat` on a money string fails lint.
- [ ] A missing value renders "—" with a reason, never "0.00".
- [ ] A mutation of the rounding mode or the multiplier fails at least one test.

**Exit.** Money, Quantity, Price, ContractId, the OCC parser, Clock and the display
vectors are merged with green type tests and cross-language vectors.

---

### Step 0c — Database, the account seam and the test harness

**Goal.** Two databases with per-zone roles whose grants are proved by tests, an
append-only helper, and a real-Postgres harness every later test uses.

**Depends on.** 0b2 · **Change class.** Significant (schema migrations and a security
boundary: per-role grants) · **Open decisions.** OD-89 (the Phase 0 part is ruled;
decide by Step 5f); OD-54, OD-88 and OD-91 settled.

```text
You are implementing Step 0c of the granivan roadmap: Database, the account seam and the test harness.

Read first: docs/roadmap/02-architecture.md sections 3.1 (bindings), 3.4 (database
roles), 4.14 (device registry, for the names only), 11 (G1, G12, G37, G41, G35, G36)
and 13.6; docs/roadmap/00-decisions.md rows D1, OD-54, OD-88, OD-89 and OD-91. Then
check that these exist as this prompt assumes: Money and the decimal-string grammar in
packages/core and py/core (Step 0b2), the repo-files and strict-mock helpers
(Step 0a2), and the outbound-socket guard of Step 0a, which must allow loopback. If one
differs, stop and report.

1. Postgres version pinned exactly (image by digest). Add a Postgres service, the same
   image, to the test-ts and test-py jobs of ci.yml, and allow its host and port in
   the outbound-socket guard of Step 0a (nothing else is added to that allowance).
   The database client takes its pool size and its connect, lock-wait and
   transaction timeouts as required constructor options, each with a written reason
   in the implementation note (inflect-compliance src/lib/db/concurrency-limits.ts and
   src/lib/prisma.ts, pattern only); an automatic side write runs on the caller's
   transaction client, never on a second connection. Prisma with a multi-file
   schema folder prisma/schema/ (base.prisma holds the generator and datasource
   only). Migrations are forward-only: no down migrations; a fix is a new migration.
   No process migrates on start; migration is an explicit command. The migrate command
   is granivan's own runner over pg (OD-94), not prisma migrate: it reads the
   migrator's password from its secret file (OD-91), applies each migration file in one
   transaction, and records the file's name and SHA-256 in a granivan_migration table
   when the file commits. A failing file rolls back, leaves no row and stops the run.
   Prisma's CLI is used only to generate the client and to draft migration SQL.
2. OD-54 (settled): one cluster, two databases, granivan_paper and granivan_live, each
   migrated by its own run. Migrating granivan_live requires an explicit flag
   (--binding live --i-am-applying-a-promoted-manifest) and refuses otherwise with
   LIVE_MIGRATION_NOT_ALLOWED; Step 7d replaces the flag with the promoted-manifest
   check (G31, G41). Build it so that OD-54 (a), two clusters, needs only a different
   connection string.
3. Roles. Postgres roles belong to the cluster, not to a database, so "separate
   roles" (OD-54) means one role per base name and binding: <base>_paper and
   <base>_live, for the base names of section 3.4 (desk, worker, validator,
   validator_review, executor, model_read, notifier, registrar, updater) plus
   granivan_migrator, which owns every table of its binding's database and is used
   only by the migrate command. In this file and in later steps, "the desk role" means
   the desk role of the binding in question. A role of one binding has no CONNECT on
   the other binding's database (REVOKE CONNECT ON DATABASE ... FROM PUBLIC, then grant
   CONNECT per binding); desk_paper and desk_live are both used by the one desk process
   (Step 0e). Creating a role needs CREATEROLE, which no migration role holds: a
   bootstrap command (scripts/db/bootstrap-roles, run once per cluster as the cluster
   superuser, idempotent) creates the roles and the two databases; migrations then set
   grants. No application role owns a table, has CREATEDB, CREATEROLE, BYPASSRLS or
   SUPERUSER, or holds TRUNCATE. LOGIN roles authenticate with SCRAM-SHA-256 passwords
   that the bootstrap generates, one secret file per role per binding, named
   db-<base>-<binding>; the migrator's file is mounted in no service (OD-91). A
   re-run keeps an existing password and its file unchanged. CI generates throwaway
   values per run and never commits them.
4. The account seam (G37, D1). Table account: account_id (opaque, generated at
   random; never derived from the broker number, and never a hash of it, because a
   short account number is easy to brute-force from its hash), alias (text),
   broker_account_number (text), binding (PAPER or LIVE). The broker_account_number
   column is kept, but no LIVE account row is written in Phase 0: whether the live
   number is stored at all is OD-89, decided by Step 5f. No application role holds
   table-level SELECT on account: a table-level grant would override the column rule.
   Column-level SELECT on broker_account_number is granted to validator and executor
   only; every other role gets column-level SELECT on account_id, alias and binding.
   No view and no SECURITY DEFINER function returns broker_account_number to another
   role. The BRAIN roles (worker, model_read) and validator_review therefore see only
   the opaque account_id and the alias, never the account number: that is the alias
   rule of section 3.4 and G37. If the code as built needs an account identifier for
   these roles that differs from account_id, stop and report rather than widen a
   grant. A helper requires account_id on every table that belongs to an account; a
   guard reads the Prisma schema and fails when an account table lacks it.
   Paper and live never mix: each database holds a one-row table database_binding
   (PAPER in granivan_paper, LIVE in granivan_live), written by the migration and not
   writable by any application role. A trigger on account refuses a row whose binding
   differs from it (ACCOUNT_BINDING_MISMATCH), so a live account can never be created
   in the paper database or the reverse.
   Schema hygiene: REVOKE CREATE ON SCHEMA public FROM PUBLIC and grant no application
   role CREATE on any schema, so no role can plant an object that shadows a function
   on the search path. The granivan_migrator credential is used only by the migrate
   command and is never mounted into a running service.
5. owner_command: a minimal append-only inbox (command_id, account_id, received_at
   from the database clock, body as canonical JSON text, body_hash). desk may INSERT
   only; no role may UPDATE or DELETE it. The authority tables of section 3.4
   (device_registry, mandate, ladder_state, slot_authority, trading_state,
   trading_trigger, promotion) are built by later steps; device_registry lives in
   granivan_authority (section 4.14), which is out of scope here. This step ships a
   test-only fixture schema with tables of those names and a migration guard: any
   migration that grants INSERT or UPDATE on one of those names to desk or worker
   fails CI, with one exception (OD-88): worker may be granted INSERT on
   trading_trigger, to place a hold, but never UPDATE, which clears one. One guard
   test per role grant in the section 3.4 table that exists after this step.
6. Append-only helper: a SQL function and a Prisma-side helper that attach BEFORE
   UPDATE, BEFORE DELETE and BEFORE TRUNCATE triggers raising APPEND_ONLY_VIOLATION
   for every role, the owner included. owner_command uses it.
7. Money in the database: bigint minor units; numeric only for rates and IV. A guard
   reads the schema and fails on a numeric or float column whose name marks it as
   money, price or quantity, and on any float column at all.
8. Test harness. Jest global setup builds one template database per run from the
   migrations, and each Jest worker clones its own database from it; pytest uses the
   same template through a fixture in py/core. Each test database carries a run
   marker (run id, created at). A reaper script drops test databases whose run marker
   is older than 2 hours, and CI calls it before tests. It drops only a database whose
   name carries the test prefix and which carries a run marker; a database without a
   marker is never dropped, and the names granivan_paper and granivan_live are refused
   outright. The harness builds one template per binding, so a test can use both
   databases. Tests connect as the role under test, never as the superuser. A test
   that must act as the superuser (the tamper tests of Step 0d, which disable a
   trigger) does so only through one harness helper, withSuperuserForTamperTest, which
   may be called only from files under a tests/tamper/ directory; a guard fails on any
   other superuser or migrator connection in a test file.

Out of scope: the migration-safety checks and the index and query guards (Step 0c2);
the ledger tables (Step 0d), the job queue tables (Step 0f), any authority table beyond
the fixtures, row-level security policies (not used: one operator, D1).

Ported from inflect-compliance: tests/setup/globalSetup.ts,
tests/helpers/test-db-checkout.js, tests/helpers/resolve-test-database-url.js,
scripts/reap-test-databases.ts (mechanism only; not tests/helpers/db.ts);
prisma/migrations/20260324010000_audit_log_immutable_trigger (trigger shape);
tests/guardrails/rls-coverage.test.ts (role setup and derived-list test only, no tenant
policies). Layer and repository conventions, pattern only:
src/app-layer/repositories/FindingRepository.ts, src/app-layer/usecases/finding.ts and
tests/unit/no-direct-prisma.test.ts (every repository query filters by account_id
where tenantId stood; Prisma is called only from repositories; trading records have no
delete path). Reference only: prisma/schema/agentic.prisma (the "ten standing rules"
are mostly G rules already; drop tenantId, RLS and the compliance relations).

Tests (real Postgres, no mocks of the database): each role's permitted write succeeds
and each forbidden write is refused with SQLSTATE 42501; desk INSERT on owner_command
succeeds and UPDATE, DELETE and TRUNCATE fail for every role; worker and desk reading
broker_account_number fail, including `SELECT *` on account; a LIVE account row in
granivan_paper and a PAPER row in granivan_live are refused with
ACCOUNT_BINDING_MISMATCH; an application role creating a function in public is
refused; the live migration without the flag is refused; worker_paper connecting to
granivan_live is refused; the bootstrap command run twice changes nothing, its secret
files included; a LOGIN role with a wrong or no password is refused (OD-91); a planted
migration granting worker INSERT on trading_trigger passes the migration guard, and one
granting worker UPDATE, or desk INSERT or UPDATE, on it fails (OD-88); two Jest
workers run in parallel on separate databases; the reaper drops a stale database and
keeps a fresh one; a planted superuser connection in a test file outside tests/tamper/
fails the harness guard.

Rollback plan and risk note: the pull request carries both. Rollback: revert the
pull request and drop the two empty databases; no data exists yet. Risks to state: a
grant broader than section 3.4, and a test harness that connects as the superuser and
hides a missing grant.

Deliver per the Definition of done. This step is Significant (schema migrations and
the per-role grant boundary).
```

**Hardening.**

- [ ] Every §3.4 role exists once per binding (`<base>_paper`, `<base>_live`), none owns a table or holds TRUNCATE, and no role of one binding can connect to the other binding's database.
- [ ] Each forbidden write in §3.4 that exists after this step is refused in a test, with SQLSTATE 42501.
- [ ] A migration granting INSERT on `mandate` to `desk` or `worker` fails the migration guard.
- [ ] A migration granting `worker` INSERT on `trading_trigger` passes the migration guard; one granting `worker` UPDATE, or `desk` INSERT or UPDATE, on it fails (OD-88).
- [ ] A LOGIN role with a wrong or no password is refused (SCRAM-SHA-256, OD-91); a second bootstrap run changes no password.
- [ ] `broker_account_number` is unreadable to `worker`, `desk`, `validator_review` and `model_read`, including through `SELECT *`; no application role holds table-level SELECT on `account`.
- [ ] `account_id` is random, never derived from or a hash of the broker number.
- [ ] The `worker`, `model_read` and `validator_review` roles hold column SELECT on `account_id`, `alias` and `binding` of `account` and nothing more (§3.4 alias rule, G37); `desk` and `worker` writing a fixture authority table are refused with SQLSTATE 42501, except a `worker` INSERT into `trading_trigger` (OD-88).
- [ ] A LIVE account in `granivan_paper`, and a PAPER account in `granivan_live`, are refused with `ACCOUNT_BINDING_MISMATCH`.
- [ ] No application role can create an object in any schema; the migrator credential is mounted in no service.
- [ ] UPDATE, DELETE and TRUNCATE on an append-only table fail for every role, the table owner included.
- [ ] Migrating `granivan_live` without the explicit flag is refused with `LIVE_MIGRATION_NOT_ALLOWED`.
- [ ] The migrate command is granivan's own runner: it reads the migrator's password from its secret file, and a migration file that fails rolls back and leaves no `granivan_migration` row (OD-94).
- [ ] A float column, or a numeric money column, fails the schema guard.
- [ ] Tests connect as the role under test; a superuser connection outside `withSuperuserForTamperTest` under `tests/tamper/` fails the harness guard.
- [ ] The reaper drops a stale test database and never touches `granivan_paper` or `granivan_live`.

**Exit.** Two databases, the per-role grants with their guard tests, `owner_command`,
the append-only helper and the shared Postgres harness are merged and green in both
languages.

---

### Step 0c2 — Migration safety and schema hygiene guards

**Goal.** A broken, edited or drifting migration, and an unindexed or unbounded query,
fail CI before they reach a database that holds records.

**Depends on.** 0c · **Change class.** Significant (CI checks over schema migrations;
it changes `.github/workflows/`) · **Open decisions.** None.

```text
You are implementing Step 0c2 of the granivan roadmap: Migration safety and schema hygiene guards.

Read first: docs/roadmap/02-architecture.md sections 3.4, 11 (G35, G36, G37) and 13.6;
docs/roadmap/00-decisions.md row D1. Then check that these exist as this prompt
assumes: prisma/schema/ and the forward-only migrations of Step 0c, the bootstrap
command, the per-binding migrate runs, the Postgres service in ci.yml, and the
repo-files and source-blocks helpers of Step 0a2. If one differs, stop and report.

1. Migration safety. A CI job (migration-safety, added to the required-check list of
   Step 0a) fails on: a granivan_migration row whose SHA-256 differs from its file or
   whose file is gone, and a migrate run that stops on a failing file (OD-94: the
   runner records no row for a failed file); drift between the applied migrations and
   the schema; a fresh database, built by Step 0c's runner from the migrations alone,
   whose schema differs from the Prisma schema (prisma migrate diff, no shadow
   database); a migration file edited after it was merged (compare against main). Use
   the same runner as Step 0c's migrate command, never a second one. Run it for both
   bindings.
2. Enum order. A guard fails when a migration reorders enum members or removes one;
   new members are only appended.
3. Index and query hygiene. Every account_id-bearing table has an index leading with
   account_id; every foreign-key column is indexed (leading, or second after
   account_id); no repository findMany without take. A guard parses the Prisma
   schema with a small parser in tests/helpers/ and the source with repo-files. Start
   with empty exemption lists; an exemption needs a written reason, and an exemption
   that no longer matches anything fails ("no stale entries").

Out of scope: any new table, grant or migration; the ledger (Step 0d).

Ported from inflect-compliance (they read _prisma_migrations; port them to
granivan_migration): scripts/check-failed-migration.mjs,
scripts/check-applied-migration-drift.mjs, scripts/check-fresh-db-schema-drift.mjs,
tests/guardrails/enum-member-order-matches-migrations.test.ts,
tests/guardrails/schema-index-coverage.test.ts and
tests/guardrails/query-shape-guardrails.test.ts (tenantId becomes account_id; empty
lists), tests/helpers/prisma-schema-models.ts (the schema parser),
tests/guardrails/schema-drift-gate-runs-in-ci.test.ts and
scripts/check-prisma-client-fresh.mjs (the drift job must exist in ci.yml and the
generated client must match the schema), docs/runbooks/failed-migration-recovery.md
(adapt as docs/runbooks/failed-migration-recovery.md for both bindings). Never migrate
on start.

Tests: each check has a planted failure on a fixture that turns it red: a migration
file that fails (the run stops and records no row), a granivan_migration row whose
file is gone, an applied migration whose file was edited, a schema change with no
migration, a reordered enum, an account table without an account_id index, an
unindexed foreign key, a findMany without take, a stale exemption.

Rollback plan and risk note: the pull request carries both. Rollback is a revert; no
schema changes. Risk to state: a check that passes because it reads the wrong database
or only one binding.

Deliver per the Definition of done. This step is Significant (CI checks over schema
migrations).
```

**Hardening.**

- [ ] A migration file that fails (the run stops, no `granivan_migration` row), a recorded migration whose file was edited or is gone, and drift between migrations and schema each fail CI, for both bindings (OD-94).
- [ ] A fresh database built from migrations matches the Prisma schema.
- [ ] A reordered or removed enum member fails the enum guard.
- [ ] An account table without a leading `account_id` index, an unindexed foreign key and a `findMany` without `take` each fail their guard.
- [ ] An exemption that matches nothing fails the guard.

**Exit.** The migration-safety job is a required check, and the schema and query guards
are green on `main` with empty exemption lists.

---

### Step 0d — Ledger core

**Goal.** An append-only, hash-chained ledger in Postgres with a crash-safe spool in
front, a paged verifier, the `vendor_blob` interface and a writable signal.

**Depends on.** 0c · **Change class.** Significant (the ledger is a money-path record
and `packages/ledger` is soak-frozen, G42; schema migration) · **Open decisions.**
OD-50 (no decision needed here: the step only names the licence classes); OD-86
settled.

```text
You are implementing Step 0d of the granivan roadmap: Ledger core.

Read first: docs/roadmap/02-architecture.md sections 3.4 (database roles and
ledger_status), 4.13 (ledger record), 11 (G1, G3, G19, G25, G26, G35, G36, G41, G43),
13.6 (packages/ledger tests) and 16 (licence classes); docs/roadmap/00-decisions.md row
OD-86; docs/roadmap/04-port-github.md entries for TauricResearch/TradingAgents and
nautechsystems/nautilus_trader. Then check that these exist as this prompt assumes:
canonicalJson and contentId (Step 0b), Clock (Step 0b2), the account table, the roles
of section 3.4, the append-only helper and the Postgres harness (Step 0c). If one
differs, stop and report.

1. Table ledger_record in each binding database: chain_id (an account_id, or the
   fixed value "system" for the system chain), seq (bigint, starting at 1 per chain),
   prev_hash, record_hash, type, schema_version, payload (canonical JSON text),
   payload_refs (canonical JSON array of {sha256, licence}), written_at (database
   clock, never the caller's), spool_id (unique). payload and payload_refs are
   `text` columns, never `json` or `jsonb`: jsonb reorders keys and rewrites numbers,
   so the stored form would differ from the hashed bytes. Primary key (chain_id,
   seq). The append-only helper of Step 0c is attached. No role has INSERT on the
   table: appends go through one SQL function ledger_append(...), SECURITY DEFINER,
   owned by granivan_migrator, with `SET search_path = pg_catalog, pg_temp` and every
   object it names schema-qualified. Postgres grants EXECUTE on a new function to
   PUBLIC by default: the migration revokes it from PUBLIC first, then grants EXECUTE
   to worker, validator, executor, registrar and updater only. A test proves each
   other role, and a fresh role with no grants, is refused.
2. Hash. record_hash = SHA-256 over a domain tag "granivan.ledger-record/1", then each
   field as a 4-byte big-endian length followed by its bytes, in this order: chain_id,
   seq (decimal), prev_hash, type, schema_version, the canonical payload bytes, the
   canonical payload_refs bytes, written_at (RFC 3339 UTC with microseconds),
   spool_id. The first record's prev_hash is 64 zeros. The hash is computed inside
   ledger_append after written_at is set, so the stored row and its hash always agree.
   Put the hash in its own pure SQL function of the record fields (ledger_append calls
   it), so a test can feed it golden fields; Step 0d2 relies on it.
3. Append. ledger_append takes pg_advisory_xact_lock on a key derived from chain_id,
   reads the last (seq, record_hash, written_at), and inserts the next row, in the
   caller's transaction. written_at is clock_timestamp() read after the lock is held,
   never now(): now() is the transaction's start time, so two overlapping
   transactions would store written_at out of seq order. The lock wait is bounded by a
   lock timeout (a required configuration key, no default); a timeout fails the
   append with LEDGER_LOCK_TIMEOUT and counts as a failed seal attempt. It refuses a
   payload or payload_refs that is not valid JSON text, and a payload_refs entry with
   an unknown licence class (LEDGER_LICENCE_UNKNOWN); a duplicate spool_id returns the
   existing row instead of a second one (idempotent replay). Canonical form is
   enforced where it can be computed exactly: the sealing APIs of both languages
   re-canonicalise every payload before the call and refuse a difference
   (LEDGER_PAYLOAD_NOT_CANONICAL), and the verifier re-canonicalises every stored
   payload and reports a difference with the same code. Do not try to re-canonicalise
   inside SQL.
4. Spool. packages/ledger/spool: before a record is sent to the database it is
   written as one JSONL line (spool_id, binding, database name, chain_id, type,
   schema_version, payload, payload_refs, line hash) to a spool file opened with
   O_APPEND, O_NOFOLLOW, mode 0600, and fsync'd; only then is the caller told
   "accepted". When a spool file is created or rotated, its directory is fsync'd as
   well, or a crash can lose the file's directory entry with every acknowledged line
   in it. Spool files live under <spool root>/<binding>/<process name>/, and one
   directory belongs to one process: the sealer takes an exclusive lock on its own
   directory (the lock idea of the TradingAgents store below: a lock file keyed on
   the PID and the process start time, so a reused PID cannot inherit a dead
   sealer's lock) and refuses a spool
   file outside it with LEDGER_SPOOL_NOT_OWNED. The writer reaches the file system
   through an injected interface, so tests can kill or fail it between write and
   fsync and between fsync and seal. A background sealer moves
   spooled lines into ledger_append in order. The sealer loop is a component that can
   run as a child process of the process it seals for, so it can be stopped alone
   without freezing the writer (OD-86). On start, the sealer reads the spool,
   cuts a torn last line (a line without its newline or with a bad line hash), logs
   the cut, and replays the rest; replay is idempotent through spool_id. A line that
   fails its schema check on read stops the sealer with LEDGER_SPOOL_CORRUPT and never
   skips it. A line whose binding or database name differs from the sealer's own stops
   the sealer with LEDGER_SPOOL_BINDING_MISMATCH: a paper record never seals into the
   live chain, or the reverse. A line that ledger_append refuses also stops the sealer
   at that line; it is never skipped. A spool file is removed only when every line in
   it is confirmed sealed (its spool_id found in ledger_record); a file with one
   unsealed line is kept whole. If the spool file cannot be written or fsync'd (disk
   full, I/O error), the writer refuses to acknowledge with LEDGER_SPOOL_UNWRITABLE.
5. Writable signal (G25, OD-86). ledger_status holds one row per (chain, sealing
   process): last_sealed_seq, last_success_at, last_failure_at, failure_code,
   sealer_seen_at, oldest_unsealed_at. A row is written only through ledger_status's
   own SECURITY DEFINER function and updated in place: ledger_status is not one of the
   append-only ledger tables. That function is built as item 1 builds ledger_append:
   owned by the same role, with the same fixed search_path and schema-qualified names,
   and with EXECUTE revoked from PUBLIC and granted to the five roles of item 1 only.
   A row's key is (chain_id, process name), the process name being the owner of the
   sealer's spool directory (item 4), so two processes that use one role keep separate
   rows (section 3.4: the host-console CLI and the executors both hold registrar). The
   function binds a row to the database role that created it and refuses a write to
   it from any other role. Each sealer keeps its own row on the "system" chain from
   start-up, whether or not it seals into that chain, and
   writes the outcome of each seal attempt to its own row for that attempt's chain. On
   every pass, even with nothing to seal, it writes sealer_seen_at and
   oldest_unsealed_at to every row it owns; oldest_unsealed_at is the database time at
   which the sealer first saw the oldest unsealed spool line. packages/ledger exports
   readLedgerWritable(chainId): WRITABLE | UNWRITABLE | UNKNOWN, read from the calling
   process's own row for that chain. A row that cannot be read is UNKNOWN, and every
   consumer must treat UNKNOWN as UNWRITABLE. A row whose sealer's latest seal attempt
   failed is UNWRITABLE. A stale row is UNWRITABLE, never WRITABLE: sealer_seen_at
   older than a limit, or oldest_unsealed_at older than a limit (two required
   configuration keys, no defaults), read against the database clock. The typed
   configuration loader comes in Step 0e: in this step every required key (the two
   limits, the lock timeout of item 3, the spool root) is a required option of the
   constructor, with no default, and a test proves a missing one is refused.
   Otherwise a dead or stalled sealer would leave the last success standing as
   WRITABLE for ever. Mapping UNWRITABLE to REDUCING is done by trading state in
   Step 1g; this step only provides and tests the signal. The journal is separate and
   is not built here (Step 1e).
6. vendor_blob (G43): interface put(licence, bytes) -> sha256, get(licence, sha256)
   -> bytes or BLOB_ABSENT, has(licence, sha256). Postgres implementation in a table
   vendor_blob(licence, sha256, bytes, stored_at) with a unique (licence, sha256).
   Licence classes, a closed enum: OWN, IBKR, ALPACA_BROKERAGE, ALPACA_MSA,
   THETADATA, PUBLIC (section 16). Define the enum once as a Zod schema in
   packages/core/schemas/ and emit it through the pipeline of Step 0b, so Step 0d2's
   Python enum is generated from it; the SQL CHECK in ledger_append lists the same
   values, and a test compares the two lists. Vendor-licensed bytes never enter ledger payload;
   the ledger holds only their hash in payload_refs. Purge is Step 6h.
   Licence-bound access (G19, section 16): IBKR-delivered data may be used only to
   price and place orders at IBKR. Hold the IBKR class in its own table (same
   interface), with SELECT and INSERT granted to validator and executor only. model_read,
   desk, notifier and validator_review hold no privilege on any vendor_blob table.
   Grants on the other classes are added by the step that first writes or reads them.
   A test proves worker and model_read reading an IBKR blob are refused with 42501.
7. Verifier. packages/ledger/verify: verifies one chain in pages of 10,000 rows by
   (chain_id, seq), recomputing every hash, checking seq has no gap and prev_hash
   links. It never reads vendor_blob: the chain verifies with every blob absent. It
   reports the first failure with chain, seq and code (LEDGER_HASH_MISMATCH,
   LEDGER_SEQ_GAP, LEDGER_PREV_HASH_MISMATCH, LEDGER_PAYLOAD_NOT_CANONICAL). CLI: `granivan-ledger verify
   --database <name> [--chain <id> | --all]`, exit 0 on success, 2 on a break, 1 on
   an error.
8. Sealing API in TypeScript: seal(tx, {chainId, type, schemaVersion, payload,
   payloadRefs}) through the spool, and sealInTransaction for callers that must commit
   the record with their own write. Record types are registered with a Zod schema;
   an unregistered type is refused (LEDGER_TYPE_UNKNOWN). A record is never amended:
   a correction is a new record that names the one it corrects. One writer seam: a
   guard (population from repo-files, non-empty) fails if any file outside
   packages/ledger and the Python ledger client of Step 0d2 names ledger_append,
   ledger_record, ledger_status or ledger_status's write function in a write; an
   opaque write it cannot classify fails closed, and there is no allowlist.

Out of scope: the Python client (Step 0d2); the journal (Step 1e); Merkle roots (Step
6a); RFC 3161 timestamps (Step 13d); purge (Step 6h); trading-state changes (Step 1g).

Global rules: G1 (amounts inside payloads are decimal strings), G3 (written_at is the
database clock), G19 (IBKR-class bytes are readable only by the roles that price and
place orders at IBKR), G25, G26, G41 (a paper record never seals into the live
chain), G43, G35, G36.

Ported from inflect-compliance: src/lib/audit/audit-writer.ts (advisory lock and chain
append), src/lib/audit/verify.ts and scripts/verify-audit-chain.ts (one paged verifier
only), src/lib/audit/audit-outbox.ts (never drop a failed append), event-schema.ts;
tests/integration/audit-immutability.test.ts,
audit-chain-stored-form-and-order.test.ts, audit-outbox-no-silent-drop.test.ts. Drop
tenant ids, actor foreign keys and erasure tolerance. From TauricResearch/TradingAgents
(Apache-2.0): src/store/log.ts, src/store/lock.ts, src/store/private-file.ts may be
copied with their SPDX headers and the licence text added to THIRD_PARTY_LICENSES;
add the per-line hash and the schema check on read. From nautilus_trader (LGPL-3.0):
the domain-separated, length-prefixed hash and the fail-stop recorder are ideas only;
copy no code (G33). From BichengWang/RL-pricing (MIT, rl/bench/ledger.py) and
mnemox-ai/tradememory-protocol (MIT, src/tradememory/audit/chain.py): the idea of a
record sealed before the order may be sent, with the hash over ALL fields (tradememory
hashes only input fields: do not repeat that defect). Reference only from
inflect-compliance: src/lib/audit/org-audit-writer.ts and org-canonical-hash.ts (more
than one chain, each with its own writer: here the per-account chains and the system
chain) and src/lib/audit/erasure-record.ts (its erasure semantics do not apply; a
ledger record is never amended); tests/guards/audit-chain-order-is-total.test.ts (the
verifier reads in a total order by (chain_id, seq));
tests/guards/employee-status-single-write-seam.test.ts (the single-writer guard idea;
rewrite the matcher, keep population from git and fail closed).

Tests (real Postgres): edit, delete and reorder of a stored row are each detected by
the verifier with the right code (edits made under tests/tamper/ through the harness
helper withSuperuserForTamperTest of Step 0c, after disabling the trigger); a kill
between write and fsync leaves a record the caller never saw accepted, and nothing
acknowledged is lost; a kill between fsync and seal replays exactly once; a spool file
outside the sealer's own directory is refused with LEDGER_SPOOL_NOT_OWNED; a missing
required option is refused; a torn last
line is cut and the rest seals; a corrupt middle line stops the sealer; two writers on
one chain under concurrency produce a gap-free chain; the chain verifies with
vendor_blob empty; UNKNOWN is returned when ledger_status is unreadable; UNWRITABLE is
returned when the latest seal attempt failed, and when sealer_seen_at or
oldest_unsealed_at passes its limit (a FixedClock is not enough here: the limit is
read against the database clock), even while another process's sealer keeps its own
row on the same chain fresh; roles without
EXECUTE, and PUBLIC, are refused on ledger_append and on ledger_status's write function;
one sealing role cannot write another role's ledger_status row; two processes that
use one role keep separate rows, and a stalled one reads UNWRITABLE while the other's
row is fresh; a sealer that seals only into an account chain keeps a fresh row on the
"system" chain; a sealer run as a
child process and stopped with SIGSTOP leaves the writer in its parent acknowledging
lines (OD-86); two overlapping transactions store written_at in seq order; a paper
spool line offered to a live sealer stops it with
LEDGER_SPOOL_BINDING_MISMATCH; a jsonb round trip of a stored payload is shown to
change its bytes, so the text column is required; worker and model_read are refused
an IBKR blob.

Rollback plan and risk note: the pull request carries both. Rollback: revert; the
tables hold only test data. Risks to state: a hash that covers a different form than
the stored row, and a spool that acknowledges before fsync.

Deliver per the Definition of done. This step is Significant (ledger, soak-frozen
packages/ledger, schema migration).
```

**Hardening.**

- [ ] Editing, deleting or reordering one stored record is detected, with chain, seq and code.
- [ ] The chain verifies with every `vendor_blob` row absent.
- [ ] No record is acknowledged before its spool line is fsync'd; a test kills the process between write and fsync.
- [ ] Replaying the spool twice adds no record (spool id unique).
- [ ] A torn tail is cut and logged; a corrupt middle line stops the sealer and is never skipped.
- [ ] Concurrent appends to one chain give a gap-free sequence.
- [ ] Only the five listed roles can append, and no role can UPDATE, DELETE or TRUNCATE.
- [ ] `written_at` comes from the database clock, not the caller.
- [ ] An unreadable `ledger_status` reads as UNKNOWN, and the exported helper maps it to unwritable.
- [ ] A stopped sealer turns `readLedgerWritable` to UNWRITABLE for its own process within the configured staleness limit, even while another process's sealer on the same chain is fresh; the last success never stands as WRITABLE (OD-86).
- [ ] `ledger_append` and the write function of `ledger_status` are SECURITY DEFINER with a fixed `search_path`, and PUBLIC holds no EXECUTE on either; one sealing role cannot write another's `ledger_status` row, and two processes that use one role keep separate rows (OD-86).
- [ ] Every sealer keeps its own `ledger_status` row on the `system` chain fresh, even when it seals nothing into that chain (OD-86).
- [ ] A sealer run as a child process and stopped with SIGSTOP leaves the writer in its parent acknowledging lines (OD-86).
- [ ] `written_at` is `clock_timestamp()` after the lock; overlapping transactions keep `written_at` in `seq` order.
- [ ] `payload` and `payload_refs` are stored as `text`; the sealing APIs and the verifier refuse a non-canonical payload with `LEDGER_PAYLOAD_NOT_CANONICAL`.
- [ ] A spool line of the other binding, or one that `ledger_append` refuses, stops the sealer; nothing is skipped.
- [ ] A new spool file's directory is fsync'd; a spool file is deleted only when every line in it is sealed.
- [ ] IBKR-class blobs are readable only by `validator` and `executor` (G19); `model_read` holds no privilege on any `vendor_blob` table.
- [ ] The verifier reads in pages and never loads a whole chain into memory.
- [ ] A planted write to `ledger_record` outside `packages/ledger` and the Python ledger client fails the single-writer guard.
- [ ] A spool lock held by a dead process whose PID was reused is not mistaken for a live sealer.

**Exit.** A TypeScript caller can seal a record through the spool; the verifier CLI
passes on a valid chain and names the first break on a tampered one.

---

### Step 0d2 — Python ledger client and the cross-language chain

**Goal.** Python processes seal into the same chain as TypeScript, and both verifiers
agree on every chain.

**Depends on.** 0d · **Change class.** Significant (ledger, soak-frozen
`packages/ledger` and `py/core` consumers) · **Open decisions.** None (OD-86 settled).

```text
You are implementing Step 0d2 of the granivan roadmap: Python ledger client and the cross-language chain.

Read first: docs/roadmap/02-architecture.md sections 4.13, 11 (G1, G3, G25, G43) and
13.6; docs/roadmap/00-decisions.md row OD-86; the ledger code of Step 0d in
packages/ledger (ledger_append, the spool format, the hash definition, ledger_status,
vendor_blob) and canonical_json in py/core. Then check that these exist as this prompt
assumes: ledger_append is a SQL function taking the fields listed in Step 0d and
computing record_hash inside the database; the spool line format carries a line hash;
readLedgerWritable returns WRITABLE, UNWRITABLE or UNKNOWN. If one differs, stop and
report.

1. py/core/granivan_core/ledger: seal(conn, chain_id, type, schema_version, payload,
   payload_refs) calling the same ledger_append function inside the caller's
   transaction, with payload canonicalised by granivan_core.canonical_json. A Python
   process uses the same spool format as TypeScript; one spool file belongs to one
   process, and a test proves a spool written by Python is sealed correctly by the
   Python sealer and that a TypeScript sealer refuses a spool file it does not own
   (LEDGER_SPOOL_NOT_OWNED, Step 0d). Record types are the ones registered in
   TypeScript, read through the pydantic models the pipeline of Step 0b generates; an
   unregistered type is refused with LEDGER_TYPE_UNKNOWN, as in TypeScript.
2. Python verifier with the same page size, the same checks and the same failure
   codes as the TypeScript verifier. Expose it as `python -m granivan_core.ledger
   verify`. Both verifiers must reach the same verdict and the same first failing seq
   on every fixture.
3. read_ledger_writable(chain_id) with the same three values, read from the calling
   process's own ledger_status row (OD-86); UNKNOWN treated as UNWRITABLE by the
   exported helper. The Python sealer writes its own rows through ledger_status's
   write function, keyed and kept fresh as Step 0d item 5 says, its row on the
   "system" chain included.
4. vendor_blob client: put, get, has, with BLOB_ABSENT; the same closed licence enum,
   generated from the schema pipeline of Step 0b, not written by hand.
5. Cross-language chain test: one test run appends records to one chain alternately
   from TypeScript and Python (at least 1,000 records, interleaved, with concurrency),
   then both verifiers pass. A second fixture puts a payload whose float and decimal
   forms differ in a record sealed from Python; the TypeScript verifier recomputes the
   same hash.
6. Golden ledger fixture: evals/ledger/chain-v1.jsonl, 20 records with their expected
   record_hash values, recomputed by both languages in their unit tests without a
   database, and once more in SQL in a database test: if ledger_append does not already
   compute the hash through a separate pure SQL function of the record fields, stop
   and report (Step 0d should have built one; the test calls that function with the
   golden fields). The hash has three implementations (SQL, TypeScript, Python); all
   three must give the same 20 values.
7. Driver licence. Before choosing the Python Postgres driver, check its licence
   against deploy/licence-allowlist.yaml (Step 0a2) and record it as a fact file. A
   driver outside the allowlist needs an exception entry with a reason, or another
   driver.
8. Binding. The Python spool carries the binding and database name like the
   TypeScript one, and the Python sealer refuses a line of the other binding with
   LEDGER_SPOOL_BINDING_MISMATCH.
9. Egress scan. If Step 0f has merged, its Python egress scanner exists in py/core:
   the Python seal calls it and refuses a payload with a hit with
   LEDGER_PAYLOAD_SECRET, as the TypeScript seal does, with a test. If Step 0f has
   not merged, Step 0f wires it.

Out of scope: Merkle roots (Step 6a), purge (Step 6h), any broker or collector code.

Global rules: G1, G3 (written_at from the database), G25, G41 (one binding per
spool and chain), G43, G35, G36. Python uses
decimal.Decimal with the fixed context of Step 0b2; no float reaches a payload.

Tests: as in items 1, 2, 5, 6 and 8, on real Postgres through the shared harness; the
tampered chains of Step 0d's tests are read by both verifiers, with the same first
failing seq and code; a float in a Python payload is refused with
CANONICAL_VALUE_REFUSED before any spool write; a hand edit to the generated licence
enum fails the drift job; a Python sealer killed after fsync and before seal replays
exactly once; a stalled Python sealer's row reads UNWRITABLE while a TypeScript
sealer's row on the same chain is fresh.

Rollback plan and risk note: the pull request carries both. Rollback: revert; no
production chain exists. Risk to state: the two verifiers disagreeing on one record;
the golden fixture and the interleaved test are the controls.

Deliver per the Definition of done. This step is Significant (ledger client and
verifier on a soak-frozen record path).
```

**Hardening.**

- [ ] A chain with records sealed from both languages passes both verifiers.
- [ ] Both verifiers report the same first failing seq and code on every tampered fixture.
- [ ] The golden ledger fixture gives the same 20 hashes in both languages without a database, and in `ledger_append` in a database test.
- [ ] The Python sealer refuses a spool line of the other binding.
- [ ] The Python Postgres driver's licence passes the allowlist or carries a recorded exception.
- [ ] A float in a Python payload is refused before sealing.
- [ ] A Python kill between fsync and seal replays exactly once.
- [ ] The Python sealer keeps its own `ledger_status` rows; a stalled one reads UNWRITABLE while a TypeScript sealer's row on the same chain is fresh (OD-86).
- [ ] The licence enum in Python is generated, and a hand edit fails the drift check.

**Exit.** Records sealed from TypeScript and Python share one chain, and both
verifiers agree on it.

---

### Step 0e — Process skeletons and the paper/live split in configuration

**Goal.** Every order-path process exists once per binding, reads only its own zone's
configuration, and refuses to start on a missing, foreign or live value.

**Depends on.** 0c, 0d · **Change class.** Significant (a security boundary: zone
configuration and the paper/live split, G28, G41) · **Open decisions.** None (OD-86,
OD-90 and OD-91 settled).

```text
You are implementing Step 0e of the granivan roadmap: Process skeletons and the paper/live split in configuration.

Read first: docs/roadmap/02-architecture.md sections 3.1 (bindings), 3.2 (zone table),
3.3 (keys), 11 (G12, G28, G31, G35, G36, G41) and 14 (what one host cannot isolate);
fact MH-25 in docs/facts/08-mac-host.md; docs/roadmap/00-decisions.md rows OD-86, OD-90
and OD-91. Then check that these exist as this prompt assumes: the two
databases granivan_paper and granivan_live with the roles of section 3.4 (Step 0c), the
Clock (Step 0b2), and the ledger's readLedgerWritable (Step 0d). If one differs, stop
and report.

1. Skeletons for desk, worker, validator, validator-review and executor (TypeScript,
   in apps/ and services/). Each has a main that loads its configuration, connects to
   its database with its own role, serves GET /livez (the process is up) and GET
   /readyz (a closed list of checks, each named, each returning ok or a code; any
   failing check makes readyz 503 and the body lists the codes), and exits on SIGTERM.
   No business logic. Each process connects with its role of its binding
   (<base>_paper or <base>_live, Step 0c). apps/desk gets a plain Node HTTP entry for
   these two routes; do not add Next.js in this step.
2. Bindings (G41). Every order-path process takes its binding from its process name:
   validator-paper, validator-live, validator-review-paper, validator-review-live,
   executor-paper, executor-live, worker-paper, worker-live. A process whose name and
   configured binding disagree refuses to start with BINDING_MISMATCH. The database
   name must equal the binding's (granivan_paper or granivan_live), and the
   database_binding row of Step 0c must name the same binding, else
   DATABASE_BINDING_MISMATCH. desk is not on the order path and is one process, as
   section 3.2 lists it: it connects with the desk role to each binding database
   through a connection named per binding (the live one is not opened while
   LIVE_BINDING_ENABLED of item 3 is false; once Step 7d removes the constant, only
   the desk role's grants gate it, OD-92), holds no signing key and no broker
   credential, and labels every read with the binding it came from. Do not create
   desk-paper and desk-live processes; section 3.2 does not have them.
3. Live brake (G31). A source constant LIVE_BINDING_ENABLED = false in packages/core.
   Every live-binding process refuses to start with LIVE_NOT_ENABLED while it is
   false. Step 7d replaces it with the promoted-manifest check (OD-90). Nothing in
   this step sets it to true, and a guard fails if any file other than its definition
   assigns it.
4. Typed configuration per zone (G12). One module per process with a Zod schema of
   required keys and no defaults in code. Configuration is data: a file under
   deploy/config/<process>.yaml plus secret file paths. A database password is read
   from a secret-file path, never from a connection URL (OD-91). Startup fails fast,
   before any connection, on a missing key, an empty string (treated as unset), an
   unknown key, a database connection URL that carries a password, and the same
   secret value configured for two different keys (CONFIG_REFUSED with the key name,
   never the value). A pydantic-settings helper in py/core gives Python services the
   same rules; its first user is Step 1b. Each schema has three profiles: dev (the dev
   stack of Step 1a2), paper and live. A key declared only in the dev profile (for
   example a flag that selects a fake server) is an unknown key in the paper and live
   profiles and refuses start, so no paper or live configuration can select a dev-only
   behaviour; a guard test proves it for one planted dev-only key.
5. Secrets per zone (G28, MH-25). Secret paths are /run/secrets/<name>, one file per
   secret, mode 0400. Each process declares the secret names it may read; reading any
   other name is refused (SECRET_NOT_IN_ZONE). Every secret name of an order-path
   process ends in its binding as a whole token (`<name>-paper` or `<name>-live`); a
   paper process refuses a name or path whose binding token is `live`, and a live
   process one whose token is `paper` (SECRET_BINDING_MISMATCH). Match the token, not
   a substring: "delivery" contains "live" and must not trip the check, and a name
   with no binding token is refused for an order-path process. The key paths are
   declared now and mode-bound: validator-paper's signing key path, executor-paper's
   public key path, and their live twins. Only validator-paper and validator-live may
   declare a signing key path (G28); a guard fails if validator-review, worker,
   executor or desk declares one. No key is generated in this step (paper key in Step
   1d, live key in Step 7c), so the validator's readyz reports SIGNING_KEY_ABSENT
   until then.
6. Typed errors with stable codes in packages/core/errors: a closed union of codes;
   every refusal in this step uses it. A guard fails on a thrown string or a bare
   Error in services/. Actor context in packages/core: built once per entry point and
   passed explicitly (actor id, nullable; actor type OPERATOR, DEVICE, JOB, SERVICE or
   SYSTEM; zone; binding; account_id where it applies). An absent optional field
   only narrows and never grants; a job or system actor has a null actor id plus its
   type, never a made-up person id (inflect-compliance src/app-layer/types.ts and
   src/app-layer/context.ts, pattern only).
7. readyz for the executor and the worker includes the ledger check: it reads the
   calling process's own ledger_status row on the "system" chain (OD-86), and UNKNOWN
   or UNWRITABLE from readLedgerWritable reports LEDGER_UNWRITABLE. The ledger's
   required options of Step 0d (the two staleness limits, the lock timeout, the spool
   root) become required keys of the worker and executor configuration.

Out of scope: compose files and zone networks (Step 7b); egress proxy (later); key
generation (Steps 1d, 7c); the job queue (Step 0f); any broker service.

Ported from inflect-compliance: src/env.ts (the pattern only: plain Zod, drop its
variables), src/lib/security/startup-encryption-check.ts (fail fast before serving),
src/app/api/livez/route.ts and src/app/api/readyz/route.ts (not the legacy health
route), src/lib/errors/types.ts (drop the env read and compliance codes),
tests/guardrails/encryption-key-enforcement.test.ts (the guard that every process
entry runs the boot refusal). Reference only: src/lib/security/encryption.ts and
encryption-constants.ts (key-domain separation: one key, one purpose, a named domain
string per use; no field encryption is built in Phase 0), and
src/lib/auth/api-key-auth.ts, src/lib/auth/api-key-path-scope.ts and
src/lib/agentic/agent-authority.ts (each process has its own identity: its own
database role and its own declared secret names; the MCP trust boundary between the
TypeScript and Python services is built in Step 1a, and the Validator's signed
single-use ticket stays the only capability to submit an order). Compose files and
zone networks are Step 7b's, not this step's.

Tests: each refusal code in items 2 to 5 has a test that starts the process (or its
loader) with the bad input and asserts the code and a non-zero exit; a paper process
given a live database URL refuses; every live process refuses with LIVE_NOT_ENABLED;
readyz returns 503 with LEDGER_UNWRITABLE when ledger_status is unreadable; readyz
passes its ledger check when the process's own ledger_status row on the "system" chain
is fresh, and fails it when that row is stale while another process's row on the chain
is fresh (OD-86); a database URL carrying a password refuses start with CONFIG_REFUSED
(OD-91); the refusal message never contains a secret value (a test plants one and
searches the output); the pydantic-settings helper refuses a missing key, an empty
string, an unknown key and a repeated secret value in pytest, with the same codes.

Rollback plan and risk note: the pull request carries both. Rollback: revert; no
process runs in production yet. Risk to state: a configuration path that lets a paper
process read a live value, and a default that hides a missing key.

Deliver per the Definition of done. This step is Significant (zone configuration and
the paper/live security boundary).
```

**Hardening.**

- [ ] A paper process given any live secret, key path or database name refuses to start.
- [ ] Every live process refuses to start with `LIVE_NOT_ENABLED`; only one file defines the constant.
- [ ] A missing key, an empty string and an unknown key each refuse start with the key named.
- [ ] Two keys holding the same secret value refuse start.
- [ ] A database connection URL that carries a password refuses start with `CONFIG_REFUSED`; the password is read only from its secret file (OD-91).
- [ ] `readyz` reads the process's own `ledger_status` row on the `system` chain; another process's fresh row does not make it pass (OD-86).
- [ ] Reading a secret outside the process's declared list is refused.
- [ ] No refusal message or log line contains a secret value.
- [ ] `readyz` lists every failing check by code and returns 503.
- [ ] A process whose name and binding disagree refuses with `BINDING_MISMATCH`.
- [ ] The secret binding check matches a whole token: a name containing "delivery" passes, `signing-key-live` in a paper process refuses.
- [ ] Only the two validator signer processes can declare a signing key path (G28).
- [ ] A paper process connected to a database whose `database_binding` row reads LIVE refuses with `DATABASE_BINDING_MISMATCH`, whatever the database name.
- [ ] A key declared only in the dev profile refuses start in the paper and the live profile.

**Exit.** All five process kinds start for paper (desk as its single process), report
readiness, and refuse every live, foreign or missing configuration value.

---

### Step 0f — Postgres job queue, observability interface and shutdown

**Goal.** BRAIN runs idempotent jobs on a Postgres queue; the Executor and the
Validator cannot take work from it; every process logs with redaction and stops in a
bounded order.

**Depends on.** 0e · **Change class.** Significant (schema migration for the queue;
G48 guards the order path) · **Open decisions.** None (OD-43 decided as D45; OD-87
settled).

```text
You are implementing Step 0f of the granivan roadmap: Postgres job queue, observability interface and shutdown.

Read first: docs/roadmap/02-architecture.md sections 3.2 (the job-queue paragraph),
3.4, 11 (G3, G28, G35, G36, G48) and 18.4 (metrics and logs; the store is chosen in Step
7f); docs/roadmap/00-decisions.md rows D45, OD-43 and OD-87. Then check that these
exist as this prompt assumes: the process skeletons with livez, readyz and SIGTERM
handling (Step 0e), the ledger's sealInTransaction (Step 0d) and the roles of section
3.4 (Step 0c). If one differs, stop and report.

1. Choose the queue (D45). Compare pg-boss and graphile-worker on measured facts:
   licence, latest release and its date, supported Postgres versions (including the
   one pinned in Step 0c), whether a job can be enqueued on the same connection and
   transaction as a Prisma write, and the tables and functions it creates. Write each
   finding as a fact file docs/facts/<YYYY-MM-DD>-<slug>.md and the choice as an
   implementation note. Pin the chosen package exactly. Also measure, and record as a
   fact, whether the library creates or migrates its own schema when a worker starts.
   No process migrates on start (Step 0c), and no application role may create
   objects: the queue's schema is installed by the migrate command as
   granivan_migrator, and the worker starts with the library's own install turned
   off. Put the library's schema SQL, produced by the pinned version, into a Prisma
   migration under prisma/migrations/, and add a test that the installed schema equals
   what that version would install, so a version bump without a new migration fails.
   A library whose start-up install cannot be turned off counts against it.
   Record the library's retry default too: every job class sets its retry count and
   back-off in configuration (required keys, no default taken from the library).
2. Queue in apps/worker only. Its tables are writable by the worker role only. An
   enqueue may share the worker's transaction with its own ledger write
   (sealInTransaction); a test proves a rolled-back transaction leaves neither the
   job nor the record. The Executor and the Validator neither take nor enqueue jobs:
   they poll their own tables and verify every object (G48). They talk to BRAIN only
   through rows. A guard test fails if any file under services/executor or
   services/validator imports the queue package, and a database test proves the
   executor and validator roles have no privilege on the queue tables.
3. runJob(name, payload, fn) wrapper: opens a logging context (job name, job id,
   attempt), requires an idempotency key, and for scheduled jobs derives it from the
   job name and the period bucket (for example the America/New_York trading date),
   so a duplicate enqueue of the same period does nothing. Queue isolation: one named
   queue per job class with its own concurrency. An executor registry maps job names
   to handlers; a schedule table lists every scheduled job with its cron pattern in
   America/New_York and a written reason for its time. A runtime-wiring guard fails
   when a registered job is not scheduled or enqueued anywhere, or a scheduled job has
   no handler.
4. Heartbeat: each worker process writes a proof-of-work row (process, last job
   finished, at) in Postgres after real work, not on a timer alone; readyz reports
   WORKER_STALE when it is older than a configured limit (a required key, no
   default). One row per job class, not one global row. The limit is at least 3 times
   the cadence of the job class it watches (a guard checks it). This is liveness only,
   not the dead-man switch: the heartbeat that runs off the Mac is Step 7f's.
5. Logging: one structured logger per language (JSON lines). The same field names in
   TypeScript and Python, listed in one schema file. Redaction by key name and by
   value pattern, using the .secret-patterns file of Step 0a2; account numbers are
   redacted by pattern too. No console.log or print in application code (lint and
   ruff rules). Failure codes in log lines come from the closed code union of Step
   0e, never free text. A lint rule local/no-raw-prompt-logging refuses passing a
   model request or response body, or a field named as prompt or completion text, to
   the logger; no model call exists yet, so it ships with its scope globs (the
   worker's model-slot directory, services/validator-review, any model client
   package) and a RuleTester test.
6. Metrics and traces: emit through an interface (counter, histogram, gauge, span).
   This step ships a no-op sink and an in-memory sink for tests; Step 7f picks the
   store. No exporter, no network endpoint. A job carries its trace context from the
   enqueue to the run through an explicit carrier in the job row; the carrier never
   enters a ledger payload. Metrics count outcomes per pass (records sealed, jobs
   done, jobs refused), not wrapper calls, and no account id, alias or order id is a
   metric label.
7. Graceful shutdown: an ordered list of stages per process (stop taking work, finish
   or release the current job, stop the sealer after its current append, flush logs),
   each with a budget. Shutdown never waits to seal the whole spool: every
   acknowledged line is already fsync'd (Step 0d) and is sealed on the next start.
   Each stage has a budget
   in milliseconds from configuration, and a total under the container grace period
   (a required key). A stage that overruns is cut and logged; a throwing stage never
   skips the next. A guard checks the budgets sum below the ceiling.
8. Egress scanner, the egress half (port plan: Step 0f; Step 10a0 and Step 11b build
   on it and do not write a second one). A pure function in
   packages/core/egress-scan: scan(value) -> list of rule ids, never the matched
   text. It first normalises the input (Unicode NFKC, invisible and bidirectional
   control characters removed) and scans object keys as well as values; past a
   fixed nesting depth it returns a hit, never a pass. Rules: the .secret-patterns
   families of Step 0a2, with its Ed25519 rule as OD-87 sets it (every PEM and PKCS#8
   form, and raw hex only next to a key-like name), and broker account-number shapes
   (the IBKR and Alpaca formats are unknown here: write the shapes you rely on as a
   fact file, and leave a dated marker that Steps 1b and 5b verify them).
   High-entropy rules must not fire on OCC symbols, client order ids or contract ids,
   and no rule fires on the no-hit vectors of Step 0a2 (SHA-256 values, content ids,
   public keys and signatures, OD-87): a test feeds each. Write it in TypeScript and
   as a Python twin in py/core, both passing one shared vector file. In this step it
   has two users: the logger in both languages runs it on every line after redaction
   and drops a line that still hits (counted, never written); and the TypeScript
   sealing API of Step 0d refuses a payload with a hit with LEDGER_PAYLOAD_SECRET.
   The Python sealing API of Step 0d2 does the same: whichever of Step 0f and Step 0d2
   merges second wires it and adds the test. Phase 10 hands the scanner the
   model-view allowlist.

Out of scope: any real job (Phase 1 adds them), the metrics store (Step 7f), alerting.

Ported from inflect-compliance (shapes only; no BullMQ or Redis code):
src/lib/observability/job-runner.ts, src/app-layer/jobs/executor-registry.ts,
src/app-layer/jobs/schedules.ts, src/app-layer/jobs/queue.ts,
tests/guardrails/runtime-wiring-coverage.test.ts, src/lib/observability/logger.ts (drop
tenant enrichment), src/lib/observability/shutdown.ts, shutdown-budget.ts,
tests/guardrails/shutdown-budget-sanity.test.ts; src/app-layer/jobs/worker-heartbeat.ts,
scripts/worker-healthcheck.ts and tests/guards/worker-heartbeat-wiring.test.ts (proof of
work, one row per job class); src/app-layer/jobs/drain-pages.ts,
src/app-layer/jobs/fan-out.ts, src/lib/agentic/failure-isolation.ts and
tests/guards/fan-out-bucket-matches-schedule.test.ts (per-item failure isolation; the
dedupe key changes every period, held by the bucket test; drop tenant buckets and the
integration-metrics import); src/app-layer/jobs/register-schedules.ts and
tests/guards/scheduler-orphan-reconciliation.test.ts (a schedule removed from the
table is removed from the queue); src/app-layer/jobs/types.ts (one retry-policy row
per job class); src/lib/observability/job-trace.ts and instrumentation.ts (explicit
carrier, no Next.js hook); src/lib/observability/metrics.ts (the shape only; about
4,000 lines of compliance instruments stay behind); src/app-layer/context-system.ts
and tests/guards/worker-import-graph.test.ts (a job re-reads what it acts on when it
runs and never trusts a snapshot in its payload; retarget the graph test to per-zone
import rules, of which the G48 guard is one);
src/app-layer/ai/guard/egress-scanner.ts, normalize.ts, patterns.ts,
src/lib/text/invisible-chars.ts and tests/unit/egress-high-entropy-paths.test.ts (the
egress half only; replace inflect's secret list); eslint-rules/rules/no-raw-prompt-logging.js
(rewrite its scope globs and field names for granivan).

Tests (real Postgres): a duplicate scheduled enqueue in one period runs once; a
rolled-back transaction leaves no job and no ledger record; the import guard fails on
a planted import under services/executor; the executor role is refused on the queue
tables; a planted secret in a log field is redacted in both languages; a shutdown
stage that hangs is cut at its budget, later stages still run, and every acknowledged
spool line is still in the spool and seals on the next start; the queue tables were
installed by the migrate command and the worker role cannot create an object; the
egress scanner finds a planted key in a value, in an object key and behind an
invisible character, does not fire on an OCC symbol, a client order id or a no-hit
vector of Step 0a2 (OD-87), and a ledger payload carrying a planted key is refused
with LEDGER_PAYLOAD_SECRET (in Python too if Step 0d2 is merged); the TypeScript and
Python scanners pass the same vector file; a heartbeat limit under 3 times its job's
cadence fails the guard; a log call carrying a planted prompt body fails
local/no-raw-prompt-logging.

Rollback plan and risk note: the pull request carries both. Rollback: revert and drop
the queue tables; no job runs yet. Risk to state: a path by which the Executor or the
Validator could receive work it did not verify, and a log line that carries a secret.

Deliver per the Definition of done. This step is Significant (queue schema migration
and the G48 boundary on the order path).
```

**Hardening.**

- [ ] The queue choice is backed by fact files and a decision note.
- [ ] Neither `services/executor` nor `services/validator` imports the queue package; a planted import fails CI.
- [ ] The `executor` and `validator` roles have no privilege on any queue table.
- [ ] A job and a ledger record in one transaction commit together or not at all.
- [ ] A second enqueue for the same period bucket does nothing.
- [ ] A registered job with no schedule or caller fails the wiring guard.
- [ ] A secret or account number in any log field is redacted in TS and Python.
- [ ] A hanging shutdown stage is cut at its budget and later stages still run; no acknowledged spool line is lost by the cut.
- [ ] The queue schema is installed by the migrate command; the worker does not install or migrate it at start, and each job class's retry count is a required configuration key.
- [ ] Shutdown budgets sum below the configured ceiling, checked by a guard.
- [ ] The egress scanner returns rule ids only, scans keys and values after normalisation, returns a hit past its depth limit, and does not fire on OCC symbols, client order ids or the no-hit vectors of Step 0a2 (OD-87).
- [ ] A ledger payload with a planted key is refused with `LEDGER_PAYLOAD_SECRET` in TypeScript, and in Python once Steps 0f and 0d2 are both merged; a log line that still hits after redaction is dropped and counted.
- [ ] No metric label carries an account id, an alias or an order id; a job's trace carrier never enters a ledger payload.

**Exit.** The worker runs an idempotent sample job on the Postgres queue; the order-path
processes are proved unable to use it; logs redact; shutdown is bounded.

---

### Step 0H-review — Hardening review of Phase 0

**Goal.** A fresh session tries to break the types, the canonical JSON and the ledger,
and the drills show the stated outcomes.

**Depends on.** 0a2, 0c2, 0d2, 0f · **Change class.** Significant (it may change
`packages/core`, `packages/ledger` and the ledger schema to fix what it finds) · **Open
decisions.** None (OD-86 settled).

```text
You are implementing Step 0H-review of the granivan roadmap: Hardening review of Phase 0.

Read first: this phase file (docs/roadmap/phases/phase-00-foundation.md) in full;
docs/roadmap/02-architecture.md sections 4.13, 11 and 13.6; docs/roadmap/00-decisions.md
row OD-86; the implementation notes of Steps 0-pre to 0f. Then check that these exist
as this prompt assumes: canonical JSON and golden vectors in both languages (0b),
Money, ContractId and Clock (0b2), the role grants and their tests (0c), the
migration-safety job (0c2), the ledger, spool, verifiers and vendor_blob (0d, 0d2),
the sealer that runs as a child process (0d), the configuration refusals (0e) and the
queue boundary (0f). If one differs, stop and report.

You are a reviewer whose job is to break Phase 0, not to confirm it. Work in this
order and record every finding, fixed or not, in the implementation note.

1. Mutation testing. Port inflect-compliance scripts/mutation-proof.ts (with its
   tests/helpers/jest-summary.ts reader) and add a reader for the pytest summary. Run it on: canonicalJson and canonical_json (key order,
   number refusal, string escaping, decimal-string grammar); contentId (domain tag,
   separator byte); Money (currency check, rounding mode, minor-unit scale); notional
   (the multiplier); the ledger hash (field order, length prefix, the zero prev_hash);
   the verifiers (each failure code); the egress scanner of Step 0f (normalisation,
   key scanning, the depth limit). Every surviving mutant is a finding: add the
   test that kills it, or write down why the mutant is equivalent.
2. Cross-language attack. Generate at least 10,000 random JSON values (fast-check and
   hypothesis, seeded) and require byte-equal canonical output and equal ids in both
   languages, or the same refusal code. Include deep nesting, long strings, surrogate
   pairs and decimal strings at the edge of the grammar.
3. Tamper tests on the ledger: edit one field of a stored record, delete a record,
   swap two records, change written_at, append a record with a valid hash but the
   wrong prev_hash, and truncate the chain tail. Each must be reported by both
   verifiers with the expected code, or the truncation must be visible against the
   highest ledger_status.last_sealed_seq among the chain's rows (OD-86). Truncation
   that no check can see is a finding.
4. Role attack: as each application role, try every write the section 3.4 table
   forbids that exists after Phase 0, plus TRUNCATE, ALTER, CREATE TRIGGER, disabling
   a trigger, SET session_replication_role = replica, ALTER or replace ledger_append,
   creating a function in any schema on its search path, reading
   broker_account_number through `SELECT *`, a view or a function, and reading an
   IBKR-class vendor_blob row from any role but validator and executor. Each must
   fail.
5. Configuration attack: try to start each paper process with one live value at a
   time (key path, database name, process name, secret file, a database whose
   database_binding row reads LIVE, a spool directory of the other binding) and each
   live process at all. Each must refuse with its code and leak no value. Try to insert
   a LIVE account into granivan_paper; it must refuse with ACCOUNT_BINDING_MISMATCH.

Drills (run them, record the outcome against the expected one). Write each drill as a
script under scripts/drills/phase-0/ and run them from a workflow on a GitHub-hosted
runner (sudo is available there for the tmpfs mount) against the Postgres harness. A
workflow_dispatch trigger works only once the file is on main, so the workflow also
runs on pull_request with a paths filter on scripts/drills/phase-0/ and its own file:
it runs on this pull request and not on unrelated ones (G50); no broker and no vendor is involved (G49). Paste each run's outcome
and the run link into the implementation note.
- Kill the sealer process with SIGKILL between the spool fsync and the database
  commit, at least 20 times at random points under load. Expected: on restart every
  acknowledged record is in the chain exactly once, the torn tail is cut and logged,
  and both verifiers pass.
- Delete every row of vendor_blob referenced by payload_refs. Expected: both verifiers
  pass; a reader asking for a blob gets BLOB_ABSENT, never a silent empty value.
- Make the ledger table unwritable (revoke EXECUTE on ledger_append from the worker
  and executor roles) while each has records spooled for the "system" chain.
  Expected: the failed seal attempt turns each process's own ledger_status row on
  that chain UNWRITABLE (OD-86), so readLedgerWritable returns UNWRITABLE
  within one seal attempt, readyz on the worker and the executor reports
  LEDGER_UNWRITABLE, and spooled records seal once EXECUTE is restored.
- Fill the spool disk to its last megabyte (a small tmpfs). Expected: the writer
  refuses to acknowledge (LEDGER_SPOOL_UNWRITABLE) rather than acknowledge without
  fsync.
- Run the worker's and the executor's sealers as child processes and stop each with
  SIGSTOP while its writer keeps appending to the spool (OD-86). Expected:
  readLedgerWritable, reading each process's own ledger_status row, returns UNWRITABLE
  once sealer_seen_at or oldest_unsealed_at passes its configured limit, readyz on the
  worker and the executor reports LEDGER_UNWRITABLE, and after SIGCONT every
  acknowledged line seals exactly once.
- Place one paper spool line in the live sealer's spool directory. Expected: the
  sealer stops at that line with LEDGER_SPOOL_BINDING_MISMATCH, nothing is sealed
  into the live chain, and no later line is skipped past it.

Fix every finding in this pull request if it is small and in scope; otherwise open an
issue and name it in the pull request as a blocker. A finding on a money path is never
deferred.

Rollback plan and risk note: the pull request carries both. Rollback is a revert of
the fixes; the drills leave no state.

Deliver per the Definition of done. This step is Significant (it may change the ledger,
packages/core and their schema).
```

**Drills.**

| Drill | Expected outcome |
| --- | --- |
| SIGKILL between spool fsync and database commit, 20 or more times under load | Every acknowledged record appears exactly once; torn tail cut and logged; both verifiers pass |
| Every referenced `vendor_blob` row deleted | Both verifiers pass; a blob read returns `BLOB_ABSENT` |
| `ledger_append` made unexecutable, with records spooled for the `system` chain | Each process's own `ledger_status` row reads `UNWRITABLE` within one seal attempt; `readyz` reports `LEDGER_UNWRITABLE`; spooled records seal after restore |
| Spool disk full | The writer refuses to acknowledge with `LEDGER_SPOOL_UNWRITABLE` |
| Sealer child process stopped (SIGSTOP) while its writer keeps appending | `UNWRITABLE` on that process's own `ledger_status` row once the staleness limit passes; `readyz` reports `LEDGER_UNWRITABLE`; after SIGCONT every acknowledged line seals exactly once |
| A paper spool line in the live sealer's spool | The sealer stops with `LEDGER_SPOOL_BINDING_MISMATCH`; nothing reaches the live chain; nothing is skipped |

**Hardening.**

- [ ] No surviving mutant in canonical JSON, content ids, Money, notional, the ledger hash, the verifiers or the egress scanner, or each survivor is written down as equivalent.
- [ ] 10,000 seeded random values give equal bytes or equal refusals in both languages.
- [ ] Every tamper case is reported by both verifiers with the expected code.
- [ ] Every forbidden role action, including disabling a trigger, `session_replication_role`, replacing `ledger_append` and creating a shadowing function, fails.
- [ ] No role but `validator` and `executor` reads `broker_account_number` or an IBKR-class blob, by any route.
- [ ] Every paper process refuses each live value, one at a time.
- [ ] Every drill above reached its expected outcome, with the run recorded.

**Exit.** Every finding is fixed or filed as a named blocker, every drill reached its
expected outcome, and the review is recorded. This step blocks the money-path steps of
Phase 1.

---

### Step 0H-evidence — Operational evidence of Phase 0

**Goal.** The ledger verifier and pull-request CI meet their time budgets on the CI
runner, measured, not assumed.

**Depends on.** 0H-review · **Change class.** Significant (a measurement and a recorded
fact, but it adds a workflow under `.github/workflows/`, which the path rule of Step 0a2
classes Significant) · **Open decisions.** None.

```text
You are implementing Step 0H-evidence of the granivan roadmap: Operational evidence of Phase 0.

Read first: this phase file; docs/roadmap/02-architecture.md sections 11 (G50) and 13.1
(operational evidence is never ticked from a test); the verifier CLIs of Steps 0d and
0d2; the weekly CI-time workflow of Step 0a. Then check that these exist as this
prompt assumes: `granivan-ledger verify` and `python -m granivan_core.ledger verify`
both exist and read in pages; the weekly CI-time job writes p50 and p90. If one
differs, stop and report.

1. Write scripts/ledger/seed-synthetic.ts: it seals 100,000 synthetic records into one
   chain of a scratch database on the CI runner, with realistic payload sizes (median
   2 KB, a 1% tail at 32 KB) and payload_refs on 10% of records, with every referenced
   blob absent.
2. Add a workflow with a schedule, a workflow_dispatch trigger, and a pull_request
   trigger with a paths filter on scripts/ledger/ and the workflow file only (so it
   runs on this pull request and not on unrelated ones, G50). It seeds the chain once
   and runs each verifier 5 times. The run on this pull request gives the recorded
   figure. Record the median and the worst time of each, the runner
   type, the Postgres version and the commit. The criterion is under 60 s for the
   TypeScript verifier on 100,000 records. Record the Python figure beside it.
3. Read the weekly G50 report for the last full week: pull-request CI p90 at most 15
   minutes. If it is over, the fix (sharding or moving a suite to a scheduled job) is
   part of this pull request.
4. Write both results as fact files docs/facts/<YYYY-MM-DD>-ledger-verify-ci.md and
   docs/facts/<YYYY-MM-DD>-pr-ci-p90.md, and note that the ledger figure is measured
   again on the Mac in Step 7H-review.

Global rules: G49 (no vendor call), G50.

Tests: none beyond the scripts' own smoke test (seed 100 records, verify once); this
step's proof is the recorded run.

Rollback plan and risk note: the pull request carries both. Rollback: remove the
workflow and the seed script; no product code changes unless a budget fails. Risk to
state: a figure taken on a chain that does not look like real records (payload sizes,
payload_refs), so the budget passes here and fails on the Mac.

Deliver per the Definition of done. This step is Significant by path (a new workflow);
it is a measurement.
```

**Operational evidence.**

- [ ] 100,000 synthetic records verified in under 60 s by the TypeScript verifier on the CI runner, median of 5 runs, recorded as a fact file with runner and commit.
- [ ] The Python verifier time on the same chain recorded beside it.
- [ ] Pull-request CI p90 at most 15 minutes over one full week, from the weekly report.
- [ ] A merge to `packages/ledger` after the measurement restarts this window: the run is repeated on the new commit.

**Must close before.** The soak starts (Step 7H-evidence). It never blocks the build
steps of Phase 1.

**Exit.** Both figures are recorded as fact files and meet their budgets.
