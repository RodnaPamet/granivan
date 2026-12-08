# Phase 16 — The wheel

> **Status: living design** — no step in this phase has started.

**Purpose.** Add the wheel to granivan. The wheel sells a put on one US stock. If the
put is assigned, it holds the shares and then sells a call against them, until the
shares are called away. It runs at IBKR only, after live stage 1. D3 puts the wheel in
scope and keeps the rule that nothing has undefined risk. A plain cash-secured put on a
stock does not fit the D34 envelope at the account sizes in OA-11 (a USD 50 strike has
a maximum loss near USD 5,000; OD-48). So OD-48 decides the shape of the wheel.
Its default (b) is a protected wheel: the put is a put credit vertical, and after
assignment the long put stays in place under the shares, so an assignment before the
long put expires does not raise the maximum loss. The short put and the long put share
one expiry, so an assignment AT expiry can arrive with the long put already lapsed
(MK-10, MK-12): 100 shares with no protection. That case is a reconciliation break, not
a normal state (Step 16b), and the time exit exists so that it happens only when an exit
fails. No model is involved anywhere in this phase. The wheel rules twin
chooses (D33), and code manages exits (D10).

**Ends when.** The wheel has its own registered edge verdict that is not NEGATIVE, its
paper evidence in `docs/hardening/phase-16.md` is reconciled to the cent with at least
one assignment (or the owner's signed record, under 16H-evidence, that live will be the
first) and zero breaks, and the owner has moved its (IBKR, wheel) binding to
LIVE at APPROVE_EACH with one lot (Step 16d2), or has recorded a decision that ends
the phase earlier.

**Depends on.** 13H-review (all of Phase 13 merged and its live drills done), and the
owner's answers to OD-48 and OD-15 before Step 16a2. If the owner answers OD-48 with
(c), "no wheel until a stated account value", the phase ends at Step 16a with the
decision and the facts recorded, and nothing else is built until that value is reached.

**On the critical path?** After live. Nothing on the path to live stage 1 waits on the
wheel; Phases 16, 17 and 18 start after 13H-review and are independent of each other
(README).

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-48 | Wheel envelope | (b) a protected wheel: a short put plus a long put below it, kept after assignment. Options (a) a separate envelope (assigned notional at most X% of the account, one name at a time) and (c) no wheel until a stated account value. Default may not ship. | 16a2 and every later step. Until answered, Step 16a is facts only. |
| OD-15 | Venue and underlyings for the wheel | (a) IBKR, single US stocks only. Default may not ship. | 16a2 and every later step |
| OD-04 | Pricing library | (a) vollib Black-76 on a parity forward for XSP, QuantLib for the wheel (MK-25). Default may ship. | none: default ships (16a2 builds the QuantLib wrapper) |
| OD-12 | Automate option exercise? | Never: granivan sends no exercise request; a long option is closed by an order instead. Default may ship. | none: default ships (16b, 16c) |
| OD-39 | FX and tax records | Lots first-in first-out; the ECB reference rate as republished by the BNB until the adviser names another under OA-8. Default may ship. | none: default ships (16b stock lots) |
| OD-50 | Licence readings per (class, use) | The register rows in force. The wheel needs rows for single-stock quotes and history, a dividend calendar and an earnings calendar. Default may not ship for a new row. | 16a3 (each new row), 16c (calendar rows), 16d (backtest row) |
| OD-53 | Daily-loss marking and the one-lot floor | Settled before Step 13a. A wheel structure is marked as every other structure. | none: settled before this phase |
| OD-58 | Broker-side combination stops | Decided in 13H-evidence. This phase places no combination stop unless that decision allows one. | none |
| OD-63 | Widening hold | 10 minutes for every widening except a trade approval. Default may ship. | none: default ships (the wheel Mandate keys are widenings) |
| OD-31 | Session windows | (a) entry windows at 10:15 and 14:30 ET on a full day; blackouts around FOMC, CPI and jobs reports. Default may ship. The wheel adds an earnings blackout per name (16c). | none: default ships |
| OD-38 | APPROVE_EACH to AUTOMATIC | (a) a 20-trade streak and a signed Mandate. This phase stays at APPROVE_EACH. A move to AUTOMATIC for the wheel is outside it. | none: not reached |

### Owner actions

| OA | Action | Needed by step |
| --- | --- | --- |
| OA-1 | IBKR account type (cash or margin), option level and margin method. A single-stock vertical needs a margin account (IB-4); a cash-secured put and a vertical need Level 3, a covered call Level 1 (IB-2). | 16a (read), 16b2 (the account-type rule) |
| OA-8 X5 | Ask the tax adviser: "How are dividends on US stock delivered by assignment withheld under the US–Bulgaria treaty, and can Section 871(m) apply to deep in-the-money options I hold (RG-14)?" | 16c (records carry a pending flag until answered), 16d2 (must be on record) |
| OA-11 | The IBKR account funded at or above the OD-47 floor. The wheel shares the account's envelope with live stage 1. | 16a (sizing report), 16d2 |
| OA-12 | Stay a personal, non-professional subscriber. Stock quotes and single-stock chains add to the market data and order meters. | always |

### Facts this phase rests on

- IB-2: options Level 3 covers the cash-secured put and spreads; Level 1 covers the
  covered call.
- IB-4: a cash account allows same-expiration spreads only on European options. A
  single-stock vertical is American, so it needs a margin account.
- IB-5: under Reg-T, the long leg of a spread must expire on or after the short leg.
- IB-6: IBIE risk-based margin; EUR 2,000 minimum equity for a margin account.
- IB-8, IB-9: single US stocks are not PRIIPs. Shares of a US ETF delivered by
  assignment become closing-only, so the wheel does not use ETFs (OD-15).
- IB-12, IB-15: BAG combination orders; WhatIf works for single orders, and for
  combinations only on a low-confidence report.
- IB-18: an exercise request is irrevocable; the IBKR deadline is 17:25 ET.
- IB-19: IBKR simulates expiration and may liquidate about 2 hours before the close.
- IB-20: before an ex-dividend date IBKR may exercise long calls or close call spreads
  in the account.
- IB-32: paper fills at the top of the book; limited combination trading on paper.
- IB-36: commissions.
- AL-3, AL-5: Alpaca's multi-leg orders have no equity leg, so a covered call cannot be
  one Alpaca order. This phase does not trade at Alpaca.
- MK-5: SPY, QQQ and IWM options are American and physically settled.
- MK-7: tick sizes. MK-10: OCC exercises by exception at 0.01 in the money.
- MK-11: FINRA 2360 sets 17:30 ET for exercise instructions on expiry day.
- MK-12: a short option slightly out of the money can still be assigned.
- MK-13: an assigned call writer delivers the stock and owes the dividend; short-call
  assignment risk rises before the ex-date. The test "extrinsic value below the
  dividend" that this phase uses (16a2, 16c, 16d0) is this phase's rule built on MK-13,
  not a fact MK-13 states.
- MK-14: OCC adjustments create non-standard deliverables.
- MK-25: QuantLib 1.44, BSD-3 style licence; American engines are needed for the wheel.
- RG-9, RG-12, RG-14: tax reporting, withholding and Section 871(m).
- DV-5: ThetaData Options Standard coverage (option history from 2016, first-order Greek
  history only). Whether it covers single-stock quotes is not in DV-5; 16a measures it.
- DV-10: Alpaca market-data plans (indicative feed free, OPRA at USD 99 a month).
- IB-9 also: IBKR may close short options or liquidate if an assignment creates a margin
  deficit. Under OD-48 (b) an assignment buys 100 shares per lot at the short strike.

### Unknowns this phase measures

- Whether IBKR paper accepts a single-stock put vertical BAG, a BAG with one STK leg and
  one OPT leg, and a BAG with one STK leg and two OPT legs (Step 16a, paper probes).
- How an assignment appears in the TWS API and in the Flex statement, and whether IBKR
  paper assigns at all (Step 16a, a held in-the-money one-lot under an exception the owner records).
- WhatIf margin on a single-stock vertical and on stock plus a long put (Step 16a).
- Which names have weekly or Monday/Wednesday expirations (MK-6), and which names fit
  D34 and D37 under the chosen OD-48 option, with COST_DRAG (D41) per name (Step 16a).
- Which source supplies licence-cleared single-stock quote history, dividend dates and
  earnings dates (Step 16a, recorded; Step 16a3 and 16c add the register rows).
- How often early assignment happens on the chosen names in the simulator and on paper
  (Steps 16d0, 16d, 16H-evidence).

### Ported from

| What | From | Used in step |
| --- | --- | --- |
| American option pricing, a dependency behind a strict wrapper: QdFp engine and a finite-difference engine with a DividendSchedule, two-engine consensus, Greeks by bumping, an explicit as-of date | QuantLib 1.44 (BSD-3 style), MK-25. Hazards turned into tests: the global evaluation date, expiry day reads as 0, day-resolution time, sentinel Greeks | 16a2 |
| Margin model by option strategy group; strategy matcher definitions | QuantConnect/Lean (Apache-2.0): `Common/Securities/Option/OptionStrategyPositionGroupBuyingPowerModel.cs`, `Common/Securities/Option/StrategyMatcher/OptionStrategyDefinitions.cs`. Idea rebuilt; if any code is translated, keep the NOTICE. Strip the brokerage-model and buying-power layers. | 16b (structure kinds and maximum loss) |
| Assignment model | QuantConnect/Lean `Common/Securities/Option/DefaultOptionAssignmentModel.cs` (Apache-2.0). Idea only. Lean ignores dividends; 16d0 adds them. | 16d0 |
| Wheel state ideas (put, assigned, call, called away) | thetagang (AGPL-3.0). Study only, clean-room: no code, no names, no structure copied. | 16b (states written from this file, not from thetagang) |
| Close a short call on the day before the ex-dividend date | DuFanYin/optra (Apache-2.0). Idea only. | 16c |
| Settlement and assignment ledger rules; assignment detected by a diff of holdings | OptionStratLib (MIT). Ideas only. | 16b (reconciler), 16d0 |
| Single-write-seam guard: one file may write a table, a test fails on a second writer | inflect-compliance `tests/guards/employee-status-single-write-seam.test.ts`. Strip the tenant and HR parts. | 16b (wheel state writer) |
| An unknown stored ladder or mode value reads as the lowest rung | inflect-compliance `src/lib/identity/write-ladder.ts` (`coerceStoredMode`). Strip the identity directions. | 16b (wheel state and `WHEEL_ENVELOPE_MODE` reads) |
| Source-constant brake, flipped in a commit of its own so that a revert is the rollback | inflect-compliance `src/lib/integrations/external-write-ladder.ts`. Strip tenant and connection naming. | 16b2 (`WHEEL_BINDING_MAX`), 16d2 (the flip) |

Not taken: thetagang's code (AGPL); Lean's buying-power code beyond the idea; any
Alpaca wheel code, because this phase does not trade at Alpaca.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-81 | Wheel details beyond OD-48 |
| OA-26 | A second paper account for drills and probes |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 16R | Re-baseline Phase 16 | 13H-review | Standard | post-live |
| 16a | Scope and facts | 16R | Standard | post-live |
| 16a2 | American pricing with QuantLib | 16a; OD-48 and OD-15 answered | Significant; live-affecting | post-live |
| 16a3 | Single-stock instruments and data | 16a2 | Significant; live-affecting | post-live |
| 16b | Strategy: wheel structures and the assignment state | 16a3 | Significant; live-affecting | post-live |
| 16b2 | Order path for the wheel | 16b | Significant; live-affecting | post-live |
| 16b3 | The wheel rules twin | 16b2 | Significant; live-affecting | post-live |
| 16c | Early assignment and ex-dividend | 16b3 | Significant; live-affecting | post-live |
| 16d0 | Simulator: American exercise, assignment and dividends | 16c | Significant | post-live |
| 16d | Backtest, paper, promotion gate | 16d0 | Significant; live-affecting | post-live |
| 16d2 | Live promotion at one lot | 16H-evidence | Significant; live-affecting | post-live |
| 16H-review | Hardening review of Phase 16 | 16d | Significant | post-live |
| 16H-evidence | Operational evidence of Phase 16 | 16H-review | Standard | post-live |

Build order is 16R, 16a, 16a2, 16a3, 16b, 16b2, 16b3, 16c, 16d0, 16d, 16H-review,
16H-evidence, then 16d2. Step 16d2 is listed before the hardening entries to keep the
16d family together; it cannot start until 16H-evidence closes.

Every step from 16a2 on changes a soak-frozen component (`py/quant`, `packages/core`,
`services/validator`, `services/executor`, `py/broker_ibkr`, `apps/worker`,
`packages/ledger` or the schema; G42). Live stage 1 is already running. So each merge
reaches live only through a promoted release manifest after the D47 dwell (5 trading
days on paper, zero reconciliation breaks). Each merge must also leave the live XSP
strategy's behaviour byte-identical: a replay of its recorded cycles gives the same
Verdicts, tickets and ExitIntents before and after the merge. The wheel binding stays
DISABLED on live until Step 16d2.

