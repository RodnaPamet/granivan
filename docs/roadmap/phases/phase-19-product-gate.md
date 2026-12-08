# Phase 19 — The product gate

> **Status: living design** — no step in this phase has started.

**Purpose.** Until now granivan trades one owner's money (D1). This phase asks one
question: should it ever be offered to other people, and if so, in what shape. It sits
last because the answer needs evidence that only live trading produces (13H-evidence),
and answers from counsel and vendors that take weeks (OA-7, OA-15). The phase builds no
product. It writes a dossier, a read-only report of which trained checkpoints could
ever leave the Mac, and the owner's go or no-go as the decision record for OD-40. Its
review then audits the D1 seams (`account_id` on every account row, no global
singletons, no hard-coded account), so that a later "go" does not start with a rewrite
and a "no-go" leaves a clean single-operator system. A no-go is a valid outcome; the
own-account system stays exactly as it is.

**Ends when.** `docs/decisions/OD-40.md` is merged with the owner's written go or no-go,
and the seam audit is filed in `docs/hardening/phase-19.md` with 19H-evidence closed.

**Depends on.** 13H-evidence (the first 20 live round trips reconciled to the cent, the
fill model recalibrated from live fills). Phases 14 to 18 are not required; whatever of
them is merged is in scope of the audit and the checkpoint report.

**On the critical path?** After live. Nothing on the money path waits for this phase;
it only decides whether any product work may begin, and none may begin before it
closes (OD-40).

## Before you start

**Open decisions.**

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-40 | The product, later: may granivan be offered to other people, and in what shape? | No product work before Phase 19's gate. The register gives no product default: Step 19a exists to get the owner's answer. | 19a cannot be merged until the owner answers in writing. The session drafts the dossier and the report first, then stops (see the step). |
| OD-50 | Data-licence readings per (class, use) | The §16 table of `02-architecture.md` | none: default ships. 19a reads the register as built; it changes no row. |
| OD-23 | Purchased books to hosted parsers, page vision or vendor excerpts | Decided in part by D50; hosted parsing and page vision open | none: default ships. 19a reads the `acquisition` and `egress` fields as stored. |

**Owner actions.**

