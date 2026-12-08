# granivan — decisions

This file is the single source for what the owner has decided, what is still open,
and what only the owner can do. Every phase file points here by id (`D12`, `OD-07`,
`OA-3`). A prompt never restates a decision; it cites the id.

- **D** = decided by the owner in a grilling round. Changing one is a new decision
  with a new id that names the one it amends.
- **OD** = open decision. Each has options, a recommended default and the step that
  cannot start until it is settled. A step may proceed on the default only where the
  table says "default may ship".
- **OA** = owner action: something no session can do (a broker setting, a written
  question to a vendor, a contract, money).

Dates are 2026-12-07 and 2026-12-08 unless stated.

## 1. Decided (D1–D40)

### Product and scope

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D1 | My money first, a product later | Single operator. No tenancy machinery. Clean seams only: `account_id` on every row, no global singletons, no hard-coded account. |
| D2 | End state: automatic inside hard limits | Reached by a ladder: paper → the owner approves each trade → automatic inside an envelope. |
| D3 | Strategy families: defined-risk spreads, the wheel, later 0DTE index | No undefined risk, ever. A naked short option is a refused order, not a setting. |
| D6 | First live stage capital: USD 5k–25k | The envelope must work at the low end (see D37). |
| D10 | 0DTE: models choose, code manages exits | A late phase. Exits are deterministic code. |
| D32 | First live strategy: index spreads on XSP | Defined-risk verticals and iron condors, cash-settled, European, 21–45 DTE, in session windows. |
| D33 | Rules trade, models shadow | A rules-only twin of every strategy is what trades. Models run in shadow on the same snapshots, are recorded and scored, and take over selection only after a pre-registered test shows they add value. They lose it again if they stop. |

### Stack, hosting, operations

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D4 | TypeScript core plus a Python quant sidecar | Engine, ledger, journal, API and web desk in TypeScript (ported from inflect-compliance where it fits). Pricing, Greeks, backtests and broker adapters in Python. |
| D14 / D17 | Hosted on a machine I own: an Apple Silicon Mac | Docker stack, IB Gateway, local models. No cloud runtime. |
| D18 | Reachable only over a private mesh VPN | No public address. No port forwarding. |
| D15 | Running budget about USD 150–600 a month | OPRA through the broker, one historical options data subscription, model calls, nightly evaluations. |
| D16 | Merge every green pull request | Same rule as inflect-compliance, money paths included. A significant change still carries a rollback plan and a risk assessment. |
| D19 | Paper soak, then I promote | Merging is automatic. The live Executor runs only a release the owner promoted (Face ID tap). |
| D24 | Paper soak: 4–6 weeks, zero reconciliation breaks | Metric gates on top. The soak proves plumbing and reconciliation, not edge. |
| D27 | Walking skeleton first | A dumb end-to-end loop trades paper early. Later phases thicken it. Every hardening sub-phase carries criteria that can only be met by running the system. |
| D36 | Automatic HALT, manual FLATTEN | HALT (no new risk; exits continue) fires on any limit breach, stale data, reconciliation break or model outage. FLATTEN is the owner's act only, with a second confirmation, worked with limit prices. |
| D38 | The structure is the stop (amends D20) | Only defined-risk structures, so the worst case is fixed at entry and sized by the envelope. A GTC limit order to take profit rests at the broker. Stop-loss and time exits need granivan alive; an external heartbeat pages the owner when it is not. IBKR combo stops are tested on paper and added if they work. No cloud watchdog, no standby machine. |

D20 ("broker-side exits plus external heartbeat") stands as amended by D38: Alpaca has
no resting stop for a multi-leg order and IBKR's combo stops are unconfirmed.

### Brokers and data

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D5 | Accounts exist: IBKR live with options, Alpaca live with options | Both are real. Neither is touched before the ladder allows it. |
| D29 | IBKR route: our own MCP server on the TWS API | `ib_async` plus IB Gateway. Models get read-only tools. Orders go only through the deterministic Executor with a Validator-signed ticket. IBKR's official MCP server stays out of the order path. |
| D30 | Alpaca route: our own adapter, same contract | `alpaca-py` REST plus the `trade_updates` stream, behind our own broker MCP server. Alpaca's official MCP server is mounted read-only for data and news. |
| D31 | Alpaca paper first, IBKR primary | The walking skeleton trades Alpaca paper. IBKR is the primary live venue. Alpaca is the second venue and a second data source. |
| D35 | ThetaData Standard plus our own tape | About USD 80 a month. Our own recorded tape starts on day one. See OD-03: index history is a separate product. |
| D39 | IBKR data is for trading only | Training, backtests and the recorded tape use ThetaData and Alpaca's OPRA feed. IBKR quotes only price and place orders at IBKR. Models receive derived, non-identifying features. A written question goes to IBKR in parallel (OA-3). |