### Step 16R — Re-baseline Phase 16

**Goal.** Bring this phase file in line with the code as built, the facts sheet and every
decision taken since it was written, before any step of the phase starts.

**Depends on.** 13H-review  **Change class.** Standard  **Open decisions.** OD-48 and
OD-15 (read only; this step does not need the answers)

```text
You are implementing Step 16R of the granivan roadmap: Re-baseline Phase 16.

This is a documentation-only pull request. Change no code, no schema, no configuration.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4 objects, in particular the instrument identity, the ticket, the journal, the VenueQuote and the Mandate; §5.1 execution ladder and its brakes; §5.5 triggers and trading states; §6.3 and §6.3.1 Validator and refusal codes; §6.4.4 entry hard caps; §6.4.5 exits; §13.4 change classes; §16 licence classes; G2, G5, G7, G8, G11, G14, G15, G19, G38, G41, G42, G43, G49); docs/roadmap/00-decisions.md (D3, D10, D33, D34, D37, D38, D39, D41, D42, D47, OD-04, OD-12, OD-15, OD-39, OD-48, OD-50, OD-58, OD-63; OA-1, OA-8, OA-11, OA-12); docs/roadmap/phases/phase-16-wheel.md (the whole file); docs/roadmap/01-facts.md (IB-2, IB-4, IB-5, IB-6, IB-8, IB-9, IB-12, IB-15, IB-18, IB-19, IB-20, IB-32, IB-36, AL-3, AL-5, MK-5, MK-6, MK-7, MK-10 to MK-14, MK-25, RG-9, RG-12, RG-14, DV-5, DV-10, and the "Unknown" lists); docs/facts/ and docs/decisions/ (every file added since this phase file was written); docs/hardening/phase-2.md, phase-3.md, phase-5.md, phase-6.md and phase-13.md; docs/roadmap/phases/phase-03-strategy-backtest.md (Steps 3d, 3d2, 3e, 3g) and phase-05-ibkr.md (Steps 5a0, 5d).

Open each of these in the code as built and compare it with what this phase file assumes. Record every difference:
1. The instrument identity in packages/core (G2): does it have only option legs, or also a stock kind? What is the multiplier field?
2. The structure model and the maximum-loss function in packages/core and its twin in py/quant (G14, G15): which structure kinds exist, and how "defined risk" is checked (§6.4.4: every short leg covered by a long leg of the same right and expiry).
3. The ticket schema and the Executor hard caps in services/executor; whether a ticket can carry a one-leg order or a stock leg.
4. The reconciler in services/executor (§6.4.6, §10) and how a broker event (assignment, exercise, admin order) sets REDUCING and FROZEN (§5.5), and the ADOPT_POSITION command. Also the fake broker's ibkr personality (built in Step 1a, extended in Phase 5): which broker events it can emit today (assignment, exercise by exception, dividends, a deliverable change, an administrative close) and whether it knows stock positions and STK legs.
5. The settlement table of Step 2d (American or European, cash or physical, deliverable) and the corporate-action and non-standard deliverable refusal.
6. The pricer in py/quant (Step 3a) and whether QuantLib is already a dependency.
7. The snapshot builder and the licence register (OD-50): the rows in force and the licence class field per market-data field (G19).
8. The Mandate schema: scope (strategy versions, structures, DTE band, windows), hard caps, policy keys with declared safe directions, the loss budget (D42).
9. The exit rules and the exit ladder (§6.4.5): one working exit per structure (G38), the expiry PAGE on the 2nd trading day before expiry.
10. The simulator, fill model, experiment ledger and edge-verdict writer of Steps 3d, 3d2, 3e and 3g: can each take a second strategy version, and do they model American exercise at all?
11. The ladder module and its source-constant brakes; how a new (venue, strategy) pair is created.
12. The tax export of Step 6d2 and the FX and lot rules of OD-39.
13. The probe script of Step 5a0 (py/broker_ibkr/probes/, probe_guards.py): whether it is outside every service image, and whether its guards can build an STK leg.

Re-check in docs/roadmap/00-decisions.md: are OD-48 and OD-15 answered, and with which option? Is OA-1 closed, and is the account cash or margin? Is OA-8 X5 answered? What did 13H-evidence decide for OD-58?

Edit docs/roadmap/phases/phase-16-wheel.md where the code as built or a later decision differs: paths, names, refusal codes, policy keys, step dependencies. Keep every step id. List every difference, and the edit you made for it, in the pull-request body.

Stop and ask the owner, and do not edit around it, where a difference would change a safety rule: a structure whose maximum loss is not fixed at entry, a naked short option, a market order, a retried UNKNOWN, an exit that an entry gate could block, an IBKR value reaching the decision snapshot or a backtest, or a model on the wheel's path.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**
- [ ] Each of the thirteen contracts above is listed in the pull-request body as "matches" or with its difference and the edit made.
- [ ] Every refusal code this phase adds is checked against §6.3.1 and the code as built; none reuses an existing code for a new meaning.
- [ ] The status of OD-48, OD-15, OA-1 and OA-8 X5 is stated in the pull-request body.
- [ ] No code, schema or configuration file is changed (the diff touches `docs/` only).
- [ ] Every new fact file since the phase file was written that binds American options, assignment, dividends or single stocks is cited in the edited phase file.

**Exit.** The phase file matches the code as built and the decision register, and the
pull request lists every difference found.

### Step 16a — Scope and facts

**Goal.** Record, from primary sources and paper probes, what the wheel rests on at
IBKR: the account type, the order shapes IBKR accepts, how assignment shows up, the
margin, and which names fit the envelope under each OD-48 option. Write the scope
document the owner signs. This step builds no trading code. It may start before OD-48
is answered; until OD-48 is answered it is the whole phase.

**Depends on.** 16R  **Change class.** Standard  **Open decisions.** OD-48 and OD-15
(default may not ship; this step informs them and does not need them)

```text
You are implementing Step 16a of the granivan roadmap: Scope and facts.

This step writes facts, reports, one scope document and one probe script. It changes no code on any trading path, no service, no schema, and no Mandate. No model is involved.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.5 triggers, §6.4.4 hard caps, §16 licence classes, G19, G41, G49); docs/roadmap/00-decisions.md (D3, D34, D37, D39, D41, OD-15, OD-48, OD-50, OA-1, OA-8, OA-11, OA-12); docs/roadmap/phases/phase-16-wheel.md ("Step 16a" and "Before you start"); docs/roadmap/01-facts.md (IB-2, IB-4, IB-5, IB-6, IB-8, IB-9, IB-12, IB-15, IB-18, IB-19, IB-20, IB-29, IB-32, IB-36, MK-5, MK-6, MK-7, MK-10 to MK-14, MK-25, DV-5, DV-10); docs/roadmap/phases/phase-05-ibkr.md (Step 5a0: the probe script, its guards and its licence rule); the code as built: py/broker_ibkr/probes/ (probe_guards.py and ibkr_paper_xsp.py); the licence register deploy/licences.yaml.

Before you change anything, check that the IBKR paper binding exists and is separate from live (G41); that the Step 5a0 probe script and its guards exist in py/broker_ibkr/probes/ and that no service image contains that folder; and that OA-1 is answered in docs/decisions/ or docs/facts/. Then ask the owner in this session which IBKR paper account the probes use. If it is the account the paper stack reconciles, a hand-placed probe is a position the reconciler cannot attribute: a reconciliation break on paper (§6.4.6, G10) that sets REDUCING and restarts any D47 dwell in progress. Stop, and run no probe on that account until the owner records in docs/decisions/ how the probes are kept apart from the paper stack. If one check differs, stop and report the difference. Do not build around it.

The probes reuse the Step 5a0 pattern and its rules unchanged: a new script py/broker_ibkr/probes/ibkr_paper_wheel.py, one sub-command per probe, run by the owner one at a time; it imports probe_guards.py, refuses to run unless the connected account is the recorded paper account, sends limit orders only and one lot (or 100 shares) only, and keeps prices as decimal.Decimal until the last call. Extend probe_guards.py to build an STK leg and a one-leg OPT order, with unit tests that open no socket. IBKR quotes the script reads set its limits only; no quote, chain or fill price is written to a file the repo tracks (D39). Granivan's Validator and Executor are not in this path, so the owner reads every order before it is sent.

1. Account. Record as a fact: the IBKR account type (cash or margin), the option level, and the margin method (OA-1; IB-2, IB-4, IB-6). If the account is cash, write in the fact and in the pull-request body that a single-stock vertical cannot be traded in it (IB-4), so OD-48 (b) needs a margin account, and that converting is an owner decision.
2. Paper probes, by hand, on IBKR paper only, one lot each, limit orders only, never in CI (G49), each recorded as a fact with times, order states and hashed order ids:
   a. a single-stock put credit vertical BAG on adjacent listed strikes, same expiry: open at a limit, a resting GTC profit-take (D38), then a close;
   b. a WhatIf on that BAG, and on 100 shares plus one long put, recording initial and maintenance margin (IB-15 says combination WhatIf is low confidence: write the confidence);
   c. a BAG with one STK leg (sell 100) and one OPT leg (sell a long put to close), and a BAG with one STK leg and two OPT legs (buy back a short call, sell 100 shares, sell a long put): accepted or refused, and the error text if refused (IB-12, IB-32);
   d. a one-leg covered call sale (sell to open one call) against 100 paper shares;
   e. assignment: hold one one-lot short put vertical through expiry on paper, under an exception the owner records in docs/decisions/ for this probe only, and record what the TWS API reports (position change, execution, any message) and what the Flex statement shows the next day. Record which legs were in the money at the close: a short leg in the money with the long leg out of the money leaves shares with no long put; both legs in the money gives an assignment and an exercise by exception (MK-10) that net to no shares. Record whether IBKR's expiration process (IB-19) closed or liquidated the position before the close. Record whether paper assigns at all. If it does not, write that the assignment path is unproven on paper and must be proven in 16H-review with the fake broker and in 16d2 on live. If shares arrive, close them with a limit sale (and sell any remaining long put) through the probe script, and record both closes.
   f. WhatIf on buying 100 shares of each candidate name (the margin an assignment would need), so the sizing report can state the margin of an assigned position (IB-9: IBKR may liquidate after an assignment that creates a margin deficit).
3. Names. Build a report of candidate single US stocks (not ETFs: IB-9; OD-15) with listed options: expirations (monthly, weekly, Monday/Wednesday per MK-6, measured, never assumed), strike spacing, tick sizes (MK-7), typical bid-ask width of an adjacent-strike vertical from licence-cleared non-IBKR quotes, commissions (IB-36), and COST_DRAG (D41) per name. Use no IBKR data in the report (D39).
4. Sizing. For each OD-48 option, compute per name the maximum loss of one lot at the account value of OA-11: (a) strike × 100 − premium against X% of the account; (b) strike width × 100 − credit, against D34's 0.5% and D37's 2% one-lot floor; (c) the account value at which (a) first fits. Also state per name the cash or margin one assignment needs (short strike × 100, and the probe 2f WhatIf), against the account value. Money in the report is exact decimal with its currency (G1), never a float. State which names fit. This report is input to OD-48; it decides nothing.
5. Data sources. List what supplies single-stock quotes, quote history, dividend dates and amounts, and earnings dates, with the licence class of each (§16: OWN, IBKR, ALPACA_BROKERAGE, ALPACA_MSA, THETADATA, PUBLIC) and the use each class may not have (IBKR: never snapshot, tape, backtest, model; D39). Name the register rows that 16a3, 16c and 16d will need. DV-5 covers ThetaData's options plan; whether that plan, or another, carries single-stock quotes and quote history is unknown until you read the vendor's own page, so record it as measured or unknown. ALPACA_MSA is plumbing only and never decision data or history (§16). Ask no vendor for a confirmation here; record what their written terms say and what stays unknown.
6. Scope document: docs/roadmap/wheel-scope.md, plain words, for the owner to read before answering OD-48 and OD-15: what the wheel is, the three OD-48 shapes with one worked example each, the account-type need, assignment and what it does to the account, dividends and early assignment (MK-13, IB-20), the tax question of OA-8 X5, and what this phase builds under each answer.
7. If OD-48 is answered (c), write docs/decisions/OD-48.md if it does not exist, mark every later step in this phase file "not built: OD-48 (c)", and stop.

Tests: unit tests for the probe guards (STK leg, one-leg OPT order, limit only, one lot, paper account only), with no socket opened. No test on a trading path. A probe is a recorded run, not a CI test (G49). Run the docs checks that CI runs on docs/.

