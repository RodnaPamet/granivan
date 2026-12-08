# Phase 13 — Live stage 1

> **Status: living design** — no step in this phase has started.

**Purpose.** Go live at IBKR with the rules-only XSP strategy (D33), at one lot (D37),
first under APPROVE_EACH and then under AUTOMATIC inside the signed Mandate. One-lot
live trading proves fill quality, real rejections and real costs. It does not prove
edge (`02-architecture.md` §12).

**Ends when.** The first 20 live round trips are reconciled to the cent, the fill model
is recalibrated from live fills, and OD-58 is decided on that live evidence.

**Depends on.** Every gate in the README section "The gates Step 13a checks before
live" (gates 1 to 10). In step terms: 3H-evidence (for 13R), and 2e, 6h, 6H-evidence,
8H-evidence, 10H-evidence, 11H-evidence and 12H-evidence (for 13a).

**On the critical path?** Gates live trading. This phase is the go-live itself: no
live order is sent before Step 13b, and Phases 14 to 19 wait on its steps.

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-47 | XSP stage-1 structure and the smallest account value | Structure decided by D41. Floor: from the Step 2c cost report; no entry is sent below it. Default may not ship. | 13a (gate 9) |
| OD-53 | Daily-loss marking and the one-lot floor | As in `00-decisions.md`. Default may not ship. | 13a (gate 9) |
| OD-60 | Soak venue if IBKR paper refuses XSP combinations | (a) IBKR paper with SPX as a plumbing proxy. Default may not ship. | 13a (gate 9) |
| OD-06 | What an UNKNOWN order blocks | (a) the whole account while at most 4 structures are open. Default may ship. | 13b, 13H-review |
| OD-11 | Who answers the weekly IBKR two-factor prompt | (a) the owner taps in one weekend slot. Default may ship. | 13b, 13d |
| OD-63 | Widening hold | 10 minutes for every widening except a trade approval. Default may ship. | 13b, 13c2, 13d2 |
| OD-38 | What moves live stage 1 from APPROVE_EACH to AUTOMATIC | (a) 20 consecutive approved trades with no override and no reconciliation break; the owner signs the Mandate. Default may not ship. | 13c2 |
| OD-19 | Tamper-evidence anchor | (c) an RFC 3161 timestamp over the daily Merkle root, added in this phase. Default may ship. | 13d3 |
| OD-58 | Broker-side combination stops | (a) STP LMT only, decided on live one-lot evidence; none until then. Default may ship. | 13H-evidence |

### Owner actions

| OA | Action | Needed by step |
| --- | --- | --- |
| OA-1 | IBKR statement and settings read; one question to IBKR | 13a (closed) |
| OA-3 | Written questions to IBKR I1 to I6; each answered, or an owner-signed reading recorded | 13a (closed); I4 again in 13c2 |
| OA-7 | Bulgarian counsel: own-account exemption | 13a (closed) |
| OA-8 | Tax adviser X1 to X5 | 13a (closed) |
| OA-11 | Fund the IBKR account for live stage 1, at or above the OD-47 floor | 13a (closed), 13b |
| OA-12 | Stay a personal, non-professional subscriber | always |
| OA-16 | Harden the Apple ID that syncs the passkeys; second signing device | 13a (closed) |
| OA-17 | A second IBKR two-factor method for each username | 13a (closed) |

### Facts this phase rests on

- IB-36: the IBKR Pro US option commission (USD 0.65 per contract at a premium of 0.10
  or more, minimum USD 1.00 per order). 13c reconciles live commissions to it.
- MK-1: XSP is European, cash-settled and PM-settled. 13a reads the expiry test.
- IB-19: IBKR's expiration handling and possible liquidation before expiry. 13d's
  expiry-week routine rests on it.
- IB-15: WhatIf returns margin and commission without executing; that it works for BAG
  combinations rests on one community report (low confidence). 13b records the live
  WhatIf answer; an unanswered preview refuses the entry (G9, PREVIEW_UNAVAILABLE).
- MK-8: XSP Global Trading Hours open at 20:15 ET; the OD-11 login deadline (19:45 ET
  Sunday) rests on it. 13H-review drills it.
- IB-14 and IB-32: combination stop behaviour is unknown, and paper fills at top of book
  with limited combo trading. 13H-evidence decides OD-58 on live evidence only.
- MH-10, MH-11, MH-12: gateway restart, two-factor and single-login rules. 13b and
  13H-review rest on them. MH-12: the owner logging in to the IBKR app with the
  gateway's order username ends the gateway's session.
- D37, OD-53 and MK-1: at a small account one one-lot loss (up to USD 100 per point of
  width less the credit) can exceed the 1.5% daily-loss limit by design.
- DT-29, DT-30, DT-31, IB-27: IBKR's AI Trading Supplement and API certifications.
  13c2 reads OA-3 I4 against them.
- UI-18, MH-28: push is best effort, and a Mac cannot report its own death. Every drill
  pages through the external service.

### Unknowns this phase measures

- MK-21 (typical spreads and realistic slippage have no primary source). 13b records the
  first live fills; 13c and 13H-evidence measure the live fill fraction and slippage.
- IB-14 (whether a resting combination STOP works on XSP at IBKR). 13H-evidence records
  what the live one-lot evidence shows before OD-58 is decided.
- Live commissions and fees per fill against IB-36 (13c).
- The answer to OA-3 I4, or an owner-signed reading (13c2).

### Ported from

All "From" paths are in the read-only inflect-compliance repository. Each port follows
`03-port-inflect.md`: copy the idea and the tests, not the tenancy or the Prisma code.

| What | From | Used in step |
| --- | --- | --- |
| Ladder evidence rule: count reconciled, broker-confirmed orders, with zero open UNKNOWN; do not port `DISPATCHED_OUTCOMES` | `src/app-layer/usecases/external-write-policy.ts` | 13c2 |
| Rung model and ordinal comparison | `src/lib/integrations/external-write-ladder.ts` | 13c2 |
| Approval seam: a person's approval as the authority for one write | `src/app-layer/usecases/external-write-approval.ts` | 13b |
| Signed action receipt (reference only, optional): an unverifiable outside record is stored, flagged and never linked as trusted | `src/app-layer/usecases/agent-action-receipt.ts`, `src/lib/mcp/strict-receipt-guard.ts` | 13b |
| Rubber-stamp detector: decision-time p50, p10, fastest; bursts; no estimate below n=10 | `src/lib/agentic/automation-bias.ts` | 13c2 |
| Keyed reproducible sampler: byte-order tie-break; the seed is never logged | `src/lib/agentic/proposal-sampling.ts` | 13c2 |
| Keyed retrospective trade review | `src/app-layer/usecases/agent-proposal-sample-audit.ts`, `src/app-layer/jobs/agent-proposal-sample-audit.ts` | 13c2 |
| Owner review per-item draw and agreement rate (a null rate blocks) | `src/lib/agentic/workpaper-review-sampling.ts`, `src/lib/agentic/workpaper-review-codes.ts` | 13c2 |
| Review-quality page | `src/app-layer/usecases/agent-review-quality.ts`, `src/app/t/[tenantSlug]/(app)/agents/review-quality/page.tsx` | 13c2 |
| Strategy risk-tier table (a missing tier resolves to deny) | `src/lib/agentic/risk-tier-consequences.ts` | 13c2 |
| Circuit breaker shape | `src/lib/agentic/circuit-breaker.ts` | 13d |
| Indicator bands and validation staleness (fix: inflect returns GREEN with no thresholds and raises nothing on a first RED) | `src/app-layer/usecases/key-risk-indicator.ts`, `src/lib/risk-staleness.ts`, `src/app-layer/usecases/risk-staleness.ts` | 13d |
| Weekly connection passport (a prior that fails its digest is a finding) | `src/lib/agentic/integration-passport.ts`, `src/app-layer/usecases/integration-passport.ts`, `docs/integration-passport.md` | 13d |
| Statistical behaviour detector (re-parameterised to per-cycle windows) | `src/lib/agentic/behaviour-fingerprint.ts`, `src/lib/agentic/behaviour-detector-switch.ts`, `src/app-layer/usecases/agent-behaviour-fingerprint.ts` | 13d |
| Incident lifecycle and deadlines | `src/lib/incidents/deadlines.ts`, `docs/incident-response.md` | 13d |
| Key custody and rotation runbook; rotation done only when zero rows remain under the old key | `docs/epic-b-encryption.md`, `src/app-layer/jobs/key-rotation.ts` | 13d2 |
| Verify by the key id a record names; keep retired public halves | `src/lib/agentic/a2a/signer-key.ts` | 13d2 |
| RFC 3161 timestamp idea (MIT; its evaluator is AGPL and excluded); its merkle.py is an anti-example (CVE-2012-2459) | mnemox-ai/tradememory-protocol `src/tradememory/audit/tsa.py`, per `04-port-github-appendix.md` | 13d3 |
| Timestamp token verification; RFC 6962 leaf and node prefixes 0x00 and 0x01 | HKUDS/Vibe-Trading (MIT), per `04-port-github-appendix.md` | 13d3 |

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-65 | The live brake and the soak freeze: Step 8f3 raises the brakes before the final soak segment |
| OD-66 | WhatIf on the read-only live username |
| OD-78 | Gates before AUTOMATIC on live; AUTOMATIC at a measurement stage |
| OA-3 | New questions I7 to I10 (WhatIf on a read-only username, expiration-day liquidation, the phone as a display device, the minimum commission) |