### Models and the library

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D7 | Jev: active key, already called | No procurement step. |
| D8 | Library content | Purchased trading books, papers and open research, my own rules and history, broker and exchange rulebooks. |
| D9 | System 1 authority: veto and route only | Jev never approves an order alone. |
| D21 | "Fine-tuned on the library" = retrieval + fitted layers + a trained local System 1 | Neither Claude nor Jev can be fine-tuned, and both vendors forbid training a model to imitate their output. The fitted layers are rules, thresholds and calibration. The local System 1 is an open-weights encoder trained on the Mac, in shadow until it passes the same gate. |
| D22 | Jev down: no new risk; exits continue | Deterministic rules and Claude carry exits. Resume when a canary passes. |
| D23 | Labels come from rules, from me and from outcomes | Claude drafts evaluation cases only; the owner approves each. |
| D25 | Mandate design | Automatic mode = the owner pre-approves a written mandate (a frozen strategy version plus the hard envelope). Models only select among code-generated candidates inside it. The owner carries the reading of Anthropic's usage policy; the worst case (API suspended mid-position) must be survivable. |
| D26 | Claude tiers by job | Observer triage: Haiku 5.5. Analyzer: Opus 5.5. Validator reviewer: a different model (Sonnet 5.5; Fable 5.2 for large entries). Recorder: nightly on Opus 5.5 through the Batch API. A pin changes only with an evaluation record. |
| D28 | Egress: derived, non-identifying states only | No account numbers, names or credentials reach a model vendor. Sizes and P&L leave as fractions or buckets. An egress scanner enforces it. |
| D40 | Layer shelves: I assign, System 1 suggests | On upload Jev proposes layer shelves and topic tags; the owner confirms. A document can sit on several shelves. No layer retrieves from it until confirmed. Broker and exchange rulebooks go to the Validator shelf as rules, not opinion. |

### Risk

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D11 | Loop trigger: session windows plus risk events | No tick-driven loop. |
| D34 | Conservative envelope | Max loss per trade 0.5% of net liquidation value. Daily loss halt 1.5%. Total open risk 6%. Halt at 10% drawdown from peak. At most 4 open structures. |
| D37 | One-lot floor at 2% | 0.5% stays the rule. A single contract of the narrowest spread is always allowed if its maximum loss is under 2% of net liquidation value. The daily-loss and open-risk limits still apply. |

### Operator interface

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D12 | Port the inflect UI into a full trading desk, web and iOS | The UI is in scope. |
| D13 | iOS is a native SwiftUI client | A second codebase on the same API. The web desk is ported from the inflect UI. |

## 2. Open decisions (OD)

"Decide by" names the first step that needs the answer. "Default may ship" means a
step may be built on the recommended default and changed later without a rewrite.

### Core loop and safety

| Id | Question | Options | Recommended default | Decide by | Default may ship |
| --- | --- | --- | --- | --- | --- |
| OD-01 | Does the Executor layer get models at all? | (a) an execution *supervisor* beside the sender: System 1 and System 2 may only ask for a working entry order to be cancelled or for a HALT; (b) no model near execution | (a). The sender itself never calls a model. | Step 11e | yes |
| OD-06 | What does an order with an UNKNOWN outcome block? | (a) the whole account; (b) that underlying; (c) that structure | (a) while at most 4 structures are open | Step 1e | yes |
| OD-07 | Where does HALT live? | (a) a database row read on every send, unreadable = HALT, plus a sentinel file the owner can drop; (b) database only | (a) | Step 1g | yes |
| OD-08 | How long is an approval ticket valid? | 60 s / 120 s / 10 min | 120 s, single use, bound to the snapshot hash | Step 1d | yes |
| OD-31 | Session windows | (a) two entry windows a day plus a position check every 5 minutes in regular hours; (b) one window; (c) owner-defined per strategy | (a): 10:15 and 14:30 New York time | Step 1g | yes |
| OD-05 | Do Greek limits join the envelope? | (a) hard limits now; (b) shadow during paper, then set from observed values; (c) never | (b) | Step 4b | yes |
| OD-38 | What moves live stage 1 from approve-each to automatic? | (a) 20 consecutive approved trades with no override and no reconciliation break; (b) time only; (c) owner's call with a report | (a), and the owner signs the mandate | Step 13c | no |

