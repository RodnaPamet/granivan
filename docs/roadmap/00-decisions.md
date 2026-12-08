# granivan — decisions

This file is the single register of what the owner has decided, what is still open,
and what only the owner can do. Every phase file points here by id (`D12`, `OD-07`,
`OA-3`). A prompt never restates a decision; it cites the id. Facts are cited by
their id in `01-facts.md` (`IB-n`, `AL-n`, `MK-n`, `DV-n`, `RG-n`, `S1-n`, `S2-n`,
`MH-n`, `UI-n`, `DT-n`). Global rules (`G1` to `G52`) are in `02-architecture.md`.

- **D** = decided by the owner in a grilling round. Changing one is a new decision
  with a new id that names the one it amends. The decision text is never rewritten.
- **Build note** = the column "What it means for the build". A build note may be
  amended when a later decision or a ruling changes how the decision is built. An
  amended note ends with "(amended by Dnn)" or "(amended 2026-12-08)".
- **OD** = open decision. Each has options, a recommended default and the step that
  cannot start until it is settled. A step may proceed on the default only where the
  table says "default may ship: yes". A decided OD stays in the table with the
  status "Decided: Dnn" or "Decided by ruling".
- **OA** = owner action: something no session can do (a broker setting, a written
  question to a vendor or an adviser, a contract, money, a device).
- **Step ids** follow the step outline in the phase files (`2c`, `4h`, `5a0`,
  `13H-evidence`). Phase 0 opens with `0-pre`. `NR` is the re-baseline step that opens phase N
  (N ≥ 1). `NH-review` is the hardening review of phase N. `NH-evidence` is its operational
  evidence window.

Dates are 2026-12-07 and 2026-12-08 unless stated.