## Steps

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

Phases 14 and 15 may start after 13b. Phases 16, 17 and 18 start after 13H-review.
Phase 19 and Step 12f wait for 13H-evidence.

The outline's Step 13c is split into 13c (fill calibration, py/quant) and 13c2 (the
widening to AUTOMATIC, the Executor's ladder checks and the desk review page). Its Step
13d is split into 13d (routines and monitors), 13d2 (the live ticket key rotation, a
trust-boundary change) and 13d3 (the RFC 3161 anchor, a new egress path). Each part is
one reviewable pull request with one risk; together they cover the outline's scope.
Where another document says "Step 13d" for the anchor (OD-19, `02-architecture.md`
§4.13) or the key rotation, read 13d3 or 13d2.

### Step 13R — Re-baseline Phase 13

**Goal.** Bring this phase file in line with the code as built, the soak report and
Step 3g's edge verdict, before anybody starts Step 13a.

**Depends on** 3H-evidence · **Change class** Standard · **Open decisions** none

```text
You are implementing Step 13R of the granivan roadmap: Re-baseline Phase 13.

Read first: docs/roadmap/README.md (the phase table and "The gates Step 13a checks
before live"), docs/roadmap/phases/phase-13-live-stage-1.md (this file),
docs/roadmap/02-architecture.md sections 4.11, 4.12, 4.13, 5.1, 5.3 to 5.5, 6.3.1,
6.4.4, 6.4.5, 12, 13.4, 13.5, 15 and 18, docs/roadmap/00-decisions.md (D33, D37, D42,
D47, D48 and every OD and OA this file names), the 3g verdict file, and the latest
weekly report of the soak (the Step 6g report job). The soak report itself is produced
by Step 13a with the Step 6g generator; it does not exist yet. Search the repository
for the 3g verdict and the reports; do not guess a path.

When to start: this step depends formally on 3H-evidence only, but it reads work of
Phases 4 to 12. Start it when the other dependencies of Step 13a are merged or nearly
so. A contract that belongs to a step not yet merged is listed as "not yet built" with
that step id; it is not a reason to stop.

This step is documentation only. It changes no code, no schema, no test and no
configuration. It edits only this phase file and, where needed, writes an
implementation note.

Before you change anything, check that these exist in the code as built: the two
stored execution fields (binding PAPER/LIVE, authority DISABLED, DRY_RUN,
APPROVE_EACH, AUTOMATIC) in packages/core and their reader in services/executor; the
refusal codes of section 6.3.1 as constants, in particular LOSS_BUDGET_EXHAUSTED,
MANIFEST_NOT_PROMOTED, HARD_CAP_EXCEEDED, APPROVAL_SIGNATURE_MISSING and EDGE_NEGATIVE;
the Mandate schema with its loss budget and hard caps; the ticket schema with its
120-second life; the ledger's daily Merkle root (Step 6a); the 3g verdict file; the
soak report generator (Step 6g); the runbook folder under docs/. If one differs, stop
and report. If one is missing because its step is not merged yet, list it as "not yet
built".

1. Compare each contract this phase relies on with the code: the ladder and its
   source-constant caps; the trading states and the triggers table of section 5.5;
   the exit checks of 6.4.5; the measurement-stage budget and its automatic drop to
   PAPER; the ApprovalRequest expiry; the ticket key custody (Step 7c); the owner
   signature verifier (G39, G40).
2. Name every difference in a table: contract, what this file says, what the code
   does, the file and line.
3. Record known inconsistencies. The step outline once named the budget refusal
   STAGE_BUDGET_EXHAUSTED; section 6.3.1 and the Phase 4 file name it
   LOSS_BUDGET_EXHAUSTED. Report which one the code uses. Do not rename a code. Section
   5.5 says the weekly login deadline is "30 minutes before Monday's open"; OD-11 and
   the Phase 5 file say 19:45 ET Sunday (MK-8). Report which one the code uses; do not
   change it here.
   Check that the GO_NO_GO checker of Step 13a can live in tools/, outside every
   soak-frozen component of G42 (section 10); if not, ask the owner before 13a starts.
   Check that Step 8f3 merged before the final soak segment began (section 5.1,
   OD-65): the GO_NO_GO record type exists, executor-live verifies and stores it, the
   LIVE authority cap is APPROVE_EACH and the owner-order constant allows LIVE. Name
   the file of each constant. If any of this is missing, ask the owner now: a change
   to a soak-frozen component after the final segment starts means the promoted
   digests are not the soaked ones (G42, D47). Do not change either constant here.
4. Read the 3g verdict. If it is NEGATIVE, write at the top of this file that Phase 13
   stops at Step 13a with a no-go. If it is NO_EVIDENCE, check that Step 13b's prompt
   covers the measurement stage as built.
5. Read the latest soak reports and update the step prompts where a path, a name or a
   field differs. Never rename, renumber or re-letter a step.
6. Where a difference would change a safety rule (G4 to G11, G38, G39, G40, G42, the
   hard caps, the ladder, a trading state, a refusal code), do not edit it. Stop and
   ask the owner, and list the question in the pull request.
7. Update the "Before you start" tables: the state of each OD and OA, and each fact
   recorded since this file was written under docs/facts/.

Tests: none; this step changes no code. The docs lint runs as usual.

Deliver per the Definition of done. This step is Standard (documentation only, no
money path).
```

**Hardening.**

- [ ] The pull request changes only this phase file and an implementation note.
- [ ] Every contract in step 1 is compared, each with the file and line it was read from.
- [ ] The budget refusal code is reported as the code spells it; no code is renamed.
- [ ] The 3g verdict is quoted with its file and digest.
- [ ] A contract of a step not yet merged is listed as "not yet built" with the step id.
- [ ] The file of the LIVE cap constant and of the owner-order constant is named, and whether raising them changes a soak-frozen component is answered or asked.
- [ ] Whether a signed GO_NO_GO record needs a change to a soak-frozen component is answered or asked.
- [ ] Every difference that touches a safety rule is a question to the owner, not an edit.
- [ ] No step id is renamed, renumbered or re-lettered.
- [ ] Every OD and OA state in the tables matches `00-decisions.md` and `docs/decisions/`.
- [ ] No owner name, email address or account number appears in the file.

**Exit.** The phase file matches the code as built, or the open questions are with the
owner.

### Step 13a — Soak review and go/no-go

**Goal.** Check every gate before live, one by one, against recorded evidence, and
record a signed go or no-go.

**Depends on** 13R, 2e, 6h, 6H-evidence, 8H-evidence, 10H-evidence, 11H-evidence,
12H-evidence · **Change class** Significant · **Open decisions** OD-47, OD-53, OD-60
(settled before start)

