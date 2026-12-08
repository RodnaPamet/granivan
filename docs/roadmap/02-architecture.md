# granivan — architecture and global rules

This is the design every phase builds toward. It says what the parts are, what each
may and may not do, and the rules that bind every step. The phase files say how and in
what order. Decisions are cited by id from `00-decisions.md`; facts from `01-facts.md`.

## 1. What granivan is

An options trading agent for one owner. It trades defined-risk option structures
through Interactive Brokers and Alpaca, on paper first and then with real money. It
runs on the owner's Apple Silicon Mac, reachable only over a private VPN, with a web
desk and a native iOS client.

One decision is one pass through five layers:

```
 trigger (session window or risk event)
   │
   ▼
 OBSERVER ── builds a content-addressed snapshot: quotes, chain, account, positions, calendar, events
   │
   ▼
 ANALYZER ── code generates candidate structures; the rules twin picks one (or "no trade");
   │          models pick too, in shadow, until they earn authority
   ▼
 VALIDATOR ─ checks the proposal independently: arithmetic, envelope, mandate, broker preview,
   │          System 1 veto, different-model review. Signs a single-use ticket, or records the rejection.
   ▼
 EXECUTOR ── deterministic. Verifies the ticket, journals, sends one order, supervises it, reconciles.
   │
   ▼
 RECORDER ── hash-chained ledger of what was seen, proposed, validated, sent and what happened,
              for rejected proposals and no-trade cycles too. Supports replay.
```

The validation is computed independently of the model's explanation. The Validator
never reads the Analyzer's rationale.

## 2. Principles

1. **The model proposes; code disposes.** No model output is an order. A model picks a
   candidate id from a list that code generated, or answers a typed question. Sizes,
   prices and legs come from code.
2. **Rules trade; models shadow (D33).** A rules-only twin of every strategy is what
   trades. Models run beside it on the same snapshots and earn authority by a
   pre-registered test.
3. **Fail closed for new risk. Never block risk reduction.** A missing reading, an
   exception or a model outage means no new risk. Exits continue. A multi-leg exit is
   worked as a combination, because closing one leg can leave a naked short.
4. **Unknown is a state.** An order whose outcome is unknown is UNKNOWN until the
   broker's own records say otherwise. It is never retried and never guessed. Null is
   not zero. Stale is not fresh. Indicative is not a quote.
5. **Seal before send.** The decision record is hashed and written before the Executor
   may send.
6. **One sender.** Exactly one process can write to a broker. It holds the broker
   write credentials and only the public half of the Validator's signing key.
7. **Everything replays.** A snapshot is the exact bytes a layer saw, addressed by
   their hash. Deterministic layers give the same output for the same input. Model
   outputs are recorded and replayed from the record.
8. **Evidence before authority.** Two ladders, one for execution and one for models.
   Widening is one rung at a time with a dwell. Narrowing is instant.
9. **Zero is never complete.** An empty chain, an empty position list from a broker
   that did not answer, or a scan that read nothing is a failure, not a clean result.
10. **Nothing identifying leaves the Mac (D28, D39).** Models get derived,
    non-identifying states. IBKR data prices and places orders at IBKR and goes nowhere
    else.

## 3. Processes and zones

Everything runs in containers on the Mac, on private container networks. A zone is a
set of processes with the same secrets and the same network reach. A process never
holds a secret from another zone.

| Zone | Process | Language | Holds | May reach |
| --- | --- | --- | --- | --- |
| DESK | `desk` — view API and web desk | TypeScript (Next.js) | session keys | database (its own role), `gate` commands |
| BRAIN | `worker` — runs cycles: Observer, Analyzer, Recorder steps, execution supervisor | TypeScript | model keys (Anthropic, Jev) | database, broker **read** services, `quant`, `library`, model vendors through the egress proxy |
| GATE | `validator` — rules, preview, veto, review, signing | TypeScript | the ticket **signing** key; its own model keys | database, broker **read** services, `quant`, model vendors through the egress proxy |
| VAULT | `executor` — the only sender | TypeScript | broker **write** credentials; the ticket **public** key | database, broker **order** services. No model vendor. No general internet. |
| VENUE | `ibkr-read`, `ibkr-orders`, `alpaca-read`, `alpaca-orders`, `ibgw-paper`, `ibgw-live` | Python (`ib_async`, `alpaca-py`) | broker sessions | the brokers only |
| QUANT | `quant` — pricing, Greeks, candidate arithmetic, simulator, statistics | Python | nothing | nothing (pure compute) |
| DATA | `collector` — feeds and the tape | Python | data-vendor keys | data vendors only |
| LIB | `library` — parser, embeddings, reranker, local System 1 | Python | nothing | nothing (models are pre-downloaded) |
| OPS | `egress-proxy`, `updater`, `heartbeat`, Postgres, Redis | — | release-verification key | the allowlisted hosts; the heartbeat service |