Deliver per the Definition of done. This step is Standard (facts, reports, documentation and a probe script outside every service image; no trading path changes).
```

**Hardening.**
- [ ] The account type, option level and margin method are a fact file with source and read date.
- [ ] Each of probes 2a to 2f is a fact file, or is listed with the reason it was not run; none used a market order or ran in CI.
- [ ] The assignment probe states plainly whether IBKR paper assigned, which legs were in the money at the close, and whether IBKR's expiration process acted first (IB-19).
- [ ] The sizing report states, per name, the cash or margin one assignment needs.
- [ ] The names report uses no IBKR-delivered value; each quote source in it carries its licence class.
- [ ] The sizing report covers all three OD-48 options and states the account value used.
- [ ] MK-6's list of Monday/Wednesday names is measured from a source, not assumed.
- [ ] `docs/roadmap/wheel-scope.md` exists and names every open decision and owner action this phase needs.
- [ ] The diff changes no file under `services/`, `packages/` or `apps/`, and under `py/` only files in `py/broker_ibkr/probes/`.
- [ ] No probe ran on the account the paper stack reconciles without the owner's recorded decision on how the two are kept apart.

**Exit.** The facts, the names and sizing reports and the scope document are recorded,
and the owner has what is needed to answer OD-48 and OD-15.

### Step 16a2 — American pricing with QuantLib

**Goal.** Price American single-stock options with dividends in `py/quant`, through a
strict wrapper around QuantLib, so the wheel's candidates, marks and early-assignment
checks never use a European model. The XSP pricer is not touched.

**Depends on.** 16a; OD-48 and OD-15 answered  **Change class.** Significant;
live-affecting  **Open decisions.** OD-48, OD-15 (default may not ship), OD-04

```text
Do not start until the owner has answered OD-48 and OD-15.

You are implementing Step 16a2 of the granivan roadmap: American pricing with QuantLib.

No model is involved in this step. This step prices; it sends no order.

Read first: CLAUDE.md and py/quant/CLAUDE.md; docs/roadmap/02-architecture.md (§17 time; G3, G14, G15, G42, G49); docs/roadmap/00-decisions.md (OD-04, OD-15, OD-48); docs/roadmap/phases/phase-16-wheel.md ("Step 16a2" and "Ported from"); docs/roadmap/01-facts.md (MK-5, MK-12, MK-13, MK-25); docs/roadmap/04-port-github.md (the QuantLib rows and its hazards); the code as built: py/quant (the vollib Black-76 pricer of Step 3a, its typed IV outcomes, how time to expiry is computed).

Before you change anything, check that the XSP pricer computes time to expiry itself from the session table and returns typed outcomes rather than sentinels; that py/quant has a dependency lock file; and that docs/decisions/OD-48.md and OD-15.md exist with an answer other than OD-48 (c). If one differs, stop and report the difference. Do not build around it.