```text
Do not start until the owner has answered OD-47, OD-53 and OD-60.

You are implementing Step 13a of the granivan roadmap: Soak review and go/no-go.

Read first: docs/roadmap/README.md, "The gates Step 13a checks before live";
docs/roadmap/02-architecture.md sections 5.1, 5.5, 12, 13.5 and 15;
docs/roadmap/00-decisions.md D24, D42, D46, D47, D48, OD-47, OD-50, OD-53, OD-60 and OA-1, OA-3,
OA-7, OA-8, OA-11, OA-16, OA-17; the Step 6g soak report definition and its
generator; the 3g verdict; the licence register deploy/licences.yaml (Step 6i);
docs/decisions/; the Step 13R pull request and its answered questions.

Before you change anything, check that these exist: the 3g verdict file with its
digest; the Step 6g soak report generator, which names segment boundaries and the
digests of every soak-frozen component it covers;
the reconciliation-break table and the 6H-evidence statement reconciliation; the
promoted-manifest record (G31); the Mandate with the widening hold (OD-63); the
enrolled credential list; the runbook with the travelling-week (AWAY) routine; a
decision file for each of OD-47, OD-53 and OD-60; the GO_NO_GO ledger record type and
its verifier in executor-live (Step 8f3), so that storing the signed record changes no
soak-frozen component. If one differs, stop and report.

0. Produce the soak report with the Step 6g generator over the final soak segment.
   Store it with its digest. Every gate below that reads the soak reads this report.
1. Write a go/no-go checker (a read-only command, no sender, no ticket key, no broker
   credential) that reads each gate from stored evidence and prints PASS, FAIL or
   MISSING with the evidence id. Missing evidence is FAIL, never PASS. Put it in a path
   outside every soak-frozen component of G42 (services/validator, services/executor,
   packages/core, packages/ledger, py/core, py/broker_ibkr, py/broker_alpaca, py/quant,
   apps/worker outside its model-slot directory, and the schema): a merge into one of
   those starts a new soak segment and would itself fail gate 2. apps/desk is outside
   that list; a command there may import packages/core and packages/ledger without
   changing them. If the code as built leaves no such path, stop and ask the owner.
2. Gate 1: read the 3g verdict. NEGATIVE is no-go. NO_EVIDENCE means the go is for a
   measurement stage only; the result names the budget the signed Mandate holds.
3. Gate 2: the soak segment is at least 4 weeks unbroken on the exact digests to be
   promoted (compare every digest of the manifest with the soak record, G42), with at
   least 10 trading days, at least 10 signed APPROVE_EACH entries on IBKR paper (or the
   OD-60 venue), zero reconciliation breaks, and every operational metric gate of the
   soak report met (D24: uptime, decision-grade snapshot rate, slippage against the
   registered fill model, APPROVE_EACH latency and approval expiries). No P&L figure is
   a soak gate. An unresolved break anywhere is no-go.
4. Gates 3 to 7: the dwell, Steps 6d and 6d2 with statements reconciled to the cent,
   Steps 4h, 8a, 8d, 8e, 8f, 8f2, 8f3 and 8g merged, 8H-evidence closed, at least two
   signing credentials on two devices, the widening hold in the Mandate, the soak
   report including one XSP paper spread held to expiry on purpose under an
   owner-signed exception, with its cash settlement (MK-1) reconciled, and a cleared
   licence row in the Step 6i register for every (licence class, use) in force (OD-50;
   a class with no row for a use is LICENCE_NOT_CLEARED, which is FAIL).
5. Gate 8: every NH-review and NH-evidence of Phases 0 to 8 and 10 to 12 closed, and
   the second sittings of 2H-review, 3H-review and 6H-review closed. Phase 9 is not
   required.
6. Gates 9 and 10: OD-47, OD-53 and OD-60 settled; OA-1 (including the backup
   question), OA-3, OA-7, OA-8, OA-11, OA-16 and OA-17 closed. For OA-3, each of I1 to
   I6 is answered, or an owner-signed reading is recorded in its place. For OA-11, the
   funded amount is at or above the OD-47 floor; record only PASS or FAIL, never the
   amount or the account number. The travelling-week routine (AWAY, D46, which closes
   OD-44) is written in the runbook. Gate 9 also checks that the OD-47 floor is enforced by a check in the
   Validator as built; if it is not, the gate is FAIL.
7. Write the result as a ledger record GO_NO_GO with every gate, its evidence id and
   the verdict. The checker itself writes nothing: it prints the canonical result. The
   owner signs that result with a passkey through the owner-command path (section
   4.16), and the process that stores it verifies the signature (G39), using the record
   type and verifier found in the check above. A no-go names each failing gate.
8. Write the result into docs/decisions/ as the Phase 13 go/no-go record.

This step sends no order and changes no binding or authority. A GO record is the
input to Step 13b; it moves nothing by itself.

Tests: a case per gate with missing evidence (FAIL); a NEGATIVE verdict (no-go); a
NO_EVIDENCE verdict (measurement-stage go); one unresolved reconciliation break
(no-go); a soak segment of 27 days (no-go); 9 trading days or 9 signed APPROVE_EACH
paper entries in the segment (no-go); a soak segment on a digest that differs
from the manifest to be promoted (no-go); one operational metric gate missed (no-go);
no expiry-held XSP spread with a reconciled cash settlement in the soak report
(no-go); a (licence class, use) in force with no register row (no-go);
an OA-3 question with neither an answer nor a signed reading (no-go); an unsigned GO
record (refused); the checker's own merge changes no G42 soak-frozen digest.

Rollback: the checker is read-only; revert the pull request. A signed GO record stays in
the ledger and is superseded by a later NO_GO record.

Risk: a gate read from the wrong evidence passes by mistake. Each gate cites its
evidence id, and a missing id is FAIL.

Deliver per the Definition of done. This step is Significant (it decides whether a live
binding may be requested and writes a signed ledger record).
```

**Hardening.**

- [ ] Each of the 10 gates is a separate check with its own test.
- [ ] The soak report was produced by the Step 6g generator over the final segment, and every soak gate cites its digest.
- [ ] Missing evidence reads as FAIL in every gate, proved by a test.
- [ ] A NEGATIVE 3g verdict gives no-go whatever the other gates say.
- [ ] An unresolved reconciliation break anywhere gives no-go.
- [ ] The second sittings of 2H-review, 3H-review and 6H-review are checked by name.
- [ ] The checker holds no sender, no ticket key and no broker write credential.
- [ ] The checker lives outside every G42 soak-frozen component; its merge starts no new soak segment.
- [ ] Gate 2 compares every promoted digest with the soak record and checks each D24 operational metric gate.
- [ ] Gate 2 refuses fewer than 10 trading days or fewer than 10 signed APPROVE_EACH paper entries, proved by a test at 9.
- [ ] Gate 6 checks the owner-signed expiry-held XSP spread and its reconciled cash settlement (MK-1); gate 7 checks the Step 6i register row for every (licence class, use) in force (OD-50).
- [ ] Gate 10 checks the AWAY routine in the runbook and an answer or signed reading for each of OA-3 I1 to I6.
- [ ] The GO_NO_GO record is owner-signed and verified by the storing process (G39).
- [ ] No amount, account number or owner name is written to the record or the logs.
- [ ] The result file in `docs/decisions/` matches the ledger record digest.

**Exit.** A signed GO_NO_GO record exists. GO moves to Step 13b; no-go returns the
failing gates to their owners.

### Step 13b — First promotion

**Goal.** Move the XSP rules-only strategy at IBKR from PAPER to LIVE at APPROVE_EACH,
one lot, and record the first live probes as facts.

**Depends on** 13a · **Change class** Significant · **Open decisions** OD-06, OD-11,
OD-63 (defaults may ship); OA-11

```text
You are implementing Step 13b of the granivan roadmap: First promotion.

Read first: docs/roadmap/02-architecture.md sections 4.10, 4.11, 4.12, 4.15, 5.1 to
5.5, 6.3, 6.3.1, 6.4 (all of it), 13.4, 13.5, 15, 16 and 18; docs/roadmap/00-decisions.md
D33, D37, D38, D39, D41, D42, D47, D48, D52, OD-06, OD-11, OD-47, OD-53, OD-63, OA-11,
OA-12; the GO_NO_GO record from Step 13a; the Step 13R pull request and the owner's
answers in it; facts IB-15, IB-19, IB-36, MK-1, MK-21, MH-10,
MH-11, MH-12.

Before you change anything, check that these exist: a signed GO record from Step 13a;
the promoted release manifest whose digests equal the soak's (G31, G42); the live
stack (validator-live with its Ed25519 ticket key from Step 7c, the live executor, the
live IBKR order and read services with separate usernames); the ladder command path
that stores authority at most APPROVE_EACH on a PAPER to LIVE move; the owner order form
on the web desk (Step 8f2); the Validator check that refuses an entry below the OD-47
floor; the measurement-stage budget check (Step 4b); the session-start account check
of the live binding (Step 5f); the LIVE authority cap at APPROVE_EACH and the
owner-order constant allowing LIVE, both raised by Step 8f3 before the final soak
segment (section 5.1, OD-65). If one differs, stop and report.

What this pull request contains. The first promotion must run the exact digests the
soak covered (G42, D47; gate 2 of Step 13a). So this pull request changes no file in a
soak-frozen component. If either constant still holds its old value, stop and ask:
raising it now would break gate 2. The pull
request carries: the probe fact files of item 7, the implementation note, the test
evidence below, and any new test that lives outside a soak-frozen component. The owner
acts of items 1, 2 and 7 (the ladder command, the measurement-stage Mandate, the
probes) happen on the promoted release before the pull request is opened; the pull
request records them.

Separate stacks (G41): the live validator and executor trust no paper key, hold no
paper secret and use the live database only; the paper stack holds no live secret.
Check, on the live stack before the first live entry, that the Step 5f session-start
check holds: the account id the live order username reports, mapped to its alias,
equals the LIVE binding's alias; a mismatch refuses every send and pages. No account
number is logged (G37).

1. The owner signs one ladder command: binding LIVE for (IBKR, XSP rules strategy).
   The Executor verifies the passkey assertion itself (G39) and holds the widening for
   the OD-63 hold, with a push to every enrolled device and a one-tap cancel. The
   stored authority after the move is APPROVE_EACH, whatever the command asked.
2. If the 13a record says NO_EVIDENCE, the owner also signs a Mandate holding the
   measurement-stage loss budget (default 3% of the account and 30 round trips). The
   Validator refuses an entry the remaining budget cannot cover (LOSS_BUDGET_EXHAUSTED);
   the Executor's hard caps check it again (6.4.4). When the budget is used up the
   binding drops to PAPER by itself; open live structures still exit, through the
   live Executor to the live account. The drop never moves a live structure to the
   paper stack, and no paper order names a live structure.
3. Every live entry is one lot (D37), a defined-risk BAG combination (a vertical on
   adjacent listed strikes or a 1-wide iron condor, D41), and a limit order; never a
   market order and never legged (G5). Its maximum loss is computed with the
   multiplier from the leg type (USD 100 for XSP, MK-1, G2) in integer minor units
   with a currency (G1). Every entry needs the owner's signed ApprovalRequest; an
   unsigned request expires and records NO_TRADE: OWNER_ABSENT. No entry is sent while
   the account value is below the OD-47 floor, and COST_DRAG applies (D41).
4. The order path is unchanged and must be shown to hold on live: one sender, under the
   lease (6.4.1); the journal entry is sealed before the send (G6); the broker preview
   (WhatIf) decides margin (G9): IB-15 rests BAG support on one report, so a preview that
   does not answer refuses the entry (PREVIEW_UNAVAILABLE) and local arithmetic never
   stands in for it; a status moves only on broker evidence (G8). An UNKNOWN
   outcome is never retried; it sets REDUCING (scope per OD-06) and FROZEN on its
   structure (G7). Exits are never blocked by an entry gate (G11), and there is at most
   one working exit per structure (G38).
5. Failures fail closed for new risk. A reconciliation break sets REDUCING and FROZEN
   (G10). A journal or trading state that cannot be read and written sets SEND_BLOCKED.
   A failed exit check refuses with its EXIT_ code and pages. Only the owner sets
   HALTED. No broker-side combination stop is placed (OD-58 is open).
6. Turn on the owner order form for live, by the means the owner's answer from Step
   13R names (origin=owner tickets need their bound signature:
   APPROVAL_SIGNATURE_MISSING otherwise).
7. Run the first live probes by hand, at one lot, with the owner present: one entry to
   fill, its resting profit-take, one code exit. Run them inside an entry window of the
   session table, outside an event blackout, outside the gateway restart no-send window
   (MH-10), and never in the expiry week of the probed series (IB-19). Record each as a
   fact under docs/facts/ with the order ids hashed: time to acknowledge, fill price
   against the VenueQuote mid and natural, commission per leg and per order against
   IB-36, and the WhatIf answer (or that none came, IB-15). The probe round trip is
   reconciled from the Flex statement before the next entry. The owner does not log in
   to the IBKR app with the order username during a probe (MH-12). Nothing in CI calls
   IBKR (G49).
8. Data: IBKR market data is licence class IBKR; it prices and places orders at IBKR
   only (D39). The VenueQuote of each order is stored only in that order's journal and
   ledger record. No IBKR data leaves the Mac or reaches a model.

Tests: a PAPER to LIVE command asking AUTOMATIC stores APPROVE_EACH; an unsigned
widening is refused; the hold is cancellable; an entry above the remaining budget is
refused by both Validator and Executor; budget used up drops the binding to PAPER and
still sends an exit to the live account, never to paper; an UNKNOWN is not retried; a
market order is refused; a legged order is refused; an entry below the OD-47 floor is
refused; an unanswered WhatIf refuses the entry; an account alias mismatch sends
nothing; the paper stack refuses a live ticket and the live stack a paper ticket. All
run against the fake broker in both personalities. Most of these tests exist from
Steps 1g, 4b, 4h, 5c, 5f and 8f2: run them on the soaked commit and cite each by name
and result. A behaviour with no test yet gets one only where it changes no soak-frozen
component; otherwise stop and report.

Rollback: the owner narrows the binding to PAPER from any session (instant, G40). Open
live structures keep their resting profit-takes and exit through the Executor; the
close-by-hand routine (Step 7f) covers a dead host.

Risk: real money at one lot. The loss per trade is bounded by the defined-risk
structure and the D37 one-lot floor (under 2% of net liquidation value), and at a
measurement stage by the budget. At a small account one one-lot loss can exceed the
1.5% daily-loss limit by design (OD-53); the limit then stops further entries that
day.

Deliver per the Definition of done. This step is Significant (it binds the Executor to
a live account and sends real orders).
```