### Strategy, pricing, evaluation

| Id | Question | Options | Recommended default | Decide by | Default may ship |
| --- | --- | --- | --- | --- | --- |
| OD-02 | What is the backtester built on? | (a) our own thin options simulator in the sidecar that calls the same Validator rules; (b) nautilus_trader; (c) LEAN | (a). Two implementations of the limits drift apart. | Step 3d | no |
| OD-03 | Where does SPX history for XSP backtests come from? | (a) a forward implied by put-call parity from option quotes; (b) ThetaData's index tier; (c) both, one checking the other | (a), plus (b) if its price is small (OA-6) | Step 2c | yes |
| OD-04 | Pricing library | (a) vollib Black-76 on a parity forward for XSP now, QuantLib for the wheel; (b) QuantLib everywhere | (a) | Step 3a | yes |
| OD-41 | Exit rules for XSP credit spreads | take profit at 50% of credit; close at 21 → 7 DTE boundary; loss exit at 2× credit | as listed, then tuned only through a pre-registered backtest | Step 3c | yes |
| OD-16 | Unit of evidence for model authority (D33) | (a) realised trades; (b) candidate-level paired comparison against the rules twin on the same snapshot, scored on settled outcomes; (c) both | (c), with (b) pre-registered as primary | Step 6f | no |
| OD-17 | May a model layer be backtested? | (a) never for an authority decision, only forward after its training cutoff; (b) historical replay for debugging only | both: (a) for authority, (b) for plumbing | Step 6f | yes |
| OD-37 | Thresholds of the promotion test | written into the pre-registration | set in Step 15a from the shadow data collected so far | Step 15a | no |
| OD-19 | Where is the tamper-evidence anchor? | (a) none; (b) a git push; (c) an RFC 3161 timestamp over a daily Merkle root | (c). Only a hash leaves the Mac. | Step 6a | yes |
| OD-39 | FX and tax records | European Central Bank reference rate per trade date; lots matched first-in first-out | as listed until OA-8 answers | Step 6d | yes |

### Brokers and data

| Id | Question | Options | Recommended default | Decide by | Default may ship |
| --- | --- | --- | --- | --- | --- |
| OD-09 | IB Gateway channel under ib_async 3.x | (a) latest, pinned by digest; (b) stable | (a). Stable is below the minimum ib_async 3.x needs. | Step 5a | yes |
| OD-10 | A second IBKR username for the read-only session | yes / no | yes (OA-2) | Step 5a | no |
| OD-11 | Who answers the weekly IBKR two-factor prompt? | (a) the owner taps, with an alert and a HALT until done; (b) time-based code automation | (a) | Step 5a | yes |
| OD-12 | Automate option exercise? | never / only when it reduces risk | never | Step 5d | yes |
| OD-13 | Alpaca data plan for the walking skeleton | (a) free plan, snapshots flagged not decision-grade; (b) pay for OPRA now | (a) | Step 1b | yes |
| OD-14 | Alpaca has no margin preview: what gates an Alpaca order? | (a) the documented universal-spread maximum loss plus a fresh buying-power read; (b) no Alpaca live trading | (a), live only after a paper soak with zero buying-power mismatches | Step 17a | yes |
| OD-15 | Which venue and underlyings run the wheel? | (a) IBKR, single US stocks only; (b) wait for IBKR's answer on assigned ETF shares | (a) | Step 16a | no |
| OD-30 | News scope at first | (a) risk-event flags only; (b) full news through the untrusted path | (a) | Step 2e | yes |

### Models and the library

