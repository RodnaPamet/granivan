# What to port from inflect-compliance

> **Status: living design** — a port plan. Paths are in the `inflect-compliance` repository as read on
> 2026-12-08. A path that has moved is found by its file name.

inflect-compliance is the owner's production codebase: TypeScript, Next.js, Prisma, PostgreSQL, a job worker, a hash-chained audit trail, an agent platform with a write ladder, a System 1 seam for Jev, a knowledge store, and a full UI. granivan ports from it wherever the fit is real. This file lists what, in which mode, for which roadmap phase, and what to strip.

## How this list was made

- The repository was read along **22 subsystem dimensions**. Each produced an inventory of components with source paths.
- **Each inventory was reviewed adversarially** by a second agent against the source. Corrections are applied here: the tables show the corrected mode, effort and paths.
- **A coverage critic** then looked for what fell between the dimensions and resolved the cases where two dimensions disagreed. That is Part E.
- The result is **398 items**.

## How to read it

| Column | Meaning |
| --- | --- |
| **Mode** | `LIFT`: copy with trivial edits. `ADAPT`: copy and rework for trading. `PATTERN`: rebuild the idea, do not copy the code. `REFERENCE`: read it when building. |
| **Pri** | `P0`: Phases 0–1, the walking skeleton. `P1`: Phases 2–7, up to the paper soak. `P2`: Phases 8–13. `P3`: later, or optional. |
| **Phase** | The roadmap phase, and the step where known, in which the item is first needed. |
| **Strip or change** | The compliance-specific coupling to remove, and any defect found in review that the port must fix. |

Three rules apply to every row:

1. **The architecture wins.** If an item conflicts with a global rule in [`02-architecture.md`](02-architecture.md), it is listed under "Do not port" with the rule it would break.
2. **No tenant machinery.** granivan has one owner and one tenant (D1). Row-level security, tenant keys, roles and organisations are stripped everywhere.
3. **A port is not a copy of a test count.** Port the behaviour and the tests that fail when the behaviour breaks. Guards that pin the shape of one old diff stay behind.

## Summary

| Mode | Items |
| --- | --- |
| LIFT | 19 |
| ADAPT | 171 |
| PATTERN | 150 |
| REFERENCE | 57 |
| other | 1 |

| Priority | Items |
| --- | --- |
| P0 | 150 |
| P1 | 68 |
| P2 | 154 |
| P3 | 26 |

## Sections


**Part A — The order path, records, security and operations**

- [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation) — 21 items
- [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation) — 15 items
- [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets) — 16 items
- [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer) — 17 items
- [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown) — 19 items
- [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails) — 21 items
- [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement) — 12 items

**Part B — Agents and models**

- [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it) — 14 items
- [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only) — 19 items
- [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit) — 19 items
- [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii) — 12 items
- [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam) — 15 items
- [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records) — 18 items
- [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations) — 8 items
- [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports) — 16 items
- [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker) — 14 items

**Part C — The library and the numbers**

- [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag) — 20 items
- [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns) — 16 items

**Part D — The operator interface**

- [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts) — 17 items
- [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms) — 23 items
- [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n) — 18 items
- [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views) — 20 items

**Part E — What fell between the inventories**

- [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton) — 28 items

## Index by phase

Each line is an item and the section that describes it. A phase drafter starts here.

<details><summary><b>Phase 0 — Foundation</b> (74 items)</summary>