**Hardening.**

- [ ] The stored authority after the PAPER to LIVE move is APPROVE_EACH, proved by a test that asks for AUTOMATIC.
- [ ] The widening is owner-signed, verified by the Executor, and held for the OD-63 hold.
- [ ] Narrowing the binding to PAPER works from any session and leaves exits working.
- [ ] At a measurement stage, the budget is refused by the Validator and again by the Executor.
- [ ] Budget used up drops the binding to PAPER by itself, and an open structure still exits.
- [ ] Every live entry is a one-lot BAG limit order with a signed ApprovalRequest, never legged.
- [ ] No entry is sent below the OD-47 floor, proved by a test.
- [ ] An unanswered WhatIf refuses the entry; local margin arithmetic never stands in (G9, IB-15).
- [ ] After a drop to PAPER or a narrowing, exits of live structures go to the live account only (G41).
- [ ] The live Executor checks the account alias before the first send; a mismatch sends nothing.
- [ ] The probes ran inside an entry window, outside blackouts, the restart window and expiry week.
- [ ] An UNKNOWN outcome is never retried and sets REDUCING and FROZEN (OD-06).
- [ ] No broker-side combination stop is placed.
- [ ] Each first live probe is a fact file with hashed order ids and no account number.
- [ ] The VenueQuote is stored only in its order's journal and ledger record (D39).
- [ ] CI made no call to IBKR (G49).
- [ ] The pull request changes no file in a soak-frozen component; the promoted digests equal the soaked ones.

**Exit.** The binding is LIVE at APPROVE_EACH, the first live round trip is reconciled,
and the probe facts are recorded.

### Step 13c — Fill calibration and live cost reconciliation

**Goal.** Measure live fills and costs, move the simulator's fill fraction only toward
the live median and only in the tightening direction, and reconcile every live
commission to the fee table. The widening to AUTOMATIC is Step 13c2.

**Depends on** 13b · **Change class** Significant · **Open decisions** none (OD-47 is
read, not changed)

```text
You are implementing Step 13c of the granivan roadmap: Fill calibration and live cost
reconciliation. Step 13c2 (the widening to AUTOMATIC) is out of scope.

Read first: docs/roadmap/02-architecture.md sections 4.8, 4.9, 4.13, 4.15, 6.3.1,
6.4.6, 11 (G1, G2, G4, G27, G31, G42), 12, 13.5, 15 and 16;
docs/roadmap/00-decisions.md D24, D33, D37, D39, D41, D42, D47, OD-47; the Step 3d2 fill
model and its fill fraction (0 is the natural, 0.5 is mid); the Step 3g cost model and
its registration; the Step 2c cost report; the Step 6d statement reconciliation; facts
IB-36, MK-1, MK-21.

Before you change anything, check that these exist: the 3d2 simulator parameter for
the fill fraction and the value the soak used; the journal fields that hold each live
fill and the VenueQuote mid and natural at the send; the Flex statement import and the
6d reconciliation to the cent; the fee table from IB-36 in py/quant; the Validator's
COST_DRAG input for expected slippage; the GO_NO_GO record of Step 13a with its edge
verdict. If one differs, stop and report.

A1. Write a live-fill report in py/quant. A live fill is one BAG combination order
    executed in full; a partial execution is recorded but is not a fill. For each
    live fill it reads, from the journal, the combination natural and mid of the
    VenueQuote at the send and the fill price, and computes the realised fill
    fraction as an exact decimal (G1; never a float). It reports the count, the
    median and the spread of the fractions, by structure and by window. Prices are
    per-share combination prices; any dollar figure uses the multiplier from the leg
    type, USD 100 for XSP (MK-1, G2).
A2. The fill fraction may move only after 40 live fills, and only toward the live
    median. It never moves toward mid beyond the soak value: a move that would make the
    simulator more optimistic is refused. So the change can only tighten. A move is an
    owner-signed policy change recorded in the ledger with the report digest. Use the
    signed command kind and verifier that hold the simulator's parameters in the code
    as built. If none exists, stop and ask the owner which verifier of the section 15
    table takes it; do not add a verifier on your own.
A3. Reconcile each live commission to the fee table, per leg and per order (IB-36:
    USD 0.65 per contract at a premium of 0.10 or more, USD 0.50 at 0.05 to 0.10,
    USD 0.25 below 0.05; minimum USD 1.00 per order). A 1-wide condor's wings can
    price below 0.10, so the tier is read per leg. IB-36 does not say whether the
    USD 1.00 minimum applies to a BAG order as a whole or to each leg: compute both
    readings, report which one the statement matches, and record it as a fact. Money
    is integer minor units with its currency (G1). A difference above USD 0.01 is a
    reconciliation finding: it pages and blocks the next calibration until explained.
    Exchange, clearing and regulatory fees are reconciled from the statement, not
    guessed.
A4. Feed the measured slippage into the Step 3g cost model as a new input, recorded with
    its sample size. Re-run 3g on the registered test only if its registration allows
    it; never change a registered test after the fact (G27).
A5. Compare live costs (commissions, fees and measured slippage, both ways) with the
    cost figures the Step 2c cost report used for the OD-47 floor and with the
    expected slippage the Validator's COST_DRAG rule uses (D41). If live costs are
    higher, raise a finding for the owner: the floor and COST_DRAG may be too low.
    Do not change either here; a tightening of them is its own reviewed change.
A6. Record the live median, the fill count and the commission reconciliation as a fact
    under docs/facts/. This is the first primary measurement for MK-21.
A7. Data: IBKR prices are licence class IBKR (D39). The report reads them from the
    journal on the Mac only. It stores derived numbers (fractions, counts) and never a
    copied quote outside the order's own records. No derived figure from IBKR data
    reaches a model, a backtest input or a tape row. Nothing leaves the Mac.

This step does not touch the order path. The simulator is not on the send path (G4). The
Validator's limit band, COST_DRAG and the Executor's exit ladder are unchanged.

Release: this merge changes py/quant, a live-path component. It reaches LIVE only
through a release manifest the owner promotes (G31), after the D47 dwell of 5 trading
days on paper with zero reconciliation breaks, with the OD-63 hold on the promotion.
Until then the live Executor runs the manifest of Step 13b.

Tests: fewer than 40 fills refuses a move; a median more optimistic than the soak value
refuses a move; a partial execution is not counted as a fill; a commission off by USD
0.02 raises a finding; the minimum USD 1.00 per order applies to a one-contract order;
a wing leg priced at 0.03 is charged at the USD 0.25 tier; both readings of the minimum
are computed and the one the statement matches is reported; live costs above the 2c
figures raise a finding and change no Validator key; a fraction is never a float. Tests
use recorded journal rows and recorded statements; no broker call in CI (G49).

Rollback: revert the pull request; the fill fraction returns to the soak value by a
signed policy change. No live order depends on it.

Risk: a wrong fraction makes backtests look better than live; the rule that it only
tightens bounds that risk.

Deliver per the Definition of done. This step is Significant (it changes py/quant, a
soak-frozen component of the cost model, G42).
```