## 1. Decided (D1 to D52)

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
| D19 | Paper soak, then I promote | Merging is automatic. The live Executor runs only a release the owner promoted. A release is the manifest of live-path image digests (G31). The "Face ID tap" is an owner signature: a passkey assertion from the web desk (the passkey may be synced through the owner's Apple ID) or a Secure Enclave signature from the native iOS app. The zone that acts verifies it (G39). A widening takes effect after the widening hold (OD-63). A manifest is promoted only after the paper dwell of D47. (amended by D47 and D48) |
| D24 | Paper soak: 4–6 weeks, zero reconciliation breaks | Metric gates on top. The soak proves plumbing and reconciliation, not edge. The metric gates are operational only: reconciliation breaks, uptime, decision-grade snapshot rate, slippage against the registered fill model, APPROVE_EACH latency and approval expiries. No P&L figure is a soak gate; edge is judged separately (D42). The soak is bound to digests (G42) and runs on IBKR paper with XSP unless OD-60 says otherwise. The first go-live needs one unbroken segment of at least 4 weeks on the exact digests promoted (D47). (amended by D47; amended 2026-12-08) |
| D27 | Walking skeleton first | A dumb end-to-end loop trades paper early. Later phases thicken it. Every hardening sub-phase carries criteria that can only be met by running the system. |
| D36 | Automatic HALT, manual FLATTEN | HALT (no new risk; exits continue) fires on any limit breach, stale data, reconciliation break or model outage. FLATTEN is the owner's act only, with a second confirmation, worked with limit prices. The word HALT in D36 names the REDUCING state of `02-architecture.md` §5.3: no new risk, automatic exits continue. Every automatic trigger sets REDUCING. HALTED is the owner's state only (§5.3). The model-outage trigger counts only a model slot that holds VETO or SELECT authority (D43). (amended 2026-12-08; amended by D43) |
| D38 | The structure is the stop (amends D20) | Only defined-risk structures, so the worst case is fixed at entry and sized by the envelope. A GTC limit order to take profit rests at the broker. Stop-loss and time exits need granivan alive; an external heartbeat pages the owner when it is not. IBKR combo stops are tested on paper and added if they work. No cloud watchdog, no standby machine. Until OD-58 is decided its default applies: a combo stop is never added on paper evidence; whether to use one (STP LMT only) is decided on live one-lot evidence in Step 13H-evidence. (amended 2026-12-08) |

D20 ("broker-side exits plus external heartbeat") stands as amended by D38: Alpaca has
no resting stop for a multi-leg order and IBKR's combo stops are unconfirmed (IB-14).
How a broker-side combo stop would be judged is OD-58.

### Brokers and data

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D5 | Accounts exist: IBKR live with options, Alpaca live with options | Both are real. Neither is touched before the ladder allows it. |
| D29 | IBKR route: our own MCP server on the TWS API | `ib_async` plus IB Gateway. Models get read-only snapshot tools: granivan's model read layer (Step 10a0) serves derived, licence-cleared fields only. No model tool calls `ibkr-read` or `alpaca-read`. Orders go only through the deterministic Executor with a Validator-signed ticket. IBKR's official MCP server stays out of the order path. (amended 2026-12-08) |
| D30 | Alpaca route: our own adapter, same contract | `alpaca-py` REST plus the `trade_updates` stream, behind our own broker MCP server. Until OD-57 is decided its default applies: Alpaca's official MCP server is not mounted for models, and news enters through the collector as typed flags (OD-30). (amended 2026-12-08) |
| D31 | Alpaca paper first, IBKR primary | The walking skeleton trades Alpaca paper. IBKR is the primary live venue. Alpaca is the second venue and a second data source. |
| D35 | ThetaData Standard plus our own tape | About USD 80 a month (DV-4). Our own recorded tape starts on day one. See OD-03: index history is a separate product (DV-6). |
| D39 | IBKR data is for trading only | IBKR-delivered data prices and places orders at IBKR only: the Validator's re-read (the VenueQuote object, `02-architecture.md` §4.9), the Executor's limit, exit repricing and WhatIf. The quote used for an order is kept in the `src=ibkr` partition and in that order's journal and ledger record, which local storage for own trading use allows (DT-26). It never enters the decision snapshot, the tape, a backtest, a model request, an evaluation or a training set, not even as a derived feature. The decision snapshot is built from non-IBKR feeds. Every market-data field carries a licence class (G19). Each (licence class, use) pair is cleared in the licence register by the vendor's written answer or by an owner-signed reading record; a pair with no register row is refused (OD-50). Models get derived features only (D49). The written questions to IBKR are OA-3. (amended by D49; amended 2026-12-08) |

### Models and the library

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D7 | Jev: active key, already called | No procurement step. |
| D8 | Library content | Purchased trading books, papers and open research, my own rules and history, broker and exchange rulebooks. |
| D9 | System 1 authority: veto and route only | Jev never approves an order alone. |
| D21 | "Fine-tuned on the library" = retrieval + fitted layers + a trained local System 1 | Neither Claude nor Jev can be fine-tuned, and both vendors forbid training a model to imitate their output. The fitted layers are rules, thresholds and calibration. The local System 1 is an open-weights encoder trained on the Mac, in shadow until it passes the same gate. |
| D22 | Jev down: no new risk; exits continue | Deterministic rules and Claude carry exits. Resume when a canary passes. This applies only while a Jev slot holds VETO or SELECT authority. An outage of a SHADOW slot is a recorded missing answer, scored as the fallback; trading continues by rules (D43). (amended by D43) |
| D23 | Labels come from rules, from me and from outcomes | Claude drafts evaluation cases only; the owner approves each. A case Claude drafted is never used to evaluate a Claude slot. Claude slots are evaluated on an owner-written held-out set or on cases drawn from recorded cycles. A Claude-drafted case keeps the origin `owner_approved_model_draft` after approval and never enters a training set (G24). (amended 2026-12-08) |
| D25 | Mandate design | Automatic mode = the owner pre-approves a written mandate (a frozen strategy version plus the hard envelope). Models only select among code-generated candidates inside it. The owner carries the reading of Anthropic's usage policy; the worst case (API suspended mid-position) must be survivable. The signed Mandate also carries the loss budget of a measurement stage (D42) and the length of the widening hold (OD-63). (amended by D42; amended 2026-12-08) |
| D26 | Claude tiers by job | Observer triage: Haiku 5.5. Analyzer: Opus 5.5. Validator reviewer: a different model (Sonnet 5.5; Fable 5.2 for large entries). Recorder: nightly on Opus 5.5 through the Batch API. A pin changes only with an evaluation record. |
| D28 | Egress: derived, non-identifying states only | No account numbers, names or credentials reach a model vendor. An egress scanner enforces it. Egress is not anonymous to the vendor that holds the API account; the aim is to keep account size, P&L and holdings out of vendor logs. Until OD-59 is decided its default applies: no quantity, account value or P&L figure reaches a model, and size appears at most as one of three buckets (`small`, `medium`, `at_limit`), never beside a dollar maximum loss. Models pick candidate ids; code sizes. (amended 2026-12-08) |
| D40 | Layer shelves: I assign, System 1 suggests | On upload Jev proposes layer shelves and topic tags; the owner confirms. A document can sit on several shelves. No layer retrieves from it until confirmed. Broker and exchange rulebooks go to the Validator shelf as rules, not opinion. |

### Risk

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D11 | Loop trigger: session windows plus risk events | No tick-driven loop. |
| D34 | Conservative envelope | Max loss per trade 0.5% of net liquidation value. Daily loss halt 1.5%. Total open risk 6%. Halt at 10% drawdown from peak. At most 4 open structures. Each "halt" here is an automatic trigger and sets REDUCING (D36 build note; `02-architecture.md` §5.5): no new risk, exits continue. (amended 2026-12-08) |
| D37 | One-lot floor at 2% | 0.5% stays the rule. A single contract of the narrowest spread is always allowed if its maximum loss is under 2% of net liquidation value. The narrowest spread is a vertical on adjacent listed strikes in one expiry, quantity 1, or a 1-wide XSP iron condor made of two such verticals (D41). The daily-loss and open-risk limits still apply; at a small account one one-lot loss can exceed the daily-loss limit (OD-53). The Validator rule `COST_DRAG` refuses an entry whose costs exceed half its credit (D41). (amended by D41) |

### Operator interface

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D12 | Port the inflect UI into a full trading desk, web and iOS | The UI is in scope. |
| D13 | iOS is a native SwiftUI client | A second codebase on the same API. The web desk is ported from the inflect UI. |

### After the design critiques (D41 to D52)

Decided by the owner on 2026-12-08.

| Id | Decision | What it means for the build |
| --- | --- | --- |
| D41 | Stage-1 structure: a 1-wide XSP iron condor counts as the "narrowest spread" under the D37 one-lot floor. It has the same maximum loss as one vertical and about twice the credit. | New Validator rule `COST_DRAG`: refuse any entry whose total costs (commissions, fees and expected slippage, both ways) exceed half its credit. The fraction is a policy key. Closes the structure part of OD-47. |
| D42 | Edge gate: Step 3g writes an edge verdict from the registered backtest net of costs: `EDGE`, `NO_EVIDENCE` or `NEGATIVE`. `NEGATIVE` blocks live trading. `NO_EVIDENCE` allows a measurement stage: live one-lot under a hard loss budget (default 3% of the account and 30 round trips), then an automatic drop to paper. | The budget is a signed Mandate field. The Validator and the Executor's hard caps enforce it. Step 13a reads the verdict; a `NO_EVIDENCE` verdict starts the measurement stage. Closes OD-46. |
| D43 | Only a model slot that holds VETO or SELECT authority can stop entries. A SHADOW slot's outage is a missing answer; trading continues by rules. | Amends the scope of D22 and the model-outage trigger of D36. Missing shadow answers are scored as the fallback. Closes OD-49. |
| D44 | Model authority has two tiers. Tier A: after a lighter pre-registered gate (stable picks; not worse than the rules over about 40 decision opportunities) a model may SELECT only under APPROVE_EACH. Tier B: SELECT under AUTOMATIC needs the full clustered test (about 100 independent expiry clusters). | Both tests are written and hashed in Step 6f before any shadow answer exists (OD-37). Tier A is Step 15c; Tier B is Step 15d and is also held by OD-61. |
| D45 | Job queue: a Postgres-backed queue (pg-boss or graphile-worker; Step 0f picks one). No Redis. | An enqueue may share a transaction with a journal or ledger write. The Executor and the Validator take no work from a queue (G48). Closes OD-43. |
| D46 | Mac restart: FileVault on; the owner unlocks by hand after any reboot. | The heartbeat pages within 5 minutes. When travelling the account is AWAY (no new entries); resting profit-takes stay at the broker. The owner does planned restarts outside market hours. No LAN unlock device is used. Step 7a1 writes the routine; whether `fdesetup authrestart` serves a planned restart is unverified, to be probed in Step 7a1 and recorded in `01-facts.md`. MH-15 covers the SSH unlock and leaves the GUI session unknown. Automatic macOS installs are off. The owner installs updates by hand at weekends, outside market hours, with a checklist (Step 7a1). Closes OD-44. |
| D47 | Release dwell: a release manifest is promoted to live only after 5 trading days on paper with zero reconciliation breaks. The first go-live also needs one unbroken soak of at least 4 weeks on the exact digests promoted. A release that only tightens limits may skip the dwell. | G42 binds the soak to digests. Step 7d checks the dwell before a promotion can be signed. Closes OD-52. |
| D48 | Signing keys: synced passkeys are allowed. Any passkey on the owner's Apple ID can sign widening commands from the web desk. The Apple ID is the root of trust; the risk is accepted. | Signing works from Step 4h on the web desk. The relying-party id is the tailnet HTTPS name; renaming the tailnet or the machine orphans every enrolled passkey (UI-28). The iOS app (Phase 9) is off the critical path to live. The native iOS app still signs with a Secure Enclave key, because a native passkey needs a publicly reachable associated domain and the host is VPN-only (UI-22). Controls on the accepted risk: the acting zone verifies and echoes the signed object (G39); the widening hold with a push to every enrolled device (OD-63); the hard caps in the signed Mandate; narrowing from any session (G40). OA-16 hardens the Apple ID. Closes OD-45. |
| D49 | Data to models: derived features only (buckets, ranks and ratios that cannot rebuild a quote; contract terms; the account's own orders and fills) until a vendor clears raw data in writing. Raw prices open per vendor and per use on a written answer. | Code still prices and sizes everything. The model-view schema (Step 10a0) is an allowlist. IBKR-delivered data is stricter: nothing derived from it reaches a model (D39). |
| D50 | Library egress: a per-document flag set at upload ("excerpts may be sent" or "local only"). Purchased books default to short capped excerpts being sent. DRM-protected files are refused. | Step 12a stores the flag and refuses DRM files. A local-only chunk never reaches a model vendor. Counsel is asked in parallel (OA-15). Amends OD-23. |
| D51 | Change cadence: quarterly cohorts. Uploads, prompt edits and approved lessons wait in staging and take effect for the trading models on the first trading day of each quarter. Desk search and reading see uploads at once. | Applies to library uploads, prompts and lessons (Steps 6f, 12d, 14e). Step 6f's pre-registration lists the poolable changes (library additions on non-Analyzer shelves). Closes OD-56. Amends OD-18. |
| D52 | Manual orders from day one: the desk has a form that builds a defined-risk structure from the live candidates. It passes the same Validator, limits and ticket, is tagged `origin=owner`, and is kept out of the model evidence. | Built with the web desk as Step 8f2; on paper from then, live from Step 13b. G45 states the rule: the form is never a free-form ticket; the order always needs the owner's signature as its own ApprovalRequest, whatever the authority rung; it counts against every limit and the order meter; it is reported on its own line, outside model evidence, cohort scoring and the strategy's registered statistics; it cannot override a Validator refusal. The 390 px emergency page does not carry the form. |

### Which decision amends which

| Decision amended | Amended by | What changed in the build note |
| --- | --- | --- |
| D19 | D47, D48 | The "Face ID tap" is a passkey assertion or a Secure Enclave signature, verified by the acting zone, with the widening hold; promotion follows the dwell. |
| D22 | D43 | Only an outage of a slot at VETO or SELECT stops new risk. |
| D23 | 2026-12-08 | Claude-drafted cases never evaluate a Claude slot and never train. |
| D24 | D47; 2026-12-08 | Operational metric gates only; soak bound to digests; the 4-week unbroken segment. |
| D25 | D42; 2026-12-08 | The Mandate carries the measurement-stage loss budget and the widening hold. |
| D28 | 2026-12-08 (default of OD-59) | No quantity, account value or P&L reaches a model; three size buckets. |
| D29 | 2026-12-08 | Models read through the model read layer only. |
| D30 | 2026-12-08 (default of OD-57) | Alpaca's official MCP server is not mounted for models. |
| D34 | 2026-12-08 | The daily-loss and drawdown halts set REDUCING. |
| D36 | 2026-12-08; D43 | HALT means REDUCING; the model-outage trigger counts VETO and SELECT slots only. |
| D37 | D41 | The narrowest spread includes the 1-wide iron condor; `COST_DRAG`. |
| D38 | 2026-12-08 (default of OD-58) | Combo stops are judged on live one-lot evidence, never on paper. |
| D39 | D49; 2026-12-08 | IBKR data is the venue quote only; licence classes and the register. |
| OD-18 | D51 | Lessons take effect only at the quarterly boundary. |
| OD-23 | D50 | Per-document excerpt flag; purchased books default to short capped excerpts. |

## 2. Open decisions (OD)

"Decide by" names the first step that needs the answer. "Default may ship: yes" means
a step may be built on the recommended default and changed later without a rewrite.
"No" means the step waits for the owner's answer. A decided OD stays here; its status
names the decision that closed it. Rows are in id order.

| Id | Question | Options | Recommended default | Default may ship | Decide by | Status |
| --- | --- | --- | --- | --- | --- | --- |
| OD-01 | Does the Executor layer get models at all? | (a) an execution supervisor beside the sender: System 1 and System 2 may only ask for a working entry order to be cancelled or for REDUCING; (b) no model near execution | (a). The sender itself never calls a model. The supervisor slots are created at SHADOW like every other slot (G46). | yes | Step 11e3 | Open |
| OD-02 | What is the backtester built on? | (a) our own thin options simulator in the sidecar that calls the same Validator rules; (b) nautilus_trader; (c) LEAN | (a). Two implementations of the limits drift apart. | no | Step 3d | Open |
| OD-03 | Where does SPX history for XSP backtests come from? | (a) a forward implied by put-call parity from option quotes; (b) ThetaData's index tier (DV-6); (c) both, one checking the other | (a), plus (b) if its price is small (OA-6). Fills and marks use XSP's own quotes; SPX options may inform the forward and volatility only. Expiry settlement uses the official SPX close divided by 10 (MK-1) from an independent public daily source (licence class `PUBLIC`). The parity forward at 15:59 ET is checked against it; a difference above 0.05 index points marks the day unsettleable. | yes | Step 2c | Open |
| OD-04 | Pricing library | (a) vollib Black-76 on a parity forward for XSP now, QuantLib for the wheel (MK-25); (b) QuantLib everywhere | (a) | yes | Step 3a | Open |
| OD-05 | Do Greek limits join the envelope? | (a) hard limits now; (b) shadow during paper, then set from observed values; (c) never | (b) | yes | Step 4b2 | Open |
| OD-06 | What does an order with an UNKNOWN outcome block? | (a) the whole account; (b) that underlying; (c) that structure | (a) while at most 4 structures are open. An UNKNOWN leaves that state only by the evidence rule of the journal entry (`02-architecture.md` §4.8); it never ages out. An UNKNOWN older than one IB Gateway restart is resolved from the Flex statement or by the owner under a named runbook. While an order is UNKNOWN the account is REDUCING and the order's structure is FROZEN (§5.3). | yes | Step 1e | Open |
| OD-07 | Where does HALT live? | (a) a database row read on every send, unreadable treated as HALTED, plus a sentinel file the owner can drop; (b) database only | (a). The sentinel only narrows: its presence sets HALTED; its absence means nothing. It lives in a host directory mounted read-only into the Executors (paper and live) only, and is written by the host-console command `granivan halt`. | yes | Step 1g | Open |
| OD-08 | How long do approvals and tickets live? | 60 s / 120 s / 10 min, per object | In APPROVE_EACH the owner signs an ApprovalRequest (`02-architecture.md` §4.10) that expires at the earlier of issue time + 10 minutes and the end of the entry window. After a valid signature GATE re-validates on a fresh snapshot and signs a 120 s single-use ticket bound to the ApprovalRequest hash, only if the candidate id is unchanged and the VenueQuote price is inside the request's price bound; otherwise the result is `APPROVAL_STALE` and a new request. In AUTOMATIC the ticket lives 120 s, single use, bound to the snapshot hash. Every expiry is checked against the database clock. | yes | Step 1d (ticket); Step 4h (ApprovalRequest) | Open |
| OD-09 | IB Gateway channel under ib_async 3.x | (a) latest, pinned by digest; (b) stable | (a). Stable is below the minimum ib_async 3.x needs (IB-29, MH-8). | yes | Step 5a | Open |
| OD-10 | A second IBKR username for the read-only session | yes / no | Yes (OA-2). Confirm the market-data fee for the second username and whether the commission waiver covers it (IB-21, IB-22). Its weekly login joins the OD-11 slot. | no | Step 5a | Open |
| OD-11 | Who answers the weekly IBKR two-factor prompt? | (a) the owner taps, with an alert and no new risk until done; (b) time-based code automation | (a) (MH-11). Every IBKR username (live, read-only, and paper if it asks) re-authenticates in one weekend slot the owner chooses: default Sunday 18:00 owner-local, before XSP Global Trading Hours open at 20:15 ET (MK-8). One alert per username, with a deadline. A login not answered by 19:45 ET on Sunday (30 minutes before XSP Global Trading Hours open at 20:15 ET, MK-8) sets REDUCING at that venue and pages again. The desk, and the iOS app once it exists (Phase 9), show "IBKR login n of m done". Step 5a measures the number of prompts per week. | yes | Step 5a | Open |
| OD-12 | Automate option exercise? | never / only when it reduces risk | never | yes | Step 5d | Open |
| OD-13 | Which feed builds the decision snapshot? | (a) Alpaca free plan, indicative feed (AL-25); (b) Alpaca Algo Trader Plus, OPRA, USD 99 a month (AL-25, DV-10); (c) ThetaData Standard real-time XSP option NBBO through the Terminal (DV-5) | Phase 1 only: (a), every record `plumbing_only=true` (G16), paper only. From Step 2a: (b), unless OA-6 confirms that ThetaData Standard streams real-time XSP option NBBO through the Terminal and OD-50 clears it for decisions; then (c). IBKR data never builds the snapshot (D39). | no | Step 2a | Open |
| OD-14 | Alpaca has no margin preview: what gates an Alpaca order? | (a) the documented universal-spread maximum loss plus a fresh buying-power read; (b) no Alpaca live trading | (a), live only after a paper soak with zero buying-power mismatches | yes | Step 17a | Open |
| OD-15 | Which venue and underlyings run the wheel? | (a) IBKR, single US stocks only (IB-9); (b) wait for IBKR's answer on assigned ETF shares | (a). The envelope for the wheel is OD-48. | no | Step 16a | Open |
| OD-16 | Unit of evidence for model authority (D33) | (a) realised trades; (b) candidate-level paired comparison against the rules twin on the same snapshot, scored on settled outcomes; (c) both | The unit is one decision opportunity: a session window with a free slot, or a forced-hypothetical slot when all four are full. It is scored as the chosen action's outcome divided by its maximum loss, NO_TRADE = 0, net of the model's measured API cost for that decision. Both arms are scored by the same simulator on the recorded tape with the rules twin's exits; realised results are never compared with simulated ones. Inference is by cluster, one cluster per expiry date (block bootstrap over expiry weeks, or HAC with lag = the longest holding period). Baselines: the rules twin, a keyed-random candidate from the same set, and NO_TRADE; promotion must beat the rules twin and the random baseline. A missing answer scores as the fallback action. The full shadow book under its own four-slot cap is descriptive only. The unit serves both tiers of D44. | no | Step 6f | Open |
| OD-17 | May a model layer be backtested? | (a) never for an authority decision, only forward after its training cutoff; (b) historical replay for debugging only | Both: (a) for authority, (b) for plumbing. For a model with no published training cutoff the cutoff is its release date (`jev-1.14.0`: 2026-10-14, S1-6). A forced pin change runs the version bridge (Step 10f). | yes | Step 6f | Open |
| OD-18 | May lessons and memory change behaviour? | (a) off until a poisoning test covers it; then Analyzer only, after owner review; never the Validator | (a). An approved lesson reaches the Analyzer only as part of a new cohort on the first trading day of a quarter (D51), never mid-cohort. | yes | Step 14e | Open (timing fixed by D51) |
| OD-19 | Where is the tamper-evidence anchor? | (a) none; (b) a git push; (c) an RFC 3161 timestamp over a daily Merkle root | (a) until Phase 13: daily Merkle roots are computed and stored from Step 6a. (c) is added in Step 13d. Only a hash leaves the Mac. | yes | Step 13d | Open |
| OD-20 | Trace viewer for model calls | (a) none, the desk shows them; (b) Langfuse on the private network | (a) | yes | Step 11f | Open |
| OD-21 | Library store | (a) Postgres with pgvector and BM25; (b) an embedded store per layer | (a) | yes | Step 12a | Open |
| OD-22 | PDF parser | (a) docling (MH-23); (b) the winner of a bake-off on the owner's own worst pages | (a) to start, (b) decides | yes | Step 12b | Open |
| OD-23 | May purchased books go to a hosted parser, to Claude page vision, or as excerpts to a model vendor? | (a) local only; (b) per document, with owner approval | Excerpts: as D50. Every document carries a typed acquisition (`drm_free_purchase`, `own_scan_of_print_copy`, `open_licence:<spdx>`, `rulebook`, `owner_authored`) and an egress flag (`excerpt_ok`, `local_only`) set at upload. Purchased books default to `excerpt_ok` with short capped excerpts. A `local_only` chunk never reaches a model vendor, not even as a retrieved excerpt. A file with DRM is refused at upload. Whole documents to a hosted parser or to page vision: (a), with (b) as the exception. | yes | Step 12a (flag); Step 12b (parser) | Decided in part: D50 (excerpts). Open: hosted parsing and page vision |
| OD-24 | Scanned books | (a) from day one; (b) after the bake-off | (b) | yes | Step 12b | Open |
| OD-25 | Who approves a rule extracted from a rulebook? | the owner, one rule at a time; first scope: XSP spread rules from IBKR and Cboe documents | As listed. Until the rule DSL exists, stage-1 Validator rules are reviewed TypeScript code. | no | Step 12f, built after Phase 13 | Open |
| OD-26 | When does the trained local System 1 start? | (a) on a date; (b) when the label counts exist | (b): Step 14c starts when one question has at least 2,000 labelled examples with at least 200 in the minority class, split by time with an embargo equal to the longest holding period. First scope: the Observer's news risk-event flag. | yes | Step 14c | Open |
| OD-27 | May Jev probabilities be features in a model fitted to realised outcomes? | (a) yes, shadow only, after TypeSafe confirms in writing; (b) no | (a), after OA-5 T1 answers (S1-21). Claude answers are never features (G24; OA-13 C2). | no | Step 14b | Open |
| OD-28 | When may a System 1 probability gate anything? | minimum count, maximum calibration error on the latest out-of-time window, and an abstain band | A probability may gate only if its question has (a) a label defined in the question registry before collection; (b) at least 500 out-of-time labelled answers with at least 100 in the minority class; (c) reliability over five bins with a bootstrap 90% interval whose upper ECE bound is at most 0.05; (d) an abstain band. A question labelled only by trade P&L cannot gate before (b) holds. Rechecked on the fixed review dates of Step 6f, not nightly for promotion. | yes | Step 10d | Open |
| OD-29 | Analyzer roles in version 1 | (a) one Analyzer plus one reviewer; (b) analyst debate roles | (a) | yes | Step 11c | Open |
| OD-30 | News scope at first | (a) risk-event flags only; (b) full news through the untrusted path | (a) | yes | Step 2e | Open |
| OD-31 | Session windows | (a) two entry windows a day plus a position check every 5 minutes in regular hours; (b) one window; (c) owner-defined per strategy | (a): entry windows at open + 45 minutes and close − 90 minutes on the session table (10:15 and 14:30 ET on a full day; 10:15 and 11:30 ET on a 13:00 close). A window is skipped when the session is too short for it. No entry from 30 minutes before to 90 minutes after a scheduled FOMC statement, CPI release or jobs report. Position checks every 5 minutes from 09:30 ET to the product's own close (16:15 ET for XSP, MK-8). All times America/New_York (G3). | yes | Step 1g | Open |
| OD-32 | Container runtime on the Mac | set from `01-facts.md`, section "Mac host" | see that section | yes | Step 0a | Open |
| OD-33 | How does a release reach a Mac that is only on a VPN? | (a) the Mac pulls signed releases; (b) a self-hosted runner on the Mac | (a). The machine that holds broker credentials runs no code pushed to it (MH-24). The updater is a native launchd job under the operator account with egress to the registry only. No container mounts the Docker socket. The live database is migrated only while applying a promoted manifest (G31). Promotion follows the dwell of D47. | no | Step 7d | Open |
| OD-34 | iOS distribution | (a) Apple Developer Program, internal TestFlight; (b) free provisioning | (a) (OA-9). A GitHub-hosted macOS runner builds and uploads to internal TestFlight on every merge that touches `ios/` and at least every 30 days. The App Store Connect key lives in GitHub secrets, never on the trading Mac. TestFlight builds last 90 days (UI-23): the app shows its build date and warns from day 60, and an alert fires 14 days before expiry. Ad hoc distribution with a one-year profile is the fallback. Phase 9 is off the critical path to live (D48). | no | Step 9a | Open |
| OD-35 | Web price charts | set from `01-facts.md`, section "Desk UI" | see that section (UI-4, UI-5, UI-6) | yes | Step 8c | Open |
| OD-36 | Shared types between the API and Swift | (a) OpenAPI generated from the Zod schemas, Swift client generated from it; (b) hand-written Swift models | (a), from the first endpoint of the view API | yes | Step 1h | Open |
| OD-37 | Thresholds of the promotion test | written into the pre-registration | The promotion tests are written and hashed into the ledger in Step 6f, before any shadow answer is recorded: the primary metric and unit (OD-16), clustering, alpha, minimum detectable effect, minimum number of independent clusters, fixed review dates, demotion rule, missing-answer handling, the veto test and the Holm family. Both D44 tests are written: Tier A (SELECT under APPROVE_EACH, about 40 decision opportunities) and Tier B (SELECT under AUTOMATIC, about 100 independent expiry clusters). Step 15a may only tighten them and records that its author had seen shadow data. | no | Step 6f | Open |
| OD-38 | What moves live stage 1 from approve-each to automatic? | (a) 20 consecutive approved trades with no override and no reconciliation break; (b) time only; (c) owner's call with a report | (a), and the owner signs the mandate. An expired ApprovalRequest (`NO_TRADE: OWNER_ABSENT`) is neither an approval nor an override and does not break the streak; an explicit rejection does. | no | Step 13c | Open |
| OD-39 | FX and tax records | FX source and lot matching | The FX rate and source the adviser names under OA-8. Until then the ECB reference rate as republished by the BNB, with the source URL stored per date (RG-11). Amounts are stored in EUR minor units with the original USD amount and an `fx_source` field. Lots first-in first-out. Rework is expected when OA-8 answers. | yes | Step 6d2 | Open |
| OD-40 | The product, later | Offering automatic trading to other people is portfolio management and needs a licence (RG-3, RG-4). Every data plan is personal-use. IBKR, TypeSafe and Anthropic terms all change. | No product work before Phase 19's gate | n/a | Phase 19 | Open |
| OD-41 | Exit rules for XSP credit spreads | take profit at 50% of credit; close at the 21 → 7 DTE boundary; loss exit at 2× credit | As listed, then tuned only through a pre-registered backtest. The listed values count as trials in the experiment ledger. Tuning uses data before the holdout (Step 3e) only. | yes | Step 3c | Open |
| OD-42 | Claude call shape | (a) two calls: an evidence call with citations, then a decision call with structured output; (b) one call | (a) | yes | Step 11b | Open |
| OD-43 | Job queue store | (a) a Postgres queue (graphile-worker or pg-boss, enqueue in the same transaction as the journal or ledger write); (b) a separate queue store outside Postgres | (a) | no | Step 0f | Decided: D45 |
| OD-44 | Restart policy with FileVault | (a) FileVault on; after a reboot the stack is down until the owner unlocks; AWAY while travelling; (b) FileVault on plus a small always-on LAN device that only sends the FileVault SSH unlock; (c) FileVault off with automatic login | (a) | no | Step 7a1 | Decided: D46 |
| OD-45 | Which owner credentials may widen authority? | (a) credentials that cannot sync (hardware security keys or the iOS Secure Enclave key) may widen; synced passkeys sign in and narrow only; (b) only the iOS Secure Enclave key; (c) synced passkeys as well | (c) | no | Step 4h | Decided: D48 |
| OD-46 | What if the rules twin shows no edge? | (a) no live trading unless the verdict is `EDGE`; (b) a measurement stage: one-lot live under a loss budget, then an automatic drop to paper; (c) trade regardless | (b) for `NO_EVIDENCE`, (a) for `NEGATIVE` | no | Step 13a | Decided: D42 |
| OD-47 | XSP stage-1 structure and the smallest account value | Structure: (a) verticals only; (b) verticals and 1-wide condors under D37. Floor: a stage-1 minimum account value, or none | Structure decided by D41: (b). Still open: the smallest account value at which stage 1 clears `COST_DRAG`. The Step 2c cost report computes it. Default: no entry is sent below it. | no | Step 3c | Decided in part: D41 (structure). Open: the account-value floor |
| OD-48 | Wheel envelope. A cash-secured put's maximum loss is strike × 100 − premium, so under D34 no listed stock fits at USD 25k. | (a) a separate wheel envelope (assigned notional at most X% of the account, one name at a time); (b) a protected wheel (a short put plus a long put below it: a spread that fits D34); (c) no wheel until the account reaches a stated value | (b) until the account supports (a). Until answered, Step 16a is facts only. | no | Step 16a | Open |
| OD-49 | Does a SHADOW slot's outage change trading state? | (a) D22 and the model-outage trigger apply only to slots at VETO or SELECT; (b) keep D22 for every slot | (a) | no | Step 10e | Decided: D43 |
| OD-50 | Data-licence readings: which sources may feed decisions, the tape, backtests, model requests, evaluations and training? | Per (licence class, use): (a) wait for the vendor's written answer; (b) proceed under an owner-signed `TERMS_READING_ACCEPTED` ledger record naming the clause and the reading; (c) buy a licence that permits the use | The table "OD-50 default" below. A class with no register row for a use is refused for that use (`LICENCE_NOT_CLEARED`). | no | Step 2a (decision snapshot and tape); Step 10a0 (model input); Step 6e (evaluation); Step 14a (training) | Open |
| OD-51 | Retention at model vendors | (a) accept standard retention and record `retention_class` per call; (b) Anthropic zero data retention (drops Fable 5.2 and the Batch API from D26) plus a TypeSafe custom plan | (a). Anthropic deletes API inputs and outputs within 30 days (DT-36); the Batch API keeps them up to 29 days (DT-37); Fable 5.2 is a Covered Model that requires 30-day retention (DT-38). TypeSafe runs in the US only (S1-12) and offers zero retention only on a custom plan (S1-18). Under (a) no field whose licence row forbids a retaining processor is sent. | yes | Step 11a | Open |
| OD-52 | Paper dwell before a promotion | (a) at least 5 trading days on paper with zero reconciliation breaks and every exit path exercised; (b) no dwell; (c) a full new soak | (a) | no | Step 7d | Decided: D47 |
| OD-53 | Daily-loss marking and the one-lot floor | Daily P&L = realised since the session-labelled baseline + the change in unrealised, marked at combo mid from a decision-grade snapshot; a structure whose quote is not ok is marked at its maximum loss; compared with 1.5% of the baseline account value; a breach sets REDUCING. At USD 5k the daily limit is USD 75 (1.5% under D34), and a 1-wide one-lot can lose up to USD 100 less its credit (multiplier USD 100, MK-1). | Confirm that a single one-lot loss may exceed the 1.5% daily limit by design; the limit then stops further entries that day. | no | Step 4b | Open |
| OD-54 | Paper and live storage | (a) two Postgres clusters on the Mac; (b) one cluster, two databases with separate roles and separate migration runs | (b), and (a) if Step 7a2 shows memory headroom. (b) can become (a) without a schema change. | yes | Step 0c | Open |
| OD-55 | 0DTE exits | (a) amend D11 for Phase 18 only: 0DTE exits run on a quote-driven code loop (no model) with a latency budget measured in Step 18a; (b) no 0DTE. A 1-wide 0DTE XSP spread can lose its maximum between two 5-minute checks. | (a), with no 0DTE entry after 14:00 ET | no | Step 18a | Open |
| OD-56 | Cohort boundary | (a) first trading day of each quarter; (b) monthly; (c) owner-declared | (a). Library snapshot, prompts and lessons are frozen per cohort; changes wait in a staging snapshot until the boundary. The pre-registration (Step 6f) lists which changes are non-material and poolable across a boundary: library additions on shelves other than the Analyzer's. Any other change makes the boundary non-poolable. | yes | Step 6f | Decided: D51 |
| OD-57 | Alpaca's official MCP server (D30) | (a) not mounted for models; news enters through the collector as typed flags (OD-30 (a)); (b) mounted read-only for news only, after OA-14 A2 answers | (a). For a brokerage customer its data is governed by the brokerage agreements (DT-2, DT-10), so mounting it is not a breach by default, but it would give models a broker path outside the snapshot layer. | yes | Step 2e | Open |
| OD-58 | Broker-side combination stops (D38) | (a) STP LMT only, with the limit at most the structure's width, decided on live one-lot evidence; (b) decided on paper evidence | (a). Whether IBKR accepts a resting combo stop on XSP, and how it triggers and fills, is unknown (IB-14); paper fills at top of book with limited combo trading (IB-32), so paper success does not prove live behaviour. How a combo stop triggers is unverified, to be probed in Step 5H-evidence and decided in Step 13H-evidence. G5 forbids a market order for a combination, so a stop, if used, is STP LMT only. | yes (no stops until decided) | Step 13H-evidence | Open |
| OD-59 | Sizing in model requests (D28) | (a) no quantity, account value or P&L figure reaches a model; size at most as one of three buckets (`small`, `medium`, `at_limit`), never with a dollar maximum loss; (b) keep fractions | (a). Fractions plus legs reveal the account value exactly (value = maximum loss ÷ fraction), and the vendor knows whose API account it is. | yes | Step 11b | Open |
| OD-60 | Soak venue if IBKR paper refuses XSP combinations | (a) IBKR paper with SPX at its complex ticks as a plumbing proxy; (b) shorter paper, longer one-lot live stage; (c) Alpaca SPY | (a). (c) exercises neither BAG orders nor IBKR reconciliation. Step 5a0 probes XSP on IBKR paper first (IB-32). | no | Step 3a, after Step 5a0 | Open |
| OD-61 | Model SELECT under AUTOMATIC | (a) refused by a source constant until Anthropic answers OA-13 C1; (b) allowed after an owner-signed `AUP_READING_ACCEPTED` ledger record (D25); (c) (a) unless (b) is signed | (c). Anthropic's usage policy has no consumer-only limit and asks that a qualified person meaningfully review a high-risk finance recommendation before it implements a decision; the fixed-rule exclusion fits the rules twin, not a model that chooses (DT-32, DT-33, DT-34). D44 Tier A (SELECT under APPROVE_EACH) is not held by this. | yes (refusal is the default) | Step 15d | Open |
| OD-62 | Write every step prompt now, or one phase ahead? | (a) all now; (b) phases 0 and 1 now, each later phase one phase ahead; (c) all now as drafts with a stop-and-report opening | All prompts are written now. Every step prompt begins by reading the code as built and stops to report if a contract it relies on differs from what the prompt assumes. Every phase from Phase 1 on opens with `NR`, a documentation-only re-baseline step that updates the phase file against the code as built, `01-facts.md` and any decision taken since. | n/a | Before the prompts are written | Decided by ruling |
| OD-63 | Widening hold | A hold before a widening takes effect: 0 minutes, 10 minutes, or another value | 10 minutes for every widening except a trade approval: a Mandate revision that raises a limit, a ladder move upward, a slot authority move upward, a release promotion to live, a device enrolment. At the start of the hold every enrolled device gets a push; one tap from any session cancels. A trade approval (ApprovalRequest) has no hold; the signed Mandate and the Executor's hard caps bound it. The length is a policy key in the signed Mandate; the owner may set 0. | yes | Step 4h | Open |
| OD-64 | Development model spend cap (G52) | (a) USD 50 a month for Claude inside D15's budget; (b) USD 50 a month outside D15's budget; (c) another figure. Jev development calls get a request cap. | (a) | yes | Step 0a | Open |

### OD-50 default: licence classes and uses

Every market-data field carries `src` and a licence class (G19). The licence register
(Step 6i) holds one row per (class, use) with the text relied on, the reading, who
accepted it and when. "No" means the use is refused until a row clears it.

| Class | Source | Decision snapshot | Tape and history | Backtest and evaluation | Model input (D49) | Model training | Off-site backup |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `OWN` | The account's own orders, fills, positions, fees and cash | yes | yes | yes | yes | yes, under D23 | yes |
| `IBKR` | IBKR-delivered market data through the API | no | no | no | no, not even derived | no | only inside journal and ledger records, client-side encrypted (OA-1 asks IBKR) |
| `ALPACA_BROKERAGE` | Alpaca data on the owner's brokerage account (DT-2) | yes | yes | yes | derived features only | no until OA-14 answers | yes, client-side encrypted |
| `ALPACA_MSA` | Alpaca data if Alpaca says the MSA governs it (DT-5) | plumbing only | no | no | no | no | no |
| `THETADATA` | ThetaData terminal | yes if OA-6 clears real time | yes, in the purgeable `vendor_blob` store (G43) | yes, results tagged as derived | derived features only | no until OA-6 answers | no until OA-6 answers |
| `PUBLIC` | Exchange calendars, contract specifications, published rates, the official SPX close | yes | yes | yes | yes | yes | yes |

Rules that go with the table:

- IBKR data is the venue quote and nothing else (D39): the Validator's re-read
  (VenueQuote), the Executor's limit, exit repricing and WhatIf. The quote used for an
  order is stored in that order's journal and ledger record.
- The decision snapshot is built from a non-IBKR feed (OD-13). The XSP index level comes
  from the parity-implied forward (OD-03) or the ThetaData index plan, never from IBKR.
- A class with no register row for a use is refused for that use
  (`LICENCE_NOT_CLEARED`).
- A reading the owner accepts without a vendor answer is a signed
  `TERMS_READING_ACCEPTED` ledger record.
- If a vendor answers no, that class's model column becomes "no" and the purge
  command (Step 6h) removes what was derived from it.
- Counterfactual scoring and evaluation run only on cleared sources; otherwise the
  cycle is recorded as `unsettleable: licence`.

## 3. Owner actions (OA)

Written questions are listed in full, numbered, each ready to paste into an email. Each
names the clause it asks about and the fact id where `01-facts.md` quotes that clause.
None of them carries a name, an email address or an account number: add those only in
the email itself, if the vendor asks. Fact ids in parentheses are references for the
owner; delete them before sending. Store every answer as a PDF; Step 6i records it
in the licence register, and a phase's `NR` step updates `01-facts.md` from it.

"Expected wait" is an estimate. No vendor or adviser publishes a response time.

| Id | Action | Needed by | Expected wait |
| --- | --- | --- | --- |
| OA-1 | Read the IBKR statement and settings; one question to IBKR | Step 5a0 | under an hour; the question as OA-3 |
| OA-2 | Create a second IBKR username; note the paper credentials | Step 5a0 | unknown, likely days |
| OA-3 | Written questions to IBKR (I1 to I6); certifications when asked | Step 5b; closed before Step 13a | unknown, likely weeks |
| OA-4 | Written questions to Alpaca on index options and assignment | Step 17a | unknown, likely weeks |
| OA-5 | Written questions to TypeSafe (T1 to T4) | Step 10e; T2 also Step 14d | unknown, likely weeks |
| OA-6 | Written questions to ThetaData (T-D1 to T-D6) | Step 2a | unknown, likely weeks |
| OA-7 | Bulgarian counsel: own-account exemption and "product later" | Step 13a | unknown, likely weeks |
| OA-8 | Tax adviser (X1 to X5) | Step 6d2 (default may ship); closed before Step 13a | unknown, likely weeks |
| OA-9 | Enrol in the Apple Developer Program | Step 7a1 | unknown |
| OA-10 | Hardware and a heartbeat service account | Step 1i | days (delivery) |
| OA-11 | Fund the IBKR account for live stage 1 | Step 13b | days (transfer) |
| OA-12 | Stay a personal, non-professional subscriber; answer subscriber questionnaires truthfully | always | none |
| OA-13 | Written questions to Anthropic (C1 to C3) | Step 11H-review (C3); Step 14b (C2); Step 15d (C1) | unknown, likely weeks |
| OA-14 | Written questions to Alpaca on data terms (A0 to A4) | Step 2a (A0, A3); Step 2e (A2); Step 4b2 (A4); Step 6e (A1) | unknown, likely weeks |
| OA-15 | Bulgarian counsel on copyright (K1 to K3) | Step 12a | unknown, likely weeks |
| OA-16 | Harden the Apple ID that syncs the passkeys; enrol a second signing device | Step 4h | hours; days if a security key must be bought |
| OA-17 | Register a second IBKR two-factor method for each username | Step 13a | hours, after OA-3 I6 answers |
| OA-18 | Confirm in writing the relicence of inflect-compliance's `packages/ui` | Step 8b1 | hours |

### OA-1 IBKR statement and settings

- **What.** Read the IBKR statement and account settings and write down: the carrying
  entity (IB-1: an EU resident is served by IBIE); the base currency of the account;
  whether USD cash is held; whether the account is cash or margin (in a cash account
  XSP verticals are allowed, IB-4); the option trading level; the market-data
  subscriptions held (OPRA, and the subscription that carries the SPX and XSP index
  quote, which is unknown: IB-21).
- **Why.** Level 3 and the right account type decide whether XSP spreads are accepted.
  The base currency and USD cash decide the FX handling of the envelope (G1). Step 5a0
  places paper probes only after this is known.
- **Question to IBKR** (send with OA-3). "Your Market Data via API FAQ, question 5,
  says API data may be stored locally for my own trading-related use but may not be
  uploaded into any system accessible by a third party (DT-26). My software stores the
  quote it used for each of my orders inside that order's own journal and ledger
  record, and copies those records, encrypted on my computer with a key only I hold,
  to an off-site backup at a cloud storage provider. Does that backup count as a system
  accessible by a third party?"
- **Needed by.** Step 5a0. **Wait.** Under an hour for the reading; the question waits
  with OA-3.

### OA-2 Second IBKR username

- **What.** Create a second IBKR username with the read-only API setting, and note the
  paper credentials (MH-13). Confirm the market-data fee for the second username and
  whether the commission waiver covers it: subscriptions are per username and cannot
  be shared (IB-22); the waiver figure is uncertain (IB-21).
- **Why.** One session per username (MH-12). The observer and the order path must not
  evict each other (OD-10). Its weekly login joins the OD-11 slot.
- **Needed by.** Step 5a0 (and Step 5a). **Wait.** Unknown, likely days.

### OA-3 Written questions to IBKR

- **What.** Send the six questions below. Complete the Market Data API Acknowledgement
  and, if IBKR assigns it, the API User Activity Certification when asked (DT-31,
  IB-27).
- **Why.** D39 and the `IBKR` row of the licence table assume the cautious reading until
  IBKR answers. The answers also set the order-efficiency meter (Step 4b2) and the
  backup two-factor method (OA-17).
- **Needed by.** Step 5b; every answer is closed or recorded as unanswered before
  Step 13a. **Wait.** Unknown, likely weeks.

Questions:

- **I1.** "Your Market Data via API FAQ, question 3, says I may connect my IBKR account
  to an IBKR-supported AI provider through your connector (DT-24); your AI integrations
  page names ChatGPT, Claude, Grok and Perplexity and does not name TypeSafe or Jev
  (DT-28). May my own software, which uses the TWS API on my own account, send values it
  computes from API-delivered OPRA data, such as an implied-volatility-rank decile and
  never a quote, to Anthropic's Claude API or to TypeSafe's Jev API, when both providers
  may retain inputs for up to 30 days (DT-36)?"
- **I2.** "Your FAQ question 4 says I may not create derived works based on API data
  (DT-25). Does a model trained and run only on my own computer, and never distributed,
  count as such a derived work? Separately, section 4 of the GFIS Subscriber Agreement
  (form 3089) forbids non-display use without prior written consent (DT-27): do I need
  that written consent to place orders automatically through the TWS API on my own
  account?"
- **I3.** "Your FAQ question 5 forbids uploading API data into any system accessible by
  a third party (DT-26). May API-delivered data be kept in an encrypted backup at a
  cloud storage provider when only I hold the encryption key?"
- **I4.** "The AI Trading Supplement, form 4923, appears to govern only IBKR's own
  Autonomous Trading product (DT-29, DT-30). Is any declaration needed for fully
  automated orders that my own TWS API software sends on an options-only account held
  at Interactive Brokers Ireland (DT-31, IB-27)?"
- **I5.** "What are the measurement window, the minimum number of orders and the
  threshold of the Order Efficiency Ratio that apply to my account (IB-17)?"
- **I6.** "Which second two-factor method can complete an IB Gateway API login when the
  phone that holds IB Key is unavailable (MH-11)?"

### OA-4 Written questions to Alpaca on index options and assignment

- **What.** Send the two questions below. Alpaca's data-terms questions are OA-14.
- **Why.** Decides Alpaca's live role (OD-14) and its wheel role (OD-15).
- **Needed by.** Step 17a. **Wait.** Unknown, likely weeks.

Questions:

1. "Your blog of 2026-09-02 announces XSP and other index options through the Trading
   API (AL-23). Can index options, XSP in particular, be enabled on a self-directed
   live Trading API account held by a resident of the European Union?"
2. "If a short option on a US ETF is assigned in my account and I am a resident of the
   European Union, may I hold the delivered shares, sell them later and write covered
   calls against them?"

### OA-5 Written questions to TypeSafe

- **What.** Send questions T1 to T4 and the two further questions below.
- **Why.** OD-27 (Jev answers as features) and the trained local System 1 (Step 14c,
  gated by Step 14d) depend on MCA 2.3(b). G49 sends no injection corpus to Jev until
  T4 answers.
- **Needed by.** Step 10e (T1 to T4); T2 also blocks Step 14d. **Wait.** Unknown,
  likely weeks.

Questions:

- **T1.** "Section 2.3(b) of your Master Customer Agreement forbids using the service
  or its output to train a model to imitate it or to develop a similar or competing
  product (S1-21). May I use Jev's answers as input features of a model that I fit on
  my own computer to realised trading outcomes, a model that never imitates Jev's
  answers and is never offered to anyone else?"
- **T2.** "Under section 2.3(b) (S1-21), is a model I train on my own computer from my
  own labels, which answers similar typed questions and is used as a fallback when Jev
  is unavailable, a similar or competing product? Does the answer change if I never
  offer that model to others?"
- **T3.** "Section 4.3 of your Master Customer Agreement lets TypeSafe use Telemetry
  (S1-27). Does Telemetry include the content of the state fields I send? What is the
  retention period for request content on the standard plan (S1-18)?"
- **T4.** "Section 2.3(g) forbids security testing of the service (S1-21). Does it
  forbid testing my own prompt-injection defences by sending Jev crafted text in the
  state field?"
- "How long will a pinned model version such as `jev-1.14.0` stay available, and how
  much notice will you give before retiring it (S1-6)?"
- "What are the rate limits for my organisation in requests and tokens per second
  (S1-17)?"

### OA-6 Written questions to ThetaData

- **What.** Send questions T-D1 to T-D6.
- **Why.** OD-13 (the snapshot feed), OD-03 (index history), the `THETADATA` row of the
  licence table and D35. The Step 2c cost report needs XSP coverage.
- **Needed by.** Step 2a. **Wait.** Unknown, likely weeks.

Questions:

- **T-D1.** "Section 1(b)(i) of your Subscriber Agreement forbids creating derivative
  works of the Data (DT-14). Are values I compute for my own trading, such as cleaned
  option chains, implied forwards, Greeks and backtest results, derivative works?
  Section 8(e) requires derived works to be expunged within 30 days of termination
  (DT-16): does that apply to them, and to a model I train on them?"
- **T-D2.** "Section 1(b) forbids disclosing the Data to any third party without your
  prior written consent (DT-14). May I send derived features, such as ranks and buckets
  and never quotes, to an AI API that may retain inputs for up to 30 days, for my own
  trading? Your own MCP server promotes this flow (DT-21); please confirm in writing as
  section 1(b) requires."
- **T-D3.** "Exhibit A(C) permits use for trading on my own behalf, analysis and
  research (DT-13). May I train and evaluate a model that runs only on my own computer
  on features derived from your data?"
- **T-D4.** "Section 2.1 of your Terms and Conditions forbids archiving, downloading and
  automated access (DT-19), while your products are an API, a terminal and flat files,
  and section 13.4 says another agreement controls on inconsistency (DT-12). Which
  governs for a Standard subscriber who stores data locally?"
- **T-D5.** "Does Options Standard stream real-time XSP option NBBO quotes through the
  Terminal (DV-5, DV-7)? Does it include intraday option quotes at one-minute
  resolution?"
- **T-D6.** "What XSP and SPX option coverage and history depth do you hold per root
  (DV-7)? Which index tier carries the SPX index level, at what price and with what
  history depth (DV-6)?"

### OA-7 Bulgarian counsel: own-account trading

- **What.** Ask counsel the three questions below. They may go with OA-15.
- **Why.** D1 and OD-40. Live trading starts only with an answer on record.
- **Needed by.** Step 13a. **Wait.** Unknown, likely weeks.

Questions:

1. "Does the MiFID II exemption for dealing on own account (Art 2(1)(d), RG-1) cover me
   as a natural person resident in Bulgaria who trades listed US options for my own
   account through Interactive Brokers Ireland and Alpaca Securities, with orders sent
   automatically by software I run, and does it still apply if the account is held by a
   company I own?"
2. "Could such automated own-account trading be an algorithmic or high-frequency
   trading technique under MiFID II (RG-2) that brings any duty on me?"
3. "What licence and what other changes would I need to offer this software, its
   signals or its automatic trading to other people (RG-3, RG-4, RG-15)?"

### OA-8 Tax adviser

- **What.** Ask the tax adviser questions X1 to X5.
- **Why.** OD-39 and the tax export of Step 6d2, which uses the account's own data only.
- **Needed by.** Step 6d2 on the default (rework expected); closed before Step 13a.
  **Wait.** Unknown, likely weeks.

Questions:

- **X1.** "As a Bulgarian resident individual, how are option premiums received and
  paid, the cash settlement of index options such as XSP, and stock delivered by
  assignment taxed and reported in my annual return (RG-9, RG-10, RG-12)? Neither
  broker issues a Bulgarian tax report."
- **X2.** "Bulgaria adopted the euro on 2026-01-01 (RG-11). Which FX rate and source
  must my return cite for USD amounts: the ECB reference rate, its BNB republication,
  or another?"
- **X3.** "How long must I keep trade records and broker statements?"
- **X4.** "Does BNB Ordinance No 27 require me to report accounts at Interactive
  Brokers Ireland and at Alpaca Securities, and above what threshold (RG-13)?"
- **X5.** "How are dividends on US stock delivered by assignment withheld under the
  US–Bulgaria treaty, and can Section 871(m) apply to deep in-the-money options I hold
  (RG-14)?"

### OA-9 Apple Developer Program

- **What.** Enrol in the Apple Developer Program, USD 99 a year (UI-23).
- **Why.** Push notifications, Time Sensitive alerts and App Attest need it (UI-17).
  TestFlight distribution (OD-34) needs it. Enrolment time is unknown, and native push is
  wanted for the notifier and the soak's approval drill. Web push from the desk covers
  the drill if enrolment is late, because Phase 9 is off the critical path to live (D48).
- **Needed by.** Step 7a1. Enrolment time is unknown. **Wait.** Unknown.

### OA-10 Hardware and the heartbeat account

- **What.** Buy the Mac with the memory size from Step 7a2's estimate (MH-20 lists the
  options), a UPS, and open an account at a heartbeat service that escalates to SMS or
  a phone call (on Healthchecks.io SMS and phone are not on the free plan, MH-28).
- **Why.** D38 and D46. The skeleton's five unattended days in Step 1i need the host.
- **Needed by.** Step 1i. **Wait.** Days, for delivery.

### OA-11 Fund the IBKR account

- **What.** Fund the IBKR account for live stage 1.
- **Why.** D37 works from about USD 4k; more capital leaves more room under the 6%
  open-risk cap. The account must also be at or above the stage-1 floor that OD-47
  computes from the Step 2c cost report. A `NO_EVIDENCE` measurement stage spends at
  most its signed loss budget (D42).
- **Needed by.** Step 13b. **Wait.** Days, for the transfer.

### OA-12 Stay a personal, non-professional subscriber

- **What.** Keep the accounts personal and under 390 option orders a day on average
  (DV-2, DV-3, AL-20). Answer each vendor's subscriber questionnaire truthfully:
  natural person, own account, automated non-display use, models in the loop; confirm
  you are not registered with or employed by a securities or futures firm (DT-6,
  DT-18). Store each answer as a PDF (Step 6i).
- **Why.** Above 390 a day, in a company's name, or run for others, exchange data fees
  and the customer class change (DV-3, IB-34). The order meter (Step 4b2) counts every
  submitted option order, filled or not, and every replace, across all venues, and
  refuses new entries at 100 a day on a monthly average (a policy key).
- **Needed by.** Always. **Wait.** None.

### OA-13 Written questions to Anthropic

- **What.** Send questions C1 to C3.
- **Why.** OD-61 (SELECT under AUTOMATIC), G24 (no model output as a training feature)
  and G49 (no injection corpus sent without written permission).
- **Needed by.** Step 11H-review (C3); Step 14b (C2); Step 15d (C1). **Wait.** Unknown, likely
  weeks.

Questions:

- **C1.** "Your Usage Policy's high-risk requirement for finance asks that a qualified
  person meaningfully review a personalised recommendation to buy or sell specific
  investments before it is used to implement a decision (DT-32, DT-33), and excludes
  applying a fixed rule where the model exercises no judgment (DT-34). Does the
  requirement apply when the only affected individual is the API customer, who uses
  Claude to select among option orders generated by code for their own brokerage
  account, with no recommendation delivered to anyone else?"
- **C2.** "Your Usage Policy forbids using outputs to train an AI model without prior
  authorisation (DT-39). Is using Claude's selections as an input feature of a model I
  fit to realised trading outcomes on my own computer using outputs to train an AI
  model?"
- **C3.** "May I send prompt-injection test inputs through the API to my own system
  prompt to test my own defences?" Note: `01-facts.md` quotes no clause on this.

### OA-14 Written questions to Alpaca on data terms

- **What.** Send questions A0 to A4.
- **Why.** The `ALPACA_BROKERAGE` and `ALPACA_MSA` rows of the licence table, OD-13,
  OD-57 and the order meter.
- **Needed by.** Step 2a (A0, A3); Step 2e (A2); Step 4b2 (A4: until it answers, a
  replace counts as one order); Step 6e (A1). **Wait.** Unknown, likely weeks.

Questions:

- **A0.** "Section 2(b) of your Market Data Master Services Agreement keeps market data
  on a brokerage account, including the Basic and Pro plans, under the brokerage
  agreements (DT-2). Which agreement governs Algo Trader Plus bought on my brokerage
  account, and which governs data on a paper-only account (AL-31)?"
- **A1.** "If the Master Services Agreement governs, do the Product Terms permit
  non-display use by an AI tool under section 9(i) (DT-5), and the evaluation or
  training of a model that runs only on my own computer?"
- **A2.** "Which terms govern the news served by your official MCP server, and may a
  third-party language model read it (DT-10)?"
- **A3.** "On termination, section 20(d) requires deletion of Market Data other than
  Customer Output (DT-8), and section 6(c) lets me create Customer Output (DT-4). Are
  bucketed features and backtest results that cannot recalculate quotes Customer Output
  that I may keep?"
- **A4.** "Your fee schedule says every submitted options order counts toward the 390
  threshold (DT-11, AL-20). Does a replace of a working order count as a new order?"

### OA-15 Bulgarian counsel on copyright

- **What.** Ask counsel questions K1 to K3. `01-facts.md` holds no fact on the DSM
  Directive or its Bulgarian transposition; the answers become facts in Step 12a.
- **Why.** D50 lets short capped excerpts of purchased books go to model vendors by
  default and refuses DRM files; counsel checks that reading. D21's local System 1 and
  OD-40 depend on K3.
- **Needed by.** Step 12a. **Wait.** Unknown, likely weeks.

Questions:

- **K1.** "May I parse, embed and store e-books and PDFs I bought, for my own use, under
  the Bulgarian transposition of Article 4 of the DSM Directive (text and data mining)?
  What changes if a book carries a text-and-data-mining reservation? May DRM be removed
  for this?"
- **K2.** "May excerpts of a few paragraphs of those books be sent to a US AI provider
  that retains them for up to 30 days, for my private analysis?"
- **K3.** "Could a model trained on features derived from these books be offered to
  other people?"

### OA-16 Harden the Apple ID and enrol a second signing device

- **What.** Harden the Apple ID that syncs the signing passkeys: hardware security
  keys or an equally strong second factor on the Apple ID, a recovery contact, and a
  review of its trusted devices. Enrol a second signing device so one lost phone does
  not lock the owner out.
- **Why.** Under D48 the Apple ID is the root of trust: any passkey on it can sign a
  widening command, and whoever controls the Apple ID can add a passkey.
- **Needed by.** Step 4h. **Wait.** Hours; days if a security key must be bought.

### OA-17 Second IBKR two-factor method

- **What.** Register a second two-factor method for each IBKR username, per IBKR's
  answer to OA-3 I6.
- **Why.** The weekly login (OD-11) must survive a lost phone (MH-11).
- **Needed by.** Step 13a. **Wait.** Hours, once I6 answers.

### OA-18 Relicence of the inflect UI package

- **What.** Confirm in writing that you may relicense inflect-compliance's BUSL-1.1
  `packages/ui` into granivan. `01-facts.md` holds no fact on this licence; the port
  reports record it as BUSL-1.1 with relicensing rights unknown.
- **Why.** Step 8b1 forks the package as `@granivan/ui`.
- **Needed by.** Step 8b1. **Wait.** Hours.

### Start on day one

Every owner action starts on day one. Order by lead time, longest first:

| Order | Action | Why it comes here |
| --- | --- | --- |
| 1 | OA-6 ThetaData | Needed by Step 2a, the earliest vendor answer on the path. |
| 2 | OA-14 Alpaca data terms | A0 and A3 are needed by Step 2a. |
| 3 | OA-3 IBKR, with the OA-1 question | Needed by Step 5b; every answer before Step 13a. |
| 4 | OA-13 Anthropic | C3 is needed by Step 11H-review. |
| 5 | OA-5 TypeSafe | Needed by Step 10e. |
| 6 | OA-15 counsel, copyright, with OA-7 | Needed by Step 12a and Step 13a. |
| 7 | OA-8 tax adviser | Step 6d2 ships on the default; closed before Step 13a. |
| 8 | OA-4 Alpaca index options | Needed only by Step 17a; send with OA-14. |
| 9 | OA-9 Apple Developer Program | Enrolment time unknown. |
| 10 | OA-10 hardware and heartbeat account | Delivery time; needed by Step 1i. |
| 11 | OA-1 and OA-2 IBKR settings and second username | Step 5a0 runs during Phase 2. |
| 12 | OA-16 Apple ID and second device | Needed by Step 4h. |
| 13 | OA-18 relicence confirmation | Needed by Step 8b1. |
| 14 | OA-17 second IBKR two-factor method | After OA-3 I6 answers; before Step 13a. |
| 15 | OA-12 subscriber status | Standing; answer each questionnaire as it comes. |
| 16 | OA-11 funding | Before Step 13b, after OD-47's floor is known. |