- `0 (0H)` Mutation-proof harness — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0H), optional` Suite isolation checker — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0a)` CI security gates — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` CLAUDE.md, new-subsystem checklist, guard naming — PATTERN — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Change-class gate and PR template — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Composite CI setup action — REFERENCE — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Coverage floors and suite population pin — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Dated deferral markers and budget files for checks — PATTERN — [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations)
- `0 (0a)` Dependabot under merge-on-green — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Doc classes and docs-accuracy idea — REFERENCE — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Guard-test helpers — LIFT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Local ESLint plugin layout — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Phased-roadmap and step-prompt format — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0a)` Pin third-party Actions by commit SHA — PATTERN — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Python evaluation image pinning — PATTERN — [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations)
- `0 (0a)` Python sidecar boundary and pins — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0a)` Required-check discipline and steward skill — PATTERN — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0a)` Runtime image and dependency pinning — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0a)` Secret detection, pre-commit and CI, with a firing test — LIFT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `0 (0a)` Supply-chain gates and their strictness ratchet — ADAPT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `0 (0a)` Verification states and operational-evidence table — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0a), enforced from 1e` Ban retrying HTTP helpers on the order path — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0a), optional` Local CI runner — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0a); 7 (7f)` Claude Code runbook skills packaging — REFERENCE — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `0 (0b)` Injected clock and relative fixture clocks — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0b)` Money and decimal discipline — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0b)` Signature suite, Ed25519 only — LIFT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `0 (0b)` Typed errors and API error wrapper — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `0 (0c)` Data-layer conventions — PATTERN — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `0 (0c)` Layer and repository conventions — PATTERN — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `0 (0c)` Migration discipline guards and runbook — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0c)` Migration safety — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0c)` Per-zone database roles and a grant coverage test — REFERENCE — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `0 (0c)` Real-Postgres test harness — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0c)` Schema and query hygiene guardrails — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0c)` Schema shapes and the ten standing rules — REFERENCE — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `0 (0c), optional` Seeders fail loudly — REFERENCE — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0c, 0d)` Append-only enforcement in the database — ADAPT — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `0 (0d envelope); 1 (1f taxonomy)` Ledger record envelope and trade-lifecycle taxonomy — PATTERN — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `0 (0d)` Never-amend rule and more than one chain — REFERENCE — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `0 (0d)` Recording-failure policy and the fallback spool — PATTERN — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `0 (0d)` Single-write-seam guards — PATTERN — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0d); incremental and anchor in 6a` Chain verifier (library, CLI, total-order guard) — ADAPT — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `0 (0d, 0H)` Ledger acceptance tests — PATTERN — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `0 (0d, 0e)` Actor context — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `0 (0d; canonical JSON in 0b)` Canonical hashing and single-seam ledger writer — ADAPT — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `0 (0e networks; proxy and proof 7b, 7H)` Zone confinement: internal network, CONNECT egress proxy, per-run proof — PATTERN — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `0 (0e)` Boot refusal on bad keys, with an encrypt/decrypt sentinel — LIFT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `0 (0e)` Crypto primitives and key-domain separation — LIFT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `0 (0e)` Every image pinned by digest — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0e)` Liveness and readiness probes, Redis policy check — ADAPT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0e)` Repo-canonical compose per zone — PATTERN — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `0 (0e)` Typed env validation — PATTERN — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `0 (0e; 1a)` Service credentials and the TS, Python and MCP trust boundary — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `0 (0e; IB Gateway 5a)` Third-party container hygiene — PATTERN — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `0 (0f)` Egress scanner and normaliser (egress half) — ADAPT — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `0 (0f)` Enqueue seam, job-id rule, retry-policy table — ADAPT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Error reporting with pinned posture — REFERENCE — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Executor registry, worker entrypoint, `runJob`, bundle — ADAPT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Fan-out, drain-pages, per-item failure isolation — LIFT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Graceful shutdown: ordered, budgeted stages — ADAPT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Guard and record invariant tests — ADAPT — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `0 (0f)` Log redaction and fixed-vocabulary failure codes — ADAPT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `0 (0f)` No-raw-prompt-logging lint rule — ADAPT — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `0 (0f)` Outcome metrics per pass — PATTERN — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Queue isolation per class of work — PATTERN — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Redis client with a no-eviction start-up check — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `0 (0f)` Runtime-wiring coverage guard — ADAPT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Runtime-wiring coverage guard — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `0 (0f)` Schedule table, registration, orphan removal — ADAPT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Structured logging and redaction — ADAPT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Tracing and job trace propagation — ADAPT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f)` Worker heartbeat by proof of work — LIFT — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `0 (0f; used in 1e)` Job contexts re-resolved at run time, worker import-graph guard — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)

</details>

<details><summary><b>Phase 1 — Walking skeleton</b> (79 items)</summary>

- `1 (1H drills; scheduled from 4e)` Kill drill that proves absence — PATTERN — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `1 (1H)` Crash scenario tables as the Executor's test spec — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1H)` Stress tests for dispatch, locks and resume-reconcile — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `1 (1a)` Broker result validation and output-schema pinning — PATTERN — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `1 (1a)` Crash points scripted into the fake broker — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1a)` Fake broker MCP server — ADAPT — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `1 (1a)` Invariant tests for wire, client and pins — ADAPT — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `1 (1a)` MCP client and wire transport — ADAPT — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `1 (1a)` MCP protocol module — ADAPT — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `1 (1a)` Minimal JSON Schema subset validator — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `1 (1a)` Read/write classification — LIFT — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `1 (1a)` Tool definition pinning and drift refusal — ADAPT — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `1 (1a, 1e)` Executor rail chain and broker adapter contract — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1b)` Check the account named in every broker response — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1b)` Credential placement and host binding — PATTERN — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `1 (1b)` Exactly one connection; never choose or fall back — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1b); 5 (5f)` Connection write-readiness with UNKNOWN — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1c)` One validated reader per sidecar results payload — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `1 (1c)` Required-input refusal — PATTERN — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `1 (1c); 3 (3c)` Invariant tests to port as behaviour — REFERENCE — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `1 (1c, 1f)` Cycle pin at admission (write-once, refuse before the row exists) — PATTERN — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `1 (1d)` Envelope breach detection — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `1 (1d)` Four-state Measure figure type — ADAPT — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `1 (1d)` Observation-freshness rail — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1d)` Outcome order: precondition, FAIL, untestable, PASS — ADAPT — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `1 (1d)` Proposal, verdict, ticket lifecycle — PATTERN — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `1 (1d)` Pure decision plan apart from IO — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1d); 4 (4c)` Value constraints and open fields — LIFT — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1d; 4b)` Advisory lock before a count-then-write check — PATTERN — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `1 (1d; hardening 4g)` Ticket statement and verification (from the A2A receipt) — PATTERN — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `1 (1d; in-flight reservations 4b)` Risk envelope (max loss, budgets, order caps) — PATTERN — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `1 (1d; owner approvals 9c)` Approval requirement, windows, expiry — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `1 (1e)` Banned capabilities as data plus an import ban — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1e)` HALT and caps read before every broker write and model call — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1e)` In-deployment dial, CIDR allowlist and sink coverage guard — ADAPT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `1 (1e)` One transition table per lifecycle — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `1 (1e)` Order journal (capture first, settle once) — ADAPT — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1e)` Single ordered send gate — PATTERN — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `1 (1e)` Single sender (claim then send) — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1e)` Single-use consumption by unique insert — PATTERN — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `1 (1e)` Stuck-work watchdog and reaper — PATTERN — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `1 (1e)` Three outcomes for an open call after a crash — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1e); 5 (5d)` Broker reconciliation and expiry sweep — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1e, 1g)` Invariant tests for the lifted code — ADAPT — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1g)` Activation and switches that only narrow — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `1 (1g)` Identity ladder (second copy) — REFERENCE — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1g)` Ladder store (read/set rung, evidence, audit) — ADAPT — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1g)` Run gates and run-time authority — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1g)` Rung model, clamp, coercion — ADAPT — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1g)` Strategy run resolution (named trigger, hash recompute, pinned re-resolution) — PATTERN — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `1 (1g)` Three-state switch with a single reader — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `1 (1g); 5 (5f)` Paper / dry-run adapter factory — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `1 (1g; latching and reset in 4e)` HALT and kill scopes — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `1 (1g; model ladder 10e)` Ladder arithmetic (autonomy ceiling) — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `1 (1g; owner reset 4e)` Breaker latch and direct trips — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `1 (1h)` CSP nonce plumbing — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `1 (1h)` CSP, security headers and safe-url — ADAPT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `1 (1h)` Client import-graph guard — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `1 (1h)` Cursor pagination — LIFT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `1 (1h)` DataTable core subset — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `1 (1h)` Fetch client, SWR hooks, cache keys, session expiry — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `1 (1h)` Number, price and time formatters — PATTERN — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `1 (1h)` Root layout, providers and AppShellFrame — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `1 (1h)` Self-hosted font — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `1 (1h)` Status tone mapping and badges — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `1 (1h)` Validator-computed risk rows — PATTERN — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `1 (1h); FLATTEN 8f, 9e` HALT / FLATTEN controls — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `1 (1h); full in 8b` Top chrome and nav primitives — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `1 (1h); page 8d` Cycle replay timeline (run-step projection) — ADAPT — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `1 (1h); page 8e` Order journal and UNKNOWN queue — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `1 (1h); palette 8b` Semantic tokens, Tailwind mapping, theme provider — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `1 (1h); rest 8b` Core primitives (Button, Card, Typography, Tooltip, Skeleton, EmptyState, ErrorState, hit-area) — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `1 (1h); reused 9a` Formatter golden vectors — PATTERN — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `1 (1h); versioned in 8a` Ledger-cursor SSE tail and alert bell — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `1 (1h); widened in 8H` Playwright projects and isolated-state fixture — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `1H` Crash and duplicate-delivery integration tests — ADAPT — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `1f` Step ledger writer and settlement seam — PATTERN — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `1g` Cycle admission and queued execution — PATTERN — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `1g (shape from 1c)` Pipeline as a declared static workflow (driver seam, step contract) — PATTERN — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)

</details>

<details><summary><b>Phase 2 — Market data and the tape</b> (12 items)</summary>

- `2 (2a)` Data freshness gauges — PATTERN — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `2 (2a)` Snapshot-consistent paged read client — PATTERN — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `2 (2b)` Failure isolation in fan-out — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `2 (2c)` Throttle handling and credential host allowlist — PATTERN — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `2 (2d)` Single cadence with month-end clamp — REFERENCE — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `2 (2d; 5b)` Bounded staleness of a cached remote description — REFERENCE — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `2 (2e)` Guard compose and provider seam — ADAPT — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `2 (2e)` Injection scanner and mode policy (injection half) — ADAPT — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `2 (2e)` Plain-text sanitiser — LIFT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `2 (2e; grows in 11H, 12H)` Injection regression corpus — PATTERN — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `2 (2e; library 12c/12e)` Content provenance — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `2 (2f)` Own MCP server shell — REFERENCE — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)

</details>

<details><summary><b>Phase 3 — Pricing, strategy and backtest</b> (4 items)</summary>

- `3 (3c)` Strategy version lifecycle — PATTERN — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `3 (3e)` Seeded, flagged simulation outputs — REFERENCE — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `3 (3e), 6 (6g)` Metric-definition registry and report envelope — PATTERN — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `3 (3e), then 6f, 15a` Backtest, paper and shadow evaluation record — PATTERN — [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations)

</details>

<details><summary><b>Phase 4 — Validator and mandate</b> (16 items)</summary>

- `4 (4a); 10 (10e)` Strength by signal kind — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `4 (4a, 4c; desk labels 8d)` Config in force vs committed: drift is not fallback — PATTERN — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `4 (4b)` Batch breaker — ADAPT — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `4 (4b)` Count-then-compare quota (anti-pattern) — REFERENCE — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `4 (4b)` End-of-day account snapshots — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `4 (4b, 4c)` AUTOMATIC conjunction — ADAPT — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `4 (4c)` Mandate approval binding and limit parsing — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `4 (4c)` Mandate as versioned policy card — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `4 (4c)` Universe as a code-defined population — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `4 (4c, 4e)` Permission decision, audited denial, owner-only acts — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `4 (4e)` Credential health flags — ADAPT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `4 (4e)` Daily HALT drill — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `4 (4e)` HALT drill — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `4 (4e, 4f)` Undo / exit rules (compare-and-swap) — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `4 (4g)` Context integrity between layers — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `4 (4g); 8 (8f)` Approval seam — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)

</details>

<details><summary><b>Phase 5 — Interactive Brokers</b> (5 items)</summary>

- `5 (5a)` Gateway start and health probe — REFERENCE — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `5 (5d)` Drift check against what was written — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `5 (5d)` Orphan orders cancelled by recorded ids only — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `5 (5d)` Protected positions flag — PATTERN — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `5 (5f)` Session-start broker connection check — PATTERN — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)

</details>

<details><summary><b>Phase 6 — Recorder, replay and evaluation</b> (9 items)</summary>

- `6 (6a)` Checkpoint signing and receipt verification — REFERENCE — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `6 (6c)` Model-call record (decision log) — ADAPT — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `6 (6d)` CSV parse and safe CSV export — LIFT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `6 (6d)` Data retention policy and coverage ratchet — PATTERN — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `6 (6e)` Write-once evaluation records — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `6 (6f)` Forecast-vs-outcome calibration — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `6 (6g)` Safe download filename — LIFT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `6 (6g), optional` Report delivery and PDF table primitives — REFERENCE — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `6 (6g); narrative 11e` Snapshot → daily report → cached narrative — PATTERN — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)

</details>

<details><summary><b>Phase 7 — Operations on the Mac</b> (24 items)</summary>

- `7 (7a)` Recovery class declared per job — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `7 (7a, 7e)` At-rest posture and fail-closed monitors — REFERENCE — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `7 (7c)` Key custody and rotation runbook — REFERENCE — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `7 (7d)` Fixed host action list — PATTERN — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `7 (7d)` Host action guard tests — PATTERN — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `7 (7d)` Image build, scan, sign — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `7 (7d)` Post-deploy smoke — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `7 (7d)` Post-promotion smoke script — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `7 (7d)` Release identity — ADAPT — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `7 (7e)` Backup permissions guard and DR runbook shape — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `7 (7e)` Restore drill freshness — PATTERN — [Deploy, CI, release and structural guardrails](port-inflect/part-a-order-path-records-security-ops.md#deploy-ci-release-and-structural-guardrails)
- `7 (7f alerts; APNs 9d)` Trigger-written notification outbox — PATTERN — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `7 (7f)` Alert delivery outbox — PATTERN — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `7 (7f)` Alert routing matrix — REFERENCE — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `7 (7f)` Alert rules held to emitted metrics, canary rule — PATTERN — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `7 (7f)` External push heartbeat — PATTERN — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `7 (7f)` Host reporters on launchd — PATTERN — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `7 (7f)` Mailer provider seam — ADAPT — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `7 (7f)` SLO document format — REFERENCE — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `7 (7f)` Scheduled control tests — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `7 (7f)` Signed outbound webhook headers and batch id — LIFT — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `7 (7f)` Trading-incident lifecycle and runbook — PATTERN — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `7 (7f)` Work-not-done alert policies and delivery — PATTERN — [Jobs, observability, health and shutdown](port-inflect/part-a-order-path-records-security-ops.md#jobs-observability-health-and-shutdown)
- `7 (7f); desk stream 8a` Ledger-tail event feed — PATTERN — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)

</details>

<details><summary><b>Phase 8 — Trading desk (web)</b> (63 items)</summary>

- `8` Follow-up dispatcher with a fixed action set — PATTERN — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)
- `8 (8H)` Client telemetry and web vitals — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8H)` Mobile ratchet and safe-area test — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8a)` API contract snapshot tests — ADAPT — [Cross-cutting: engineering discipline, conflicts and the walking skeleton](port-inflect/part-e-cross-cutting.md#cross-cutting-engineering-discipline-conflicts-and-the-walking-skeleton)
- `8 (8a)` Default-deny desk perimeter — PATTERN — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `8 (8a)` OpenAPI generation from Zod — REFERENCE — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8a)` Session-expiry signal for client pollers — PATTERN — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `8 (8a)` Strategy-version command API — ADAPT — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `8 (8a); used by 9a` API contract snapshot tests — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8a, 8g)` CSRF and CORS for the cookie session — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `8 (8b)` Back destination and dropped-navigation guard — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8b)` Basic controls: Checkbox, RadioGroup, Textarea, InlineNotice, Slider — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b)` Combobox family — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b)` Command palette — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b)` DataTable full platform — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b)` Design-system guards — REFERENCE — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `8 (8b)` Desk navigation as data plus gates — PATTERN — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8b)` Icons and semantic icon map — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `8 (8b)` Keyboard shortcut registry — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b)` Small interaction primitives — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b)` Switch — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b)` UI utility hooks — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `8 (8b)` Undo toast — REFERENCE — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b)` i18n infrastructure, English only — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8b, 8d)` Page shells (list, detail, dashboard, canvas) and aside — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8b, 8d)` Safe href sanitizer — ADAPT — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `8 (8b, 8e)` Filter system and saved views — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b, 8f)` Overlays: Modal, Sheet, ConfirmDialog, Popover, keyboard inset — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8b, 8f)` PageHeader and PageActions with phone overflow — ADAPT — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8c)` ChartFrame, payoff diagram, P&L histogram — PATTERN — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `8 (8c)` Heat scale and gradient legend — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `8 (8c)` Option-chain grid (new build) — PATTERN — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8c)` Time-series chart platform (visx) — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `8 (8c)` Token-to-canvas colour bridge — PATTERN — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `8 (8d)` Breaker posture display — REFERENCE — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8d)` Freshness resolver and badge — PATTERN — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8d)` KPI and metric widgets — ADAPT — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `8 (8d)` KPI filter tiles — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8d)` Refused proposals view — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8d)` Risk panels: tail loss, limits, KRIs — ADAPT — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8d)` Server first paint plus SWR fallback — PATTERN — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `8 (8d)` Typed refusal code to display text — REFERENCE — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `8 (8e)` Date pickers — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8e)` TimestampTooltip and useHydratedNow — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8e)` Tool manifest pins view — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8e)` TruncationBanner — REFERENCE — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8e, 8f)` Ladder and journal desk views — ADAPT — [Execution ladder, order journal, single sender and broker reconciliation](port-inflect/part-a-order-path-records-security-ops.md#execution-ladder-order-journal-single-sender-and-broker-reconciliation)
- `8 (8f)` ApprovalBanner — REFERENCE — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8f)` Broker connection and model switch cards — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8f)` Cycle run-now and abort controls — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8f)` Form fields: FormField, Input, useZodForm, unsaved-changes guard — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8f)` Price input (new build) — PATTERN — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8f)` Quantity input — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8f)` Strategy versions page — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8f)` VersionDiff — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `8 (8f); iOS 9c` Checkpoint review panel (one approve path) — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8f); iOS 9c` Mandate editor — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8f); iOS 9c` Trade approval queue and ticket panel — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8f); model ladder 15b` Ladder rung card (both ladders) — ADAPT — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `8 (8g)` Auth security events — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `8 (8g)` Operator sessions and revocation — ADAPT — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `8 (8g)` Rate limiter core — LIFT — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `8f (also 4g, 9c)` Approval wait rules (from deferral) — PATTERN — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)