**Hardening.**

- [ ] The fraction cannot move with fewer than 40 live fills; a partial execution is not a fill.
- [ ] A move toward mid beyond the soak value is refused by a test.
- [ ] Every move is owner-signed and names the report digest in the ledger.
- [ ] Every live commission is reconciled to IB-36 within USD 0.01, per leg tier, or a finding is open.
- [ ] Whether the USD 1.00 minimum applies per BAG order or per leg is a fact file read from a statement.
- [ ] Exchange and regulatory fees come from the statement, not from a constant.
- [ ] Fractions are exact decimals and money is integer minor units with a currency (G1); no float.
- [ ] Live costs above the 2c cost figures raise a finding for OD-47 and COST_DRAG; no Validator key is changed here.
- [ ] No IBKR quote is copied outside its order's records, and nothing derived from it reaches a model (D39).
- [ ] The MK-21 measurement is a fact file with its sample size.
- [ ] This step changes no order-path file.
- [ ] The merge reached LIVE only through a promoted manifest after the D47 dwell (G31).

**Exit.** At least 40 live fills measured, the fill fraction at or tighter than the soak
value, and every commission reconciled; or the step records how many fills exist and
that the fraction did not move.

### Step 13c2 — APPROVE_EACH to AUTOMATIC

**Goal.** Build the checks that must pass before live authority widens from
APPROVE_EACH to AUTOMATIC inside the signed Mandate: the OD-38 streak, the
review-quality checks and IBKR's answer to OA-3 I4. The widening command itself is an
owner act that may come weeks after the merge, when the streak exists.

**Depends on** 13c · **Change class** Significant · **Open decisions** OD-38 (may not
ship), OD-63; OA-3 I4

```text
Do not start until the owner has answered OD-38.

You are implementing Step 13c2 of the granivan roadmap: APPROVE_EACH to AUTOMATIC.
The fill calibration (Step 13c) is out of scope.

Read first: docs/roadmap/02-architecture.md sections 4.10, 4.11, 4.13, 4.15, 5.1,
5.3 to 5.5, 6.3.1, 9.4, 11 (G5 to G11, G31, G38, G39, G40, G41, G45), 13.5 and 15;
docs/roadmap/00-decisions.md D25, D33, D42, D44, D47, D48, D52, OD-38, OD-61, OD-63,
OA-3 (I4); facts DT-29, DT-30, DT-31, IB-27; docs/roadmap/03-port-inflect.md, the Phase
13 items for 13c (the rubber-stamp detector, the owner review draw, the keyed sampler,
the review-quality check, the strategy risk-tier table), and the rows of this phase
file's "Ported from" table marked 13c2. Those paths are in the read-only
inflect-compliance repository.

Before you change anything, check that these exist: the stored ladder with its
source-constant cap and its dwell policy key (section 5.1); the ledger records of every
live ApprovalRequest with the time it was shown and the time it was signed; the record
of overrides and rejections; the reconciliation-break table; the decision file for
OD-38; the GO_NO_GO record of Step 13a with its edge verdict. If one differs, stop and
report.

B1. Streak counter (OD-38): count consecutive live trades approved with no override and
    no reconciliation break. An expired ApprovalRequest (NO_TRADE: OWNER_ABSENT) neither
    counts nor breaks the streak. An explicit rejection breaks it. Port the evidence rule
    from inflect-compliance src/app-layer/usecases/external-write-policy.ts: count reconciled, broker-confirmed orders only, with
    zero open UNKNOWN. Do not port DISPATCHED_OUTCOMES. Owner orders (origin=owner,
    G45) neither count nor break the streak.
B2. Rubber-stamp detector: from shown-to-signed times, report p50, p10 and the fastest;
    flag bursts of 5 approvals in 60 s and approvals under 5 s; give no estimate below 10
    approvals. Never report p90 or the mean. An open signal blocks AUTOMATIC. Thresholds
    are Mandate policy keys the owner signs, not code defaults.
B3. Owner review: a keyed sampler (byte-order tie-break; the seed is never logged) draws
    past live trades for a second look by the owner, with the epoch fixed by the review
    period. Report the agreement rate: concurred / (concurred + dissented), over
    concluded reviews only. A null rate (nothing concluded) blocks AUTOMATIC; an
    unreadable rate is read as no rate, never as 100%. Add a minimum sample and a floor
    (inflect has neither: one review reads 100%), both owner-signed policy keys. The
    sample table has one writer. Add unit tests for the sample-size function (inflect
    tests it only through integration). Show both on a review-quality page in
    apps/desk; it prints each small sample with its denominator and lists the fastest
    decisions.
B4. Strategy risk-tier table: each (venue, strategy) has a tier; a missing tier resolves
    to deny.
B5. OA-3 I4: before AUTOMATIC, the ledger must hold IBKR's written answer or an
    owner-signed reading of DT-29 to DT-31. If IBKR asks, the answer follows the rung:
    APPROVE_EACH means manual orders, AUTOMATIC means automated orders.
B6. Measurement stage: if the 13a record says NO_EVIDENCE, the loss budget and the
    automatic drop to PAPER stay in force under any rung. OD-78's default does not
    allow AUTOMATIC at a measurement stage: build the checks, and the widening command
    refuses while the 13a verdict is NO_EVIDENCE unless docs/decisions/OD-78.md records
    that the owner allows it.
B7. The widening is one owner-signed ladder command, verified by the Executor (G39),
    held for the OD-63 hold with a push to every device and a one-tap cancel. It widens
    one rung only, and only after the ladder dwell since the PAPER to LIVE move (section
    5.1). A source constant caps authority. If it holds LIVE below AUTOMATIC, this
    pull request raises it to AUTOMATIC and updates the guard test that pins it; the
    stored rung still moves only by the signed command. Narrowing back to APPROVE_EACH or lower is instant from any session (G40).
B8. Under AUTOMATIC the order path is unchanged: limit orders only (G5), one sender,
    seal before send (G6), UNKNOWN never retried (G7: REDUCING and FROZEN), status only
    on broker evidence (G8), the broker preview decides margin (G9), exits never blocked
    by an entry gate (G11), at most one working exit per structure (G38), fail closed
    for new risk (REDUCING, FROZEN, SEND_BLOCKED; only the owner sets HALTED). An owner
    order still needs its own signed ApprovalRequest under AUTOMATIC (G45, D52). Live
    stage 1 is rules-only (D33): no model slot is at SELECT, so OD-61 does not apply
    here.

Release: this merge changes live-path digests (the Executor's ladder checks, the
Mandate schema). It reaches LIVE only through a release manifest the owner promotes
(G31), after the D47 dwell of 5 trading days on paper with zero reconciliation breaks,
with the OD-63 hold on the promotion. Until then the live Executor runs the manifest it
runs now.

Tests: a rejection resets the streak; an expiry does not; an owner order does not
count; an open UNKNOWN blocks the widening; 19 trades refuse the widening; an open
rubber-stamp signal refuses it; a null agreement rate refuses it; below the minimum
sample no rate is shown; an unreadable rate does not read as 100%; the detector output
has no p90 and no mean; ties in the sampler break by byte order, not locale; the sampler
seed appears in no log output; no I4 record
refuses it; a NO_EVIDENCE verdict without the owner's answer refuses it; a widening
inside the ladder dwell refuses it; a two-rung widening is refused; a missing tier
denies; an unsigned or unheld widening is refused; a narrowing takes effect at once;
an owner order under AUTOMATIC without its signature is refused with
APPROVAL_SIGNATURE_MISSING. Tests use recorded journal rows and the fake broker; no
broker call in CI (G49).

Rollback: the owner narrows to APPROVE_EACH from any session. The streak restarts.
Revert the pull request for the code.

Risk: AUTOMATIC sends orders the owner did not see; it is bounded by the Mandate hard
caps, the daily-loss limit, the defined-risk structure and, at a measurement stage, the
loss budget. At a small account one one-lot loss can exceed the daily-loss limit by
design (OD-53); the limit then stops further entries that day.

Deliver per the Definition of done. This step is Significant (it widens live authority
and changes the Executor's ladder checks).
```

