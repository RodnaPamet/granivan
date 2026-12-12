# Phase 17 — Alpaca live

> **Status: living design** — no step in this phase has started.

**Purpose.** This phase makes Alpaca a second live venue beside IBKR (D5, D31). It
trades the same registered rules twin, one lot, under APPROVE_EACH, in a separate
Alpaca account with its own Mandate, envelope and trading state (D1). Alpaca differs
from IBKR in four ways that matter for money: it has no margin preview (AL-7, OD-14),
it can liquidate a position near expiry with a market order (AL-11), it posts
assignment and expiry only as activities that must be polled (AL-16), and it counts
every submitted option order toward the 390 line (AL-20). Each of these gets its own
guard before a live order is sent. The phase sits after live stage 1 because Alpaca
live adds a second order path to a live system that must first prove itself on one
venue (13H-review), and because XSP on Alpaca is not confirmed for the owner's
account (AL-23, OA-4).

**Ends when.** 17H-evidence is closed and the owner's signed move of the routed
strategy at venue `alpaca` to binding LIVE, authority APPROVE_EACH, has been verified by
`executor-live`, waited out its hold and been written to the ledger.

**Depends on.** 13H-review closed. OA-4 answered in writing (or recorded as
unanswered, see 17a). OA-14 question A0 answered, or an owner-signed
`TERMS_READING_ACCEPTED` row for the Alpaca live uses. Steps 6i (licence register),
7c (key custody) and 7d (releases) as built.