| OA | What | Needed by |
| --- | --- | --- |
| OA-7 | Counsel, question 3: what licence and what other changes would be needed to offer the software, its signals or its automatic trading to others (RG-3, RG-4, RG-15). Questions 1 and 2 closed before Step 13a. | 19a. Without a written answer the dossier marks every regulated shape "unanswered" and the recommendation is no-go. |
| OA-15 | Counsel, K3: could a model trained on features derived from purchased books be offered to others. | 19a (the checkpoint report's purchased-book rows) |
| OA-5 | TypeSafe, T2: is a local model that answers similar typed questions a similar or competing product, and does that change if it is never offered to others (S1-21). | 19a (the local System 1 rows) |
| OA-13 | Anthropic, C1 and C2 answers as recorded; the dossier reads them for a product shape | 19a (read only; no new question is sent by a session) |
| OA-18 | The written relicence of inflect-compliance's `packages/ui`. Whether it covers distribution to other people is not known. | 19a (the code-licence section) |
| OA-12 | Stay a personal, non-professional subscriber. Any product shape that runs for others changes this status (DV-2, DV-3, IB-34, MK-20). A change of status or intended use must be notified to Alpaca within 5 business days, and reclassification fees run from the date the misclassification began (DT-6); ThetaData charges the Professional fee difference to a misclassified subscriber (DT-18). Drafting the dossier changes no use; a "go" that starts any product use would. | always; 19a states what would change |

No new owner action exists yet for product-specific vendor questions (commercial data
licences, redistribution, sub-processing of other people's data). Step 19a drafts those
questions ready to paste; the owner gives them an id if the answer is "go".

**Facts this phase rests on.**

- RG-1, RG-2: the MiFID II own-account exemption and why an automated own-account
  trader needs no licence. Providing a service to others removes the exemption.
- RG-3: investment advice and portfolio management, as defined.
- RG-4: ESMA's copy-trading briefing: automatic execution of signals in another
  person's account is portfolio management; pooled money adds AIFMD or UCITS.
- RG-7: the EU AI Act Annex III does not list trading or investment advice; dates are
  provisional.
- RG-15: the US publisher exclusion covers bona fide general publications, not
  personalised or account-executing services.
- UI-24: an individual cannot ship a trading app on the App Store; it must come from
  the licensed financial institution.
- DV-2, DV-3, IB-34, MK-20: OPRA nonprofessional status, the USD 2,000 a month
  non-display fee and its waiver, IBKR's commercial classification, the Cboe 390-order
  professional customer rule.
- DV-4, DV-6: ThetaData individual plans are personal use only; the commercial index
  plan is USD 400 a month.
- DT-4, DT-6, DT-9: Alpaca's personal, non-commercial use terms, the duty to certify
  status and intended use and to notify a change within 5 business days, and the ban
  on commercial exploitation of market data.
- DT-13, DT-14, DT-16, DT-17, DT-18: ThetaData's internal personal use grant, no
  disclosure and no derivative works, expungement of derived works, OPRA own-use terms,
  the non-commercial licence.
- DT-23, DT-25, DT-26, DT-27: IBKR and GFIS terms: trading use in one's own account
  only; no derived works, trained models included; no upload to third-party systems.
- DT-32, DT-33, DT-34, S2-27, DT-39, S2-7: Anthropic's high-risk finance
  requirements (qualified person, licence where the law needs one, disclosure to the
  individual), their exclusions, and the bans on training on outputs and on building
  competing products.
- DT-35: Anthropic's usage policy forbids circumventing the terms of other platforms;
  a product that breaks a data vendor's terms through Claude breaks it too.
- DT-36: Anthropic deletes API inputs and outputs within 30 days, longer for flagged
  content; relevant to other people's data in a product.
- S1-12, S1-21: TypeSafe runs in the US only; its MCA forbids a similar or competing
  product.
- MH-23, UI-4, UI-6: model and library licences in use (marker OpenRAIL-M below USD 5M
  revenue, ParadeDB AGPL, immudb BSL 1.1), lightweight-charts attribution, TradingView
  terms.

Unknowns this phase records, and does not try to settle itself:

- Counsel's answer to OA-7 question 3 and OA-15 K3, if not on record.
- Whether the OA-18 relicence covers distribution to other people.
- The commercial terms each data vendor would offer for a product (no fact exists).
- Data-protection duties for other people's data sent to US-only processors (no fact
  exists in `01-facts.md`; the dossier marks it "not researched").
- Whether the D1 seams hold in the code as built. The 19H-review measures it.

**Ported from.** Nothing is ported into the running system. The items below are read as
references for what a product would need and what the audit checks. Every tenancy and
billing mechanism in them stays behind (D1; the "Do not port" list of
`port-inflect/part-a-order-path-records-security-ops.md`, "Identity, authority and the
data layer").

| What | From | Used in step |
| --- | --- | --- |
| Tenant isolation design: row-level security policies and the per-transaction tenant binding. Reference for the dossier's tenancy section only; nothing copied. | inflect-compliance `docs/rls-tenant-isolation.md`, `src/lib/db/rls-middleware.ts` | 19a |
| Billing entitlements. Reference for what a paid product would add; nothing copied. | inflect-compliance `src/lib/billing/entitlements.ts` | 19a |
| Sub-processor change policy and data retention policy. Reference for the dossier's privacy section. | inflect-compliance `docs/sub-processor-change-policy.md`, `docs/data-retention.md` | 19a |
| A coverage test that derives the table list from the schema and fails on any table nobody classified. Take the shape, keyed on `account_id`; strip every tenant policy and role switch. | inflect-compliance `tests/guardrails/rls-coverage.test.ts` | 19H-review |
| A structural check that every query is scoped, and that no entry point calls the database directly. Take the idea; replace `tenantId` with `account_id`; prefer a behavioural two-account test (G36). | inflect-compliance `tests/unit/tenant-isolation-structural.test.ts`, `tests/unit/no-direct-prisma.test.ts` | 19H-review |
| Open-source code | none. Copyleft and source-available code in use is only listed (G33, `04-port-github.md` "Licence rules"). | 19a |

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OA-28 | Product questions, sent only on "go" |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 19R | Re-baseline Phase 19 | 13H-evidence | Standard | post-live |
| 19a | What must change, and the decision record | 19R | Standard | post-live |
| 19H-review | Hardening review of Phase 19 | 19a | Significant | post-live |
| 19H-evidence | Operational evidence of Phase 19 | 19H-review | Standard | post-live |

### Step 19R — Re-baseline Phase 19

**Goal.** Bring this phase file in line with the code as built, the facts sheet and every decision taken since it was written, before any step of the phase starts.

**Depends on.** 13H-evidence  **Change class.** Standard  **Open decisions.** OD-40, OD-50, OD-23

```text
You are implementing Step 19R of the granivan roadmap: Re-baseline Phase 19.

This is a documentation-only pull request. You change no code, no schema, no test and
no configuration. You edit only docs/roadmap/phases/phase-19-product-gate.md.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.4 database roles, §4.13
ledger record, §8 the library, §13 step format and definition of done, §16 licence
classes, global rules G19, G24, G33, G35, G36, G37, G42, G43); docs/roadmap/00-decisions.md
(D1, D21, D23, D48, D49, D50; OD-23, OD-40, OD-50; OA-5, OA-7, OA-12, OA-13, OA-15,
OA-18); docs/roadmap/README.md (Phase 19 row, "After live stage 1");
docs/roadmap/phases/phase-19-product-gate.md in full; docs/roadmap/01-facts.md (RG-1 to
RG-4, RG-7, RG-15, UI-24, DV-2, DV-3, DV-4, DV-6, IB-34, MK-20, DT-4, DT-6, DT-9, DT-13
to DT-18, DT-23 to DT-27, DT-32 to DT-36, DT-39, S1-12, S1-21, S2-7, S2-27, MH-23, UI-4,
UI-6); OD-34; docs/facts/ and docs/decisions/ (every file added since this phase file
was written).

1. Open each contract this phase assumes and compare it with the phase file. Write down
   every difference. The contracts are:
   a. The training manifest that every trained checkpoint carries in the ledger (§8;
      written by Step 14c, and by Steps 14b0 and 14b if they train anything): its
      ledger record type name, its fields (document sha256, `acquisition`, `egress`,
      the licence classes of the feature rows, the licence classes of the labels (G19:
      a label inherits the classes of every input), row `origin` counts, the training
      time), and where the checkpoint weights are stored, how they are named and in
      which file format.
   b. The library document schema of Step 12a: the `acquisition` values
      (`drm_free_purchase`, `own_scan_of_print_copy`, `open_licence:<spdx>`, `rulebook`,
      `owner_authored`) and the `egress` flag (`excerpt_ok`, `local_only`).
   c. The licence register `deploy/licences.yaml` and its ledger mirror (Step 6i), and
      the purge records of Step 6h.
   d. The Prisma schema folder and its account table: the `account_id` column on
      account rows, the alias mapping of G37, and the role-grant guard tests of Step 0c.
   e. The ledger read and verify API in packages/ledger (Step 0d) and how a read-only
      caller verifies the chain.
   f. The restore procedure of Step 7e: how a backup is restored into a scratch
      database, who holds the backup decryption key, which role that scratch database
      offers to a read-only reader, and whether that role can read the account-number
      column (G37 says it must not), and whether a backup carries metadata that names
      the binding (PAPER or LIVE) it was taken from (Step 19H-review's seam check
      refuses a restore without it).
   g. Where checkpoints of Phases 14 to 18 live, if those phases were built: the
      directory on the Mac, the file naming, and whether each file names its manifest.
   h. Where the process logs of every service are written on the Mac, and for how long
      they are kept (§18.4 says 30 days). Step 19H-review's account-number scan reads
      them.
   i. The Step 0c schema guard that requires account_id on account tables, and the
      fake broker of Step 1a with its two personalities: their paths as built.
2. Re-check in docs/roadmap/00-decisions.md and docs/decisions/: the status of OD-40,
   OD-50 and OD-23; whether OA-7 question 3, OA-15 K3, OA-5 T2, OA-13 C1 and C2 and
   OA-18 have written answers on record, and what each says. If an answer is missing,
   say so; do not guess it.
3. Re-read each fact listed above. Vendor terms and Apple's guidelines change. For any
   fact whose source date is more than 12 months before today, or whose source page
   now carries a newer date, note it in the pull request body as "re-read needed";
   the owner or Step 19a records the new reading as a docs/facts/ file. Do not edit
   01-facts.md: it is generated from docs/facts/ (§13.5).
4. Edit this phase file where the code as built or a later decision differs: contract
   names, paths, record types, refusal codes, step dependencies, the open-decision and
   owner-action tables. Keep step ids. Do not add or remove a step; if a step no longer
   fits one pull request, propose a split with a digit suffix (19a2) in the pull
   request body and stop for the owner.
5. List every difference in the pull request body, one line each: what the file said,
   what the code or record says, what you changed.
6. Stop and ask the owner, and change nothing for that item, where a difference would
   change a safety rule: a licence class cleared for a use it was not cleared for, a
   table on the order path without account_id, a role that can read the account number
   but is not the validator signer or the executor (G37), a training manifest that
   is missing for a checkpoint that exists, or a manifest that names a licence class
   whose training use had no cleared register row when the checkpoint was trained
   (G19, OD-50).

Tests: none run beyond the repository's documentation checks. This step adds no test.

Deliver per the Definition of done. This step is Standard (documentation only; no money
path, no schema, no security boundary).
```

**Hardening.**
- [ ] Every contract in items 1a to 1i is named in the pull request body with its path as built, or marked "not built" with the phase that would build it.
- [ ] The answer status of OA-7 question 3, OA-15 K3, OA-5 T2, OA-13 C1 and C2 and OA-18 is stated, each with the file that holds the answer or "no answer on record".
- [ ] Every fact the phase rests on is listed as current or "re-read needed", with the source date.
- [ ] The diff touches only docs/roadmap/phases/phase-19-product-gate.md.
- [ ] Every safety-rule difference is listed as a question to the owner and left unchanged in the file.
- [ ] Step ids 19R, 19a, 19H-review and 19H-evidence are unchanged.

**Exit.** The phase file matches the code as built and the decision register, and every open question is in the pull request body for the owner.

### Step 19a — What must change, and the decision record

**Goal.** After this step the owner has, in one place, what offering granivan to other
people would require: licensing, professional data contracts, vendor terms, code and
model licences, tenancy and App Store rules, each tied to a fact or marked unknown. A
read-only report lists every trained checkpoint whose training manifest holds a
purchased book or a vendor licence class; those are not shippable without a written
licence. The step ends with the owner's go or no-go recorded as the decision on OD-40.

**Depends on.** 19R  **Change class.** Standard  **Open decisions.** OD-40, OD-50, OD-23

```text
You are implementing Step 19a of the granivan roadmap: What must change, and the
decision record.

This step is how OD-40 is answered, so it runs in two parts in one pull request. Part A
(instructions 2 to 4) drafts the dossier and the checkpoint report. Then you stop and
hand the dossier to the owner. Part B (instructions 5 and 6) writes the decision record
only from the owner's written answer. Do not merge until the owner has answered OD-40
in writing. A missing answer is not a "no" and not a "yes": the pull request stays open.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§1, §3.4, §4.13, §8, §14, §16,
and global rules G19, G24, G28, G29, G33, G36, G37, G41, G43, G49);
docs/roadmap/00-decisions.md (D1, D12, D13, D21, D23, D25, D28, D39, D48, D49, D50;
OD-23, OD-34, OD-40, OD-50; OA-5, OA-7, OA-12, OA-13, OA-15, OA-18);
docs/roadmap/phases/phase-19-product-gate.md ("Step 19a"); docs/roadmap/01-facts.md
(RG-1 to RG-4, RG-7, RG-15, UI-24, DV-2, DV-3, DV-4, DV-6, IB-34, MK-20, DT-4, DT-6,
DT-9, DT-13 to DT-18, DT-23 to DT-27, DT-32 to DT-36, DT-39, S1-12, S1-21, S2-7, S2-27,
MH-23, UI-4, UI-6); docs/roadmap/04-port-github.md ("Licence
rules" and the IBKR notes on IB Gateway and IBC); docs/roadmap/phases/
phase-14-fitted-local-s1.md ("Step 14a" manifest, "Step 14c"), only to learn the
manifest contract; the 19R pull request body (the contracts as built, items 1a to 1i);
docs/facts/ and docs/decisions/ for
every answer to OA-5, OA-7, OA-13, OA-15 and OA-18; and, as references only,
inflect-compliance docs/rls-tenant-isolation.md, src/lib/billing/entitlements.ts,
docs/sub-processor-change-policy.md and docs/data-retention.md. Copy nothing from
inflect-compliance. The code as built: packages/ledger (read and verify API), the
training-manifest record type written by Step 14c (and 14b0 or 14b if they train), the
library document schema (Step 12a), deploy/licences.yaml (Step 6i), the purge records
(Step 6h), and the restore procedure (Step 7e).

Before you change anything, check that these exist as this prompt assumes: the
training-manifest ledger record with document sha256, `acquisition`, `egress`, the
licence classes of the feature rows and row `origin`; the ledger verify function that a
read-only caller can use; the Step 7e restore into a scratch database. If one differs,
stop and report the difference. Do not build around it.
One case is not a difference: if no step that trains a checkpoint is merged (19R
records the training-manifest contract of item 1a as "not built"), there is no record
type to read. Then do not invent one in the schema or the ledger. Define the manifest
fields of §8 and item 1a of 19R as a type local to the script, test the classifier on
fixtures of that type, and let the hand run report "no checkpoint found" with zero
manifests and zero files read. The dossier states that no trained checkpoint exists in
this build.

1. Scope. This step writes documents and one read-only report script. It builds no
   product, no tenancy, no billing, no second account, and changes no schema, no
   Validator, Executor, ledger, broker service or soak-frozen component (G42). No
   session contacts a vendor or counsel; the owner sends every question. The dossier
   is not legal advice: wherever it reads a text, it says "reading" (01-facts.md
   convention).

2. The checkpoint report: scripts/product-gate/checkpoint-licences.ts (TypeScript).
   a. It reads a database restored from backup by the Step 7e procedure, never the
      live or paper database of a running stack. The owner runs the restore by hand on
      the Mac; the session never holds the backup decryption key, and the key never
      goes into an environment variable, a command-line argument, a file in the
      repository or a prompt (G28). The scratch database has a name and port that no
      binding's configuration names, so no worker, validator or executor can connect to
      it (G41); it never leaves the Mac (D39: it holds IBKR quotes inside journal and
      ledger records) and is dropped after the run. The script takes three arguments:
      the scratch database name, its port, and the checkpoint directory 19R recorded
      (item 1g). It connects as the read-only role 19R recorded for the restore (item
      1f); a password, if the restore needs one, is never a command-line argument or an
      environment variable read by the script (G28). At start the script checks the
      privileges of its own connection (has_table_privilege over every table); if the
      role can INSERT, UPDATE or DELETE anywhere, it refuses with
      REPORT_ROLE_NOT_READ_ONLY. If the role can SELECT the account-number column
      (`broker_account_number` on the account table of Step 0c, as built), it refuses with REPORT_ROLE_SEES_ACCOUNT_NUMBER (G37: only the validator signer and
      the executor see it). It writes to no database and opens no connection other
      than to that database (G29); its tests call no vendor (G49).
   a2. It hashes and lists checkpoint files; it never loads or deserialises weights (a
      pickled checkpoint runs code when loaded).
   b. It verifies the ledger chain first through packages/ledger's read API. A chain
      that does not verify refuses with LEDGER_CHAIN_INVALID. Purged vendor blobs are
      allowed to be absent (G43).
   c. It reads every training-manifest record, and lists every checkpoint file in the
      checkpoint store named by 19R. Each checkpoint gets a SET of reasons, never a
      single label:
      - NOT_SHIPPABLE_PURCHASED_BOOK: a document with acquisition `drm_free_purchase`
        or `own_scan_of_print_copy`.
      - NOT_SHIPPABLE_VENDOR_LICENCE: a feature row whose licence class is not `OWN`
        or `PUBLIC` (DT-14, DT-16, DT-25, DT-27, DT-4, DT-9).
      - VIOLATION_IBKR_IN_TRAINING: any feature or label row of class `IBKR` (G19,
        D39, DT-25: training a model on IBKR-delivered data is not allowed even if the
        model is never distributed).
      - VIOLATION_TRAINING_NOT_CLEARED: the manifest names a licence class (features or
        labels) whose `training` use had no cleared row in the licence register mirror
        in the ledger at the checkpoint's training time (G19, OD-50; the §16 default
        clears training only for `OWN` and `PUBLIC`). A manifest with no training time
        lands here too.
      - VIOLATION_MODEL_OUTPUT_ORIGIN: any row of origin `model_output` or
        `owner_approved_model_draft` (G24).
      - VIOLATION_PURGED_CLASS: the manifest names a class purged by Step 6h while the
        checkpoint still exists (G43).
      - NEEDS_REVIEW_OPEN_LICENCE: an `open_licence:<spdx>` not on the allowlist
        MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0, CC0-1.0, CC-BY-4.0; any NC, ND or
        SA licence, and any unknown identifier, lands here.
      - NEEDS_REVIEW_RULEBOOK: a document with acquisition `rulebook` (exchange and
        broker texts have their own copyright).
      - NEEDS_REVIEW_OWN_TRADING: `OWN` rows (they describe the owner's own account).
      - NEEDS_REVIEW_COMPETING_MODEL: a checkpoint that answers a System 1 question Jev
        also answers (S1-21; OA-5 T2). Decide it from the question id the manifest
        carries against the question registry of Step 10b as built. A manifest with
        no question id lands here too.
      - MANIFEST_MISSING or MANIFEST_UNREADABLE: a checkpoint file with no manifest,
        or a manifest that fails its schema.
      A checkpoint with none of these is CANDIDATE_ONLY. The report never prints
      "shippable": a candidate still needs counsel and the owner.
   d. Zero is never complete. If no checkpoint is found, the report says
      "no checkpoint found", with the number of manifests and files read; it never
      says "all clean".
   e. Output: canonical JSON (RFC 8785, through packages/core's canonical JSON) of
      every checkpoint with its reasons and the counts behind each reason, its SHA-256,
      and a markdown table generated from the same JSON. The script writes them to
      stdout or to two paths given as arguments; the hand run's files are committed as
      docs/product-gate/checkpoint-report.json and docs/product-gate/checkpoint-report.md. The same input gives the same bytes. Document titles are not printed,
      only sha256 and acquisition; no account number, alias, money figure, quote, price
      or `vendor_blob` byte is printed.

3. The dossier: docs/product-gate/dossier.md. One section per subject. Each row names
   the clause or fact by id, what a product would need, the status (answered in
   writing, reading only, unknown) and the file that holds any answer.
   a. Product shapes. S0 own use only (today). S1 a publication of non-personalised
      research (RG-15; RG-3). S2 software that other people run on their own machine,
      with their own broker accounts and data subscriptions. S3 a service that trades
      other people's accounts (RG-3, RG-4: portfolio management; a licence from the
      FSC in Bulgaria). S4 pooled money (RG-4: AIFMD or UCITS). For each: the own-
      account exemption it loses (RG-1, RG-2), counsel's answer to OA-7 question 3,
      and the EU AI Act reading (RG-7; its dates are provisional). For S1, RG-15 is the
      US reading only; EU and Bulgarian rules on publishing general recommendations are
      not in 01-facts.md: mark them "not researched".
   b. Professional data and exchange status: what changes for OPRA (DV-2; DV-3: USD
      2,000 a month Category 1 non-display, waived only for a single natural person
      using the data for own benefit with at most 390 listed-option orders a day on
      average), IBKR (IB-34), Cboe (MK-20) and each vendor's subscriber certification
      (OA-12; DT-6: notify Alpaca within 5 business days of a change in status or
      intended use, fees back-dated to the misclassification; DT-18: ThetaData charges
      the Professional fee difference).
   c. Vendor terms, one table per vendor: IBKR and GFIS (DT-23, DT-25, DT-26, DT-27);
      Alpaca (DT-4, DT-9); ThetaData (DT-13, DT-14, DT-16, DT-17, DT-18; DV-4 and DV-6
      for the personal and commercial prices); Anthropic (DT-32, DT-33: a qualified
      person who holds a licence where the law needs one must review a recommendation
      delivered to an individual, and that individual must be told AI was involved;
      S2-27 restates both for finance; DT-34 exclusions; DT-35: no circumventing
      another platform's terms; DT-39 and S2-7 on outputs and competing products); TypeSafe
      (S1-12 US only; S1-21 competing products; OA-5 T2).
   d. Code, dependency and model licences: OA-18 (does the relicence cover
      distribution to others: unknown unless the written confirmation says so); every
      GPL, AGPL, LGPL and source-available item the CI licence check lists (G33); MH-23
      (marker OpenRAIL-M under USD 5M revenue, ParadeDB AGPL, immudb BSL 1.1); a sold
      version ships neither IB Gateway nor IBC (04-port-github.md); chart attribution
      (UI-4, UI-6).
   e. Tenancy: what D1 left as seams (G37, account_id, aliases) and what a product
      would add: isolation per customer (the inflect row-level-security design is the
      reference), per-customer owner credentials and signatures (§15 is one owner
      today), per-customer Mandates, bindings, sender leases and order meters, and no
      shared signing key. State that the 19H-review audits the seams.
   f. App Store: UI-24. An individual cannot ship granivan; the iOS app stays
      TestFlight-only for the owner (OD-34 default; OD-34 is still open).
   g. Model and data artefacts: the checkpoint report of instruction 2 with its hash;
      the library store and embeddings of purchased books (OA-15 K1 to K3); the tape
      and every vendor_blob class (G43); backtest results tagged with vendor classes.
   h. Privacy and other people's data: other people's account data sent to US-only
      processors (S1-12, DT-36). No fact on data protection law is on record: mark
      "not researched".
   i. Questions to send if the owner chooses go: each vendor and counsel question
      ready to paste, citing the clause and the fact id, with no name, email address
      or account number. They are OA-28, sent only if the owner chooses go.
   j. Recommendation: the session's own reading, with reasons. Any shape whose
      blocking rows are "unknown" or "reading only" cannot be recommended as go.
   Write a one-page summary at the top: shapes, blockers per shape, the recommendation.
   The dossier prints no account number, alias, balance, position or P&L figure from
   the owner's accounts; it needs none to answer OD-40.

4. Stop. Put the dossier's SHA-256 and the report's SHA-256 in the pull request body
   and ask the owner for a written answer: go or no-go; for go, the shape (S1 to S4)
   and the conditions; for no-go, a revisit trigger or "none".

5. After the owner answers, write docs/decisions/OD-40.md: the date, the owner's
   answer quoted, the dossier and report hashes, the conditions, and what the decision
   does NOT authorise: no change to the own-account system, no second account in any
   binding, no tenancy or billing code and no product code in this repository until a
   separate roadmap for the product is written and its own decisions are taken, and
   none before 19H-evidence closes. A "go" changes no vendor certification by itself;
   the record says that the first product use, whenever it starts, triggers the
   notifications of OA-12 (DT-6, DT-18). Set the OD-40 row in 00-decisions.md to "settled,
   see file" (§13.5).

6. Out of scope: any code beyond the report script and its tests; any vendor contact;
   any change to deploy/licences.yaml; any purge.

Tests: unit tests of the report script on fixtures, one per reason code, including a
checkpoint that carries four reasons at once (the set is kept, nothing wins); a
manifest with an `IBKR` feature row and one with an `IBKR` label; a `THETADATA` row in
a checkpoint trained while the register had no cleared `training` row for that class
(VIOLATION_TRAINING_NOT_CLEARED); a `model_output` row; a purged class; an unknown SPDX
id; an NC licence; a checkpoint file with no manifest; a checkpoint file built so that
loading it would run code, proving the script never loads it; zero checkpoints ("no
checkpoint found" with counts); a broken chain (LEDGER_CHAIN_INVALID); a role with
UPDATE on one table (REPORT_ROLE_NOT_READ_ONLY); a role with SELECT on the
account-number column (REPORT_ROLE_SEES_ACCOUNT_NUMBER); and a determinism test (same
input, same JSON bytes, same hash). One integration test against a real Postgres built from the
migrations through the Step 0c test-database harness, with manifests written through
the ledger API, run in CI. The privilege tests create their roles in that test
database. Put the tests beside the script (scripts/product-gate/__tests__/) and run
them in the repository's Jest setup of Step 0a. No test calls a vendor (G49). The hand
run: the owner restores the live database by Step 7e and runs the script on the Mac;
you give the owner the exact command; the owner hands back the two output files, which
you commit and whose hash goes into the dossier. That run is recorded, not part of CI.
You never run the restore yourself.

Deliver per the Definition of done. This step is Standard (documents and an offline
read-only script; no money path, no schema migration, no security boundary). The
owner's answer, not the green build, is what allows the merge.
```

**Hardening.**
- [ ] The report refuses a connection whose role can write any table (REPORT_ROLE_NOT_READ_ONLY), proved by a test that grants UPDATE on one table.
- [ ] The report refuses a ledger whose chain does not verify (LEDGER_CHAIN_INVALID), and accepts a chain whose purged vendor blobs are absent (G43).
- [ ] Every reason code has a fixture test, and a checkpoint with several reasons reports all of them.
- [ ] A checkpoint file with no training manifest is reported MANIFEST_MISSING, never left out.
- [ ] Zero checkpoints prints "no checkpoint found" with the counts read, never a clean verdict.
- [ ] Any `IBKR` row, `model_output` row or purged class in a manifest is reported as a violation (G19, G24, G43).
- [ ] A licence class whose `training` use was not cleared in the register at training time is reported VIOLATION_TRAINING_NOT_CLEARED, proved by a `THETADATA` fixture (G19, OD-50).
- [ ] The report refuses a role that can read the account-number column (REPORT_ROLE_SEES_ACCOUNT_NUMBER, G37), proved by a test that grants it.
- [ ] The report never loads a checkpoint, proved by a fixture whose loading would run code.
- [ ] The live restore was run by the owner on the Mac, under a database name and port no binding names, and dropped after the run; the backup key never appeared in an environment variable, argument, repository file or prompt (G28, G41, D39).
- [ ] The dossier prints no account number, alias, balance, position or P&L figure, and states the DT-6 and DT-18 notification duties a product use would trigger.
- [ ] The output is byte-identical for the same input, and prints no document title, account number, alias or money figure.
- [ ] Every dossier row cites a fact id, a decision id or an answer file, or says "unknown" or "not researched".
- [ ] The dossier's recommendation names no shape as go whose blocking rows are unanswered.
- [ ] `docs/decisions/OD-40.md` quotes the owner's answer and the two hashes, and states what it does not authorise.
- [ ] The diff changes no schema, no soak-frozen component and no licence register row.

**Exit.** The dossier and the checkpoint report are merged with their hashes, and
`docs/decisions/OD-40.md` records the owner's go or no-go.

### Step 19H-review — Hardening review of Phase 19

**Goal.** Prove that the D1 seams hold in the code as built: every row that belongs to
an account carries `account_id`, no global singleton holds an account, no account is
hard-coded, every query on an account table is scoped, and only the validator signer
and the executor see the account number (G37). Prove that the 19a report cannot write
and cannot report a clean result it did not read. The review adds guard tests and a
read-only seam check; every defect it finds becomes a failing test first, then a fix.

**Depends on.** 19a  **Change class.** Significant  **Blocks.** 19H-evidence, and
any product work a "go" in `docs/decisions/OD-40.md` would allow.

```text
You are running Step 19H-review of the granivan roadmap: the hardening review of
Phase 19.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.1 bindings, §3.4 database
roles, §4.1 encoding, §5.3 to §5.5 trading state and triggers, §6.4.1 the sender
lease, §13 step format, change classes and definition of done, §15 owner signatures,
global rules G1, G11, G25, G28, G31, G35, G36, G37, G38, G39, G40, G41, G42, G47, G48,
G49); docs/roadmap/00-decisions.md (D1, D16, D47; OD-40 and docs/decisions/OD-40.md;
OD-63);
docs/roadmap/phases/phase-19-product-gate.md in full; docs/roadmap/phases/
phase-00-foundation.md (Step 0c: account_id, roles, grant tests); the inflect-compliance
references named in this file's "Ported from" table (read only; copy nothing). The code
as built: the Prisma schema folder, every repository and usecase module, packages/core
(the ActorContext and config modules), apps/worker, services/validator,
services/executor, py/* services, the job queue payload types, the structured logger's
redaction list, scripts/product-gate/checkpoint-licences.ts.

Before you change anything, check that the account table, the alias mapping and the
Step 0c role-grant tests exist as this file assumes. If they differ, stop and report.
Read the paths 19R recorded (its items 1f to 1i) for the restore role, the backup's
binding metadata, the log directory, the Step 0c schema guard and the Step 1a fake
broker.

This review introduces no second account and no tenancy machinery (D1). Synthetic
accounts appear only in test databases and the fake broker. It changes no rule about
one sender per binding: the sender lease and the ticket keys are per binding by design.

Part 1: adversarial review. Attack each item below. Every finding becomes a failing
test first, then a fix.

1. Schema. Add the guard test account-scope-classification (G35 names it for the
   invariant). It derives every model from the Prisma schema folder and requires each
   to be classified in deploy/account-scope.yaml as ACCOUNT_SCOPED or ACCOUNT_FREE,
   with a written reason for ACCOUNT_FREE. An ACCOUNT_SCOPED model must have
   `account_id` NOT NULL, a foreign key to the account table and an index whose first
   column is `account_id`. An unclassified model, a stale entry, or a scoped model that
   breaks any of the three fails, naming the model. Ledger records that belong to an
   account carry account_id in their envelope or payload; check it. If the Step 0c
   schema guard already does part of this, extend that guard under the new name; do not
   keep two guards that check the same column.
2. Queries. Add a behavioural two-account test on the fake broker and a real Postgres
   test database (G36): seed synthetic accounts A and B with positions, orders,
   reservations and ledger rows. Run one entry cycle and one exit check for A. Prove:
   no row of B is read or written (compare B's rows and their hashes before and after,
   and read the statement log for B's id); envelope counts, reservations and the
   order meter count only A; reconciliation for A ignores B's fake positions; a ticket
   for A presented under a context for B is refused; a job whose payload names B while
   its context resolves A is refused with ACCOUNT_SCOPE_MISMATCH and the refusal is
   ledgered. Name the refusal code as built if one exists; add it only if none does.
   The same test proves that a refusal never blocks an exit (G11): while B's
   mismatched job is refused, A's exit job, whose payload and context agree, still
   runs and A's exit still reaches the fake broker as one combination limit order, with
   at most one working exit per structure (G38). A mismatch raises an alert; it adds no
   trigger to §5.5, sets no trading state by itself and never sets HALTED (only the
   owner sets HALTED). It adds no retry and no second sender.
3. Singletons. Find module-level mutable state that holds an account, a config value
   read outside the config module that holds one account number or alias, any
   `findFirst` or unscoped `findMany` on an ACCOUNT_SCOPED model, caches whose key
   omits account_id, and environment variables naming an account read outside
   packages/core config. Encode the finding as a lint rule where it is structural
   (G35). List each per-binding singleton that is intentional (sender lease, ticket
   keys, gateway session) with its reason; these are not defects.
4. Hard-coded accounts. Write the scan as scripts/product-gate/account-number-scan.ts.
   It takes a list of directories (the tree, the fixtures, and the log directory 19R
   recorded in item 1h, with a day count) and prints, per directory, the number of
   files read and the number of hits. Its CI test plants a synthetic account number of
   a test database in a fixture tree and a fixture log, and proves the count is right
   and the value appears nowhere in its output. The owner runs it on the Mac,
   outside the repository, over the tree and every fixture, inside the executor's zone
   (the zone that already holds the account numbers, G28). The script reads the
   numbers and aliases from the same source the executor reads them from, holds them in
   memory only, and never takes them from an environment variable, a command-line
   argument, a file it writes or a prompt; no model session runs it. Print counts only;
   never commit or print a value. Any hit is a finding.
5. Who sees the account number (G37). Re-run the Step 0c grant tests against a schema
   built from the migrations as built, and against a Step 7e restore of the live
   database (restored by the owner, under a database name and port no binding names,
   dropped after the run, never off the Mac): only the `validator` role (the signer,
   not `validator_review`) and the `executor` role may read the account-number column.
   Check the structured logger's redaction list covers it.
6. The 19a report. Try to make it lie: a role with one write grant, a broken chain, a
   checkpoint file with no manifest, an empty store. Each must refuse or report
   exactly what it read.
7. Build scripts/product-gate/seam-check.ts: read-only, same privilege refusal as the
   19a report (REPORT_ROLE_NOT_READ_ONLY and REPORT_ROLE_SEES_ACCOUNT_NUMBER), run on a
   Step 7e restore. It counts, per ACCOUNT_SCOPED table: all rows, rows with null
   account_id, rows whose account_id is not in the account table, and rows whose alias
   does not map to an account_id (it maps alias to account_id only and never reads the
   account number); and it verifies the ledger chain. It records the binding the
   backup came from, read from the backup's own metadata, and refuses with
   RESTORE_BINDING_UNKNOWN if it cannot read it, so a paper result is never filed as
   live. A restore with zero rows across every ACCOUNT_SCOPED table is reported as
   "nothing read", never as a pass. Output canonical JSON plus a markdown table, counts
   only.

Fixes. A fix that touches a soak-frozen component (G42) or the schema is its own pull
request, class Significant, carrying a rollback plan (redeploy the previous promoted
manifest; a migration is fixed forward, never reverted) and a risk note naming what a
mis-scoped query could read or write. It is Live-affecting and reaches live only through
a promoted manifest after the D47 dwell (5 trading days on paper, zero reconciliation
breaks). A seam fix is not a limit tightening, so it never takes D47's skip. Promotion
is the owner's signed widening, verified by the updater (G39, G40) and held for the
widening hold (OD-63 default 10 minutes); no session promotes a manifest. A fix never
weakens a refusal, never adds an account, never changes trading state rules, never
blocks an exit (G11), and never adds a retry or a second sender on the order path. The review pull request itself carries the guard tests, the lint rules,
deploy/account-scope.yaml, the seam-check script and the report; tests that expose an
unfixed defect are marked failing with the fix pull request named, never deleted.

Part 2: failure-injection drills. The drills are the "Drills" list under Step
19H-review in docs/roadmap/phases/phase-19-product-gate.md; each states its expected
outcome. Run each on a scratch branch, a test database, the fake broker or a Step 7e
restore; never on a live or paper stack that trades. The two drills on a restore of the
live database and on the live logs are run by the owner on the Mac with the commands
you give. For each,
record how it was caused, what happened, and the test or log that shows it.

Part 3: write docs/hardening/phase-19.md: each finding with its failing test and fix
pull request, each drill with its result, the classification counts of
deploy/account-scope.yaml, the list of intentional per-binding singletons, the seam
check's first result on a live restore (counts only), and the open items for
19H-evidence.

Tests: the guard and lint tests above run in CI on fakes and a real Postgres built from
the migrations (G49). Lint rules go in eslint-rules/ with a RuleTester test each (Step
0a2 layout). seam-check gets one CI test per outcome on a test database: a null
account_id, an unknown account_id, an unmapped alias, an empty restore ("nothing
read"), backup metadata with no binding (RESTORE_BINDING_UNKNOWN), a broken chain
(LEDGER_CHAIN_INVALID), and both privilege refusals. It reads the binding from the
backup metadata as 19R recorded it (item 1f), passed by path. The restore runs are
recorded by hand, not run in CI.

Deliver per the Definition of done. This step is Significant (it adds guard tests over
the schema and the security boundary of G37, and its fixes touch the order path).
```

**Drills.**
- [ ] On a scratch branch, add a model with no `account_id` and no classification: the account-scope-classification test fails and names it.
- [ ] On a scratch branch, add a module-level `let currentAccount` in apps/worker: the lint rule fails.
- [ ] On a scratch branch, add an unscoped `findMany` on an ACCOUNT_SCOPED model: the lint rule or the two-account test fails.
- [ ] Insert a row with an account_id that is not in the account table into a test database: the foreign key refuses it.
- [ ] Present account A's ticket under account B's context on the fake stack: the Executor refuses, nothing reaches the fake broker, the refusal is journalled.
- [ ] Enqueue a job naming account B under a context for A: refused with ACCOUNT_SCOPE_MISMATCH (or the code as built) and ledgered.
- [ ] In the same run, A's own exit for an open fake structure still reaches the fake broker as one combination limit order, one working exit per structure, and the trading state of A and B is unchanged by the mismatch (G11, G38; never HALTED).
- [ ] Grant SELECT on the account-number column to the report role: both scripts refuse with REPORT_ROLE_SEES_ACCOUNT_NUMBER.
- [ ] Run seam-check on a restore whose backup metadata names no binding: refused with RESTORE_BINDING_UNKNOWN; on an empty restore: "nothing read", not a pass.
- [ ] Grant UPDATE on one table to the report role: both scripts refuse with REPORT_ROLE_NOT_READ_ONLY.
- [ ] Corrupt one ledger record in a test database: both scripts refuse with LEDGER_CHAIN_INVALID.
- [ ] Run seam-check on a Step 7e restore of the live database: zero violations, counts recorded.
- [ ] Count occurrences of the account number in the last 7 days of process logs on the Mac, with the item 4 script run by the owner in the executor's zone: zero, count recorded, value never printed, never passed through an environment variable, argument or prompt.

**Exit.** Every finding has a failing test and a merged fix or a named open fix pull
request, every drill is recorded in `docs/hardening/phase-19.md`, and the guard tests
are green on main.

### Step 19H-evidence — Operational evidence of Phase 19

**Goal.** Show on real data over time, not in tests, that the deployed live and paper
databases keep the D1 seams: no account row without a valid `account_id`, no alias that
does not map, a ledger that verifies, and no reconciliation break caused by a seam fix.

**Depends on.** 19H-review  **Change class.** Standard  **Must close before.** Any
product work a "go" in `docs/decisions/OD-40.md` allows. It closes Phase 19.

```text
You are running Step 19H-evidence of the granivan roadmap: the operational evidence
window of Phase 19.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§13.1 phase shape: operational
evidence is never ticked from a test; G31, G37, G42); docs/roadmap/00-decisions.md (D1,
D47; docs/decisions/OD-40.md); docs/roadmap/phases/phase-19-product-gate.md;
docs/hardening/phase-19.md; scripts/product-gate/seam-check.ts and
checkpoint-licences.ts; the Step 7e restore procedure.

Part 1: what must be observed. The window opens on the first trading day after the
last fix manifest from 19H-review is promoted to live, or after 19H-review closes if no
fix was needed. It lasts at least 10 trading days. In it:
1. Take Step 7e restores of the live database and of the paper database on at least 5
   different trading days spread across the window. The owner runs each restore on the
   Mac, live and paper into separate scratch databases that no binding names, each
   dropped after its run. Run seam-check on each. Pass: the binding seam-check reads
   from the backup matches the binding the run is filed under, the scoped row count is
   above zero, zero rows with null account_id, zero unknown account_ids, zero unmapped
   aliases, and the ledger chain verifies, on every restore. One violation is a fail;
   "nothing read" is a fail.
2. Each fix manifest from 19H-review met its D47 dwell: 5 trading days on paper with
   zero reconciliation breaks. Pass: the dwell record exists for each.
3. Live reconciliation ran on every trading day of the window (run count recorded and
   equal to the number of trading days) and shows zero breaks. A break caused by a seam
   fix is a fail; a break with another cause is recorded and judged by its own phase's
   rules. No reconciliation run on a trading day is a fail, not a zero.
4. The account number appears in zero process log lines over the window, counted on
   the Mac with the 19H-review item 4 script, run by the owner in the executor's zone;
   the value is never printed.
5. Run checkpoint-licences on the last restore. Pass: its hash equals the hash in the
   dossier, or every difference is a checkpoint trained after 19a and is listed, and
   no checkpoint carries a VIOLATION_ reason or MANIFEST_MISSING. A violation is a
   finding for the phase that trained the checkpoint; it is never cleared here.
This part cannot be closed by writing code.

Part 2: how evidence is collected and recorded. Keep each seam-check and report JSON
with its hash and the restore's date and backup id. Record in docs/hardening/phase-19.md:
the window dates, each run's counts, the dwell record ids, the reconciliation count, the
log count, and pass or fail per item.

Part 3: on a fail. The finding becomes a failing test, then a fix pull request under
the 19H-review rules (Significant; live-affecting, promoted after the D47 dwell). The
window restarts from the first trading day after that fix manifest is promoted.
```

**Operational evidence.**
- [ ] At least 10 trading days on the promoted manifest that carries every 19H-review fix.
- [ ] Seam-check on at least 5 live restores and 5 paper restores on different trading days: binding read from the backup matches the filing, scoped row count above zero, zero violations each.
- [ ] The ledger chain verifies on every restore.
- [ ] Live reconciliation ran on every trading day of the window (count recorded).
- [ ] No checkpoint in the last report carries a VIOLATION_ reason or MANIFEST_MISSING.
- [ ] Every 19H-review fix manifest has a D47 dwell record: 5 paper trading days, zero reconciliation breaks.
- [ ] Zero live reconciliation breaks caused by a seam fix in the window.
- [ ] Zero log lines carrying the account number over the window (count recorded, value never printed).
- [ ] The checkpoint report hash matches the dossier, or every new checkpoint is listed.

**Exit.** `docs/hardening/phase-19.md` records a passing window with every count above,
and Phase 19 is closed.