| Id | Question | Options | Recommended default | Decide by | Default may ship |
| --- | --- | --- | --- | --- | --- |
| OD-28 | When may a System 1 probability gate anything? | minimum count, maximum calibration error on the latest out-of-time window, and an abstain band | all three, rechecked nightly | Step 10d | yes |
| OD-29 | Analyzer roles in version 1 | (a) one Analyzer plus one reviewer; (b) analyst debate roles | (a) | Step 11c | yes |
| OD-42 | Claude call shape | (a) two calls: an evidence call with citations, then a decision call with structured output; (b) one call | (a) | Step 11b | yes |
| OD-18 | May lessons and memory change behaviour? | (a) off until a poisoning test covers it; then Analyzer only, after owner review; never the Validator | (a) | Step 14e | yes |
| OD-20 | Trace viewer for model calls | (a) none, the desk shows them; (b) Langfuse on the private network | (a) | Step 11f | yes |
| OD-21 | Library store | (a) Postgres with pgvector and BM25; (b) an embedded store per layer | (a) | Step 12a | yes |
| OD-22 | PDF parser | (a) docling; (b) the winner of a bake-off on the owner's own worst pages | (a) to start, (b) decides | Step 12b | yes |
| OD-23 | May purchased books go to a hosted parser or to Claude page vision? | (a) local only; (b) per document, with owner approval | (a), with (b) as the exception | Step 12b | yes |
| OD-24 | Scanned books | (a) from day one; (b) after the bake-off | (b) | Step 12b | yes |
| OD-25 | Who approves a rule extracted from a rulebook? | the owner, one rule at a time; first scope: XSP spread rules from IBKR and Cboe documents | as listed | Step 12f | no |
| OD-26 | When does the trained local System 1 start? | (a) on a date; (b) when the label counts exist | (b) | Step 14c | yes |
| OD-27 | May Jev probabilities be features in a model fitted to realised outcomes? | (a) yes, shadow only, after TypeSafe confirms in writing; (b) no | (a) (OA-5) | Step 14b | no |

### Interface and operations

| Id | Question | Options | Recommended default | Decide by | Default may ship |
| --- | --- | --- | --- | --- | --- |
| OD-32 | Container runtime on the Mac | set from `01-facts.md`, section "Mac host" | see that section | Step 0a | yes |
| OD-33 | How does a release reach a Mac that is only on a VPN? | (a) the Mac pulls signed releases; (b) a self-hosted runner on the Mac | (a). The machine that holds broker credentials runs no code pushed to it. | Step 7d | no |
| OD-34 | iOS distribution | (a) Apple Developer Program, internal TestFlight; (b) free provisioning | (a) (OA-9) | Step 9a | no |
| OD-35 | Web price charts | set from `01-facts.md`, section "Desk UI" | see that section | Step 8c | yes |
| OD-36 | Shared types between the API and Swift | (a) OpenAPI generated from the Zod schemas, Swift client generated from it; (b) hand-written Swift models | (a) | Step 8a | yes |
| OD-40 | The product, later | Offering automatic trading to other people is portfolio management and needs a licence. Every data plan is personal-use. IBKR, TypeSafe and Anthropic terms all change. | No product work before Phase 19's gate | Phase 19 | n/a |

## 3. Owner actions (OA)

| Id | Action | Needed by | Why |
| --- | --- | --- | --- |
| OA-1 | Read your IBKR statement and settings: carrying entity, margin or cash, option level, market-data subscriptions (OPRA, and the subscription that carries the SPX and XSP index quote) | Step 5a | Level 3 and the right account type decide whether XSP spreads are accepted. |
| OA-2 | Create a second IBKR username with the read-only API setting, and note the paper credentials | Step 5a | One session per username. The observer and the order path must not evict each other. |
| OA-3 | Send IBKR the written question on market-data terms (use with Jev and Claude through the API; local training) and complete the API user activity certification when asked | Step 5a | D39 assumes the cautious reading until IBKR answers. |
| OA-4 | Ask Alpaca: can index options (XSP) be enabled on a self-directed Trading API account; what happens on assignment into a US ETF for an EU resident | Step 17a | Decides Alpaca's live role. |
| OA-5 | Ask TypeSafe in writing: Jev answers as features in an outcome-labelled model (MCA 2.3(b)); version pinning; rate limits | Step 14b | OD-27. |
| OA-6 | Ask ThetaData: XSP and SPX coverage, the index tier's price, whether local model training on the data is personal use | Step 2c | OD-03 and D35. |
| OA-7 | Bulgarian counsel: the own-account exemption for a natural person and for a company; what "product later" would need | Before Phase 13 | D1. |
| OA-8 | Tax adviser: treatment of premium, cash settlement and assignment; the FX source; reporting duties | Before Phase 13 | OD-39. |
| OA-9 | Enrol in the Apple Developer Program | Step 9a | Push notifications and TestFlight. |
| OA-10 | Hardware: the Mac (memory per `01-facts.md`), a UPS, an account at a heartbeat service | Step 7a | D38. |
| OA-11 | Fund the IBKR account for live stage 1 | Step 13b | D37 works from about USD 4k; more capital leaves more room under the 6% open-risk cap. |
| OA-12 | Keep your accounts personal and under 390 option orders a day on average | always | Above that, or in a company's name, or run for others, exchange data fees and the customer class change. |