**Hardening.**

- [ ] The streak follows OD-38 exactly: expiry neutral, rejection breaks, a break breaks; owner orders neutral.
- [ ] Only reconciled, broker-confirmed orders count; an open UNKNOWN blocks.
- [ ] An open rubber-stamp signal blocks AUTOMATIC, proved by a test.
- [ ] A null agreement rate blocks AUTOMATIC, and below the minimum sample no rate is shown.
- [ ] An unreadable agreement rate never reads as 100%; the detector reports no p90 and no mean.
- [ ] The sampler seed appears in no log, proved by a test that scans log output.
- [ ] A missing risk tier resolves to deny.
- [ ] The ledger holds the OA-3 I4 answer or an owner-signed reading before the move.
- [ ] A NO_EVIDENCE verdict refuses the widening until the owner's written answer exists.
- [ ] The widening is one rung, after the ladder dwell, signed, verified by the Executor and held (OD-63).
- [ ] Narrowing is instant from any session.
- [ ] Any change to the LIVE cap constant is in this diff with its guard test; no stored rung moves without the signed command.
- [ ] An owner order still needs its own signed ApprovalRequest under AUTOMATIC (G45).
- [ ] No order-path invariant changes under AUTOMATIC; the hard-cap mutation tests still pass.
- [ ] The merge reached LIVE only through a promoted manifest after the D47 dwell (G31).

**Exit.** Authority is AUTOMATIC inside the signed Mandate, or the step records which
check still blocks it.

### Step 13d — Live operations: routines, weekly review and monitors

**Goal.** Write the live runbook routines, add the weekly review and the monitors that
feed it, and run one incident drill end to end. The key rotation is Step 13d2; the RFC
3161 anchor is Step 13d3.

**Depends on** 13c2 · **Change class** Significant · **Open decisions** OD-11 (default
may ship)

```text
You are implementing Step 13d of the granivan roadmap: Live operations: routines,
weekly review and monitors. The key rotation (13d2) and the RFC 3161 anchor (13d3) are
out of scope.

Read first: docs/roadmap/02-architecture.md sections 4.13, 5.3 to 5.6, 6.4.5 (Expiry),
11 (G11, G31, G41), 13.4, 13.5, 14, 15, 16, 17 and 18 (all of it);
docs/roadmap/00-decisions.md D36, D38, D39, D46, OD-06, OD-11, OD-12, OD-41; facts
IB-19, MK-1, MK-8, MH-10, MH-11, MH-28, UI-18; the runbook folder under docs/; the
Phase 13 items for 13d in docs/roadmap/03-port-inflect.md and the rows of this phase
file's "Ported from" table marked 13d (paths in the read-only inflect-compliance
repository); the Step 13c live-fill report and the Step 13c2 streak and review-quality
figures.

Before you change anything, check that these exist: the routines of section 18.5 in
the runbook (close by hand, travelling week, lost phone, restore, key rotation, vendor
outage, restart); the AWAY command; the heartbeat and its PAGE tier; the expiry
escalation from two trading days before expiry; the weekly IBKR login slot (OD-11); the
Step 6g weekly report job. If one differs, stop and report.

A1. Runbook routines for live, each a checklist the owner can follow from the phone:
    a normal day (the entry windows from the session table in the owner's local time,
    what to look at, what to sign); a bad day (REDUCING or FROZEN: how to read the
    trigger, when to narrow, when to HALT, how to lift with a signed reason); a
    travelling week (AWAY, D46: no new entries, exits only, profit-takes resting at the
    broker); an expiry week. The expiry week: the OD-41 time exit should close a
    structure before it, so an open structure in expiry week is an exception the
    owner sees; IBKR computes expiration exposure 3 days ahead and its liquidations
    generally start about 2 hours before the close, and it may restrict the account
    to closing trades (IB-19); expiring XSP stops trading at 16:00 ET and settles to
    1/10 of the official SPX close (MK-1), so the last code exit is priced before
    16:00 ET; the heartbeat pages from two trading days before expiry; exercise is
    never automated (OD-12).
A2. A weekly review job in apps/worker that writes one report: live round trips, fills
    against the model, commissions reconciled, refusals by code, triggers raised and
    lifted, open findings, the streak and review-quality figures. The owner signs it.
    The report reads IBKR prices from the journal; they are licence class IBKR (D39)
    and stay on the Mac. It stores derived figures only.
A3. Indicator bands (port, adapt): each monitored figure has GREEN, AMBER and RED bands
    as signed policy keys; a figure with no threshold is an error, not GREEN. A first RED
    raises a finding. Validation staleness: a band whose last check is older than its
    policy age is RED.
A4. Weekly broker connection passport (port, pattern): one record per IBKR username with
    its last login, its two-factor method on file (OA-17), its gateway restarts and its
    errors, stored in the ledger. Compare with last week's record after verifying its
    digest; a change is a finding, and a prior that fails its digest is a finding, never
    a silent baseline.
A5. Statistical behaviour detector (port, adapt): per-cycle windows (inflect's hourly
    windows never fill at a few orders a day) over the rules strategy's order rate,
    rejection rate and (underlying, structure, side) mix. A trip needs magnitude, ratio
    and robust z together, held for two windows. The window under test is never in its
    own baseline; too little baseline is "no verdict", never a pass. A trip is a finding
    for the weekly review. It only reports; it never changes authority.
A6. Incident lifecycle (port, adapt): an incident record with open, contained and closed
    times and a deadline per severity. Run one incident drill on paper: a simulated
    reconciliation break, through detection, REDUCING and FROZEN, the owner's signed
    resolution, and closure. Record it.

Monitors and reports raise findings and pages only. They never send, cancel or widen,
and they set no trading state: a new automatic trigger needs a row in the section 5.5
table and is a later step. Only the owner sets HALTED.

Order path: unchanged. Limit orders only, one sender, the journal sealed before the
send, an UNKNOWN never retried (REDUCING and FROZEN), exits never blocked by an entry
gate, fail closed for new risk. Only the owner sets HALTED.

Release: this merge changes live-path digests (apps/worker). It reaches LIVE only
through a release manifest the owner promotes (G31), after the D47 dwell of 5 trading
days on paper with zero reconciliation breaks, with the OD-63 hold on the promotion.

Tests: a figure without a threshold is an error; a first RED raises a finding; a stale
validation reads RED; a passport change raises a finding; a prior passport that fails
its digest raises a finding; the detector's window under test is not in its baseline;
a detector with too little baseline gives no verdict; the passport holds no secret,
token or account number; the weekly report with no live trade says so rather than
showing zeros as clean; a monitor or detector has no write path to authority or trading
state. CI uses recorded journal rows and the fake broker and never calls a broker
(G49).

Rollback: revert; the routines are documents and the jobs are read-only.

Risk: a monitor that reads GREEN by default hides a problem: missing data is never
GREEN.

Deliver per the Definition of done. This step is Significant (it changes apps/worker,
a soak-frozen component, G42).
```

**Hardening.**

- [ ] Each of the four routines is in the runbook and was walked through once by the owner.
- [ ] The expiry-week routine cites IB-19 and MK-1, prices the last code exit before 16:00 ET, and matches the heartbeat escalation.
- [ ] A monitored figure with no threshold is an error, proved by a test.
- [ ] Missing data never reads GREEN.
- [ ] The passport records no secret, no token and no account number.
- [ ] A prior passport that fails its digest is a finding, never a silent baseline.
- [ ] The behaviour detector never counts the window under test in its own baseline.
- [ ] No monitor or detector has a write path to authority or trading state.
- [ ] The incident drill record has detection, containment and closure times.
- [ ] The weekly report says "no live trade" in a quiet week instead of showing a clean zero.
- [ ] The merge reached LIVE only through a promoted manifest after the D47 dwell (G31).

**Exit.** The routines are in the runbook, the weekly review has run once and the owner
signed it, and the incident drill is recorded.

### Step 13d2 — Live ticket key rotation

**Goal.** Rotate the live ticket signing key held by `validator-live`, keep the retired
public half so old records still verify, and write the routine.

**Depends on** 13d · **Change class** Significant · **Open decisions** OD-63 (default
may ship)