1. Dependency. Add QuantLib 1.44 (BSD-3 style licence, MK-25) to the py/quant lock file, pinned by exact version and hash (G33). The CI licence check must pass; record the licence in the implementation note.
2. Wrapper. One module, `py/quant/american.py` (or the name the package convention gives), is the only place that imports QuantLib; a guard test fails on any other import. The wrapper:
   a. takes an explicit as-of instant on the database clock and sets QuantLib's evaluation date inside the call, restoring it after, so the global evaluation date never leaks between calls;
   b. computes time to expiry itself, in seconds, from the session table (the option's last trading moment), and passes it so that day resolution never decides a price;
   c. refuses to price on expiry day (`EXPIRY_DAY_NOT_PRICED`) instead of returning QuantLib's zero;
   d. takes a DividendSchedule of (ex-date, cash amount) from the caller; an empty schedule is stated by the caller, never assumed;
   e. prices with two engines and returns `PRICE_DISAGREES` when they differ by more than a named tolerance constant. 04-port-github.md (QuantLib row) says QdFp suits a continuous yield and the finite-difference engine takes a DividendSchedule. Check in the QuantLib 1.44 documentation which American engines accept a discrete DividendSchedule. With no ex-date before expiry the pair is QdFp and the finite-difference engine. With an ex-date before expiry, if QdFp cannot take the schedule, the pair is the finite-difference engine and another QuantLib engine that can; name it in the implementation note. If no second engine accepts a discrete schedule, stop and report: never price a dividend case with one engine;
   f. computes Greeks by bumping (delta, gamma by spot; vega by volatility; theta by one trading day) and never returns an engine's sentinel Greek;
   g. returns implied volatility as a typed outcome (OK, NO_SOLUTION, BELOW_INTRINSIC, PRICE_DISAGREES), as the XSP pricer does;
   h. returns the early-exercise boundary flag that 16c needs: whether, on the day before an ex-date, the call's extrinsic value is below the dividend.
3. Inputs: the stock price and option quotes come from the snapshot, never from IBKR (D39). Interest rate source as Step 3a uses. QuantLib computes in floats; the wrapper converts its inputs from decimals and returns every price and Greek as a decimal under a stated rounding rule with its currency where it is money (G1); no float leaves the wrapper. A model price never sets an order limit: limits come from the VenueQuote (§4.9, G11).
4. Name the tolerance constant and the bump sizes in the wrapper module, each with a one-line reason.
5. Out of scope: any use in a Verdict, an order or a backtest. Steps 16b3, 16c and 16d0 wire it in.

Tests: known values from a published source (G15; cite it in the test) and against a binomial tree at 1,000 steps (agreement inside the tolerance); an American put with no dividend is worth at least the European put; an American call with no dividend equals the European call within the tolerance; a dividend before expiry lowers the call and raises the early-exercise flag when extrinsic < dividend; expiry day is refused; two calls in a row with different as-of dates give the same results as each alone (no leaked evaluation date); a container clock skewed by a day gives the same result; a guard test that only the wrapper imports QuantLib; the XSP pricer's outputs on its recorded fixtures are byte-identical. CI calls no vendor (G49).

Deliver per the Definition of done. This step is Significant and live-affecting (py/quant is soak-frozen, G42). Rollback: revert the commit and promote the previous manifest; nothing on the live path calls the wrapper yet. Risk: a dependency that changes shared numerical state used by the XSP pricer; the byte-identical XSP fixture test is the check.
```

**Hardening.**
- [ ] Only the wrapper imports QuantLib, held by a guard test.
- [ ] Expiry day returns `EXPIRY_DAY_NOT_PRICED`, never a price of zero.
- [ ] Two engines that disagree return `PRICE_DISAGREES`, never one of the two prices.
- [ ] No Greek is ever a sentinel value; each is computed by bumping and is finite or a typed refusal.
- [ ] Time to expiry is computed in seconds from the session table on the database clock; a skewed container clock changes nothing.
- [ ] The evaluation date does not leak between calls.
- [ ] The XSP pricer's recorded fixtures give byte-identical outputs.
- [ ] QuantLib's version, hash and licence are recorded.
- [ ] No float leaves the wrapper (G1); a test feeds the wrapper's outputs to a type check that refuses a float.
- [ ] No order limit reads the wrapper; limits come from the VenueQuote only.

**Exit.** American options with a dividend schedule are priced with two engines behind
one wrapper, every hazard is a test, and the XSP pricer is unchanged.

### Step 16a3 — Single-stock instruments and data

**Goal.** Give the system a stock instrument and single-stock option chains, with the
licence class of every field. Stock quotes and single-stock chains enter the snapshot
from licence-cleared sources only. The settlement table knows American, physically
settled, 100-share options. Nothing trades yet.

**Depends on.** 16a2  **Change class.** Significant; live-affecting  **Open decisions.**
OD-15, OD-50 (each new register row may not ship on a default)

```text
Do not start until the owner has answered OD-48 and OD-15.

You are implementing Step 16a3 of the granivan roadmap: Single-stock instruments and data.

No model is involved. This is a data step: every source you add carries a licence class, and every (class, use) pair you need is a row in the licence register before it is used (OD-50, G19). A use with no row is refused with LICENCE_NOT_CLEARED.

Read first: CLAUDE.md and the CLAUDE.md files of packages/core, py/collector and py/quant; docs/roadmap/02-architecture.md (§4 instrument identity and snapshot, §16 licence classes, G2, G14, G15, G19, G41, G42, G43, G49); docs/roadmap/00-decisions.md (D39, OD-15, OD-50, OA-12); docs/roadmap/phases/phase-16-wheel.md ("Step 16a3"); the Step 16a facts on data sources and the names report; docs/roadmap/01-facts.md (IB-9, MK-5, MK-6, MK-7, MK-14, DV-5, DV-10); the code as built: packages/core (instrument identity), py/collector, the snapshot builder, the settlement table of Step 2d, the licence register deploy/licences.yaml.

Before you change anything, check that the instrument identity is a closed union keyed as G2 says; that every market-data field carries a licence class; that the snapshot builder refuses a field with no register row; that the settlement table refuses a non-standard deliverable (MK-14); and that the register rows Step 16a named exist and are signed. If a row is missing, stop: the owner signs the reading record or the vendor answers first. Do not build around it.

1. Instrument. Add a stock kind to the instrument identity in packages/core: symbol, primary exchange, currency USD, multiplier 1. Its twin in py/quant. A union member added without a case in every switch must fail the type check, in both languages. Forward-only, expand-only migration.
2. Settlement table. Add rows for single-stock options: American, physically settled, deliverable 100 shares of the named stock. Any option whose deliverable differs (MK-14: an OCC adjustment, a cash component, another symbol) is refused with the reason Step 2d uses as built for a changed deliverable. If Step 2d has no stable refusal code for it, add `NON_STANDARD_DELIVERABLE` to §6.3.1 in this pull request. An open structure on such an option pages and is FROZEN.
3. Underlying list. The allowed names are a signed Mandate key `wheel_underlyings` (a list; safe direction: shorter). An underlying that is an ETF or not a single US stock is refused `UNDERLYING_NOT_SINGLE_STOCK` (a new code; add it to §6.3.1 in this pull request). IB-9 is the reason ETFs are out.
4. Collection. Stock quotes (NBBO and last) and single-stock option chains for the listed names, from the sources and licence classes in the register: for example ALPACA_BROKERAGE or THETADATA, as 16a recorded. ALPACA_MSA is plumbing only (§16) and never builds a decision-grade field or history (G16). IBKR-delivered data never enters the snapshot, the tape or any history (D39). Respect OA-12: count the extra subscriptions and requests against the meters.
5. Snapshot. Add stock quotes and single-stock chains to the decision snapshot with their licence class and receipt time. A stock quote older than the signed Mandate key `stock_quote_max_age_s` (safe direction: lower; no code default, G12) is stale; staleness is a field in the snapshot's quality vocabulary (Step 2a: stale, unavailable and zero are different), and Step 16b2 refuses a wheel entry on it.
6. Out of scope: any strategy, order or exit.

Tests: a stock quote older than `stock_quote_max_age_s` is marked stale and a missing key leaves the quote stale, never fresh; a stock instrument round-trips through packages/core and py/quant with equal identity; an exhaustive-switch test fails when a case is missing; a non-standard deliverable is refused; an ETF is refused UNDERLYING_NOT_SINGLE_STOCK; a field with no register row is refused LICENCE_NOT_CLEARED; an IBKR-class field never reaches the snapshot or the tape (G43 `vendor_blob` check); the XSP snapshot is byte-identical for recorded inputs. CI uses recorded fixtures only and calls no vendor (G49).

Deliver per the Definition of done. This step is Significant and live-affecting (schema, packages/core, the collector and the snapshot). Rollback: revert and promote the previous manifest; the new columns and rows are unused by it. Risk: a licence breach through a new field, and a change in the XSP snapshot; the tests above are the checks.
```

**Hardening.**
- [ ] The stock kind exists in both languages and a missing switch case fails the type check.
- [ ] Every new market-data field has a licence class and a register row; one without a row is refused LICENCE_NOT_CLEARED.
- [ ] No IBKR-class value reaches the snapshot, the tape or history.
- [ ] No ALPACA_MSA field is decision-grade or stored as history; a test marks a snapshot built from it `plumbing_only` and the LIVE Validator refuses it `DATA_NOT_DECISION_GRADE` (G16).
- [ ] A non-standard deliverable is refused and an open structure on one is FROZEN with a PAGE.
- [ ] An ETF or a non-US name is refused `UNDERLYING_NOT_SINGLE_STOCK`.
- [ ] `wheel_underlyings` and `stock_quote_max_age_s` are signed keys with a declared safe direction and no code default.
- [ ] The XSP snapshot is byte-identical for recorded inputs.

**Exit.** The system can name a stock, collect licence-cleared single-stock data and
refuse what it cannot settle, and nothing trades on it yet.

### Step 16b — Strategy: wheel structures and the assignment state

**Goal.** Model the wheel's structures and make assignment a first-class state, moved
only on broker evidence by one writer, the reconciler. Under OD-48 (b) every state has
a maximum loss fixed at entry that assignment never raises. Stock lots are accounted
first-in first-out.

**Depends on.** 16a3  **Change class.** Significant; live-affecting  **Open decisions.**
OD-48, OD-15 (default may not ship), OD-12, OD-39

```text
Do not start until the owner has answered OD-48 and OD-15.

You are implementing Step 16b of the granivan roadmap: Strategy: wheel structures and the assignment state.

No model is involved. This step adds structure kinds, a state machine and accounting. It sends no order.

Read first: CLAUDE.md and the CLAUDE.md files of packages/core, py/quant, packages/ledger and services/executor (the reconciler lives there, §6.4.6, §10); docs/roadmap/02-architecture.md (§4 structures and maximum loss, §4.13 ledger, §5.4, §5.5 triggers and trading states, §6.4.4, §6.4.6 reconciler, §13.6 testing per layer, G1, G2, G7, G8, G10, G14, G15, G25, G38, G42); docs/roadmap/00-decisions.md (D3, D34, D37, OD-12, OD-39, OD-48); docs/decisions/OD-48.md; docs/roadmap/phases/phase-16-wheel.md ("Step 16b" and "Ported from"); the Step 16a facts on how assignment appears in the TWS API and Flex; docs/roadmap/01-facts.md (IB-5, IB-9, IB-18, AL-5, MK-10, MK-11, MK-12, MK-14); inflect-compliance tests/guards/employee-status-single-write-seam.test.ts and src/lib/identity/write-ladder.ts (ideas only); the code as built: the structure model, the maximum-loss function in both languages, the reconciler, ADOPT_POSITION, the fake broker and its ibkr personality (built in Step 1a).

Before you change anything, check that maximum loss is computed in packages/core and in py/quant with a property test that they agree (G14, G15); that the reconciler is the only writer of position rows; that a broker event sets REDUCING, FROZEN and a PAGE (§5.5); and that docs/decisions/OD-48.md records option (a) or (b). If one differs, stop and report the difference. Do not build around it.

1. Envelope mode. Add the named constant `WHEEL_ENVELOPE_MODE`, read from the signed Mandate key `wheel_envelope_mode` (values `protected`, `separate`; safe direction `protected`). An absent or unknown stored value reads as no wheel at all, and every wheel entry is refused `WHEEL_SCOPE_UNDECIDED` (a new code). This follows the write-ladder idea: an unknown value reads as the lowest rung.
2. Structure kinds, in packages/core and py/quant, each with a maximum loss fixed at entry. Build only the kinds of the mode docs/decisions/OD-48.md chose: `protected` for (b), `separate` for (a). The other mode is not built in this phase: a stored `wheel_envelope_mode` naming it reads as no wheel (`WHEEL_SCOPE_UNDECIDED`), and a test proves it. The same holds for every "under `protected`" or "under `separate`" rule in Steps 16b2 to 16d0: build the chosen mode's rules only.
   - `protected`: PUT_VERTICAL (short put K1, long put K2 < K1, same expiry, adjacent listed strikes by default); ASSIGNED_PROTECTED (100 shares at K1 plus the long put K2): maximum loss (K1 − K2) × 100 − credit received, unchanged by assignment; COVERED_PROTECTED (ASSIGNED_PROTECTED plus one short call whose expiry is on or before the long put's): maximum loss unchanged, the call only lowers it.
   - `separate`: CSP (one short put, cash reserved = strike × 100); STOCK_LOT (100 shares); COVERED_CALL (STOCK_LOT plus one short call). Maximum loss is strike × 100 − premium for CSP and the stock cost basis for STOCK_LOT. This kind is defined risk only because the cash or the shares cover it; the Validator checks the cover in 16b2.
   A naked short call or a naked short put on margin is never a structure kind (D3).
3. Extend the defined-risk check of §6.4.4: a short call is covered by a long call of the same expiry (as today) or by 100 reconciled, unpledged shares of the same underlying per contract. A short put under `separate` is covered by reserved cash. Nothing else counts as cover. Write this in §6.4.4 in the same pull request.
4. Wheel state. One row per wheel cycle: PUT_OPEN, ASSIGNED, COVERED, CALLED_AWAY, EXITING, CLOSED, with the structure kind each state holds. A state moves only on broker evidence (G8): an execution, a position change, or a statement line. One writer, the reconciler; a guard test fails on any other writer of the table. An unknown stored state reads as EXITING with the structure FROZEN and a PAGE.
5. Assignment and expiry. The reconciler detects assignment by a diff of holdings (shares appear, the short option disappears), matched to the expected deliverable from the settlement table. A matching assignment on a wheel structure moves PUT_OPEN to ASSIGNED, or COVERED to CALLED_AWAY, and writes the lots. A mismatch (wrong share count, another symbol, a cash component, an unexpected exercise of a long option) is a reconciliation break: FROZEN on the structure, REDUCING on the account, a PAGE, and ADOPT_POSITION by the owner to resolve (G10). Today §5.5 sets REDUCING on the account, FROZEN on the structure and a PAGE for every broker event, a matching assignment included, lifted only by a signed command; keep that rule unchanged. So after every assignment no automatic exit runs on that structure until the owner unfreezes it (§5.4). A narrower scope for an expected assignment is an owner decision, not this step's.
   More cases the reconciler must get right:
   a. Assignment with the protection gone. After any assignment, recompute the position's maximum loss from the legs actually held. If the long put is absent (it expired with the short put at the same expiry, MK-10, MK-12), was exercised, or expires before the next trading day, the shares are unprotected and the recorded maximum loss no longer holds: that is a reconciliation break (FROZEN, REDUCING, PAGE), never a quiet move to ASSIGNED.
   b. Both legs settled at expiry. A short put assigned and the long put exercised by exception in the same expiry (shares in, shares out, both options gone) is one matched settlement that ends the cycle at a realised loss within the recorded maximum loss; a test proves it is not read as a break and not as ASSIGNED.
   c. A stale resting order. After an assignment or a call-away, the structure's resting profit-take (D38) names legs that no longer match the reconciled legs. The reconciler records it as stale in the PAGE, places no missing profit-take for that structure, and no new exit for it is sent until a broker cancel confirmation for the stale order is on record (G8, G38).
6. Exercise. granivan never sends an exercise request (OD-12); a long option is closed by an order. A long option that OCC exercises by exception (MK-10) appears as a broker event and is handled as in 5.
7. Fake broker. Extend the fake broker's ibkr personality so the reconciler can be tested on broker evidence, each event switchable per test as the existing fault injection is: stock positions; assignment of a short put that delivers 100 shares per contract; a call-away; an exercise by exception at expiry (MK-10); a short put assigned and its long put exercised in the same expiry; a long put that lapses while the short put is assigned (MK-12); a deliverable change on an open option (MK-14); an administrative close or exercise before an ex-date (IB-20); dividend, withholding and payment-in-lieu activities. Keep the alpaca personality unchanged; the shared contract suite stays green in both personalities.
8. Lots and accounting in packages/ledger: stock lots first-in first-out (OD-39); cost basis = strike − premium received per share is recorded as a derived field, as an exact decimal with its currency, never a float and never rounded into the lot (G1), while the lot keeps the broker's execution price; amounts as integer minor units with their currency in the type: the EUR amount, the original USD amount and `fx_source` (OD-39, G1); every row hash-chained (G25). Assignment, called-away and dividend rows have their own record types.
9. Venue. Every wheel structure kind is an IBKR structure. IBKR may close short options or liquidate if an assignment creates a margin deficit (IB-9); that action is a broker event handled as in 5. Alpaca's multi-leg orders carry no equity leg (AL-5), so no wheel structure kind is defined for Alpaca and no wheel state names an Alpaca account.
10. Out of scope: orders, candidates, exits, ex-dividend rules. The legging policy for a stock-plus-option exit is Step 16b2's (instruction 6 there): this step only records the stale-order and broker-event cases above.

Tests (real Postgres and the fake broker for the reconciler, no journal mocks, §13.6; CI calls no broker, G49): property tests that packages/core and py/quant give equal maximum loss for every structure kind on random inputs (G14); under `protected`, assignment never raises the recorded maximum loss; a short call with 99 shares is not covered; a short call with shares pledged to another structure is not covered; state moves only on fixtures of broker evidence; a mismatched deliverable gives FROZEN, REDUCING and a PAGE; a matching assignment also gives FROZEN, REDUCING and a PAGE (§5.5); an assignment with the long put lapsed or exercised is a break, not ASSIGNED; a same-expiry assignment plus exercise by exception nets to a closed cycle; a stale resting profit-take after an assignment blocks the structure's next exit until its cancel is confirmed; every maximum-loss function has a known worst case and a sign check (G15); a guard test that only the reconciler writes the wheel state; an unknown stored state reads as EXITING and FROZEN; FIFO lot tests across partial call-aways; the XSP replay gives byte-identical Verdicts.

Deliver per the Definition of done. This step is Significant and live-affecting (packages/core, packages/ledger, the reconciler in services/executor, the fake broker and the schema). Rollback: revert and promote the previous manifest; the new tables are unused by it. Risk: a change to the defined-risk check that admits a naked short; the property tests and the cover tests are the checks. A second risk: shares left unprotected after an expiry assignment; the lapsed-protection break test is the check.
```

**Hardening.**
- [ ] Both languages give equal maximum loss for every structure kind (G14 property test).
- [ ] Under `protected`, no sequence of broker events raises a structure's recorded maximum loss without a break: a sequence that would (the long put lapsed or exercised) sets FROZEN, REDUCING and a PAGE.
- [ ] A short call is covered only by a same-expiry long call or 100 reconciled, unpledged shares per contract.
- [ ] No structure kind holds a naked short option.
- [ ] The wheel state moves only on broker evidence, and only the reconciler writes it (guard test).
- [ ] An unknown `wheel_envelope_mode` or wheel state reads as the safest value, and a stored mode that OD-48 did not choose reads as no wheel (`WHEEL_SCOPE_UNDECIDED`).
- [ ] A mismatched deliverable is a break resolved only by the owner's ADOPT_POSITION.
- [ ] A matching assignment sets REDUCING, FROZEN and a PAGE as §5.5 says; no step narrows that.
- [ ] Shares left without their long put after an assignment are a break, never ASSIGNED.
- [ ] A resting profit-take whose legs no longer match is cancelled by broker evidence before any new exit for that structure; there is never a second working exit (G38).
- [ ] Stock lots are FIFO, cost basis is an exact decimal with its currency, and every ledger row is hash-chained.
- [ ] The fake broker's ibkr personality emits every wheel broker event listed in instruction 7, and the contract suite is green in both personalities.
- [ ] The XSP replay is byte-identical.

**Exit.** Wheel structures and assignment are modelled with fixed maximum loss, one
writer moves the state on broker evidence, and the XSP strategy is unchanged.

### Step 16b2 — Order path for the wheel

**Goal.** Let the Validator and the Executor accept exactly the wheel's orders and
nothing more: the opening put structure, a covered call sold against reconciled
shares, and exits that sell stock only to close a wheel structure. Stock is never
bought by an order. A stock-plus-option exit uses one combination order where IBKR
accepts it (G11). A fixed risk-reducing leg order is built only if IBKR refuses a shape
and the owner has recorded a decision that allows it, because legging departs from G5
and G11. The wheel binding is held
at PAPER by a source constant until Step 16d2.

**Depends on.** 16b  **Change class.** Significant; live-affecting  **Open decisions.**
OD-48, OD-15 (default may not ship), OD-58, OD-63

```text
Do not start until the owner has answered OD-48 and OD-15.

You are implementing Step 16b2 of the granivan roadmap: Order path for the wheel.

This is an order-path step. These rules hold without exception: limit orders only, stock orders included; one sender (the Executor, under its lease and epoch); seal before send (SEND_ATTEMPTED is journalled before the first byte, G6); an UNKNOWN order is never retried (G7): it sets REDUCING on the account and FROZEN on its structure; exits are never blocked by an entry gate (G11); fail closed for new risk; a journal that cannot be written sets SEND_BLOCKED; only the owner sets HALTED. No model is involved.

Read first: CLAUDE.md and the CLAUDE.md files of services/validator, services/executor, py/broker_ibkr and packages/core; docs/roadmap/02-architecture.md (§4 ticket and journal, §4.9 VenueQuote, §4.11 Mandate, §5.1 ladder and brakes, §5.5, §6.3 order of checks, §6.3.1 refusal codes, §6.4.4, §6.4.5, G1, G2, G5, G6, G7, G8, G9, G10, G11, G12, G13, G25, G38, G41, G42, G45); docs/roadmap/00-decisions.md (D3, D34, D37, D38, D39, D41, D52, OD-48, OD-58, OD-63, OA-1); docs/roadmap/phases/phase-16-wheel.md ("Step 16b2"); the Step 16a probe facts (which BAG shapes IBKR paper accepted); docs/roadmap/01-facts.md (IB-2, IB-4, IB-5, IB-12, IB-15, IB-32); inflect-compliance src/lib/integrations/external-write-ladder.ts (the brake idea only); the code as built.

Before you change anything, check that the ticket schema names its legs with instrument identities from packages/core; that the Executor refuses a ticket whose legs or limit differ from the signed ticket; that the exit path of §6.4.5 sends one combination with legs exactly the reconciled open legs; that one working exit per structure is enforced (G38); and that the Step 16a facts record whether each BAG shape was accepted. If one differs, stop and report the difference. Do not build around it.

1. Brake. Add `WHEEL_BINDING_MAX = 'PAPER'` beside the ladder's other source-constant brakes: any (venue, strategy) pair for a wheel strategy reads at most PAPER, whatever is stored. Step 16d2 flips it in a commit of its own.
2. Account type. A wheel entry is refused `ACCOUNT_TYPE_NOT_ALLOWED` (new code) unless the recorded account type allows it: under `protected` a margin account (IB-4); under `separate` a cash-secured put needs the cash reserved and option Level 3 (IB-2). The account type is read from the signed Mandate key `account_type` (values `cash`, `margin`; safe direction `cash`; no code default), which the owner signs to match the OA-1 fact. No process reads the fact file at run time. If the IBKR read service already reports the account's margin type, compare it with the key and refuse `ACCOUNT_TYPE_NOT_ALLOWED` on a mismatch; if it does not, say so in the pull-request body and add no new broker read in this step.
3. Mandate keys (each with a declared safe direction and no code default, G12; a widening takes the OD-63 hold): `wheel_max_open_cycles` (safe: lower), and under `separate` only `wheel_max_assigned_notional_pct` (safe: lower) and `wheel_max_names` (safe: lower). Forward-only, expand-only migration.
4. Validator entry rules, in the §6.3 order, every rule run every time (G13), each new code added to §6.3.1 in this pull request:
   - the existing envelope rules (D34, D37, COST_DRAG of D41, LOSS_BUDGET_EXHAUSTED of D42) apply to every wheel structure with the maximum loss from 16b;
   - `STOCK_ORDER_NOT_ALLOWED`: any order that buys stock, including a buy-write; and any stock sale that is not the exit of a wheel structure holding those shares;
   - `STOCK_COVER_MISSING`: a covered call where the account does not hold 100 reconciled, unpledged shares per contract of that underlying, or where the shares belong to another structure;
   - `STOCK_UNPROTECTED`: under `protected`, a covered call on shares whose long put is missing, or whose long put expires before the call;
   - `WHEEL_NOTIONAL_LIMIT` and `WHEEL_NAME_LIMIT`: under `separate`, the assigned notional or the count of names would exceed the signed key;
   - `ASSIGNMENT_MARGIN_SHORTFALL`: the cash or margin needed if every open wheel short put were assigned at once (short strike × 100 per lot, summed, as the 16a probe 2f WhatIf measured it) exceeds the account's excess liquidity in the latest broker account read (licence class OWN). IB-9 says IBKR may liquidate after an assignment that creates a margin deficit; this rule keeps that from being granivan's doing. The broker's WhatIf on the opening order still decides margin (G9);
   - under `separate`, every entry is also refused `WHEEL_SCOPE_UNDECIDED` until a decision record states how the separate envelope counts against D34's daily loss, open risk and drawdown. Do not invent that rule.
   - an entry whose snapshot marks the underlying's stock quote stale, missing or unavailable (Step 16a3) is refused `DATA_NOT_DECISION_GRADE` (the existing code; the stock quote is a decision-grade input of every wheel entry).
5. Order shapes. Entry under `protected`: one BAG put vertical (never legged; G5 unchanged). Entry under `separate`: one short put, limit. Covered call: one OPT sell-to-open, limit. Every order is a limit inside the price policy, read against a fresh IBKR VenueQuote at send (D39 allows IBKR data for orders only).
6. Exits (§6.4.5). One working exit per structure (G38). An option-only structure exits as one combination with legs exactly the reconciled open legs. A structure with stock exits as one BAG with the STK leg and the OPT legs where the 16a probe recorded that IBKR accepts that shape. A legged exit departs from G5 ("never leg out of a spread") and G11 ("an exit is one combination order"), and no owner decision allows it today. So: if the 16a probes recorded every stock-plus-option exit shape as accepted, build no legged path at all. If one shape was refused, stop and ask the owner before building the fallback below; build it only after the owner's decision is recorded in docs/decisions/, and cite that file in §6.4.5 in this pull request. Until then a wheel entry that could lead to a refused exit shape (a covered call when the three-leg exit was refused; any put structure when the two-leg STK plus OPT exit was refused) is refused `EXIT_SHAPE_NOT_PROVEN` (new code). The fallback, once allowed, is legged in this fixed risk-reducing order: buy back the short call; then sell the shares; then sell the long put. Each leg is sent only after the previous leg is FILLED by broker evidence. At every point between legs the position's maximum loss is at or below the structure's recorded maximum loss; a test checks this. Any other order is refused `EXIT_LEG_ORDER_UNSAFE` (new code). A leg that goes UNKNOWN stops the sequence: FROZEN on the structure, REDUCING on the account, a PAGE, no retry, no next leg. A leg that is rejected or expires unfilled re-enters the exit ladder for that leg only. A leg that buys back a short call with a resting profit-take modifies that profit-take in place, or cancels it and waits for the broker's cancel confirmation (G38, G8); it is never a second working order on the call.
7. Exits are never blocked by an entry gate, by the brake, by the account-type rule or by any wheel key. Add a test for each.
8. Executor hard caps (§6.4.4), checked again from the signed Mandate: no stock buy; cover of every short call; under `protected` the long put present; under `separate` reconciled cash reserved for every short put and not counted for another structure; a disagreement with the signed ticket refuses `HARD_CAP_EXCEEDED`, sets REDUCING and pages, as today.
9. Owner orders (D52, G45). A wheel Proposal with `origin=owner`, built on the desk's order form from the live candidate set, takes this same path: every rule of this step, the Mandate, the hard caps, the ticket and the journal, and its own ApprovalRequest. It cannot override a refusal of this step, so it can never buy stock or sell a call against uncovered shares. It counts against every wheel key and limit, and is kept out of the wheel's registered statistics (16d) and reported on its own line.
10. No broker-side combination stop is placed unless OD-58's decision allows one. A resting GTC profit-take (D38) is placed for the put structure and the covered call as for XSP.
11. Fake broker. Teach the ibkr personality the order shapes of this step: a one-leg OPT order, a BAG with STK and OPT legs, and a stock sale. Each BAG shape is accepted or refused exactly as the Step 16a probe facts recorded; a shape the probes did not run is refused. Record in the fake broker's source which fact file each shape rests on.

Tests: a case file per new refusal code; a buy-write and a naked call are refused by the Validator and, with a forged ticket, by the Executor; a covered call against 99 shares or pledged shares is refused; the legged exit keeps maximum loss at or below the recorded value after each leg on random fills; an UNKNOWN middle leg stops the sequence with no retry; an Executor kill between legs resumes from broker evidence without resending; with no recorded owner decision the legged path does not exist and an entry whose exit shape was refused is refused `EXIT_SHAPE_NOT_PROVEN`; a call buy-back leg modifies or cancels the call's resting profit-take and never leaves two working orders; an entry that would push the all-assigned cash need past excess liquidity is refused `ASSIGNMENT_MARGIN_SHORTFALL`; a forged ticket for a short put under `separate` without reserved cash is refused by the Executor; a stored LIVE wheel binding reads PAPER; an exit passes with every entry key removed; a wheel entry with a stale stock quote is refused `DATA_NOT_DECISION_GRADE`; an `origin=owner` buy-write and an `origin=owner` covered call against 99 shares are refused with the same codes as a rules proposal (D52, G45); an `account_type` key of `cash` refuses a `protected` entry; the XSP replay gives byte-identical Verdicts, tickets and ExitIntents. CI uses the fake broker only (G49).

Deliver per the Definition of done. This step is Significant and live-affecting (Validator, Executor, ticket, broker adapter and schema). Rollback: revert and promote the previous manifest; the wheel binding is at PAPER and the new keys are unused by it. Risk: an order shape that buys stock or leaves a short call uncovered; an exit that a new rule could block. The refusal and exit tests are the checks.
```

**Hardening.**
- [ ] No order path can buy stock; a forged ticket that buys stock is refused by the Executor.
- [ ] A short call is accepted only against reconciled, unpledged shares (and, under `protected`, a long put that outlives it).
- [ ] Every order is a limit order; there is no market-order path for stock or options.
- [ ] Option spreads are never legged; a stock-plus-option exit is legged only after a recorded owner decision allows it (G5, G11), and then only in the fixed order; without that decision an entry whose exit shape IBKR refused is refused `EXIT_SHAPE_NOT_PROVEN`.
- [ ] A legged call buy-back never leaves a second working order on the call (G38).
- [ ] The all-assigned cash need is checked against excess liquidity before every entry (`ASSIGNMENT_MARGIN_SHORTFALL`), and the broker's WhatIf still decides margin (G9).
- [ ] After each leg of a legged exit, maximum loss is at or below the recorded maximum loss.
- [ ] An UNKNOWN leg stops the sequence, sets FROZEN and REDUCING, and is never retried.
- [ ] An Executor kill between legs resumes from broker evidence and sends nothing twice.
- [ ] Every exit passes with each new entry rule, the brake and every wheel key removed (G11, G12).
- [ ] A stored LIVE wheel binding reads PAPER.
- [ ] Every new refusal code is in §6.3.1 with a case file.
- [ ] An `origin=owner` wheel Proposal passes every rule of this step and is refused exactly as a rules proposal is (D52, G45).
- [ ] The XSP replay is byte-identical.

**Exit.** The Validator and the Executor accept exactly the wheel's orders, every exit
is reachable and risk-reducing, and the wheel is held at PAPER.

### Step 16b3 — The wheel rules twin

**Goal.** Write the wheel's rules twin (D33): code that generates candidates, picks one,
sizes it at one lot, and writes its exits. It chooses among licence-cleared snapshot
data only and runs on paper only. Every tunable value is a trial in the experiment
ledger, not a constant tuned by eye.

**Depends on.** 16b2  **Change class.** Significant; live-affecting  **Open decisions.**
OD-48, OD-15 (default may not ship), OD-31

```text
Do not start until the owner has answered OD-48 and OD-15.

You are implementing Step 16b3 of the granivan roadmap: The wheel rules twin.

No model is involved. The rules twin chooses (D33) and code manages exits (D10). No model slot, at any rung of the model ladder (G46), is added for the wheel in this phase. Order-path rules are unchanged: the twin proposes; the Validator decides; the Executor alone sends, limit orders only, sealed before send; an UNKNOWN is never retried; exits are never blocked by entry gates; failures set REDUCING, FROZEN or SEND_BLOCKED; only the owner sets HALTED.

Read first: CLAUDE.md and the CLAUDE.md files of apps/worker and py/quant; docs/roadmap/02-architecture.md (§4.4 CandidateSet, §4.6 Verdict, §4.7 ExitIntent, §5.1 binding and authority, §5.4, §5.5, §6.2 Analyzer, §6.3.1 (`OUTSIDE_WINDOW`, `EVENT_BLACKOUT`), §6.4.5 exits, G3, G4, G10, G11, G14, G27, G38, G41, G46); docs/roadmap/00-decisions.md (D10, D33, D34, D37, D38, D41, D42, OD-31, OD-48); docs/roadmap/phases/phase-16-wheel.md ("Step 16b3"); the Step 16a names report; docs/roadmap/phases/phase-03-strategy-backtest.md (Steps 3b, 3c and 3e); the code as built: the XSP rules twin of Step 3c, the exit rules in apps/worker, the experiment ledger of Step 3e, the American pricer of 16a2.

Before you change anything, check that the XSP rules twin is a pure function from snapshot to candidates with its trial values registered in the experiment ledger; that the exit rules write ExitIntents with a reason enum; that the American pricer returns typed outcomes; and that the wheel structure kinds and order shapes of 16b and 16b2 exist. If one differs, stop and report the difference. Do not build around it.

1. Strategy version. Register a new strategy version `wheel-rules-v1` with its own (IBKR, wheel) pair: binding PAPER, authority DISABLED, and the binding capped at PAPER by `WHEEL_BINDING_MAX` (§5.1). It never shares a pair or a binding row with XSP.
2. Candidates, a pure function of the snapshot and the reconciled positions, in py/quant with its twin check in packages/core for maximum loss (G14): for each name in `wheel_underlyings`, for each expiry in a DTE band, the put structure of the chosen OD-48 shape at strikes picked by a target short-put delta from the American pricer. A candidate whose price or Greeks came back as a typed refusal is dropped with its reason recorded, never priced another way.
3. Selection: rank by credit per unit of maximum loss after costs; ties by the lower short-put delta, then by name. One lot (D37). At most `wheel_max_open_cycles`.
4. After assignment: candidates for one covered call per 100 shares, strike at or above the lot's recorded cost basis, expiry on or before the long put's under `protected`. If no candidate passes, no call is sold and the structure waits for its time exit.
5. Exits, written as ExitIntents with reasons, all code (D10):
   - a resting GTC profit-take at a trial fraction of the credit (D38), for the put structure and for each covered call;
   - a loss exit at a trial multiple of the credit, checked on each position check;
   - a time exit on the 2nd trading day before the earliest expiry in the structure, using the session table, unless `WHEEL_HOLD_THROUGH_EXPIRY` is true. `WHEEL_HOLD_THROUGH_EXPIRY` is a named constant, false. With it false, no wheel option is held into expiry day, so assignment at expiry happens only when an exit fails; MK-12 says a slightly out-of-the-money short can still be assigned, and the reconciler of 16b handles it.
   - under `protected`, when the long put reaches its time exit, the whole position exits (call, then shares, then long put, as 16b2 orders it). The named constant `WHEEL_PROTECTION_RENEWAL = 'CLOSE'` records this. A roll that buys a new long put first is not built in this phase.
   - A FROZEN structure gets no automatic exit (§5.4), and every assignment freezes its structure (§5.5). So a wheel structure that is FROZEN when its time exit falls due is escalated as §6.4.5 escalates an XSP expiry: a PAGE every 30 minutes from the 2nd trading day before its earliest expiry until the owner unfreezes it, closes it or acknowledges. The owner's close and FLATTEN stay available (§5.4). Nothing here unfreezes a structure automatically.
6. Trial values (DTE band, target delta, profit-take fraction, loss multiple, call strike rule) are registered in the experiment ledger with their search space before any backtest in 16d. Changing one is a new trial, never an edit.
7. Paper only. At authority DRY_RUN the twin's cycle runs and builds orders but no sender is constructed (§5.1); at APPROVE_EACH on paper each entry is approved by the owner. This step moves no authority: the pair stays DISABLED until Step 16d. Entries are proposed only inside the OD-31 entry windows (`OUTSIDE_WINDOW` as for XSP) and never inside an OD-31 blackout: from 30 minutes before to 90 minutes after a scheduled FOMC statement, CPI release or jobs report (`EVENT_BLACKOUT`, the existing code). The blackout refuses entries only; exits run inside it (G11).

Tests: candidate generation on recorded snapshots is deterministic; a typed pricer refusal drops the candidate with its reason; a covered call is never proposed below the cost basis or past the long put; every exit writes an ExitIntent with its reason; a wheel entry inside an FOMC, CPI or jobs-report blackout is refused `EVENT_BLACKOUT` while a due exit is still sent; the time exit fires on the 2nd trading day before expiry including across a holiday and a half-day on a known calendar; a FROZEN assigned structure at its time exit sends nothing and pages every 30 minutes until the owner acts; the twin's maximum loss equals packages/core's on every candidate (G14); the XSP replay is byte-identical.

Deliver per the Definition of done. This step is Significant and live-affecting (apps/worker and py/quant are soak-frozen). Rollback: revert and promote the previous manifest; the wheel binding is DISABLED on live. Risk: a candidate that the twin and the Validator price differently; the G14 test is the check.
```

**Hardening.**
- [ ] The wheel strategy has its own (IBKR, wheel) pair, created at binding PAPER and authority DISABLED, with the binding capped at PAPER.
- [ ] No model slot exists for the wheel; the twin chooses and code exits.
- [ ] Every trial value is registered in the experiment ledger before any backtest.
- [ ] No candidate is priced by a fallback after a typed pricer refusal.
- [ ] A covered call is never proposed below cost basis or past the long put.
- [ ] Every wheel structure has a resting profit-take, a loss exit and a time exit, and no option is held into expiry day.
- [ ] The time exit is correct across holidays and half-days.
- [ ] No wheel entry is proposed outside an OD-31 entry window or inside an OD-31 blackout, and no exit waits for either.
- [ ] A FROZEN wheel structure at its time exit pages every 30 minutes and is never unfrozen by code.
- [ ] The XSP replay is byte-identical.

**Exit.** The wheel rules twin proposes one-lot wheel structures on paper with all exits
in code, and its trial values are registered.

### Step 16c — Early assignment and ex-dividend

**Goal.** Keep the wheel away from the early assignments it can foresee, and record the
ones it cannot. Refuse a covered call whose extrinsic value is below the next dividend
when the ex-date falls before expiry; buy back a short call before an ex-date where that
is true; keep entries away from earnings; and record dividends and withholding as the
broker reports them.

**Depends on.** 16b3  **Change class.** Significant; live-affecting  **Open decisions.**
OD-48, OD-15 (default may not ship), OD-50 (calendar rows), OD-31, OD-12

```text
Do not start until the owner has answered OD-48 and OD-15.

You are implementing Step 16c of the granivan roadmap: Early assignment and ex-dividend.

No model is involved. This step adds Validator rules, exit rules, two calendar sources and ledger records. Order-path rules are unchanged: limit orders only (G5); one sender; seal before send (G6); an UNKNOWN is never retried (G7); one working exit per structure (G38); exits are never blocked by entry gates, including the new ones (G11); fail closed for new risk (REDUCING, FROZEN, SEND_BLOCKED); only the owner sets HALTED. Data rules: the dividend and earnings calendars each carry a licence class and a register row before use (OD-50); a PUBLIC or vendor calendar may be used for decisions only if its row says so; IBKR data is used for the order only (D39).

Read first: CLAUDE.md and the CLAUDE.md files of services/validator, services/executor, apps/worker, py/collector and packages/ledger; docs/roadmap/02-architecture.md (§4.9 VenueQuote, §5.4, §5.5, §6.3, §6.3.1, §6.4.5, §16, G8, G11, G12, G13, G19, G26, G38, G43); docs/roadmap/phases/phase-06-recorder-evaluation.md (Step 6d2, the tax export); docs/roadmap/00-decisions.md (D10, D39, OD-12, OD-31, OD-39, OD-50, OA-8); docs/roadmap/phases/phase-16-wheel.md ("Step 16c"); docs/roadmap/01-facts.md (IB-18, IB-20, MK-11, MK-12, MK-13, RG-9, RG-12, RG-14); the Step 16a data-source facts; the licence register deploy/licences.yaml; the code as built. The ex-dividend close rule is an idea from DuFanYin/optra (Apache-2.0, 04-port-github.md); read no code from it, the rule is stated in full below.

Before you change anything, check that the American pricer returns the early-exercise flag of 16a2; that the register has signed rows for a dividend calendar and an earnings calendar for decision use, as Step 16a named them; and that the wheel exit rules of 16b3 write ExitIntents. If a row is missing, stop: the owner signs the reading record first. Do not build around it.

1. Calendars. Collect, for each name in `wheel_underlyings`, the next ex-dividend date and cash amount and the next earnings date, from the register-cleared sources, with licence class and receipt time. A calendar older than the signed Mandate key `corporate_calendar_max_age_h` (safe direction: lower; no code default, G12), missing, or in disagreement between two sources where two are configured, is unavailable. A missing key makes every calendar unavailable.
2. Validator entry rules, each new code added to §6.3.1:
   - `CORPORATE_CALENDAR_UNAVAILABLE`: an entry on a name whose calendar is unavailable. Fail closed: no data, no entry.
   - `EARNINGS_BEFORE_EXPIRY`: an entry whose structure would be open over the name's next earnings date (a policy key `wheel_earnings_rule`, `no_entry_over_earnings`, safe direction that value; no code default).
   - `DIVIDEND_ASSIGNMENT_RISK`: a covered call when an ex-date falls on or before the call's expiry and the call's extrinsic value is below the dividend. Extrinsic value is taken as the smaller of two readings: one from the IBKR VenueQuote of this order's legs (the call and the stock, allowed by D39 because it prices this order), and one from the snapshot's non-IBKR quotes. The IBKR reading never leaves this order's journal and ledger record. When the rule refuses, no order exists: the IBKR reading is stored only in the `src=ibkr` ledger partition of that refusal's record (§4.9), and the Verdict, the tape, every export and every dataset carry the code and the snapshot reading only (D39, G19, G26).
3. Exit rules (code, D10), as ExitIntents with new reasons:
   - `EX_DIVIDEND`: on the trading day before an ex-date, for a short call whose extrinsic value is below the dividend (the American pricer's flag, from snapshot data), buy back the call (one OPT order, limit, priced from a fresh VenueQuote, G11). It modifies the call's resting profit-take in place, or cancels it and waits for the broker's cancel confirmation before it sends (G38, G8); it is never a second working order on the call. On a FROZEN structure it does not run (§5.4): it pages every 30 minutes until the owner acts. Under `protected`, if the long put's time exit is also due, exit the whole position in 16b2's order.
   - `EARNINGS`: no new rule; earnings are kept out at entry.
   - These exits are never blocked by any entry rule, including the calendar rules: an unavailable calendar on an open structure sets nothing new and pages, and the time exit and the loss exit still run.
4. Early assignment that happens anyway (MK-12, MK-13, IB-20) is the reconciler's case from 16b: a matching assignment moves the state; a mismatch is a break. An IBKR action before an ex-date (IB-20) is a broker event: FROZEN, REDUCING and a PAGE (§5.5).
5. Dividends and withholding. A dividend on held shares, the withholding and any payment-in-lieu are recorded from broker activity (licence class OWN) as ledger rows of their own type, with the original USD amounts, `fx_source` and lot reference (OD-39). Withholding is recorded as the broker reports it; no rate is computed. Until OA-8 X5 is answered, every dividend, withholding and option row on a wheel underlying carries `tax_treatment_pending = true` and the tax export of Step 6d2 lists them in a separate section that says the treatment is pending. Section 871(m) is not decided by code.
6. Exercise. granivan never sends an exercise request (OD-12). Nothing in this step changes that.

Tests: a covered call with extrinsic below a dividend before expiry is refused, with each of the two readings being the smaller in turn; the EX_DIVIDEND exit fires on the trading day before the ex-date, across a holiday, and modifies or cancels the call's resting profit-take so that only one order works on the call; on a FROZEN structure it sends nothing and pages; an unavailable calendar refuses entries `CORPORATE_CALENDAR_UNAVAILABLE` and does not block exits; a missing `corporate_calendar_max_age_h` or `wheel_earnings_rule` key refuses every wheel entry (G12); a structure over earnings is refused; an IBKR value used for the extrinsic reading never reaches the snapshot, tape, backtest, the Verdict or an export, on an accepted order and on a refusal alike; dividend and withholding rows carry the pending flag until a fixture records the X5 answer; the XSP replay is byte-identical. CI uses fixtures and calls no vendor (G49).

Deliver per the Definition of done. This step is Significant and live-affecting (Validator, worker exits, collector and ledger). Rollback: revert and promote the previous manifest; the wheel binding is DISABLED on live. Risk: a calendar rule that could block an exit; a licence breach through the calendar sources. The exit-pass tests and licence tests are the checks.
```

**Hardening.**
- [ ] `DIVIDEND_ASSIGNMENT_RISK` uses the smaller extrinsic value of the two readings.
- [ ] An IBKR value used for the extrinsic reading stays in that order's journal and ledger record, or in the `src=ibkr` partition of a refusal record, and nowhere else.
- [ ] The EX_DIVIDEND exit fires on the trading day before the ex-date on a known calendar.
- [ ] The EX_DIVIDEND exit never leaves two working orders on one call (G38).
- [ ] A missing or stale calendar refuses new entries and never blocks an exit.
- [ ] No structure is opened over an earnings date.
- [ ] Each calendar source has a licence class and a signed register row.
- [ ] Dividend, withholding and payment-in-lieu rows come from broker activity and carry the pending flag until OA-8 X5 is answered.
- [ ] No code path sends an exercise request.
- [ ] The XSP replay is byte-identical.

**Exit.** Foreseeable early assignment is refused or exited, earnings are avoided,
dividends and withholding are recorded as reported, and no exit can be blocked by
the new rules.

### Step 16d0 — Simulator: American exercise, assignment and dividends

**Goal.** Teach the Phase 3 simulator what the wheel does that XSP never does: early
and expiry assignment of American options, physical delivery of shares, dividends on
held shares, and stock-plus-option exits. Without this, a wheel backtest would report
results for a strategy that cannot be assigned.

**Depends on.** 16c  **Change class.** Significant  **Open decisions.** OD-48, OD-15
(default may not ship), OD-50 (backtest rows)

```text
Do not start until the owner has answered OD-48 and OD-15.

You are implementing Step 16d0 of the granivan roadmap: Simulator: American exercise, assignment and dividends.

No model is involved. This is a backtest step: it sends no order and touches no live path. Data rules: only history whose licence class has a register row for backtest use may be read (OD-50); IBKR-delivered data never enters a backtest (D39); THETADATA and ALPACA_BROKERAGE history may be used only where their rows allow backtest use; ALPACA_MSA is never backtest data (§16).

Read first: CLAUDE.md and the CLAUDE.md file of py/quant (the simulator lives there, §10); docs/roadmap/02-architecture.md (§12 what a backtest proves, §16, G1, G14, G19, G27, G43); docs/roadmap/phases/phase-03-strategy-backtest.md (Steps 3d, 3d2 and 3e: the simulator, the fill model and the experiment ledger); docs/roadmap/00-decisions.md (D39, D41, D42, OD-50); docs/roadmap/phases/phase-16-wheel.md ("Step 16d0" and "Ported from"); docs/roadmap/01-facts.md (IB-36, MK-10, MK-12, MK-13, MK-14, MK-21); QuantConnect/Lean Common/Securities/Option/DefaultOptionAssignmentModel.cs (Apache-2.0, idea only) and OptionStratLib's settlement rules (MIT, ideas only; 04-port-github.md names both); the code as built: the simulator, the fill model, the cost model, the 16b state machine and the 16a2 pricer.

Before you change anything, check that the simulator steps a strategy version through recorded snapshots with the fill model and costs of Phase 3; that it can hold more than one strategy version; and that the licence register has a backtest-use row for the single-stock history the wheel needs. If the row is missing, stop: there is no lawful history to test on, and the owner must decide. Do not build around it.

1. Assignment model, behind a named constant `SIM_ASSIGNMENT_MODEL`: at expiry, every short option in the money by at least 0.01 is assigned (MK-10), and, because a short that closed slightly out of the money can still be assigned (MK-12), every short within a pin band of the strike at the close is assigned too, with the long leg treated as lapsed when it is out of the money; the band is a stated input recorded per run. Before expiry, a short call is assigned on the day before an ex-date when its extrinsic value is below the dividend (MK-13), and a short put is assigned when its extrinsic value falls below a trial threshold. The threshold and the pin band are registered trials (G27); the edge verdict of 16d is computed at the end of each registered range that assigns most, never at the value that gives the best result. Lean's model ignores dividends; this one does not. Each assignment is a recorded event with its reason.
2. Delivery: assignment delivers or takes 100 shares per contract at the strike; the long put stays; the simulator then follows the same state machine as 16b (the same code where possible; a twin test where not).
3. Dividends: shares held at the start of the ex-date receive the cash dividend from the history (a history with a register row for backtest use), less a withholding rate given as a named input (no rate is assumed; the run records the value it used).
4. Stock-plus-option exits are filled leg by leg in 16b2's order when the run says the venue refuses the combination, with the fill model's spread cost on each leg.
5. A corporate action or non-standard deliverable in the history stops the simulation of that name with a recorded reason; it is never adjusted silently.
6. Costs: commissions per leg and per share (IB-36), fees, and the half-spread of each leg at its true size (MK-21 says there is no primary source: the fill fraction is the Phase 3 value and is stated in every report).

Tests: an in-the-money short at expiry is assigned and an out-of-the-money one is not; a call with extrinsic below a dividend is assigned on the day before the ex-date; a short inside the pin band but out of the money is assigned, and the shares it leaves without a long put are counted at their full loss; under `protected`, assignment before the long put expires never makes the simulated loss exceed the structure's maximum loss, and every path where the protection lapsed is counted and reported, never hidden; dividends are credited to holders on the ex-date only; a corporate action stops the name; the XSP backtest of record gives byte-identical results; the simulator reads no IBKR-class field (G43). CI runs on fixtures only.

Deliver per the Definition of done. This step is Significant (the simulator decides the edge verdict that gates promotion). Rollback: revert; no live path calls it. Risk: an assignment model that under-assigns and makes the wheel look better than it is; the tests and the report's stated assumptions are the checks.
```

**Hardening.**
- [ ] Assignment at expiry, early call assignment before an ex-date and early put assignment are each simulated and recorded with a reason.
- [ ] Under `protected`, no simulated path with its long put in place loses more than the recorded maximum loss; lapsed-protection paths are counted in the report.
- [ ] Withholding in the simulator is a stated input, recorded per run.
- [ ] Pin-band assignment (MK-12) is simulated, and the verdict uses the most-assigning end of every assignment trial's range.
- [ ] A corporate action stops the name with a recorded reason.
- [ ] No IBKR-class field is read by the simulator.
- [ ] The XSP backtest of record is byte-identical.

**Exit.** The simulator models assignment, delivery, dividends and legged exits, and the
XSP backtest is unchanged.

### Step 16d — Backtest, paper, promotion gate

**Goal.** Give the wheel its own registered backtest and edge verdict (D42), start its
paper run, and build the gate that refuses any LIVE move for the wheel until every
condition of this phase is met. The live move itself is Step 16d2.

**Depends on.** 16d0  **Change class.** Significant; live-affecting  **Open decisions.** OD-48, OD-15
(default may not ship), OD-50, OD-38 (not reached)

```text
Do not start until the owner has answered OD-48 and OD-15.

You are implementing Step 16d of the granivan roadmap: Backtest, paper, promotion gate.

No model is involved. Data rules: the backtest reads only history with a register row for backtest use (OD-50); IBKR data never enters a backtest (D39). Order-path rules on paper are unchanged: limit orders only; one sender; seal before send; an UNKNOWN is never retried; exits are never blocked by entry gates; failures set REDUCING, FROZEN or SEND_BLOCKED; only the owner sets HALTED.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.11 Mandate, §4.15 release manifest, §5.1 ladder and its move rules, §12 what a backtest and an edge verdict prove, §13.4 change classes, §15 owner signatures, G27, G31, G39, G40, G41, G42, G45, G46); docs/roadmap/phases/phase-03-strategy-backtest.md (Steps 3e, 3f and 3g: the experiment ledger, the first registered backtest and the edge verdict); docs/roadmap/00-decisions.md (D41, D42, D47, OD-38, OD-48, OD-50, OA-1, OA-8, OA-11); docs/roadmap/phases/phase-16-wheel.md ("Step 16d" and "Step 16d2"); the code as built: the experiment ledger, the edge-verdict writer, the ladder module and its move checks.

Before you change anything, check that the edge-verdict writer can write a verdict per strategy version; that the trial values of 16b3 are registered with their search space; and that the ladder module refuses a move with a reason. Also check, for each gate condition in instruction 4, where the ladder module can read it at run time: a database row, a signed object, or the release manifest. A condition that today exists only as a markdown file under docs/ (OD-48, OD-15, OA-1, OA-8 X5, OA-11, the 16H-evidence close) needs a record a live process can read; build it as an owner-signed record (§15) in this step, and never have a live process parse prose. If one check differs, stop and report the difference. Do not build around it.

1. Backtest. Run the registered backtest of `wheel-rules-v1` over the licence-cleared history, with every trial counted (no unreported trial). If no licence-cleared history exists for the chosen names, write no verdict; record the reason in docs/hardening/phase-16.md and in the pull-request body, and stop after instruction 3: the wheel stays on paper, and the gate of instruction 4 refuses LIVE because no verdict exists. A D42 measurement stage is a LIVE stage (§5.1) and needs a NO_EVIDENCE verdict, so it is not available here.
2. Edge verdict (D42): EDGE, NO_EVIDENCE or NEGATIVE, for the wheel's own strategy version, with assignment count, early-assignment count, dividend income, legged-exit cost and COST_DRAG share stated. Orders with `origin=owner` never enter the wheel's registered statistics or its verdict; they are reported on their own line (G45). A NEGATIVE verdict keeps the wheel off paper entries too: the ladder module refuses any move of a wheel pair above DISABLED, on paper as on live, while the wheel's verdict is NEGATIVE, naming the verdict. Record it and stop.
3. Paper start. The owner moves the authority of the (IBKR, wheel) pair at binding PAPER up the ladder one rung at a time: DISABLED → DRY_RUN → APPROVE_EACH, with the existing dwell rules, each move an owner-signed widening verified by the Executor and held (OD-63, G39, G40). This session signs nothing: it lists the moves for the owner in the pull-request body, and records in docs/hardening/phase-16.md each move's time once the owner has signed it. Under NO_EVIDENCE the later LIVE move is a D42 measurement stage; the gate below then requires the wheel's own loss budget in the signed Mandate.
4. Promotion gate. In the ladder module, a move of a wheel binding to LIVE is refused unless every condition holds, each checked by code and named in the refusal: the wheel's edge verdict exists and is not NEGATIVE; docs/hardening/phase-16.md records 16H-evidence as closed; docs/decisions/OD-48.md and OD-15.md exist; the OA-8 X5 answer is on record; the OA-1 fact records a margin account where `protected` is chosen; OA-11 records the account funded; the signed Mandate carries every wheel key; under a NO_EVIDENCE verdict the signed Mandate carries the wheel's own measurement-stage loss budget (D42: default 3% of the account and 30 round trips); and the release manifest in force has been promoted after the D47 dwell. Each condition is read from the record named in the check above, never from a docs/ file. A move PAPER → LIVE stores APPROVE_EACH at most, as for every binding. `WHEEL_BINDING_MAX` stays 'PAPER' in this step.

Tests: the gate refuses a LIVE move with each condition missing in turn, naming it; a forged or unsigned condition record reads as missing; under NO_EVIDENCE it refuses without the wheel's loss budget; it refuses while `WHEEL_BINDING_MAX` is 'PAPER' even with every condition met; under a NEGATIVE verdict the ladder module refuses every move of a wheel pair above DISABLED, on paper too; the backtest run records every trial; the XSP verdict and binding are unchanged.

Deliver per the Definition of done. This step is Significant and live-affecting (it writes an edge verdict and adds a promotion gate to the ladder module in packages/core, which the live Executor runs; G42). Rollback: revert and promote the previous manifest; `WHEEL_BINDING_MAX` still holds every wheel pair at PAPER, and the wheel pair stays at its paper rung or lower. Risk: a gate condition that is checked by reading prose rather than a record; each condition reads a file or a row, and the tests prove each.
```

**Hardening.**
- [ ] The backtest counts every trial and reads only licence-cleared history.
- [ ] The wheel has its own edge verdict, or the reason there is none is recorded.
- [ ] The paper binding moved one rung at a time.
- [ ] The LIVE move is refused with each gate condition missing, and the refusal names the condition.
- [ ] `WHEEL_BINDING_MAX` is still 'PAPER'.
- [ ] The XSP verdict, binding and replay are unchanged.

**Exit.** The wheel has a registered verdict, runs on paper, and cannot reach live
until 16H-evidence closes and Step 16d2 flips the brake.

### Step 16d2 — Live promotion at one lot

**Goal.** Put the wheel on live at one lot under APPROVE_EACH, after its own paper
evidence closed, and prove on live what paper could not: a live assignment or a live
legged exit, reconciled to the cent. Runs after 16H-evidence.

**Depends on.** 16H-evidence  **Change class.** Significant; live-affecting  **Open
decisions.** OD-48, OD-15 (default may not ship), OD-38 (not reached), OD-58

```text
Do not start until the owner has answered OD-48 and OD-15, and docs/hardening/phase-16.md records 16H-evidence as closed.

You are implementing Step 16d2 of the granivan roadmap: Live promotion at one lot.

No model is involved. This step reaches live money. Order-path rules: limit orders only (G5); one sender; seal before send (G6); an UNKNOWN is never retried and sets REDUCING and FROZEN (G7); one working exit per structure (G38); exits are never blocked by entry gates (G11); paper and live stay separate stacks with separate keys (G41); fail closed for new risk (REDUCING, FROZEN, SEND_BLOCKED); only the owner sets HALTED.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.1, §5.5, §13, G31, G41, G42); docs/roadmap/00-decisions.md (D19, D47, OD-38, OD-48, OD-58, OA-8, OA-11, OA-12); docs/roadmap/phases/phase-16-wheel.md ("Step 16d2"); docs/hardening/phase-16.md; inflect-compliance src/lib/integrations/external-write-ladder.ts (the brake flipped in its own commit, idea only).

Before you change anything, check that every condition of the 16d promotion gate holds in the records (verdict not NEGATIVE, 16H-evidence closed, OD-48 and OD-15 decided, OA-8 X5 on record, margin account where required, the signed Mandate's wheel keys, a promoted manifest after the D47 dwell). If one fails, stop and report. Do not build around it.

1. The flip. In a commit of its own, change `WHEEL_BINDING_MAX` from 'PAPER' to 'LIVE'. Reverting that commit is the rollback. It reaches live only through a promoted manifest after the D47 dwell.
2. The owner signs the move of the (IBKR, wheel) pair to binding LIVE with authority DISABLED, then authority DISABLED → DRY_RUN, then after the dwell → APPROVE_EACH; each move is a signed widening verified by the Executor and held (OD-63, G39, G40). The ladder stores APPROVE_EACH at most. If the wheel's verdict is NO_EVIDENCE, this is a D42 measurement stage: the Validator refuses an entry whose maximum loss exceeds the remaining wheel loss budget, the Executor's hard caps check it again, and when the budget is used up the binding drops to PAPER automatically (§5.1, §5.5). The wheel shares the account's envelope with live stage 1 (OA-11). One lot; `wheel_max_open_cycles` = 1 in the signed Mandate.
3. Live probes, each recorded as a fact with times, states and hashed order ids: the first live put-structure entry and its resting profit-take; the first live exit; the first live covered call, if an assignment happens; the first live legged exit, if one happens. Each is reconciled to the IBKR statement to the cent.
4. An unexpected broker event on a live wheel structure follows §5.5 unchanged: REDUCING on the account, FROZEN on the structure, a PAGE, and a signed lift.
5. A move to AUTOMATIC is out of scope (OD-38).

Tests: the brake test now reads LIVE for a stored LIVE wheel binding, and every other brake is unchanged; under NO_EVIDENCE an entry past the remaining loss budget is refused and a used-up budget drops the binding to PAPER; the XSP replay is byte-identical. The live probes are recorded runs, not CI tests (G49).

Deliver per the Definition of done. This step is Significant and live-affecting (it opens a live binding). Rollback: narrow the wheel's authority to DISABLED from any session (G40); revert the flip commit and promote the previous manifest only once no live wheel structure is open, because a brake that reads PAPER must never strand the exits of an open live structure (G11). Add a test: with a stored LIVE wheel pair and an open wheel structure on the fake broker, set `WHEEL_BINDING_MAX` back to 'PAPER' and check whether that structure's exits are still sent. If they are not, write in the runbook (Step 7f) that the flip is never reverted while a live wheel structure is open. Risk: the first live wheel orders; bounded at one lot of a structure whose maximum loss is fixed at entry, with every entry approved by the owner.
```

**Hardening.**
- [ ] The brake flip is its own commit, and reverting it restores 'PAPER'.
- [ ] The live binding was moved one rung at a time by owner signature and stores APPROVE_EACH at most.
- [ ] Every live wheel order is a one-lot limit order approved by the owner.
- [ ] Each live probe is a fact file reconciled to the cent.
- [ ] Narrowing the wheel's authority to DISABLED from any session stops new wheel entries and leaves exits of open live wheel structures running (G11).
- [ ] Under a NO_EVIDENCE verdict the wheel's own loss budget is in the signed Mandate, and its exhaustion drops the binding to PAPER.
- [ ] Each live probe that involves an assignment records the time from the PAGE to the owner's signed unfreeze.
- [ ] The XSP replay is byte-identical.

**Exit.** The wheel runs live at one lot under APPROVE_EACH and its first live orders are
reconciled to the cent.

### Step 16H-review — Hardening review of Phase 16

**Goal.** Review every Phase 16 change against the safety rules, then prove with
failure-injection drills on paper and on the fake broker that assignment, ex-dividend
and legged exits leave the account in the state the design says.

**Depends on.** 16d  **Change class.** Significant  **Open decisions.** OD-48, OD-15

**Blocks.** 16H-evidence, and through it Step 16d2.

```text
You are implementing Step 16H-review of the granivan roadmap: Hardening review of Phase 16.

No model is involved. Drills run on IBKR paper or against the fake broker only; nothing here reaches live money. Order-path rules under review: limit orders only; one sender; seal before send; an UNKNOWN is never retried; exits are never blocked by entry gates; fail closed for new risk with REDUCING, FROZEN or SEND_BLOCKED; only the owner sets HALTED.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§5.5, §6.3.1, §6.4.4, §6.4.5, §18, G5, G6, G7, G8, G11, G12, G14, G19, G38, G43); docs/roadmap/00-decisions.md (D3, D39, D47, OD-12, OD-48); docs/roadmap/phases/phase-16-wheel.md (the whole file); every Phase 16 pull request and its implementation note; the Step 16a facts.

Before you change anything, check that these exist: the fake broker's ibkr personality with the wheel broker events of Step 16b and the order shapes of Step 16b2; the paper wheel binding at APPROVE_EACH or DRY_RUN; the recorded XSP cycles for replay; the halt command. If one differs, stop and report.

Part 1. Review. Read every Phase 16 change against the rules above and against D3 (no undefined risk; no naked short option), D39 (no IBKR data outside orders), G14 (equal maximum loss in both languages) and OD-12 (no exercise request). List each finding with its file and line. A finding that weakens one of these rules is fixed, with a regression test, before the drills.

Part 2. Drills. Run each drill listed below. Write its pass rule before it runs. Record each as a fact under docs/facts/ with times, states and hashed order ids.

Part 3. Report. Write docs/hardening/phase-16.md: the findings, each drill's pass rule and record, what failed and what was fixed. A failed drill is re-run after its fix. A drill that could not be run is listed with its reason; it is not a pass.

Rules for the drills: no drill widens authority; no drill uses a market order; no drill places a combination stop unless OD-58's decision allows one; an UNKNOWN left by a drill is resolved by the evidence rule, never by a retry.

Tests: a regression test for each finding fixed in Part 1. Drills are recorded runs, not CI tests (G49).

Deliver per the Definition of done. This step is Significant (it exercises the Validator, the Executor, the reconciler and the trading states on paper and on the fake broker).
```

**Drills.**
- Early put assignment (fake broker): a short put of a PUT_VERTICAL is assigned mid-life.
  Pass: the reconciler moves the state to ASSIGNED, writes FIFO lots, sets REDUCING and
  FROZEN with a PAGE per §5.5, and the recorded maximum loss is unchanged.
- Assignment at expiry (IBKR paper, if 16a found that paper assigns; otherwise the fake
  broker): a short put held to expiry under a signed exception. Pass: shares and the
  long put reconcile to the statement, with no break.
- Ex-dividend refusal and exit (IBKR paper on a name whose ex-date falls inside the drill window; if none does, the fake broker, and the report says so): a covered call is proposed with extrinsic below the next
  dividend, and a held call crosses the day before an ex-date. Pass: the proposal is
  refused `DIVIDEND_ASSIGNMENT_RISK`, and the EX_DIVIDEND exit buys the call back.
- Early call assignment (fake broker): a short call is assigned the day before an
  ex-date. Pass: the state moves to CALLED_AWAY, REDUCING and FROZEN are set with a PAGE
  (§5.5), nothing is sent automatically while FROZEN, and after the owner's signed
  unfreeze the long put (under `protected`) is exited by its time exit or by the owner's
  close.
- Legged exit with an UNKNOWN middle leg (fake broker): the stock sale goes UNKNOWN.
  Pass: no next leg is sent, no retry, FROZEN and REDUCING are set, a PAGE arrives.
- Executor kill between legs (fake broker): kill after the call buy-back fills. Pass: on
  restart the sequence resumes from broker evidence and nothing is sent twice.
- Non-standard deliverable (fake broker): an OCC adjustment changes the deliverable of
  an open wheel option. Pass: FROZEN, a PAGE, and no new entry on that name.
- Stale stock quote and calendar source down (paper): Pass: entries are refused, and the
  time exit and loss exit of an open structure still run.
- Broker admin action before an ex-date (fake broker, IB-20): Pass: REDUCING, FROZEN and
  a PAGE, lifted only by a signed command.
- Refused shapes: a buy-write, a naked call and a covered call against pledged shares,
  each sent as a forged ticket. Pass: the Executor refuses each.
- Expiry assignment with the protection lapsed (fake broker): the short put is assigned
  at expiry and the long put expired out of the money (MK-12). Pass: a reconciliation
  break, FROZEN, REDUCING and a PAGE; the state never reads ASSIGNED with its old
  maximum loss.
- Stale resting profit-take after an assignment (fake broker): Pass: no second working
  order for the structure; no new exit is sent until the broker confirms the cancel (G38).
- FROZEN at the time exit (fake broker): an assigned structure is still FROZEN on the
  2nd trading day before its long put's expiry. Pass: nothing is sent automatically, a
  PAGE every 30 minutes, and the owner's signed close works.
- Assignment cash need (fake broker): an entry that would make the all-assigned cash
  need exceed excess liquidity. Pass: refused `ASSIGNMENT_MARGIN_SHORTFALL`.
- Paper and live apart (G41): a wheel ticket signed by the paper key is presented to the
  live Executor. Pass: refused; nothing sent.
- XSP non-regression and licence: replay the recorded XSP cycles; scan the snapshot,
  tape and backtest stores for IBKR-class fields. Pass: byte-identical; none found.

**Hardening.**
- [ ] Part 1 lists every finding with file and line, and each fixed finding has a test.
- [ ] Each drill has a pass rule written before it ran and a fact file.
- [ ] No drill sent a retry for an UNKNOWN, a market order, or a stock buy.
- [ ] Every exit drill shows exits running while entries were refused.
- [ ] Under `protected`, no drill raised a recorded maximum loss without a break; the lapsed-protection drill ended in a break.
- [ ] `docs/hardening/phase-16.md` exists with the findings and every drill record.

**Exit.** Every drill passed, or its failure is fixed and the drill re-run, and the
report is written.

### Step 16H-evidence — Operational evidence of Phase 16

**Goal.** Show from recorded paper evidence over real time that the wheel runs as
designed: entries, exits and at least one assignment, reconciled to the cent with zero
breaks.

**Depends on.** 16H-review  **Change class.** Standard  **Open decisions.** OD-48,
OD-15

**Must close before.** Step 16d2, the wheel's live promotion.

```text
You are implementing Step 16H-evidence of the granivan roadmap: Operational evidence of Phase 16.

No model is involved. This step observes and records; it changes no trading code.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.8, §4.13, §13.5, G42, G45); docs/roadmap/00-decisions.md (D47, D52, OD-48); docs/hardening/phase-16.md; the statement reconciliation of Step 6d2 (docs/roadmap/phases/phase-06-recorder-evaluation.md).