Rules that follow from the table:

- The **order services** are MCP servers that accept exactly one client: the
  Executor. The **read services** are MCP servers with read-only tools; models reach a
  broker only through them. Every broker tool is classified read or write in a
  default-deny table, and the server refuses to start if a tool appears that the table
  does not list.
- The Validator makes its **own** System 1 and System 2 calls, from its own zone, on
  the sealed proposal and the snapshot. It does not accept a model verdict computed in
  BRAIN.
- The Executor layer has two parts (OD-01). The **sender** lives in VAULT and never
  calls a model. The **execution supervisor** lives in BRAIN: its System 1 and System 2
  may only ask for a working *entry* order to be cancelled, or for a HALT. Code checks
  that the request reduces risk before it is honoured.
- Each database role can write only its own tables. The ledger tables are
  append-only for every role.

## 4. Data contracts

Every object below is a versioned schema (Zod in TypeScript, the same JSON Schema in
Python and Swift), serialised as RFC 8785 canonical JSON and identified by the SHA-256
of those bytes.

| Object | Written by | What it holds |
| --- | --- | --- |
| **Snapshot** | Observer | Account state (derived), positions, open orders, underlying, chain slices, forward and volatility summary, calendar and settlement facts, risk-event flags. Every field carries source, feed, event time, receipt time and a quality state (`ok`, `stale`, `unavailable`, `indicative`). A `decision_grade` flag is false if any required field is not `ok`. |
| **CandidateSet** | Analyzer (code, in `quant`) | Structures a strategy version may trade on this snapshot. Each candidate: legs with full contract identity (underlying, expiry, strike, right, **multiplier**, style, settlement; the broker's contract id), ratio, side, net price bounds, maximum loss, maximum profit, break-evens, Greeks. Candidate ids are deterministic. |
| **Proposal** | Analyzer | The rules twin's choice (always present), each model's choice and authority at the time, the selected candidate id or `NO_TRADE`, the strategy version, and references to the snapshot fields and library chunks cited. No free-text field is read by any later layer. |
| **Verdict** | Validator | Every check that ran, each with a stable reason code and the numbers it used; the broker preview; the System 1 veto; the reviewer's verdict; the decision. A rejection is a Verdict too. |
| **Ticket** | Validator | An Ed25519 signature over the hash of: account, venue, mode (paper or live), every leg's contract identity, ratio, side and position intent, quantity, the net limit and the worst acceptable price, time in force, the strategy instance, the Proposal hash, the Snapshot hash, the mandate version, an expiry (OD-08) and a nonce. Single use: the nonce is consumed in the same database transaction that reserves the journal entry. |
| **Journal entry** | Executor | One order's life. States: `RESERVED → SEND_ATTEMPTED → ACKNOWLEDGED → PARTIALLY_FILLED → FILLED / CANCELLED / REJECTED / EXPIRED`, and `UNKNOWN → RECONCILED_PRESENT / RECONCILED_ABSENT`. Only evidence from the broker moves a state. The client order id is minted and journalled before the send. |
| **Ledger record** | Recorder | Append-only, each record hashing the one before it. Holds every object above, fills, settlements, HALT changes, ladder moves, mandate versions, owner actions and a reference to every model call. A daily Merkle root is timestamped outside the Mac (OD-19). |
| **Mandate** | Owner | Signed, frozen data: strategy versions allowed, universe, structures, DTE band, venues, session windows, the envelope numbers (D34, D37), an expiry, and the hash of the previous version. A new version may only tighten without a fresh owner signature. |

## 5. The two ladders, and trading state

**Execution mode**, per venue and strategy:
`DISABLED → DRY_RUN → PAPER → APPROVE_EACH → AUTOMATIC`

- `DRY_RUN` runs the whole cycle and builds the order but constructs no sender.
- `APPROVE_EACH` needs the owner's signed approval (a device key behind Face ID) for
  each entry. Exits do not wait for the owner.
- `AUTOMATIC` acts inside the signed mandate (D25).

**Model authority**, per layer slot and question:
`OFF → SHADOW → VETO → SELECT`

- `SHADOW`: the answer is recorded and scored, and changes nothing.
- `VETO`: the answer can block an entry. It can never cause one. System 1 stops here
  (D9).
- `SELECT`: the model's candidate choice replaces the rules twin's, inside the
  mandate. Only the Analyzer's System 2 can reach it.

Both ladders: one rung per widen; a minimum dwell before the next widen; narrowing is
always allowed and instant; a stored value the code does not recognise reads as the
lowest rung; a source constant caps each ladder as a brake. A live Executor also
refuses to run a release the owner has not promoted (D19).

**Trading state**: `ACTIVE`, `REDUCING` (no new risk; exits continue) or `HALTED`
(nothing is sent except owner-commanded closes). It is stored, sticky across restarts,
and reads as `HALTED` when it cannot be read. HALT is automatic (D36). FLATTEN is an
owner command with a second confirmation and is worked with limit prices.

## 6. The layers in detail

Each layer has its own library shelf, a System 1 slot and a System 2 slot. What a slot
may do is capped per layer.

| Layer | Library shelf | System 1 (Jev: typed `choice`, `noul`, `score`) | System 2 (Claude) | Highest authority |
| --- | --- | --- | --- | --- |
| Observer | Vendor data documentation, calendar and settlement notes, the owner's notes on sources | Is this headline a risk event for this underlying? Is this reading anomalous? | Haiku 5.5 reduces untrusted news to typed fields | Flags and routing only |
| Analyzer | Trading books, papers, the owner's playbook | Regime class, setup quality, candidate pre-rank | Opus 5.5 picks a candidate id and cites its evidence | `SELECT`, inside the mandate |
| Validator | Broker and exchange rulebooks, as owner-reviewed rules; the owner's risk rules | Veto questions on the sealed proposal | A different model (Sonnet 5.5) reviews independently; it never sees the Analyzer's rationale | `VETO` |
| Executor | Broker API and order-handling documents, compiled into reviewed code and configuration. No runtime retrieval. | Supervisor only: should this working entry be cancelled? | Supervisor only: post-trade execution review | Cancel an unfilled entry; raise HALT |
| Recorder | Accounting and tax rules, the journal taxonomy, the owner's review notes | Outcome tags; lesson routing | Opus 5.5, nightly through the Batch API: journal narrative, proposed lessons | Nothing changes behaviour without the owner |

**Observer.** Collectors call vendor SDKs from code, page to completion under one
as-of time, and store the raw response. Decision data never passes through a
third-party MCP server. News is untrusted text: it reaches a model only inside a fenced
envelope, and only typed fields come out.

**Analyzer.** A strategy is a versioned, pure function from a Snapshot to a
CandidateSet, plus a rules-only selection rule and exit rules. Its version hash covers
code, parameters, prompts, model ids and the library snapshot. Any change starts a new
cohort.

**Validator.** In order: schema; structure arithmetic recomputed from the legs (never
taken from the proposal); mandate; envelope with in-flight reservations; market-data
fitness; calendar and expiry rules; broker preview (IBKR WhatIf on the whole
combination; the documented Alpaca rule, OD-14); System 1 veto; System 2 review; sign.
Every check runs every time and every failure is listed. Margin computed locally is
never the authority.

**Executor.** Verify the ticket; re-read the price and re-derive the limit inside the
ticket's bounds; reserve the journal entry and consume the nonce in one transaction;
send one order (an IBKR BAG combination or an Alpaca `mleg`, never legs); classify the
send (`definitely_unsent`, `may_have_written`, `unknown`); supervise with a bounded
reprice budget that never widens past the ticket; place the resting profit-take (D38);
reconcile on every connect, after every restart and on a timer. A reconciliation break
halts and is never adopted.

**Recorder.** Sealing is a pipeline step, not a tool a model may call. Outcomes,
labels and lessons are new records, never edits. Settlement is a pure function that
returns settled, immature, gap or unsettleable-with-a-reason.

## 7. Models

- **System 1, Jev.** Typed questions only, a pinned model version, one total deadline,
  no retry on a 4xx, and a failed call is an absent answer, not a "no". Answers are
  stored and replays read the store. A probability gates nothing until its calibration
  has been measured out of time (OD-28). Jev down means no new risk (D22).
- **System 2, Claude.** Tiered by job (D26). Two calls where evidence is cited: an
  evidence call with citations, then a decision call with a structured output
  (OD-42). Every request passes the egress guard (D28). Every call is charged against a
  hard daily budget before it is made.
- **Local System 1.** An open-weights encoder trained on the Mac from labels that come
  from rules, the owner and realised outcomes (D21, D23). Never trained to imitate Jev
  or Claude. Shadow only until it passes the same evaluation record.
- **No model call sits on the send path.** The cycle's model calls finish before the
  ticket is signed; the ticket then lives for seconds.

## 8. The library

Upload → antivirus and size checks → parse locally → page-count accounting (index only
on a complete parse) → chunk with per-paragraph page provenance → embed locally →
System 1 suggests shelves → the owner confirms (D40) → retrievable by that layer.

- A citation is `doc:{sha256}/parser:{name@version}/page:{n}/item:{ref}`. A cited
  chunk must have been retrieved in the same cycle.
- Retrieved text is data, never instruction. It is labelled so on every path.
- The library informs; it never decides. A rule that gates an order is extracted with
  its exact quote, reviewed by the owner one rule at a time, and run by a
  deterministic interpreter (OD-25).
- Every document carries the date it became available. Replays and backtests retrieve
  strictly before the as-of time.

## 9. Interface

One versioned view API (`/api/v1`), described by an OpenAPI document generated from
the same schemas, plus a server-sent event stream. The web desk and the SwiftUI client
are both clients of it; neither reads the database. Commands that move money or
authority (approve a trade, promote a release, widen a ladder, sign a mandate, HALT
off, FLATTEN) need a signature from an enrolled device key.

## 10. Repository layout

```
apps/desk            Next.js: view API and web desk
apps/worker          BullMQ worker: cycles, collectors' orchestration, nightly jobs
services/validator   the GATE process
services/executor    the VAULT process
packages/core        schemas, canonical JSON, hashing, ticket, ladders, money and time types
packages/ledger      append-only ledger, chain verification, Merkle roots
packages/ui          design system and primitives ported from inflect-compliance
py/quant             pricing, Greeks, candidates, simulator, statistics
py/broker_ibkr       read service and order service on ib_async
py/broker_alpaca     read service and order service on alpaca-py
py/collector         feed adapters and the tape
py/library           parser, embeddings, reranker, local System 1
ios/Granivan         SwiftUI client
deploy/              compose files, zone networks, egress allowlists, updater
evals/               golden snapshots, injection corpora, parser golden pages
docs/                roadmap, facts, implementation notes, runbooks
```

## 11. Global rules

These bind every step. A prompt points here instead of restating them.

**Money and units**

- G1. Money is integer minor units in code and exact decimals at the boundary. No
  float touches a price, a quantity or P&L.
- G2. The contract multiplier and the full leg identity are part of the type. A
  notional computed as quantity × price without the multiplier does not compile.
- G3. Every time is a UTC instant with an explicit exchange calendar where a session
  matters. No code reads the wall clock directly; a clock is injected.

**Order path**

- G4. No model, no retrieval and no network call to a model vendor on the send path.
- G5. Only limit orders for options. Never a market order for a combination. Never
  leg into or out of a spread.
- G6. Journal before send. The client order id exists in the journal before the
  broker sees it.
- G7. An UNKNOWN outcome is never retried. It blocks new risk (OD-06) until
  reconciliation resolves it from the broker's records.
- G8. A status moves only on broker evidence: an order status, an execution, an
  activity. Never on an error code alone, and never by inference.
- G9. The broker's own preview decides margin and buying power. Local arithmetic is a
  pre-filter.
- G10. A reconciliation break sets HALT. The broker's position is never adopted
  without the owner.
- G11. Exits are never blocked by an entry gate, a HALT or a model outage. A
  multi-leg exit is a combination order.

**Validation**

- G12. Every limit is closed by default. A missing key refuses entries; it never
  falls back to a value in code.
- G13. Every check runs and every failure is recorded, with a stable reason code.
- G14. Maximum loss, quantity and price are recomputed by the Validator from the
  legs. Nothing the proposer states is trusted.
- G15. A risk number has a test with a known worst case and a sign check.

**Data**

- G16. A decision uses only `decision_grade` snapshots. Indicative or delayed data
  can run plumbing and is flagged.
- G17. Every field carries event time and receipt time. A later value is never served
  as of an earlier time.
- G18. An empty result from a source that should have data is a failure.
- G19. IBKR-delivered data never enters a training set, a backtest, the tape or a
  system a third party can reach (D39).

**Models**

- G20. A model sees a snapshot reference resolved by the server, a candidate list and
  retrieved chunks. It never sees an account number, a name or a credential (D28).
- G21. Text from outside (news, PDFs, broker free text, repository files) is
  untrusted data. It is fenced, labelled and scanned before a model reads it, and it
  never becomes an instruction.
- G22. A failed or absent model answer is an incident with its own state. It is never
  read as "hold" or as "no veto".
- G23. A model's authority changes only by the ladder, with an evaluation record.
- G24. No model output is used as a training label for another model. Labels come
  from rules, the owner and outcomes.

**Records**

- G25. The ledger is append-only and hash-chained. If it cannot be written, trading
  halts.
- G26. Rejected proposals and no-trade cycles are recorded as fully as trades.
- G27. Every evaluation is registered before it runs. A result without its trial
  count is not reported.

**Security and operations**

- G28. A secret lives in one zone. Broker write credentials exist only in VAULT. The
  ticket signing key exists only in GATE.
- G29. Every outbound connection goes through the egress proxy with a per-zone
  allowlist. A new host is a reviewed change.
- G30. Nothing is reachable from outside the VPN.
- G31. The live Executor runs only a release whose digest the owner promoted.
- G32. Third-party test suites never run on a host that holds live credentials.
- G33. Copyleft and unlicensed repositories are read for ideas only. No code is
  copied from them. Every dependency is pinned exactly.

**Engineering**

- G34. One step, one pull request, one fresh session. Each prompt is self-contained.
- G35. Structural rules are lint rules or guard tests named for the invariant they
  protect, not for the step that added them.
- G36. A test that only matches source text is not evidence. Ship a test that fails
  when the behaviour regresses.
- G37. `account_id` is on every row that belongs to an account (D1).

## 12. What paper trading proves, and what it does not

| Evidence | Proves | Does not prove |
| --- | --- | --- |
| Unit and property tests | Arithmetic, state machines, refusals | That a broker behaves as documented |
| The fake broker | Crash windows, duplicates, UNKNOWN handling | Real fills |
| Backtest on ThetaData quotes | That a rule had or lacked an edge on history, under a stated fill model | Future edge; fill quality |
| Paper trading | Plumbing, reconciliation, uptime, the daily routine | Fill quality (paper fills are optimistic at both brokers); edge |
| One-lot live | Fill quality, real rejections, real expiry handling | Edge, until the sample is large enough |

No step claims more than its row.

## 13. Step format and definition of done

Every step in a phase file has: **Goal**, **Depends on**, **Change class**, a
**prompt** in a `text` block for a fresh session, a **Hardening** checklist, and an
**Exit** line.

Change classes:

- **Standard.** No money path, no schema migration, no security boundary.
- **Significant.** A schema migration, a new egress path, a security boundary, or any
  change to the Validator, the Executor, the ticket, the journal or the ledger. The
  pull request carries a rollback plan and a risk assessment.
- **Live-affecting.** Anything a live Executor would run. It reaches live only by
  promotion (D19).

Done means:

- one branch, one pull request, green, merged (D16);
- the hardening checklist in the pull-request body, every item ticked beside the test
  or the recorded run that proves it. An item with no proof stays unticked;
- an implementation note in `docs/implementation-notes/<date>-<slug>.md`;
- `CLAUDE.md` updated with any rule the step introduced, so later sessions load it;
- any fact the step measured written into `01-facts.md` with its date;
- any open decision the step settled moved to "Decided" in `00-decisions.md`.

Every phase ends with a **hardening sub-phase**. It has three parts: an adversarial
review of the phase by a fresh session that tries to break it; failure-injection
drills; and **operational evidence** — criteria that can only be met by running the
system for a stated time and recording what happened. Operational evidence is never
ticked from a test.