```text
You are implementing Step 13d2 of the granivan roadmap: Live ticket key rotation.

Read first: docs/roadmap/02-architecture.md sections 3.3, 3.4, 3.5, 4.12, 4.13, 6.4,
11 (G11, G28, G31, G39, G40, G41), 13.4, 13.5, 15, 17 and 18.5;
docs/roadmap/00-decisions.md D48, OD-63; the Step 7c key ceremony note; the Step 4g
ticket notes; the rows of this phase file's "Ported from" table marked 13d2 ("key
custody and rotation", "verify by key id"; paths in the read-only inflect-compliance
repository).

Before you change anything, check that these exist: the live Ed25519 ticket key in
validator-live only, mounted at 0400 into that zone; the Executor's trusted public key
record (with or without a key id); tickets and ledger records and whether they name the
key id they were signed with; the key-rotation routine of section 18.5 in the runbook.
If one differs, stop and report.

B1. Add a key id to every trusted public key the Executor holds. A ticket names its key
    id; the Executor verifies it under that key only, and only if that key is current
    (TICKET_INVALID otherwise). A ticket lives 120 seconds, so the Executor never needs
    to accept a retired key.
B2. Rotation: validator-live makes a new key pair in its own zone (G28: the private half
    never leaves it). The new public half is shown to the owner, who signs a command
    naming it. The Executor verifies the signature itself (G39) and holds the change for
    the OD-63 hold, with a push to every enrolled device and a one-tap cancel.
B3. The switch is atomic in the Executor: one database transaction moves "current" to the
    new key id. validator-live signs with the new key only after it reads that the
    switch committed. Tickets in flight under the old key expire and are refused;
    nothing is retried.
B4. The rotation runs only outside the position-check hours of section 17 (09:30 ET to
    the product's close), so no code exit is due while it runs; resting profit-takes stay
    at the broker. If the switch has not committed before 09:30 ET, it is abandoned and
    the old key stays current. No exit is ever made to wait for a rotation (G11).
B5. Keep the retired public half, marked retired with its dates, so ledger records and
    journal entries signed before the rotation still verify by the key id they name.
    Never delete a retired public half. Destroy the retired private half and record the
    destruction.
B6. Rotation is finished only when the Executor reports zero accepted tickets under the
    old key since the switch and the old private key file is gone. Write that check.
B7. Write the routine in the runbook: when to rotate, how, how to check, and what to do
    if the switch fails (stay on the old key; nothing sends under a half-rotated state).
    The paper stack's key is separate and is not touched (G41).

Failure states: a key mismatch at the Executor refuses with TICKET_INVALID and sends
nothing. A ticket key that cannot be read sets SEND_BLOCKED for that binding and pages.

Order path: unchanged. Limit orders only, one sender, the journal sealed before the
send, an UNKNOWN never retried (REDUCING and FROZEN), exits never blocked by an entry
gate, fail closed for new risk. Only the owner sets HALTED. This step changes the
ticket trust boundary and nothing else.

Release: this merge changes live-path digests (validator-live, the Executor). It
reaches LIVE only through a release manifest the owner promotes (G31), after the D47
dwell of 5 trading days on paper with zero reconciliation breaks, with the OD-63 hold
on the promotion.

Tests: a ticket under the retired key after the switch is refused with TICKET_INVALID;
a ticket under the new key before the switch commits is refused; an old ledger record
verifies under the retired public half; an unsigned rotation is refused; a cancelled
hold leaves the old key current; a crash between the hold and the commit leaves the old
key current; a rotation started inside the position-check hours is refused; an
unreadable ticket key sets SEND_BLOCKED for that binding; the completion check reports
zero tickets accepted under the old key; the private key never appears outside
validator-live. CI uses generated test keys and the fake broker and never calls a broker
(G49).

Rollback: before the switch, cancel the hold; after it, rotate again; never revert to a
retired key.

Risk: a failed key switch blocks sending; it fails closed and profit-takes rest at the
broker.

Deliver per the Definition of done. This step is Significant (it changes the ticket
trust boundary of the live Executor).
```

**Hardening.**

- [ ] Every ticket and ledger record names a key id, and verification uses that key only.
- [ ] After the switch, a ticket under the retired key is refused with TICKET_INVALID.
- [ ] A record signed before the rotation still verifies under the retired public half.
- [ ] The new key is trusted only through an owner-signed, Executor-verified, held command.
- [ ] The switch is one transaction; a crash mid-rotation leaves the old key current, and validator-live never signs with an uncommitted key.
- [ ] The rotation runs only outside the position-check hours; no exit waits for it.
- [ ] The retired private half is destroyed and the destruction is recorded.
- [ ] The completion check reports zero tickets accepted under the old key.
- [ ] No private key material appears in a log, a backup outside the zone or CI.
- [ ] The merge reached LIVE only through a promoted manifest after the D47 dwell (G31).

**Exit.** The live ticket key has been rotated once on live with the routine in the
runbook, and the completion check reports zero tickets under the old key.

### Step 13d3 — RFC 3161 anchor of the daily Merkle root

**Goal.** Send only the hash of the daily ledger Merkle root to an RFC 3161 timestamp
authority, store the signed token, and verify it (OD-19).

**Depends on** 13d2 · **Change class** Significant · **Open decisions** OD-19 (default
may ship; the host must be named)

```text
You are implementing Step 13d3 of the granivan roadmap: RFC 3161 anchor of the daily
Merkle root.

Read first: docs/roadmap/02-architecture.md sections 3.2, 4.13, 11 (G29, G31, G33,
G49), 13.4, 13.5 and 18; docs/roadmap/00-decisions.md OD-19; the Step 6a note on the
daily Merkle root; docs/roadmap/04-port-github-appendix.md, the entries for
mnemox-ai/tradememory-protocol and HKUDS/Vibe-Trading; the rows of this phase file's
"Ported from" table marked 13d3.

Before you change anything, check that these exist: the daily Merkle root in
packages/ledger with its leaf and node hashing; the egress proxy with a per-zone
allowlist in deploy/ (G29) and its daily self-test; the verify CLI for the chain; the
indicator bands of Step 13d; the OD-19 decision file naming the timestamp authority
host. If one differs, stop and report.

C1. Check the Merkle tree first. Leaves and inner nodes must use distinct prefixes (0x00
    for a leaf, 0x01 for a node, as RFC 6962). A tree that duplicates the last node of
    an odd level without a prefix is open to CVE-2012-2459; tradememory's merkle.py is
    the anti-example. If Step 6a's tree lacks the prefixes, stop and report: changing the
    root format is a ledger change for the owner to decide.
C2. Write a daily job in apps/worker that builds an RFC 3161 TimeStampReq over the SHA-256
    of the day's root, with a nonce, and sends it to one timestamp authority. Only that
    hash leaves the Mac: no ledger content, no trade data, no account data.
C3. The timestamp authority host is the owner's choice, recorded in the OD-19 decision
    file. Add exactly that host to the worker zone's egress allowlist (G29); a new host is
    a reviewed change. Do not pick a host yourself.
C4. Verify every token before storing it: the message imprint equals the hash sent, the
    nonce matches, the signature chains to the authority certificate pinned in the
    repository, and the time is within a bound of the database clock. A token that fails
    is not stored; the job raises a finding. Use the tradememory tsa.py and Vibe-Trading
    only as ideas (MIT); copy no AGPL code (G33).
C5. Store the token beside the day's root in packages/ledger, and teach the verify CLI to
    check it offline.
C6. Failure: an unreachable or failing authority is a finding and an AMBER band (the
    indicator bands of Step 13d). It never sets REDUCING and never touches the order
    path; the root is kept and retried the next day, and the gap is shown in the weekly
    review.

This step touches no order-path file.

Release: this merge changes live-path digests (packages/ledger, apps/worker, the
egress allowlist). It reaches LIVE only through a release manifest the owner promotes
(G31), after the D47 dwell of 5 trading days on paper with zero reconciliation breaks,
with the OD-63 hold on the promotion.

Tests: a tree without prefixes is detected; a token with a wrong imprint, a wrong nonce
or an unpinned certificate is refused; a token outside the time bound is refused; the
verify CLI checks a stored token offline; the anchor request body holds only the root
hash and a nonce; an unreachable authority raises a finding and sets no trading state;
the egress self-test still refuses a host not on the list. CI uses recorded tokens and
a test certificate chain and never calls the authority (G49).

Rollback: remove the host from the allowlist and disable the job; stored tokens stay
and remain verifiable.

Risk: the anchor is a new outbound path from the Mac: one hash a day to one pinned
host.

Deliver per the Definition of done. This step is Significant (a new egress path and a
ledger change).
```

**Hardening.**

- [ ] Leaf and node hashes use distinct prefixes, or the step stopped and reported.
- [ ] The anchor request body holds only the root hash and a nonce, proved by a test.
- [ ] Exactly one new host is on the worker allowlist, named in the OD-19 decision file.
- [ ] A token is verified (imprint, nonce, pinned chain, time bound) before it is stored.
- [ ] A failing authority never sets REDUCING and never touches the order path.
- [ ] The verify CLI checks a stored token offline.
- [ ] No AGPL code is copied; the port note names the MIT sources as ideas only.
- [ ] The daily egress self-test still refuses a host that is not on the list.
- [ ] The merge reached LIVE only through a promoted manifest after the D47 dwell (G31).

**Exit.** A verified RFC 3161 token is stored for each day's root since the merge reached
LIVE, and each gap is shown in the weekly review.

### Step 13H-review — Hardening review of Phase 13

**Goal.** Run the live drills at one lot with the owner present, and prove that each
failure leaves the account in the state the design says.

**Depends on** 13d3 · **Change class** Significant · **Open decisions**
OD-06, OD-11

**Blocks.** Phases 16, 17 and 18, and Step 13H-evidence.