</details>

<details><summary><b>Phase 9 — iOS client</b> (4 items)</summary>

- `9 (9a)` Device credentials with per-device revocation — PATTERN — [Identity, authority and the data layer](port-inflect/part-a-order-path-records-security-ops.md#identity-authority-and-the-data-layer)
- `9 (9a, 9b)` SwiftUI mirror of the desk — REFERENCE — [Desk frame, navigation, data client, live streams, phone layout and i18n](port-inflect/part-d-operator-interface.md#desk-frame-navigation-data-client-live-streams-phone-layout-and-i18n)
- `9 (9c)` Owner rubber-stamp metrics — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `9 (9d)` Push channel to the iOS client (APNs) — NEW — [The ledger, events and alerts (audit-trail-events-automation)](port-inflect/part-a-order-path-records-security-ops.md#the-ledger-events-and-alerts-audit-trail-events-automation)

</details>

<details><summary><b>Phase 10 — System 1 (Jev)</b> (19 items)</summary>

- `10 (10a)` Caller-deadline transport — ADAPT — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10a)` Concurrency × timeout coupling test — PATTERN — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10a)` Provider seam, factory and refusing stub — ADAPT — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10a)` Residency-named model router — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `10 (10a)` Seam guards: pinned constructors, flag-agrees-with-docs — PATTERN — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10a)` System 1 activation constant — ADAPT — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10a)` System One wire codec — ADAPT — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10a)` Vendor and measurement record — REFERENCE — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10b)` Answer-steering rules and hostile corpus — ADAPT — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10b)` Typed state builder — PATTERN — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10c)` Decision rows that state their basis — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `10 (10c)` Gated pass orchestrator — ADAPT — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10c)` Immutable answer row and ordering — PATTERN — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10c)` Third-party processing row — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `10 (10d)` Evaluation harness, corpus and held-out set — PATTERN — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10d)` Verdict-lane derivation — PATTERN — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10e)` Evaluation record and read-time gate — ADAPT — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)
- `10 (10e)` Evaluation set / record format — ADAPT — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `10 (10e)` Gate-enforced threshold floor and repeated sampling — ADAPT — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)

</details>

<details><summary><b>Phase 11 — System 2 (Claude)</b> (35 items)</summary>

- `11 (11a)` Claude revision pinning and served-model check — PATTERN — [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations)
- `11 (11a)` Cost meter and metering proxy — LIFT — [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations)
- `11 (11a)` Evaluation recorder script and manual workflow — ADAPT — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `11 (11a)` Model spend budget — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `11 (11a)` Model turn caps card — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `11 (11a)` Mount gate — ADAPT — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `11 (11a)` Per-path model switch, budget reservation, spend ceiling — ADAPT — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `11 (11a)` Turn-provider invariants — PATTERN — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `11 (11a)` Unknown usage stays NULL; over-cap work refused — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `11 (11b)` Fenced untrusted text in a model message — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `11 (11b)` Fenced, declared model input — PATTERN — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `11 (11b)` Prompt field allowlist and per-call inference record — ADAPT — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `11 (11b)` Structured AI output contract — ADAPT — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `11 (11b); 12 (12g)` Fenced system prompt and `activate_skill` — ADAPT — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `11 (11b, 11c)` Skill answer parser (prose in, closed schema out) — PATTERN — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `11 (11c)` Guard verdict on each tool step and model pick — PATTERN — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `11 (11c)` Model-output guard (quarantine) — ADAPT — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `11 (11c)` Review latch and guarded tool call — ADAPT — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)
- `11 (11c)` Skill text scan — ADAPT — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `11 (11c, later)` Inline sub-agents and `delegate` — REFERENCE — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `11 (11c, only if delegation is added)` Sub-agent narrowing and fan-out cap — REFERENCE — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `11 (11d)` Independence of the Validator reviewer — REFERENCE — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `11 (11e)` Fail-closed evaluation switch — REFERENCE — [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations)
- `11 (11f)` Field-encryption manifest and classification registry — REFERENCE — [Security, cryptography and secrets](port-inflect/part-a-order-path-records-security-ops.md#security-cryptography-and-secrets)
- `11 (11f)` Model output has one destination — PATTERN — [Agent engines (Flue and Managed Agents): crash and recovery patterns only](port-inflect/part-b-agents-and-models.md#agent-engines-flue-and-managed-agents-crash-and-recovery-patterns-only)
- `11 (11f)` Model-call journal page — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `11 (11f), used again in 11H` Governed-run invariant harness — REFERENCE — [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations)
- `11a` Locked request params — ADAPT — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `11a` Single Anthropic client seam — ADAPT — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `11c` Checkpoint and transcript continuation — REFERENCE — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `11c` Engine conformance suite — ADAPT — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `11c` Per-turn caps — LIFT — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `11c` Serial tool queue — ADAPT — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `11c` Tool offer narrowing — ADAPT — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)
- `11c (reused 11d, 11e)` Tool Runner model loop — ADAPT — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)

</details>

<details><summary><b>Phase 12 — The library</b> (28 items)</summary>

- `12 (12H), optional` garak red-team run — REFERENCE — [Evaluations and model operations](port-inflect/part-b-agents-and-models.md#evaluations-and-model-operations)
- `12 (12a)` File upload: FileDropzone, file-picker, uploadWithProgress — ADAPT — [UI primitives: data tables, filters, overlays and forms](port-inflect/part-d-operator-interface.md#ui-primitives-data-tables-filters-overlays-and-forms)
- `12 (12e)` Ask granivan (read-only Q&A) — ADAPT — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `12 (12f)` Cited document Q&A and rule extraction — REFERENCE — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `12 (12g)` Skill exemplars and test fixtures — REFERENCE — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `12 (12g)` Skill standard, loader, per-run resolver and budget — ADAPT — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `12 (12g, optional)` Operator-authored skills in the product — PATTERN — [Strategy versions, run pins, skills and evaluation records](port-inflect/part-b-agents-and-models.md#strategy-versions-run-pins-skills-and-evaluation-records)
- `12a` AV rescan sweep (bounded reconciler) — PATTERN — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12a` Async AV webhook — REFERENCE — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12a` Storage provider (local) — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12a` Upload limits helper for the desk — REFERENCE — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12a` Upload validation, AV scan and download gate — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12b` Document parser seam (Docling, table stitch, stub) — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12b` Measured parse cost at small scale — REFERENCE — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12b` Parse-fidelity record, scorer and fixtures — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12b` Private-address sidecar dial — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12b` Reading order of text and tables — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12c` Chunk store and vector store — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12c` Chunkers and index-outcome vocabulary — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12c` Embedding and rerank provider contract — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12c` Guarded parsed-document type — PATTERN — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12c` Knowledge index pipeline — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12c` Pipeline test suites — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12c` Reindex, purge and embedder benchmark — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12e` Search usecase (retrieval per layer) — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12g` RAG evaluation set, record and harness — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `12g` Retriever revision key and mount gate — ADAPT — [The library: PDF ingest, chunk store and retrieval (knowledge-store-pdf-rag)](port-inflect/part-c-library-and-numbers.md#the-library-pdf-ingest-chunk-store-and-retrieval-knowledge-store-pdf-rag)
- `optional, 12g at earliest` Compaction, depth-1 delegation, skill tool — REFERENCE — [Agent engines: the Claude tool-use loop and the run machinery around it](port-inflect/part-b-agents-and-models.md#agent-engines-the-claude-tool-use-loop-and-the-run-machinery-around-it)

</details>

<details><summary><b>Phase 13 — Live stage 1</b> (18 items)</summary>

- `13 (13b, optional)` Signed action receipts and "flagged, never linked" — REFERENCE — [Sandboxing, signed agent messaging and egress confinement](port-inflect/part-a-order-path-records-security-ops.md#sandboxing-signed-agent-messaging-and-egress-confinement)
- `13 (13c)` Keyed reproducible sampler — LIFT — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `13 (13c)` Keyed retrospective trade review — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `13 (13c)` Owner review: per-item draw and agreement rate — ADAPT — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `13 (13c)` Review-quality check — PATTERN — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `13 (13c)` Rubber-stamp (automation-bias) detector — ADAPT — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `13 (13c)` Strategy risk-tier table — REFERENCE — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `13 (13d)` Indicator bands and validation staleness — ADAPT — [Risk quantification and assurance patterns](port-inflect/part-c-library-and-numbers.md#risk-quantification-and-assurance-patterns)
- `13 (13d)` Weekly broker connection passport — PATTERN — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `13 (13d; model demotion 15c)` Statistical behaviour detector and drift fingerprint — ADAPT — [Agent governance and safety rails: stop, gate, sign, limit](port-inflect/part-b-agents-and-models.md#agent-governance-and-safety-rails-stop-gate-sign-limit)
- `after 13 (no step)` Ad-hoc question input reader — REFERENCE — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `after 13 (no step)` Assistant tool set and outcome sentences — PATTERN — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `after 13 (no step)` Bounded tool-use loop — LIFT — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `after 13 (no step)` Deterministic exact answers for operator state — PATTERN — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `after 13 (no step)` Faithfulness evaluation and health reporter — REFERENCE — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `after 13 (no step)` Governed turn pipeline — PATTERN — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `after 13 (no step)` Page context and navigation guidance — REFERENCE — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)
- `after 13 (no step)` Streaming conversation surface — ADAPT — [Assistant, single-shot AI calls and reports](port-inflect/part-b-agents-and-models.md#assistant-single-shot-ai-calls-and-reports)

</details>

<details><summary><b>Phase 14 — Fitted layers and the local System 1</b> (1 items)</summary>

- `14 or later, optional` Remote guard provider and in-deployment dial — REFERENCE — [AI guard, model-call record and PII](port-inflect/part-b-agents-and-models.md#ai-guard-model-call-record-and-pii)

</details>

<details><summary><b>Phase 15 — Model authority</b> (1 items)</summary>

- `15 (15b)` Blind sample and its test — ADAPT — [System 1 (Jev): the typed-decision seam](port-inflect/part-b-agents-and-models.md#system-1-jev-the-typed-decision-seam)

</details>

<details><summary><b>No phase given</b> (6 items)</summary>

- `none` AI assist rail — REFERENCE — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `none` Parameter sets and compose — REFERENCE — [Agent oversight and risk screens → the desk's approval, replay, HALT and envelope views](port-inflect/part-d-operator-interface.md#agent-oversight-and-risk-screens--the-desks-approval-replay-halt-and-envelope-views)
- `optional` Audience-scoped token exchange — REFERENCE — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `optional` Connection credential minting — REFERENCE — [MCP client, tool trust and the fake broker](port-inflect/part-b-agents-and-models.md#mcp-client-tool-trust-and-the-fake-broker)
- `optional` Secondary charts and decoration — REFERENCE — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)
- `optional` Style-discipline guards — REFERENCE — [Design system, number formatting and charts](port-inflect/part-d-operator-interface.md#design-system-number-formatting-and-charts)

</details>