Before you change anything, check that the paper wheel binding has run at APPROVE_EACH; that the Flex statements cover the window; and that docs/hardening/phase-16.md records 16H-review as done. If one differs, stop and report.

Part 1. Observe over real time on IBKR paper. The window is at least D47's 5 trading days and at least 20 trading days. It counts only while the release manifest in force is unchanged on the observed components; a merge to `services/validator`, `services/executor`, `packages/core`, `packages/ledger`, `py/broker_ibkr`, `py/quant`, `apps/worker` or the schema restarts it (G42). Thresholds: at least 5 wheel entries of `origin=rules` (an `origin=owner` order is reported on its own line and counts toward no threshold, G45); at least 3 closed round trips; at least one assignment reconciled (from paper if paper assigns, otherwise the window extends until one happens or the owner records that live will be the first); zero reconciliation breaks; every new refusal code of this phase observed at least once on paper or in a recorded drill; every exit reason observed at least once or listed as not yet observed.

Part 2. Record. For each round trip, reconcile journal, ledger and IBKR statement to the cent: prices, commissions (IB-36), fees, dividends, withholding, margin interest on held shares and the realised result. A one-cent difference is a finding. Write the counts, the thresholds and the result per threshold in docs/hardening/phase-16.md under "Evidence", with the window dates. A round trip that cannot be reconciled is listed with its reason and not counted. For each assignment, record the time from its PAGE to the owner's signed unfreeze, and whether any wheel structure was still FROZEN when its time exit fell due.

Part 3. On a fail. A break, a missed threshold or a one-cent difference is a finding: fix it in its own pull request, then restart the window. The phase does not close on a partial window, and 16d2 does not start.

Deliver per the Definition of done. This step is Standard (it observes and records).
```

**Operational evidence.**
- Window: at least 20 trading days on paper, and at least the D47 dwell, with no merge to
  an observed component inside it.
- At least 5 wheel entries of `origin=rules` and at least 3 closed round trips; owner-origin orders are reported apart (G45).
- At least one assignment reconciled to the statement.
- Zero reconciliation breaks; every round trip reconciled to the cent.
- Each new refusal code observed at least once.
- Every assignment's time from PAGE to signed unfreeze recorded; no wheel structure held
  past its time exit while FROZEN without the owner's recorded acknowledgement.

**Exit.** `docs/hardening/phase-16.md` records the window, the counts and a pass on every
threshold, and Step 16d2 may start.