```text
You are implementing Step 13H-review of the granivan roadmap: Hardening review of
Phase 13.

Read first: docs/roadmap/02-architecture.md sections 5.3 to 5.6, 6.4.5, 6.4.6, 14 and
18; docs/roadmap/00-decisions.md D36, D38, D46, OD-06, OD-11; the runbook routines of
Step 13d; facts MH-10, MH-11, MH-12, MH-28, MK-8, UI-18.

Before you change anything, check that these exist: the HALT sentinel file and the
`granivan halt` command; the external heartbeat and PAGE tier; the AWAY command; the
close-by-hand routine (Step 7f); a live (IBKR, XSP) binding at one lot. If one differs,
stop and report.

Part 1. Review. Read every Phase 13 change against the rules: limit orders only (G5);
one sender; seal before send (G6); UNKNOWN never retried (G7); exits never blocked by an
entry gate (G11); at most one working exit per structure (G38); fail closed for new
risk with REDUCING, FROZEN or SEND_BLOCKED; only the owner sets HALTED; no automatic
trigger sets HALTED; money in integer minor units with a currency (G1); paper and live
separate (G41); no IBKR-delivered data outside pricing and placing orders at IBKR (D39);
every widening signed, verified by the acting process and held (G39, G40, OD-63); every
live-path merge promoted through a manifest after the D47 dwell (G31). List each finding with its file and line. A finding that weakens one of these
rules is fixed before the drills.

Part 2. Drills. Run each drill below on the live binding, at one lot, with the owner
present, outside the last 30 minutes of the session and never in expiry week. Record
each as a fact under docs/facts/ with times, states and hashed order ids. Each drill
has a pass rule written before it runs.

Part 3. Report. Write the review note with the findings, the drill records, what failed
and what was fixed. Any drill that failed is re-run after its fix. A drill that could
not be run is listed with its reason; it is not a pass.

Rules for the drills: no drill widens authority. No drill places a broker-side
combination stop (OD-58 is open). No drill uses a market order. If a drill leaves an
UNKNOWN, it is resolved by the evidence rule (OD-06), never by a retry. No drill starts
while an entry order is working. A drill that ends a gateway session needs the owner's
two-factor tap to restore it (MH-11); the owner is at the phone for it.

Tests: a regression test for each finding fixed in Part 1. The drills themselves are
recorded runs, not CI tests (G49).

Rollback: every drill ends with the binding narrowed if the pass rule fails; the owner
closes by hand if the host cannot.

Risk: a drill on live money. It is bounded at one lot of a defined-risk structure, with
the owner present.

Deliver per the Definition of done. This step is Significant (it exercises the live
Executor and the trading states on real orders).
```

**Drills.**

- HALT: with one live structure open, the owner sets HALTED with the sentinel file and
  then with `granivan halt`. Pass (section 5.4): no new entry is sent; working entry
  orders are cancelled; no automatic exit is sent; the resting profit-take stays at the
  broker untouched; an owner-signed close of the structure is still sent; and only an
  owner signature lifts HALTED.
- Gateway loss with an open position: stop the live IBKR gateway outside the restart
  window (MH-10). Pass: REDUCING is set at the venue (section 5.5), a PAGE arrives
  through the external service, no order goes out while the gateway is down, the
  profit-take keeps resting at the broker, on return the reconciler matches the
  position and the resting order with no break, and REDUCING lifts only by an owner
  signature.
- Owner-absent weekend: the owner sets no AWAY and answers nothing from Friday close to
  Monday open, including the OD-11 two-factor slot. Pass: every ApprovalRequest expires
  as NO_TRADE: OWNER_ABSENT; the missed weekly login sets REDUCING at the venue at 19:45
  ET Sunday (30 minutes before XSP Global Trading Hours open at 20:15 ET, OD-11, MK-8)
  and pages again; nothing is sent without a signature; the owner completes the login
  and reconciles before 09:30 ET Monday. Run this drill with no live structure open:
  without a gateway session no code exit can be sent.
- Close by hand on live, owner present: the owner closes one live structure in the
  IBKR app as one combination at a limit price (G5), following the Step 7f routine. The
  pass rule names the username used: a login with the gateway's order username ends the
  gateway session (MH-12) and must also show REDUCING at the venue and a page. Pass:
  closed within 10 minutes; the reconciler sees a broker-side close it did not send,
  raises a break, sets REDUCING and FROZEN, and the owner resolves it by a signed
  command. The position is never adopted.

**Hardening.**

- [ ] Part 1 lists every finding with file and line, and each fixed finding has a test.
- [ ] Each drill has a pass rule written before it ran.
- [ ] Each drill is a fact file with times, states and hashed order ids.
- [ ] HALT is lifted only by an owner signature, and under HALTED no automatic exit was sent.
- [ ] No drill trigger set HALTED by itself; every automatic trigger set REDUCING.
- [ ] The weekend drill shows REDUCING at 19:45 ET Sunday, not later.
- [ ] The gateway-loss drill ends with zero reconciliation breaks.
- [ ] The owner-absent weekend sends nothing unsigned.
- [ ] The close-by-hand drill is resolved by the owner, not adopted.
- [ ] No drill widened authority, used a market order or placed a combination stop.

**Exit.** Every drill passed, or its failure is fixed and the drill re-run.

### Step 13H-evidence — Operational evidence of Phase 13

**Goal.** Show from recorded live evidence that the first 20 live round trips reconcile
to the cent, recalibrate the fill model from live fills, and decide OD-58.

**Depends on** 13H-review · **Change class** Standard · **Open decisions** OD-58
(default may ship: no stops until decided)

**Must close before.** Phase 19 and Step 12f.

```text
You are implementing Step 13H-evidence of the granivan roadmap: Operational evidence of
Phase 13.

Read first: docs/roadmap/02-architecture.md sections 4.8, 4.13, 6.4.5, 6.4.6, 12 and
13.5; docs/roadmap/00-decisions.md D38, D39, D42, OD-58; facts IB-14, IB-32, IB-36,
MK-21; the
Step 13c live-fill report; the Step 6d statement reconciliation.

Before you change anything, check that these exist: at least 20 closed live round
trips in the journal; the Flex statements covering them; the 13c report and its last
signed fill fraction; the OD-58 row. If one differs, stop and report.

Part 1. Reconcile. For each of the first 20 live round trips, reconcile the journal,
the ledger and the IBKR statement to the cent: entry and exit prices, commissions (IB-36),
fees, and the realised result, in integer minor units with the currency (G1) and the
multiplier from the leg type (G2). A difference of one cent is a finding. A round trip that
cannot be reconciled is listed with its reason; it is not counted.

Part 2. Recalibrate. Re-run the 13c report on all live fills. Move the fill fraction
only toward the live median, only after 40 live fills, and never toward mid beyond the
soak value, through 13c's owner-signed policy change; no code changes. Record the
result as a fact with its sample size (MK-21).

At a measurement stage (13a verdict NO_EVIDENCE) the budget may drop the binding to
PAPER before 20 round trips exist. Then report the round trips that exist, say that
the count of 20 was not reached and why, and do not count paper round trips toward
it.

Part 3. Decide OD-58. Write what the live one-lot evidence shows about combination
exits: how many profit-takes rested and filled, how the exit ladder filled, and what is
still unknown about a resting combination STOP on XSP (IB-14). Paper evidence does not
count (IB-32). Put the evidence to the owner for OD-58 and record the answer in
docs/decisions/OD-58.md. Until it is decided, no broker-side combination stop is placed.
A stop, if ever allowed, is STP LMT only with its limit at most the structure's width,
and it comes in a later step with its own review.

This step changes no order-path code. It reads and reports. IBKR prices in the
journal are licence class IBKR (D39): the report keeps them on the Mac and copies no
quote outside its order's records.

Tests: none new beyond the report's own checks; the reconciliation runs on recorded
statements. No broker call in CI (G49).

Deliver per the Definition of done. This step is Standard (evidence and reports; no
money-path change).
```

**Operational evidence.**

- The first 20 live round trips, each reconciled to the cent across journal, ledger and
  statement, with the statement digest.
- The live fill report with at least 40 fills, the median fraction, and the signed fill
  fraction in force.
- Live commissions per fill against IB-36, every one within USD 0.01 or an explained
  finding.
- The OD-58 evidence note and the owner's decision file.
- The weekly reviews covering the 20 round trips, signed, one for every week from Step
  13b to the 20th round trip, with no week missing.
- Zero unresolved reconciliation breaks and zero open UNKNOWN orders at the end of the
  window; every break and UNKNOWN in the window listed with how it was resolved.
- A verified RFC 3161 token for every trading day since Step 13d3 reached LIVE, with each
  gap listed (OD-19).
- The 13H-review drill records, each passed or re-run after its fix.

**Hardening.**

- [ ] Each of the 20 round trips is reconciled to the cent, or listed with its reason.
- [ ] The fill fraction moved only toward the live median and never toward mid.
- [ ] Only live evidence is used for OD-58; paper results are labelled and excluded.
- [ ] No broker-side combination stop exists before the OD-58 decision file.
- [ ] No order-path file is changed by this pull request.
- [ ] Every figure cites its fact file or ledger record.
- [ ] Paper round trips are not counted toward the 20; a measurement stage that stopped short says so.
- [ ] The window ends with zero unresolved breaks and zero open UNKNOWN orders.

**Exit.** The 20 round trips are reconciled, the fill model is recalibrated, and OD-58
is decided. Phase 13 ends.