**On the critical path?** After live. Alpaca live is an expansion after live stage 1
(13b); Phases 16, 17 and 18 are independent of each other (README, "After live
stage 1").

**Re-baseline note (OD-97, 2026-12-12).** Phase 1 no longer trades on Alpaca: it reads
Alpaca's free plan for market data only (OD-98) and builds no Alpaca order service, no
Alpaca account, position or activity reads, and no Alpaca typed broker events. This phase
therefore builds them before its probes: alpaca-orders-<binding> (what Phase 1's Step 1b2
used to describe: the `mleg` builder, one client, no retried write, typed events for
OPASN, OPEXC, OPEXP and `alpaca::auto_liquidate`) and the account, position and activity
reads of alpaca-read. Step 17R adds that step to this file before 17a starts.

## Before you start

**Open decisions.**

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-14 | Alpaca has no margin preview: what gates an Alpaca order? | (a) the documented universal-spread maximum loss plus a fresh buying-power read; live only after a paper soak with zero buying-power mismatches | none: default ships (17a2 builds it; 17c2 and 17H-evidence enforce "zero mismatches") |
| OD-50 | Which (licence class, use) rows are cleared | the OD-50 default table; a use without a row is refused | 17a: the Alpaca live rows (venue quote and decision snapshot on the live account) need OA-14 A0's answer or a signed `TERMS_READING_ACCEPTED` before any live Alpaca quote prices an order |
| OD-12 | Automate option exercise? | never | none: default ships (17b) |
| OD-58 | Broker-side combination stops | none until decided on IBKR live evidence; Alpaca cannot rest a stop on an `mleg` order anyway (AL-10) | none: default ships (17b) |
| OD-06 | What an UNKNOWN order blocks | the whole account, REDUCING, its structure FROZEN | none: default ships (17a2, 17b) |
| OD-57 | Alpaca's official MCP server | not mounted for models | none: default ships (17a checks it stays so on live) |
| OD-63 | Widening hold | 10 minutes, a policy key in the signed Mandate | none: default ships (17c2) |
| OD-38 | What moves a live venue from APPROVE_EACH to AUTOMATIC | 20 consecutive approved trades with no override and no break | none: this phase stops at APPROVE_EACH. AUTOMATIC at Alpaca is a later owner command under the rule settled in Step 13c, counted on Alpaca's own trades |
| OD-47 | The smallest account value at which stage 1 clears `COST_DRAG` | settled before Step 13a | 17c2 if the settled floor was computed only with IBKR fees (see 17c2) |

**Owner actions.**

| OA | What | Needed by |
| --- | --- | --- |
| OA-4 | Written questions to Alpaca: Q1 XSP on a self-directed live Trading API account for an EU resident; Q2 assigned ETF shares | 17a (Q1). Q2 binds only the wheel (OD-15), not this phase |
| OA-14 | Written questions to Alpaca on data terms: A0 (which terms govern the data plan bought on the brokerage account), A4 (does a replace count toward 390) | 17a (A0); 17a2 (A4: until answered every replace counts one) |
| OA-12 | Stay a personal, non-professional subscriber; certify truthfully on the live Alpaca account | 17a, and always |
| OA-8 | Tax adviser, X4 (reporting the Alpaca account to the BNB) | closed before Step 13a; 17R re-checks that the answer covers Alpaca Securities |
| OA-7 | Counsel on own-account trading (names Alpaca Securities) | closed before Step 13a; 17R re-checks |
| OA-16 | Harden the Apple ID that syncs the passkeys; enrol a second signing device | 17c2 (the signed move to LIVE) |

The owner also creates the live Alpaca API keys, keeps Algo Trader Plus (OPRA, AL-25)
active on the live account, and funds the live Alpaca account. None has an OA id; 17a
writes the runbook entry for the keys and records the feed the live keys receive, and
17c2 states the funding check.

**Facts this phase rests on.**

- AL-3: option levels; spreads need level 3.
- AL-4: options use the Orders API; stop types are single-leg only.
- AL-5: `mleg` orders, `position_intent` per leg, legs fill as a unit.
- AL-9: an omitted `position_intent` is accepted with an inferred intent, so every leg sets it explicitly.
- AL-7: universal spread rule; order cost basis; no margin preview.
- AL-10: no resting stop on an `mleg` spread.
- AL-11: expiry-day cut-offs and auto-liquidation with source `alpaca::auto_liquidate` or `admin`; times are upper bounds not confirmed for a Trading API account.
- AL-12: what Alpaca does with spreads at expiry.
- AL-13: the older "within 1 hour" text; the newer FAQ is used.
- AL-14: exercise cut-offs; no exercise or assignment that creates short stock.
- AL-15: do-not-exercise status for the retail Trading API is unknown.
- AL-16: assignment, exercise and expiry are activities, polled, posted around 21:00 ET; paper posts the next day.
- AL-19: the assignment lock.
- AL-20, DT-11: every submitted option order counts toward 390; replace unknown.
- AL-21: the 200 requests a minute rate limit has only a 2022 source.
- AL-22: no PDT; intraday buying power and intraday margin calls.
- AL-23: index options through the Trading API, fees, restrictions; the owner's eligibility is unknown.
- AL-25, DV-10, DV-13: OPRA only on Algo Trader Plus; indicative data never prices an order.
- AL-29: Alpaca may restrict trading and refuse orders at its discretion.
- AL-30: paper and live are separate endpoints and keys; paper is a simulation.
- AL-31, DT-2, DT-9: which Alpaca terms govern the brokerage customer's data.
- DT-6, DT-7: subscriber certification and records (MSA duties; recorded anyway by 6i).
- DV-2, DV-3, MK-20: the 390 line and the non-professional class.
- MK-1, MK-7: XSP contract terms and ticks.
- MK-10, MK-12: exercise by exception; why the short side learns late.

Unknowns this phase measures, each written as a file in `docs/facts/`:

- whether XSP is enabled on the owner's live Alpaca account and on its paper account (17a, read only);
- the live account's option level and the names and meaning of its buying-power, block and intraday-margin fields at the pinned alpaca-py version (17a);
- the rate limit the live account actually gets (17a);
- how far Alpaca's buying-power change after a fill differs from the universal-spread cost basis (17a2 on paper, 17H-evidence);
- how an assignment lock shows up in the API (17b on paper if it can be caused, otherwise recorded unknown);
- whether the expiry cut-offs of AL-11 apply to XSP on a Trading API account (17b; ask Alpaca, see the return notes).

**Ported from.**

| What | From | Used in step |
| --- | --- | --- |
| Check the account named in every broker response; a mismatch fails the call, is not retried, latches the client | inflect-compliance `src/lib/agentic/managed-agents/workspace-header.ts`, `src/lib/ai/anthropic-workspace.ts` (pattern only; strip workspaces, the hosted path and the "missing header passes" flag: a missing account fails closed) | 17a |
| Credential placement: public config apart from the secret file; a change of mode or host needs the secret again; hosts matched exactly | inflect-compliance `src/app-layer/integrations/config-schema.ts`, `src/app-layer/integrations/allowed-host.ts` (pattern only; strip tenants, the DEK, `IntegrationConnection`) | 17a |
| Ladder store and promotion evidence counted from the journal the sender wrote | inflect-compliance `src/app-layer/usecases/external-write-policy.ts`, `src/lib/integrations/external-write-ladder.ts` (pattern only; granivan's ladder module from Step 1g is the code) | 17c2 |
| alpaca-py, pinned exactly, `retry_attempts=0`, own deadlines | `alpacahq/alpaca-py`, Apache-2.0 (already a dependency since 1b) | 17a, 17a2, 17b |
| Typed contract from Alpaca's published OpenAPI spec (account, activities, order source) | `alpacahq/alpaca-mcp-server` `src/alpaca_mcp_server/specs/trading-api.json`, MIT (keep the licence; the server itself is never mounted) | 17a, 17b |
| Recorded paper fixtures for contract tests | `alpacahq/alpaca-py` `consumer_checks/recordings/`, Apache-2.0 (keep the NOTICE; add our own `mleg` and activity recordings) | 17a2, 17b |
| Expiry-day exits ahead of Alpaca's cut-offs; detection of `alpaca::auto_liquidate` and `admin` order sources; assignment lock as a stop reason | `matthewchung74/alpaca-gatekeeper` `agent/manage.py`, no licence: idea only, copy nothing | 17b |
| Expiration and assignment policy text | `Lumiwealth/lumibot` `docs/OPTIONS_EXPIRATION_ASSIGNMENT_POLICY.md`, GPL-3.0: read only, copy nothing | 17b |
| Scripted one-lot probes, guarded and ledgered | `tyleree/jevbot` `docs/design/DESIGN.md` section 11.11, no licence: idea only | 17a |

No file is copied from a repository without a licence or under GPL (G33).

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-82 | Alpaca live details beyond OD-14 |
| OA-27 | Funding the live Alpaca account |
| OA-4 | New questions 3 and 4 (assignment in the API; expiration-day cut-offs for XSP) |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 17R | Re-baseline Phase 17 | 13H-review | Standard | post-live |
| 17a | Probes and facts | 17R | Significant; live-affecting | post-live |
| 17a2 | Alpaca margin gate and the shared order meter | 17a | Significant; live-affecting | post-live |
| 17b | Expiry, assignment, liquidation | 17a2 | Significant; live-affecting | post-live |
| 17c | Venue routing rules | 17b | Significant; live-affecting | post-live |
| 17c2 | Paper dwell gate and promotion to live | 17c | Significant; live-affecting | post-live |
| 17H-review | Hardening review of Phase 17 | 17c2 | Significant; live-affecting | post-live |
| 17H-evidence | Operational evidence of Phase 17 | 17H-review | Standard | post-live |

Steps 17a2 and 17c2 are split out of the outline's 17a and 17c so that each pull
request stays reviewable. 17a keeps the probes, the facts and the data plan; 17a2 takes
the margin gate and the shared order meter. 17c keeps the routing part of the
outline's "Paper dwell, promotion, routing"; 17c2 takes the paper dwell and the
promotion. Every step that changes `services/validator`,
`services/executor`, `packages/core`, `packages/ledger` or `py/broker_alpaca` also
changes the live IBKR path. Such a change reaches live only through a promoted release
manifest after the D47 dwell (G31), and a merge to a component 17H-evidence observes
restarts that window.

### Step 17R — Re-baseline Phase 17

**Goal.** Bring this phase file in line with the code as built, the facts sheet and
every decision taken since it was written, before any step of the phase starts.

**Depends on.** 13H-review. **Change class.** Standard (a docs-only pull request).

```text
You are implementing Step 17R of the granivan roadmap: Re-baseline Phase 17.

Read first: docs/roadmap/phases/phase-17-alpaca-live.md, docs/roadmap/00-decisions.md,
docs/roadmap/01-facts.md (Alpaca, options market rules, vendor terms), every file in
docs/facts/ and docs/decisions/ dated after this phase file, docs/hardening/ for
Phases 1, 4, 6, 7 and 13, and the code of py/broker_alpaca, services/validator,
services/executor, packages/core and deploy/licences.yaml.

Before you change anything, check that the phase file exists and that 13H-review is
closed in docs/hardening/phase-13.md. If one differs, stop and report the difference.
Do not build around it.

This is a docs-only pull request. Change no code and no policy value.

1. For every step of this phase, check each name the prompt relies on against the
   code: module paths, service names (alpaca-orders-<binding>, alpaca-read-<binding>,
   executor-<binding>, validator-<binding>), journal events, refusal codes, trading
   states, ledger record types, policy keys and the expiry calendar per broker from
   Step 4f (venue, product, expiry date, last safe close time). Where the code differs, change the prompt to the name the code uses.
   Do not rename code.
2. Re-read the facts each step cites. Where a fact changed, was confirmed or was
   measured (for example AL-11, AL-16, AL-19, AL-21, AL-23), update the prompt and
   the "Facts this phase rests on" list.
3. Re-read OD-14, OD-50, OD-57, OD-63, OD-38 and OD-47 and the owner actions OA-4,
   OA-7, OA-8, OA-12 and OA-14. Record which are answered. If OA-4 Q1 or OA-14 A0 is
   still open, say so at the top of 17a.
4. Check that the OA-8 and OA-7 answers on file cover an account at Alpaca
   Securities. If they cover IBKR only, write that as a blocker for 17c2.
5. Check whether Step 6d2 reconciles Alpaca statements and activities, or only
   IBKR's. If only IBKR's, add the missing work to 17b as an instruction and say so
   in the pull request.
6. Check that the order meter from Step 4b2 already keeps a separate count per venue
   and a live total. Adjust 17a2 to what exists.
7. Check that the 1H-review probe results on Alpaca paper are in docs/facts/:
   duplicate client order id, GTC on mleg, per-leg fill events, the do-not-exercise
   endpoint, 429 behaviour. 1H-review does not probe a replace of an mleg order. If no
   file in docs/facts/ records whether a replace of an mleg order works on Alpaca
   paper, write at the top of 17a2 and 17b that the fact is absent, so both steps use
   the cancel-and-wait path (17a2 point 6, 17b point 3).
8. Check how Step 13a's checker reads that an NH-evidence step is closed (a ledger
   record type or a file hash). Write that name into 17c2 point 1 and 17H-evidence
   Part 3, so both use the same one.
9. Keep step ids, their order and their change classes. If a step must be split or
   merged, stop and ask the owner.

Tests: none. Run the docs checks the repository has.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**

- [ ] Every module path, service name, event and refusal code named in the phase exists in the code or is marked as created by a named step.
- [ ] Every fact id cited still says what the prompt assumes.
- [ ] The state of OA-4 and OA-14 A0 is written at the top of 17a.
- [ ] The answers to OA-7 and OA-8 are checked for Alpaca Securities.
- [ ] Whether a docs/facts/ file records a replace of an mleg order on Alpaca paper is written at the top of 17a2 and 17b.
- [ ] The way a closed NH-evidence step is read (record type or file hash) is written into 17c2 and 17H-evidence.
- [ ] No step id is changed, and no new OD or OA id is made up.

**Exit.** The pull request is merged, and the phase file names only things that exist
or that a step of this phase creates.

### Step 17a — Probes and facts

**Goal.** Find out, without sending one order, whether the owner's live Alpaca account
can trade the routed product, and record each answer as a fact. Place the live keys,
bind every response to the expected account, and clear the data uses a live Alpaca
order needs. If the routed product cannot be traded on the live account, the phase
stops here.

**Depends on.** 17R. **Change class.** Significant and live-affecting (new live broker
credentials, new egress, licence register rows, a new live read service). **Open decisions.** OD-50 (rows needed), OD-57
(default ships). OD-14 (default ships) is named for this step in the outline; its gate is
built in 17a2. Needs OA-4 Q1, OA-14 A0 and OA-12.

```text
You are implementing Step 17a of the granivan roadmap: Probes and facts.

Do not start until the owner has answered OD-50 for the Alpaca live rows: OA-14 A0
is answered in writing, or the owner has signed a TERMS_READING_ACCEPTED record for
the uses "venue quote" and "decision snapshot" on the live Alpaca account.

Read first: docs/roadmap/02-architecture.md sections 3.1, 3.3, 4.15, 5.5, 5.6, 14,
16 and 18.5; docs/roadmap/01-facts.md entries AL-3, AL-5, AL-7, AL-21, AL-22, AL-23,
AL-25, AL-29, AL-30, AL-31, DT-2, DT-6, DT-9; py/broker_alpaca; deploy/licences.yaml
(the 6i register) and the 6i code that reads it; deploy/secrets.yaml and the key
rotation runbook under docs/runbooks/ that its rows point to (Step 7c); the live
compose file under deploy/; the inflect-compliance files
src/lib/agentic/managed-agents/workspace-header.ts and
src/app-layer/integrations/allowed-host.ts (patterns only).

Before you change anything, check that alpaca-read-paper, alpaca-orders-paper,
the paper/live binding separation (G41), the licence register (6i), deploy/secrets.yaml
(7c) and the live compose file exist as this prompt assumes. If one differs, stop and report the
difference. Do not build around it.

This step sends no order to the live account. No code path added here can build an
order request.

Rules that bind this step: G19 (licence class on every field), G28 (the trading key
only in VAULT), G29 (the live Alpaca hosts are a reviewed egress change), G37 (no
account number outside the signer and the executor), G41 (paper and live never share
a key or a database), G49 (CI calls no vendor).

1. Keys. Write the runbook entry for the owner in the 7c key runbook: create a live
   trading key and, if Alpaca offers one, a read-only key. Add one row per key to
   deploy/secrets.yaml. The trading key goes only to alpaca-orders-live in VAULT, a
   0400 file. The read key goes only to alpaca-read-live. Add both services to the
   live compose file, built from the same images as the paper ones. alpaca-read-live
   runs from this step. alpaca-orders-live is defined but not started, and
   executor-live gets no route to it; Step 17c adds the route and 17c2's promoted
   manifest starts it. If the only key Alpaca offers can trade, record that the read
   service holds a trading-capable key (section 14) and keep the read client free of
   any order method; a test proves it.
2. Endpoint and account binding. Each live service pins the live host exactly and
   the expected account id from its config; a paper key in a live service, or a
   live key in a paper service, refuses to start. Every account, order and activity
   response is checked against the pinned account. A missing or different account
   fails the call, is never retried, latches the client, sets REDUCING on that
   account, sets FROZEN on every structure at that account, and sends a PAGE that
   names the close-by-hand routine (section 18.5). An exit sent to an account we
   cannot name is not an exit, so the latch stops automatic exits too; FROZEN is the
   state that G11 and section 5.4 allow to do that. Only the owner's signed lift
   clears it. Add this trigger to the table in section 5.5 in the same pull request.
   Port the workspace-header pattern, but a missing account fails closed.
3. Live read probe. Add a script run by hand, never by CI (G49), for example
   py/broker_alpaca/probes/live_read_probe.py. It imports no order client; a test
   proves it. It reads and records: options approved level and trading level (must
   be 3 or more, AL-3), buying-power and options-buying-power fields, trading,
   account and transfer block flags, any intraday margin call field (AL-22), whether
   each XSP contract the strategy would trade is tradable for this account (AL-23),
   one OPRA quote for one XSP contract, the activities endpoint for NTA types, the
   market calendar against our session table, and the rate-limit headers (AL-21).
   Each answer is a file in docs/facts/, and one ledger record VENUE_ELIGIBILITY
   holds the account-level answers. The record never holds the account number. No
   fact file, log line or ledger record holds a quote price or a balance amount: for
   the OPRA quote record only the feed name, which fields came back and the receipt
   time; for buying power record only the field names and whether each is present
   (G19, G37, G43). Run the same script with the paper binding against
   alpaca-read-paper to record whether XSP is tradable on the paper account.
   The licence rows of point 5 are part of this pull request. The probe is run by
   hand only after the pull request is merged and deployed; without the row its
   quote read is refused, never made.
4. Product gate. If XSP is not tradable on the live account, or OA-4 Q1 says no, or
   the paper account cannot trade XSP, write that as a fact and stop the phase.
   Report it. Do not substitute another product.
5. Data plan. Algo Trader Plus on the live brokerage account is the only source of
   OPRA quotes at Alpaca (AL-25). Add the licence rows: class ALPACA_BROKERAGE for
   venue quote and decision snapshot on binding live, citing OA-14 A0's answer or
   the signed TERMS_READING_ACCEPTED record. If the answer is that the market data
   agreement governs this data, the class is ALPACA_MSA, which is plumbing only, and
   the phase stops. Training stays refused until OA-14 says otherwise. Indicative
   data never prices an order or an exit (DV-13). Every option quote request on the
   live binding names the OPRA feed explicitly; a response from any other feed is
   marked indicative and is never decision grade.
6. Subscriber record. Record the non-professional certification made on the live
   account in the 6i register (OA-12, DT-6), with its date, the systems that
   receive the data (DT-7), and the owner's answers stored as a PDF.
7. MCP. Check that no model runtime mounts Alpaca's MCP server with live keys
   (OD-57). A test fails if a live key path or a live secret name from
   deploy/secrets.yaml appears in any MCP configuration file in the repository.

Tests: unit tests for the account check (match, missing, different, paper key in
live, live key in paper), each failing case asserting no retry, the client latch,
REDUCING on the account, FROZEN on every structure at it and the PAGE; the
no-order-client import test for the probe script and for the read client; the
licence refusal for a missing row; a quote request on the live binding that does not
name OPRA cannot be built; a response from another feed is marked indicative; the
generated compose test that alpaca-orders-live is not started and executor-live has
no route to it; the MCP configuration test; and a contract test against the fake
broker's alpaca personality. CI calls no vendor.

Deliver per the Definition of done. This step is Significant and live-affecting (new
live credentials, new egress, licence rows, alpaca-read-live). It reaches live only
through a promoted manifest (G31). The pull request carries a rollback plan (remove the live
keys and the live services from the manifest; rows stay, unused) and a risk note.
```

**Hardening.**

- [ ] A paper key in `alpaca-read-live` or `alpaca-orders-live` refuses to start, and so does a live key in a paper service.
- [ ] A response naming another account fails the call, is not retried, latches the client, sets REDUCING and FROZEN on every structure at that account, and PAGEs with the close-by-hand routine.
- [ ] A response naming no account fails closed.
- [ ] The account-mismatch trigger is in the section 5.5 table, and only a signed owner lift clears it.
- [ ] The probe script cannot import an order client, and CI never runs it.
- [ ] The live trading key exists only in VAULT, as a 0400 file (G28).
- [ ] No ledger record, fact file or log line holds the account number, a quote price or a balance amount.
- [ ] An option quote from any feed but OPRA is indicative, and a request that does not name OPRA cannot be built on the live binding.
- [ ] A live Alpaca quote without a licence row is refused, never used.
- [ ] Indicative data is never marked decision grade.
- [ ] If the market data agreement governs the data, no live Alpaca order path is built.
- [ ] No MCP configuration holds a live key path.
- [ ] alpaca-orders-live is not started in this step, and executor-live has no route to it.

**Exit.** The facts are written, VENUE_ELIGIBILITY is in the ledger, the licence rows
are in the register, and the product gate says go. Or the gate says stop and the phase
ends with that fact recorded.

### Step 17a2 — Alpaca margin gate and the shared order meter

**Goal.** Give Alpaca orders the margin gate of OD-14 (a): the universal-spread
maximum loss checked against a fresh buying-power read, since Alpaca has no margin
preview. After each fill, compare Alpaca's buying-power change with our number and
treat a mismatch as a reason to stop opening. Make the order meter count both live
venues together, because the 390 line is a per-person limit.

**Depends on.** 17a. **Change class.** Significant and live-affecting (Validator,
Executor and reconciler change). **Open decisions.** OD-14 and OD-06, defaults ship.
Needs OA-14 A4 for the replace count; until answered, every replace counts one.

```text
You are implementing Step 17a2 of the granivan roadmap: Alpaca margin gate and the
shared order meter.

Read first: docs/roadmap/02-architecture.md sections 5.5, 6.3, 6.3.1, 6.4 and 6.4.6;
docs/roadmap/00-decisions.md D41, D52, OD-14 and OD-06; docs/roadmap/01-facts.md AL-5,
AL-7, AL-9, AL-20, AL-22, AL-23, AL-29, DT-11, DV-2, IB-17, MK-1, MK-7, MK-20; the 4b2 order
meter; the 4d preview interface packages/core/src/preview.ts and its Alpaca
implementation; the 4c Mandate schema; the 2d fee table; the 1e2 reconciler; the
17a facts in docs/facts/ (the names of the buying-power and intraday-margin fields);
the 1H-review probe facts in docs/facts/.

Before you change anything, check that the 4d preview interface has an Alpaca
implementation of the OD-14 rule, that the 4b2 meter counts per venue, that the 2d fee
table has a row per venue and product, and that 17a recorded the buying-power field
names. If one differs, stop and report the difference. Do not build around it. Also
check whether a file in docs/facts/ records that a replace of an mleg order works on
Alpaca paper. Its absence is not a stop: it means point 6 uses one attempt per window.

Order path rules hold: limit orders only (G5); one sender per (venue, binding) under
its lease; the ticket is sealed in the journal before it is sent (G6); an UNKNOWN
order is never retried (G7); exits are never blocked by an entry gate (G11); new risk
fails closed (G12). Money is integer USD cents with the currency in its type (G1);
the multiplier is part of the contract type (G2); the Validator's arithmetic is its
own TypeScript (G14); every risk number has a known-worst-case test with a sign check
(G15).

G9 says the broker's preview decides margin. Alpaca has none (AL-7). OD-14 (a)
replaces the preview at Alpaca only with the rule below. It is not a broker preview,
and nothing here changes the IBKR WhatIf gate.

1. Gate in the Validator (TypeScript). Extend the Alpaca implementation of the 4d
   preview interface; do not add a second gate beside it. For an Alpaca opening
   ticket apply the universal spread rule of AL-7: the theoretical maximum loss of the combined
   payoff of the account's open option legs per expiry, the largest across expiries.
   Compute it for the open legs alone and for the open legs plus the new legs; the
   order's margin is the difference. The multiplier comes from the contract terms
   (XSP: USD 100, MK-1), never from a literal. The order cost basis is that margin
   plus the net price times the multiplier times quantity; a credit reduces it.
   Read options buying power fresh from alpaca-read-<binding>, using the field 17a
   recorded as options buying power. A read older than
   policy key alpaca_bp_read_max_age_s (template 5 s; safe direction lower) is
   stale. Cost basis above buying power: refuse PREVIEW_REFUSED. Read failed, stale,
   a margin that cannot be computed, or the account check failed: refuse
   PREVIEW_UNAVAILABLE. Both are entry refusals only; an ExitIntent never runs this
   gate. Keep the buying-power read and the computed cost basis on the Verdict; the
   reconciler check in point 3 compares against them.
2. Property test against the quant library (G14): the TypeScript margin equals the
   Python one on generated structures, and the gate never passes when either side
   cannot compute. If py/quant has no universal-spread margin over a set of open legs,
   add it in py/quant in this pull request, written from AL-7 and not from the
   TypeScript.
3. Reconciler check. After each Alpaca fill, read buying power. Compare the change
   from the gate's read before the send to this read with the cost basis recomputed
   at the fill price. The check is comparable only if no other order, fill or
   activity touched that account between the reads; otherwise record NOT_COMPARABLE
   with the reason. Record every comparable difference in cents, inside tolerance or
   not. If comparable and the difference exceeds policy key
   alpaca_bp_mismatch_tolerance, write ledger record ALPACA_BP_MISMATCH, set REDUCING
   on that account and PAGE. The tolerance is a policy key in the Alpaca account's
   signed Mandate with safe direction lower; its template is USD 1.00 until 17H-review
   proposes a value from paper data. Raising it is a widening Mandate revision
   (signed and held, section 15 point 7). A missing key refuses Alpaca entries (G12).
   A count of zero comparable checks is reported as "no evidence", never as a pass.
4. Intraday margin call. If the account shows an intraday margin call or a trading
   restriction (AL-22, AL-29), set REDUCING on that account and PAGE. Only the owner
   lifts it.
5. Shared order meter. The live total is IBKR live plus Alpaca live. Paper is counted
   apart and never enters the live total. Every Alpaca submission counts one,
   including an unfilled or cancelled order and every cancel-and-resubmit. A replace
   counts one until OA-14 A4 is answered. Exit orders, the resting profit-take,
   every step of the exit price ladder and every owner order from the Step 8f2 form
   (D52, G45) count too. The limit is the calendar-month daily average of live
   submissions, a policy key that starts at 100, far below the 390 line (AL-20,
   DT-11, MK-20). The meter refuses new entries at that 4b2 limit with
   ORDER_METER_LIMIT; exits are counted but never refused. OER stays IBKR only
   (IB-17).
6. Reprice. Reprice an Alpaca entry by replace only if a docs/facts/ file shows
   that replace on mleg works on Alpaca paper; then the 4b2 reprice budget applies. Otherwise an Alpaca
   entry gets one attempt per window and is cancelled at the window end.
7. Fees. COST_DRAG (D41) for an Alpaca ticket reads the Alpaca row of the 2d fee
   table: USD 0.50 per contract plus the Cboe pass-through for XSP (USD 0 below 10
   contracts, else USD 0.07), from AL-23, with its source and date. A missing or
   undated Alpaca fee row refuses the entry (G12); it never falls back to the IBKR
   row or to zero.
8. Order fields. Every Alpaca option order sets extended_hours false (AL-23: no
   extended hours for index options) and carries an explicit position_intent on
   every leg (AL-5, AL-9). Every leg of an Alpaca index-option order has the same
   expiration (AL-23: same-expiration multi-leg only; no calendars or diagonals);
   the order builder refuses any other leg set before the ticket is sealed.
9. Policy keys. Add alpaca_bp_read_max_age_s and alpaca_bp_mismatch_tolerance to the
   4c Mandate schema and to the Mandate template, with their safe direction and no
   code default. A Mandate without them refuses Alpaca entries (G12).
10. New codes and triggers. Add ALPACA_BP_MISMATCH and the two new REDUCING triggers
   (buying-power mismatch, intraday margin call) to the tables in sections 5.5 and
   6.3.1 in the same pull request, using the names the owner approves in review.

Tests: unit tests for the margin on each structure the strategy can open, a credit
and a debit, a known worst case with a sign check for each (G15), a new order whose
legs share an expiry with an open structure, a stale read, a failed read, an exit
that skips the gate; the property test; reconciler tests for comparable, not
comparable and mismatch, and zero comparable checks reported as "no evidence"; a
Mandate without either new key that refuses Alpaca entries; an intraday margin call
flag and a trading-restriction flag that each set REDUCING on the Alpaca account only
and PAGE; meter tests across two venues near the limit with paper traffic excluded,
an unfilled order, a cancelled order and a replace each counted one, and an exit
ladder that is counted but not refused; a missing or undated Alpaca fee row that
refuses COST_DRAG, and the Cboe fee at 9 and at 10 contracts; an order payload test
that every Alpaca order has extended_hours false and a position_intent on every leg,
and that a leg set with two expirations cannot be built; an owner order counted in
the live total;
an entry with no replace fact that is cancelled at the window end and never replaced.
All against the fake broker. CI calls no vendor.

Deliver per the Definition of done. This step is Significant and live-affecting (it
changes the Validator, the Executor and the reconciler, which also serve IBKR live).
It reaches live only through a promoted manifest after the D47 dwell. The pull
request carries a rollback plan (redeploy the previous promoted manifest; the new
ledger records stay) and a risk note naming the IBKR paths it touches.
```

**Hardening.**

- [ ] The gate never passes when buying power cannot be read or is older than the policy limit.
- [ ] Cost basis and margin are integer cents; no float reaches the gate (G1).
- [ ] The margin follows AL-7 (per expiry, the largest across expiries), the order's margin is the difference with and without the new legs, and the multiplier comes from the contract terms, never a literal (G2).
- [ ] The tolerance is a signed Mandate key; raising it is a held widening, and every comparable difference is recorded whether or not it is inside tolerance.
- [ ] A missing or undated Alpaca fee row refuses the entry; COST_DRAG never uses the IBKR row or zero for an Alpaca ticket.
- [ ] Every Alpaca order sets extended_hours false and an explicit position_intent on every leg, and all its legs share one expiration (AL-23).
- [ ] Owner orders (D52) count toward the live meter total; the meter limit is a policy key that starts at 100, never the 390 line itself.
- [ ] Exit orders count toward the meter and are never refused by it.
- [ ] An ExitIntent never runs the margin gate or the meter refusal.
- [ ] The TypeScript and Python margins agree on every generated structure.
- [ ] A mismatch sets REDUCING on the Alpaca account only, never on the IBKR account.
- [ ] NOT_COMPARABLE is recorded with its reason, and zero comparable checks is never reported as a pass.
- [ ] Paper orders never enter the live meter total.
- [ ] An unfilled, cancelled or resubmitted Alpaca order counts one.
- [ ] Without a recorded fact that replace on mleg works on Alpaca paper, no Alpaca entry is repriced by replace.
- [ ] A Mandate without alpaca_bp_read_max_age_s or alpaca_bp_mismatch_tolerance refuses Alpaca entries; neither key has a code default.
- [ ] The margin gate is the 4d Alpaca preview extended, not a second gate beside it.
- [ ] The IBKR live path behaves the same before and after, shown by its existing tests.

**Exit.** The gate, the reconciler check and the shared meter run on Alpaca paper,
and the new codes and triggers are in the architecture tables.

### Step 17b — Expiry, assignment, liquidation

**Goal.** Make every Alpaca structure close well before Alpaca's own expiry-day
cut-offs, so that Alpaca never has a reason to liquidate it. Detect an
auto-liquidation, an admin order, an assignment, an exercise and an assignment lock,
and react to each by stopping new risk. Never automate exercise.

**Depends on.** 17a2. **Change class.** Significant and live-affecting (Executor,
reconciler, policy). **Open decisions.** OD-12, OD-58 and OD-06, defaults ship.

```text
You are implementing Step 17b of the granivan roadmap: Expiry, assignment, liquidation.

Read first: docs/roadmap/02-architecture.md sections 5.5, 6.4.5 and 6.4.6;
docs/roadmap/01-facts.md AL-10, AL-11, AL-12, AL-13, AL-14, AL-15, AL-16, AL-19,
AL-23, MK-1, MK-7, MK-10, MK-12; the 4f exit safety code and its expiry calendar per
broker (venue, product, expiry date, last safe close time); the 4c Mandate schema;
the Alpaca activities polling and typed broker events (built in this phase since OD-97); the 6d2 statement
reconciliation;
gatekeeper agent/manage.py and lumibot OPTIONS_EXPIRATION_ASSIGNMENT_POLICY.md as
ideas only (no licence and GPL: copy nothing).

Before you change anything, check that the 4f calendar, the activities poller and
the typed reconciler events exist as this prompt assumes, and whether 6d2 reconciles
Alpaca activities. If one differs, stop and report the difference. Do not build
around it. Also check whether a file in docs/facts/ records that a replace of an mleg
order works on Alpaca paper; its absence means point 3 uses cancel and wait.

Order path rules hold: limit orders only; one sender; seal before send; UNKNOWN never
retried; exits never blocked by entry gates; new risk fails closed. Never send a
market order (G5). A status moves only on broker evidence (G8). One working exit per
structure (G38). Every time comes from the injected clock and the one session table
(G3). A break is adopted only by the owner's signed ADOPT_POSITION (G10). Only the
owner sets HALTED; every trigger here sets REDUCING, plus FROZEN where stated.

1. Windows. Add Alpaca rows to the 4f expiry calendar from AL-11, treated as upper
   bounds. For
   XSP use the earliest times: opening orders refused from 15:15 ET, liquidation from
   15:30 ET on expiry day.
2. Policy. No Alpaca opening order with an expiry inside 7 trading days (as 4f;
   refusal EXPIRY_TOO_NEAR). From the second trading day before expiry, at the first
   exit window, the exit rules in worker-<binding> issue an ExitIntent with reason
   EXPIRY_RULE and origin rules; the Executor checks it as section 6.4.5 says and
   sends it. If the worker is down, the heartbeat's expiry escalation (section
   6.4.5, every 30 minutes) still pages. Every Alpaca structure must be closed by
   alpaca_expiry_close_by, the earlier of 15:00 ET and session close minus 60 minutes,
   on the trading day set by policy key alpaca_last_hold_day_offset (at least 1
   trading day before expiry; a larger value is the safe direction). Add that key to
   the 4c Mandate schema and template with no code default; a Mandate without it
   refuses Alpaca entries (G12). Past that time,
   PAGE every 15 minutes; exits keep working and are never FROZEN by the deadline;
   the owner may FLATTEN.
3. One working exit at Alpaca (G38). The GTC profit-take rests at Alpaca as an
   mleg limit (D38). An EXPIRY_RULE, loss or time exit modifies it by replace only
   if a docs/facts/ file shows that replace works on an mleg order at Alpaca. Otherwise the Executor
   cancels the profit-take, waits for Alpaca's cancel confirmation (G8), and only
   then sends the exit; a cancel refused because the order filled ends the exit. Each
   step of the exit price ladder works the same way, moves one tick (0.01 for XSP,
   MK-7), and counts one toward the order meter. A cancel that gets no answer makes
   the profit-take UNKNOWN (G7): no exit is sent on top of it, its structure is
   FROZEN, and the owner closes by hand.
4. Auto-liquidation watch. On the day before expiry and on expiry day, from 14:30 to
   16:15 ET, list orders with status all every 60 s, within the rate limit. At every
   other time the reconciler's own cycle and the trade_updates stream check the same
   thing, because Alpaca may also act on an intraday margin call or at its discretion
   (AL-22, AL-29). An order whose source is alpaca::auto_liquidate or admin, or any
   order whose client order id is not in our journal, is a typed reconciler event:
   REDUCING on the account, FROZEN on the structure, PAGE. The Executor never resends
   an exit that Alpaca cancelled.
5. Activities. Poll NTA activities (OPEXC, OPASN, OPEXP, OPTRD) at 21:15, 23:00, 07:00
   and 09:00 ET and before the first entry window. Paper posts them the next day
   (AL-16). The reconciler runs before any entry on that account. An assignment or
   exercise is a typed event: REDUCING, FROZEN, PAGE, and it is reconciled as an
   explained change that names its activity id. A position change with no such
   event is a break. A structure still open at the
   close on expiry day is FROZEN, and the account REDUCING, until its activity is
   reconciled and the owner signs the lift.
6. Assignment lock (AL-19). Find out on paper how the lock shows in the API; if it
   cannot be caused, record it as unknown in docs/facts/. Treat any account flag or
   order refusal that names it as: REDUCING, FROZEN, PAGE, and the runbook step to
   contact Alpaca support.
7. No exercise automation (OD-12). No do-not-exercise instruction (AL-23). No broker
   stop on an mleg order (OD-58, AL-10).
8. If 6d2 does not reconcile Alpaca activities and statements, extend it here so that
   every Alpaca fill, fee and activity is matched to the cent.
9. Only XSP, the product 17a found eligible, is handled. Another product needs its
   own step.

Tests: time-driven tests with a fake clock for each window and the escalation; fake
broker faults for auto-liquidation, admin order, a foreign order on a day that is not
near expiry, assignment NTA next day, assignment lock, cancelled exit, the
profit-take filling while an exit waits for its cancel confirmation (final position
flat, never reversed), a cancel with no answer; a 429 during the watch that never
reads as "order absent"; a structure still open at the close on expiry day; an
Alpaca opening order with an expiry inside 7 trading days refused EXPIRY_TOO_NEAR; a
Mandate without alpaca_last_hold_day_offset that refuses Alpaca entries; a test that
no market order, exercise request or do-not-exercise request can be built. CI calls
no vendor.

Deliver per the Definition of done. This step is Significant and live-affecting (it
changes the Executor and the reconciler). Rollback plan: redeploy the previous
promoted manifest; Alpaca live stays off. Add a risk note.
```

**Hardening.**

- [ ] No Alpaca opening order can be sent with an expiry inside 7 trading days.
- [ ] Every Alpaca structure has a close-by time before Alpaca's earliest cut-off, and the EXPIRY_RULE ExitIntent fires on the second trading day before expiry.
- [ ] Past the close-by time, exits still work and PAGE repeats every 15 minutes.
- [ ] An order with source `alpaca::auto_liquidate` or `admin`, or any order we did not send, sets REDUCING and FROZEN and PAGEs.
- [ ] An exit cancelled by Alpaca is never resent by the Executor.
- [ ] At most one working exit per structure at Alpaca: without a recorded replace fact, every exit and every ladder step waits for Alpaca's cancel confirmation; a profit-take that fills meanwhile ends the exit and the position ends flat, never reversed (G38).
- [ ] A foreign order or an order with source `alpaca::auto_liquidate` or `admin` is caught on any day, not only in the expiry watch window.
- [ ] The EXPIRY_RULE exit comes from the exit rules as an ExitIntent and passes every check of section 6.4.5; no expiry deadline sets FROZEN.
- [ ] Assignment, exercise and expiry activities each map to a typed event, and the reconciler runs before the next entry.
- [ ] A late NTA on paper does not count as "nothing happened".
- [ ] No code path can exercise, send do-not-exercise or build a market order.
- [ ] Alpaca fills, fees and activities reconcile to the cent.
- [ ] Polling stays within the rate limit, and a 429 never reads as "absent".
- [ ] A Mandate without alpaca_last_hold_day_offset refuses Alpaca entries; the key has no code default.

**Exit.** On Alpaca paper, a structure held into the escalation is closed by
EXPIRY_RULE before the cut-off, and the faults above each end in the stated state.

### Step 17c — Venue routing rules

**Goal.** Make it impossible for a ticket to reach a venue its account's Mandate does
not name. Each strategy instance trades at exactly one venue, a structure lives and
exits at that one venue, and an outage at one venue never moves entries to the other.

**Depends on.** 17b. **Change class.** Significant and live-affecting (Validator,
Executor, Mandate schema).

```text
You are implementing Step 17c of the granivan roadmap: Venue routing rules.

Read first: docs/roadmap/02-architecture.md sections 4, 5.6, 6.3, 6.3.1 and 6.4;
docs/roadmap/02-architecture.md section 9.4; docs/roadmap/00-decisions.md D1, D31,
D39; the 4c Mandate code; the 4h signing code; the owner order form from Step 8f2;
the sender lease code from Step 1e; the 17a live compose entries for
alpaca-read-live and alpaca-orders-live.

Before you change anything, check that the Mandate names the account and binding,
that the ticket carries a venue, and that a sender lease exists per (venue, binding).
If one differs, stop and report the difference. Do not build around it.

Order path rules hold: limit orders only; one sender per (venue, binding); seal
before send; UNKNOWN never retried; exits never blocked by entry gates; new risk
fails closed.

1. Routing in the Mandate. Each strategy instance names exactly one (venue, account,
   binding) in its account's signed Mandate. The Validator refuses a ticket whose
   venue is not that one, with NOT_IN_MANDATE.
2. No failover. An outage at one venue never sends an entry to the other (section
   5.6). A structure opened at a venue is exited only at that venue.
3. Cross-venue overlap. Refuse an entry on an underlying and expiry that already has
   an open structure or a working entry order at the other venue, with a new code CROSS_VENUE_OVERLAP. A
   policy key in the Mandate may allow it later; the safe value is refuse. Add the
   code to section 6.3.1 in the same pull request.
4. Executor check. Before sending, the Executor checks that the ticket's venue equals
   the order service it is about to call, and that the ticket's account Mandate
   routes it there. A mismatch is the existing hard-cap refusal HARD_CAP_EXCEEDED
   (section 6.4.4): recorded in the journal, REDUCING on that account, and a PAGE;
   the Executor never picks another service.
5. Owner orders. The owner order form must name the venue. A venue the account's
   Mandate does not route is refused.
6. Envelope and state per account. Each account keeps its own envelope and trading
   state. REDUCING at Alpaca does not change IBKR's state, and the reverse. Add a
   sender lease row for (alpaca, live) and the route from executor-live to
   alpaca-orders-live. alpaca-orders-live stays not started until 17c2's promoted
   manifest; with no LIVE ladder row for (alpaca, strategy), executor-live sends
   nothing to it.
7. Quotes per venue (D39, G19, G11). An Alpaca ticket's VenueQuote, its worst price
   and every Alpaca exit price come only from alpaca-read-<binding>. An IBKR quote
   never prices, checks or sizes an Alpaca order, entry or exit; the Validator and
   the Executor refuse it with LICENCE_NOT_CLEARED. FEED_DISAGREE compares the
   snapshot with the VenueQuote of the ticket's own venue.

Tests: routing refusals at the Validator (NOT_IN_MANDATE) and at the Executor; a
ticket for Alpaca handed to the IBKR service, recorded as HARD_CAP_EXCEEDED with
REDUCING on that account and a PAGE; an exit for an Alpaca structure that can only
be sent to alpaca-orders-<binding>; an owner order with no venue and with an
unrouted venue; CROSS_VENUE_OVERLAP for an open structure and for a working entry at
the other venue; Alpaca down with IBKR entries and exits continuing and no entry
moved to IBKR; separate trading states; a second sender lease for (alpaca, live)
refused; an Alpaca entry and an Alpaca exit offered an IBKR VenueQuote, both refused
LICENCE_NOT_CLEARED. All against the fake broker. CI calls no vendor.

Deliver per the Definition of done. This step is Significant and live-affecting (it
changes the Validator, the Executor and the Mandate schema). Rollback plan: redeploy
the previous promoted manifest; Mandates signed under the new schema stay readable.
Add a risk note.
```

**Hardening.**

- [ ] A ticket for a venue its Mandate does not route is refused at the Validator and again at the Executor.
- [ ] The Executor never chooses a different order service than the ticket names.
- [ ] An outage at one venue never moves an entry to the other.
- [ ] An exit is sent only at the venue that holds the structure.
- [ ] CROSS_VENUE_OVERLAP refuses by default, and the code is in section 6.3.1.
- [ ] An owner order without a venue is refused.
- [ ] A trading state set at one account never changes the other account's state.
- [ ] There is exactly one sender lease per (venue, binding).
- [ ] An IBKR quote never prices, checks or sizes an Alpaca order, entry or exit (D39, G19).
- [ ] An Executor routing mismatch raises HARD_CAP_EXCEEDED, sets REDUCING on that account and PAGEs.

**Exit.** Routing is enforced on paper for both venues, and the routing table is part
of the signed Mandate.

### Step 17c2 — Paper dwell gate and promotion to live

**Goal.** Build the evidence record and the gate that a move of an Alpaca strategy
from PAPER to LIVE must pass. The gate counts evidence from the journal and the ledger;
nothing is typed by hand. The move itself is a signed owner command after
17H-evidence; this step only builds and tests the gate.

**Depends on.** 17c. **Change class.** Significant and live-affecting (Executor
ladder check, ledger). **Open decisions.** OD-63 (default ships), OD-47 (see
instruction 6), OD-38 (not used here).

```text
You are implementing Step 17c2 of the granivan roadmap: Paper dwell gate and promotion
to live.

Read first: docs/roadmap/02-architecture.md sections 4.14, 4.15, 5.1, 5.3, 13.4 and
15; docs/roadmap/00-decisions.md D42, D47, OD-38, OD-47, OD-63; the 1g ladder module; the
3g edge computation; the 13a GO_NO_GO checker and the 13b first-promotion code; the
7d dwell record; the device registry (section 4.14); inflect-compliance
src/app-layer/usecases/external-write-policy.ts (pattern only).

Before you change anything, check that the ladder stores (venue, strategy) rows, that
the widening hold exists, and that the 3g edge computation can take a fee row as
input. If one differs, stop and report the difference. Do not build around it.

Rules that bind this step: G27 (the edge run is registered), G31 (promoted manifest),
G39 and G40 (the Executor verifies the signed move; widening is signed and held), G41
(paper and live share no database), G37 (no account number or balance in a record).

1. Evidence record. Add ledger record VENUE_PROMOTION_EVIDENCE, computed from the
   journal and the ledger for (alpaca, strategy). It holds exactly the criteria of
   17H-evidence, so the gate can never pass on less than that step demands: at least
   10 consecutive trading days on Alpaca paper on the exact digests to be promoted;
   at least 8 entries and at least 5 completed round trips; zero reconciliation
   breaks; at least 5 comparable buying-power checks with zero ALPACA_BP_MISMATCH
   and the alpaca_bp_mismatch_tolerance unchanged over the window; each exit path
   (profit-take fill, loss exit, time exit, EXPIRY_RULE, owner-signed close,
   FLATTEN) used at least once; at least one structure taken through the two-day
   expiry escalation and closed by EXPIRY_RULE before alpaca_expiry_close_by; Alpaca
   fills, fees and activities reconciled to the cent; zero unresolved UNKNOWN orders;
   zero orders with source alpaca::auto_liquidate or admin; zero orders we did not
   send; zero market orders in the journal; at most one working exit per structure at
   every moment (G38); the closed 17H-evidence step, read the way 17R found that
   Step 13a reads a closed NH-evidence step; VENUE_ELIGIBILITY from 17a; and a PASS
   or FAIL that docs/decisions/ records the OA-7 and OA-8 answers as covering Alpaca
   Securities. A missing or zero count is FAIL, never PASS. Two criteria of
   17H-evidence live only in granivan_live and are checked by executor-live at the
   move (point 9): IBKR live breaks and the live order meter.
2. Where the record lives. The evidence is in granivan_paper. executor-live never
   opens the paper database (G41). Carry it across the way Step 13a's GO_NO_GO
   record and Step 7d's dwell record cross from paper to live as built (for example
   its hash inside the owner's signed ladder move, verified by executor-live). If no
   such path exists, stop and report; do not give a live process a paper database
   role.
3. Gate. executor-live refuses a signed move of (alpaca, strategy) from PAPER to LIVE
   without a current VENUE_PROMOTION_EVIDENCE, with a new code VENUE_EVIDENCE_MISSING
   (add it to section 6.3.1). The move stores at most APPROVE_EACH. The widening hold
   of OD-63 applies, with a PUSH and a one-tap cancel. A narrowing is never held.
4. Mandate. The first Mandate for the Alpaca account is signed by the owner with its
   own envelope, loss budget and routing table. The gate refuses if none exists.
5. Edge. Re-run the 3g edge computation as a registered run (G27) with the Alpaca fee
   row (XSP fees of AL-23). NEGATIVE blocks the move. NO_EVIDENCE allows only the
   measurement stage, with the Alpaca Mandate's own loss budget.
6. Floor. Recompute the OD-47 account floor with Alpaca fees. If the floor differs
   from the settled one, stop and ask the owner; do not set a value.
7. Manifest. The promoted manifest names the alpaca-orders-live and
   alpaca-read-live digests (G31). A move refers to a manifest that has them and
   whose Step 7d dwell record shows the D47 dwell passed (5 trading days on paper,
   zero reconciliation breaks). A manifest without that dwell record is refused.
8. Funding. The gate reads the live account's equity and refuses if it is below the
   floor. The account is in USD; compare in the floor's currency with the FX rate,
   its source and time recorded (G1). The record holds PASS or FAIL only, never the
   amount.
9. Standing checks. At the move, executor-live re-reads the live account's option
   level (3 or more, AL-3), XSP tradability and the block flags of 17a, and refuses
   if any differs from VENUE_ELIGIBILITY. It refuses if the OA-7 and OA-8 item of
   VENUE_PROMOTION_EVIDENCE is FAIL, if the device registry (section 4.14) holds fewer
   than two enrolled signing credentials on two devices (OA-16), if IBKR live had a
   reconciliation break during the evidence window, or if the live order meter's
   calendar-month daily average is at or above its limit. It reads the last three
   from its own database only.
10. AUTOMATIC at Alpaca is out of scope. The rule settled in Step 13c applies later,
   on Alpaca's own trades.

Tests: the gate with each evidence item missing in turn, and with each count one
below its threshold; a test that the evidence items equal the 17H-evidence list,
item for item; the hold and its cancel from one tap; a narrowing applied without a
hold; the edge verdicts (EDGE, NO_EVIDENCE, NEGATIVE); a move at AUTOMATIC refused; a
missing Alpaca Mandate refused; a manifest without the Alpaca digests refused; a
manifest without a passed D47 dwell record refused; equity
below the floor in another currency, with the FX rate recorded and no amount in the
record; an option level, XSP flag or block flag changed since VENUE_ELIGIBILITY; one
signing credential only; an IBKR live break in the window; a paper evidence hash in
the signed move that does not match; a test that executor-live holds no
granivan_paper role. CI calls no vendor.

Deliver per the Definition of done. This step is Significant and live-affecting (it
changes the Executor's ladder check). Rollback plan: redeploy the previous promoted
manifest; no Alpaca strategy is LIVE until 17H-evidence closes. Add a risk note.
```

**Hardening.**

- [ ] Every evidence item is counted from the journal or the ledger, never typed in.
- [ ] A move without VENUE_PROMOTION_EVIDENCE is refused with VENUE_EVIDENCE_MISSING.
- [ ] A move to LIVE never stores more than APPROVE_EACH.
- [ ] The widening hold runs and can be cancelled from one tap; a narrowing is not held.
- [ ] A NEGATIVE edge verdict at Alpaca fees blocks the move.
- [ ] A missing Alpaca Mandate, a manifest without the Alpaca digests, or a manifest without a passed D47 dwell record blocks the move.
- [ ] Equity below the floor blocks the move, the comparison records its FX rate, and no record holds the amount.
- [ ] The edge run is registered (G27).
- [ ] The evidence record's thresholds equal 17H-evidence's criteria, item for item.
- [ ] executor-live never opens the paper database; the evidence reaches it only through a signed or promoted object.
- [ ] A changed option level, XSP flag or block flag since VENUE_ELIGIBILITY blocks the move.
- [ ] Fewer than two enrolled signing credentials, an IBKR live break in the window, or a live meter at its limit blocks the move, each read by executor-live from its own database.
- [ ] OA-7 and OA-8 not recorded as covering Alpaca Securities blocks the move.

**Exit.** The gate refuses every incomplete case on paper, and the evidence record is
computed daily for (alpaca, strategy).

### Step 17H-review — Hardening review of Phase 17

**Goal.** Attack the Alpaca order path, its expiry handling and the routing rules on
paper and in the fake broker, and fix what breaks before any Alpaca evidence is
collected. Set the buying-power mismatch tolerance from paper data.

**Depends on.** 17c2. **Change class.** Significant and live-affecting (fixes touch
the Validator, the Executor and the reconciler, which also serve IBKR live). **Blocks.** 17H-evidence.

```text
You are implementing Step 17H-review of the granivan roadmap: Hardening review of
Phase 17.

Read first: docs/roadmap/phases/phase-17-alpaca-live.md (every step's hardening
list), docs/roadmap/02-architecture.md sections 5, 6 and 13, the implementation notes
of 17a to 17c2, and docs/hardening/phase-13.md.

Before you change anything, check that 17a, 17a2, 17b, 17c and 17c2 are merged and
deployed on paper on one manifest. If one differs, stop and report the difference.
Do not build around it.

Part 1, adversarial review. For each step, read the code against its hardening list
and try to break each item. Look in particular for: a path where an exit runs the
entry margin gate; a path where Alpaca polling or a 429 is read as "order absent"; an
account check that a missing field passes; a paper order counted in the live meter;
a market order reachable by any branch; a structure that can be exited at the other
venue. Each finding is fixed in this pull request with a test, or written in the
report with an owner decision.

Part 2, drills. Run every drill below on Alpaca paper or the fake broker, as stated,
with the exact manifest. Record what happened, the states set and the PAGEs sent.

Part 3, report. Write docs/hardening/phase-17.md: findings, fixes, drill results, the
measured buying-power differences on paper (every comparable difference in cents,
with its count and its largest value), and anything left open. Every difference
must be explained by a named cause (rounding, a fee, a mark), or it is a finding in
our margin arithmetic and is fixed before any tolerance is set. Propose
alpaca_bp_mismatch_tolerance from the explained differences only, never above the
template of USD 1.00 without the owner's decision in this report. The value takes
effect only as a policy key in the owner-signed Alpaca Mandate (17a2); a raise is a
held widening. OD-14 asks for zero mismatches, so the report states the value and
why a difference inside it is not a mismatch.

Order path rules hold during every drill: limit orders only (G5); one sender; seal
before send (G6); UNKNOWN never retried (G7); status only on broker evidence (G8);
exits never blocked by entry gates (G11); one working exit per structure (G38); new
risk fails closed; only the owner sets HALTED.

Tests: every fix carries a test. Money-path tests that flake are fixed, never
quarantined (G51). CI calls no vendor.

Deliver per the Definition of done. This step is Significant and live-affecting (it
changes order-path components). A fix reaches live only through a promoted manifest
after the D47 dwell (G31). Each fix pull request carries a rollback plan and a risk
note.
```

**Drills.**

The outline asks for the expiry and liquidation drills on paper. The expiry drill runs
on Alpaca paper. Alpaca paper cannot be made to auto-liquidate on demand without
breaking the close-by rule of 17b, so the liquidation drill runs on the fake broker's
alpaca personality; if Alpaca paper does liquidate or post an admin order during the
review, record it as a paper result as well.

- Fake broker: auto-liquidation at 15:45 ET on expiry day cancels our working close; expect REDUCING, FROZEN, PAGE, and no resend of the exit.
- Paper: an expiry-week structure is held to the two-day line; expect the EXPIRY_RULE exit and the 15-minute PAGEs if it does not fill.
- Fake broker, and paper too if an assignment happens during the review: an assignment NTA arrives the next day; expect the reconciler to block the next entry until it is matched.
- Fake broker: assignment lock; expect REDUCING, FROZEN, PAGE and the support runbook step, with our exits refused by the broker and not retried as new risk.
- Fake broker: an injected buying-power mismatch above tolerance; expect ALPACA_BP_MISMATCH, REDUCING on Alpaca only.
- A live key in a paper service and a paper key in a live service; expect both to refuse to start.
- A response naming another account; expect the call to fail, the client to latch, REDUCING, FROZEN on every structure at that account, and a PAGE naming the close-by-hand routine.
- Alpaca down mid-cycle; expect no entry failover and IBKR entries and exits to continue.
- Routing: a ticket handed to the wrong order service; an owner order with no venue; a CROSS_VENUE_OVERLAP entry; expect refusals.
- The order meter near its limit with orders at both venues and paper traffic on top; expect the live entry refused and exits sent.
- OPRA feed lapse at Alpaca. Alpaca's VenueQuote comes from the same OPRA feed, so it lapses too. Expect quotes to turn indicative, entries refused DATA_NOT_DECISION_GRADE, no Alpaca exit priced from indicative data (DV-13): a due exit is refused EXIT_NO_VENUE_QUOTE with a PAGE, and the resting profit-take stays. IBKR entries and exits are unaffected.
- An intraday margin call flag; expect REDUCING and PAGE.
- A promotion with one evidence item missing; expect VENUE_EVIDENCE_MISSING. A complete one; expect the hold, then cancel it from the session.
- kill -9 of executor-paper between Alpaca's accept and the journal update; expect UNKNOWN, no resend, and resolution by the reconciler.
- A 429 during the auto-liquidation watch; expect no false RECONCILED_ABSENT.
- Fake broker: the profit-take fills while an EXPIRY_RULE exit waits for its cancel confirmation; expect the exit to end, the position flat and never reversed, and one working exit at every moment (G38).
- Fake broker: a lookup by client order id returns 404 for 20 s after an accepted order, then the order; expect it never to reach RECONCILED_ABSENT and no resend.
- Fake broker: an order with source `admin` on a day that is not near expiry; expect REDUCING, FROZEN, PAGE.
- An Alpaca entry with the Alpaca fee row removed; expect the entry refused and no fallback to the IBKR row or to zero.
- An Alpaca exit offered only an IBKR VenueQuote; expect a refusal and a PAGE, never an Alpaca order priced from IBKR data.

**Exit.** docs/hardening/phase-17.md is merged, every drill passed or its fix is
merged and re-run, and the tolerance is in the owner-signed Alpaca Mandate.

### Step 17H-evidence — Operational evidence of Phase 17

**Goal.** Run the exact digests to be promoted on Alpaca paper long enough to show
the guards working in real sessions, including one expiry escalation, and record the
evidence the 17c2 gate reads. IBKR live keeps running unchanged meanwhile.

**Depends on.** 17H-review. **Change class.** Standard (operation and records, no
code change). **Must close before.** The owner's signed move of (alpaca, strategy) to
LIVE.

```text
You are implementing Step 17H-evidence of the granivan roadmap: Operational evidence
of Phase 17.

Read first: docs/hardening/phase-17.md, the 17c2 gate code, the D47 dwell rule, and
docs/roadmap/02-architecture.md section 13.

Before you change anything, check that the manifest to be promoted is the one
deployed on paper and that 17H-review is closed. If one differs, stop and report the
difference. Do not build around it.

This step changes no code. A merge to any component it observes restarts the window.

Part 1, run. Run the routed strategy on Alpaca paper on the exact digests, at the
measurement settings of its Mandate, while IBKR live continues.

Part 2, check daily. Each trading day, read the journal, the ledger and the
reconciler output. Record breaks, buying-power checks (comparable and not, each
comparable difference in cents), meter counts per venue with paper apart, PAGEs and
the states set. A break, a mismatch, an UNKNOWN order, an order with source
alpaca::auto_liquidate or admin, an order we did not send, a change to
alpaca_bp_mismatch_tolerance, or a PAGE with no known cause stops the window: fix it
in a new step, then start again. Record counts and codes only, never the account
number or a balance.

Part 3, report. Append the evidence to docs/hardening/phase-17.md and close this
step in the way 17R wrote into 17c2 point 1 (the way Step 13a reads a closed
NH-evidence step), so that VENUE_PROMOTION_EVIDENCE can read it. Do not move any strategy to LIVE; that is
the owner's signed command.

Tests: none new. Deliver per the Definition of done. This step is Standard (no code
change).
```

**Operational evidence.**

- At least 10 consecutive trading days on Alpaca paper on the exact digests to promote.
- At least 8 entries and at least 5 completed round trips.
- Zero reconciliation breaks.
- At least 5 comparable buying-power checks and zero ALPACA_BP_MISMATCH.
- Every comparable buying-power difference recorded in cents, with the tolerance unchanged over the whole window.
- Every exit path used at least once on Alpaca paper: profit-take fill, loss exit, time exit, EXPIRY_RULE, owner-signed close and FLATTEN.
- At least one structure taken through the two-day expiry escalation and closed by EXPIRY_RULE before alpaca_expiry_close_by.
- Alpaca paper fills, fees and activities reconciled to the cent (6d2).
- Zero UNKNOWN orders left unresolved, zero orders with source `alpaca::auto_liquidate` or `admin`, zero orders we did not send, zero market orders in the journal.
- At most one working exit per structure at every moment, read from the journal (G38).
- The live order meter's calendar-month daily average stays below its limit, with paper excluded.
- IBKR live keeps zero breaks and its own meter counts over the same days.

**Exit.** The evidence is in docs/hardening/phase-17.md, the record is closed, and
VENUE_PROMOTION_EVIDENCE for (alpaca, strategy) is complete.
