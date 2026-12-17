# Phase 3 — Pricing, strategy and backtest

> **Status: living design** — no step in this phase has started.

**Purpose.** This phase gives granivan its own numbers for XSP. It prices options and
Greeks, builds the arithmetic of verticals and 1-wide iron condors, and generates
candidates. It defines the rules twin v1, the strategy that trades while models only
shadow (D33). During the soak it builds a simulator that calls the same Validator
rules, runs one registered backtest at three fill fractions, and writes an edge
verdict (D42). The verdict is about edge net of costs. It is never a soak gate (D24).

**Ends when.** The XSP rules twin v1 exists as an immutable strategy version before the
soak starts. During the soak, that version has one registered backtest at fill
fractions 0, 0.25 and 0.5, and the ledger holds its edge verdict (`EDGE`,
`NO_EVIDENCE` or `NEGATIVE`).

**Depends on.**

- Phase 2, through sitting 1 of `2H-review`: Snapshot v1, the tape, the fee, tick,
  strike and settlement tables (2d), and the cost report (2c).
- Step 5a0, the IBKR paper XSP probe. Its result is the input to OD-60.
- Steps 4a (rule engine), 4b (envelope) and 4b2 (`COST_DRAG`, `LEG_OVERLAP`) for the
  Validator backtest instance (3d0), and Step 2c2 for the full history (3d). All three
  Phase 4 steps are pre-soak, so they are merged before 3d0.
- Step 1c (skeleton strategy, candidate id, candidate generator in `py/quant`) and Step
  1d (Validator v0 and its envelope configuration): 3b and 3c extend that code; they do
  not build a second generator or a second envelope.
- Step 0d2 (the Python ledger client `granivan_core.ledger` and
  `granivan_core.canonical_json` in `py/core`): 3c, 3e and 3g write through it.
- Step 4c (the Mandate and its `EDGE_NEGATIVE` reader) before 3g.

**On the critical path?** Yes, in two parts.

- Pre-soak: 3R, 3a, 3b, 3c and sitting 1 of 3H-review. Phase 4 needs the candidate
  arithmetic and the strategy version.
- In the soak: 3d0, 3d, 3d2, 3e, 3f, 3g and sitting 2 of 3H-review. They touch
  `py/quant` or `services/validator`, which are soak-frozen (G42). A merge there
  starts a new soak segment, so they are scheduled before the final soak segment,
  never inside it.
- 3f comes before 6f, because 6f's power table uses 3f's measured variance and
  correlation.
- 3g and 3H-evidence gate live: Step 13a reads the verdict.
- 3f2 (dealer gamma exposure, shadow) is off the critical path: nothing reads it, so
  3g and Phase 4 never wait for it. It touches `py/quant`, so it too merges before the
  final soak segment or after it as a new segment (G42).

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-04 | Pricing library | vollib Black-76 on a parity forward for XSP; QuantLib later for the wheel (MK-25). May ship. | 3a |
| OD-60 | Soak venue if IBKR paper refuses XSP combinations | (a) IBKR paper with SPX at its complex ticks as a plumbing proxy. **May ship: no.** Decided from the 5a0 result. | 3a |
| OD-41 | Exit rules for XSP credit spreads | Take profit at 50% of credit, close at the 21 → 7 DTE boundary, loss exit at 2× credit. Tuned only through a pre-registered backtest; the listed values count as trials. May ship. | 3c |
| OD-47 | The smallest account value at which stage 1 clears `COST_DRAG` (structure part closed by D41) | No entry is sent below the floor the 2c cost report computes. **May ship: no.** | 3c |
| OD-02 | What the backtester is built on | (a) our own thin simulator in `py/quant` that calls the same Validator rules. **May ship: no.** | 3d0, 3d |
| OD-03 | SPX history for XSP backtests | Parity forward, checked against the official SPX close ÷ 10 (`PUBLIC`); 0.05 index points marks a day unsettleable. Decide by Step 2c. May ship. | 3d (read only) |
| OD-50 | Licence classes and uses | The §16 table of `02-architecture.md` (THETADATA: backtest yes, results tagged derived; IBKR and ALPACA_MSA: no). **May ship: no.** The backtest column first appears in 3d; the owner answers it, by a vendor answer or a signed `TERMS_READING_ACCEPTED` record, before 3f runs on any class. A class with no cleared row for "backtest" is refused (`LICENCE_NOT_CLEARED`). | 3d (loader), 3f (the run) |
| OD-53 | A one-lot loss can exceed the daily-loss limit at a small account | Decide by Step 4b. **May ship: no.** 3c comes before 4b, so it neither reads nor decides it; 3d0 and 3d read the answer as Step 4b built it. | 3d0, 3d (read only) |
| OD-103 | Does an estimate of dealer gamma exposure enter granivan? | (a) a shadow research feature: computed, recorded and evaluated, never read by a rule, a size or a model. May ship. | 3f2 |

### Owner actions

| Action | What | Blocks |
| --- | --- | --- |
| OA-1, OA-2 | IBKR statement and settings; a second username with paper credentials. Both are inputs to Step 5a0, whose result decides OD-60. | 3a, through OD-60 |
| OA-6 | Written questions to ThetaData. The answers settle real-time use and XSP coverage (DV-7). Backtest use of `THETADATA` data is allowed by the §16 default, tagged as derived. | 3f's window, if coverage is short |
| Answer OD-60 | Choose the soak venue after reading the 5a0 report. | 3a |
| Answer OD-47 | Read the 2c cost report and accept the account-value floor, or write a different one. | 3c |
| Answer OD-02 | Confirm the backtester's base. | 3d0, 3d |
| Answer OD-50 (backtest column) | Clear, by a vendor answer or a signed `TERMS_READING_ACCEPTED` record, each licence class the first registered backtest will read for the use "backtest". | 3f |
| Accept the backtest runner's role | Read the database role and grants Step 3d's pull request gives the runner. §3.4 names the role `backtest`; accept the grants or name others. | 3f |
| Answer OD-41 (meaning) | If `docs/decisions/OD-41.md` does not say it: whether "loss exit at 2× credit" means the cost to close reaches 2× the credit (loss = 1× credit) or the loss reaches 2× the credit (cost to close = 3× credit); and which DTE "the 21 → 7 DTE boundary" closes at. The two readings differ in money; no step picks one. | 3c |

### Facts this phase rests on

- MK-1: XSP is 1/10 of SPX, multiplier USD 100, European, cash-settled, PM-settled at
  1/10 of the official SPX close on the last trading day. Expiring XSP stops trading at
  16:00 ET; non-expiring XSP trades to 16:15 ET. The strike-interval text did not load.
- MK-2, MK-3: SPX monthlies are AM-settled (trading ends the prior business day; tick
  0.05 below 3.00, else 0.10; strikes 5 points); SPXW is PM-settled. They matter only
  if OD-60 makes SPX the soak proxy.
- MK-7: tick sizes; XSP trades in 0.01 at all prices. Complex orders: 0.01 or greater;
  SPX complex orders 0.05 or greater.
- MK-17, MK-19: early closes at 13:00 ET exist; an XSP weekday expiry on a holiday
  moves to the prior business day.
- MK-25: vollib 1.0.11 (MIT) prices Black-76 European options; QuantLib covers
  American exercise.
- DV-5: ThetaData Options Standard history from 2016-01-01, first-order Greek history
  only.
- DV-6: SPX index history is a separate subscription; Standard starts at 2022-01-01.
- IB-32 (medium confidence): IBKR paper fills at top of book, has limited combo
  trading, and has no penny trading for US options.
- IB-36: IBKR Pro option commissions per contract: USD 0.65 at a premium of 0.10 or
  more, USD 0.50 at 0.05–0.10, USD 0.25 below 0.05; minimum USD 1.00 per order;
  exchange, clearing and regulatory fees on top. A four-leg round trip of one XSP
  vertical (premiums above 0.10) costs USD 2.60 in commission alone; a 1-wide iron
  condor round trip is eight legs.

Unknowns this phase measures or reads from Phase 2:

- MK-21 (no primary source for spreads and slippage). 3d2 and 3f measure it from the
  tape and history and write a fact file.
- DV-7 (XSP coverage at ThetaData). 2c measures it; 3f's window depends on it.
- Whether the parity forward reproduces SPX before 2022-01-01. 2c measures it; 3f
  reads the result and sets its window.
- The XSP strike interval by expiry and distance from the money. 2d measures it; 3b's
  "adjacent listed strikes" reads it from the strike table.

### Ported from

| What | From | Used in step |
| --- | --- | --- |
| Black-76 pricing and implied volatility, typed IV result | `vollib/py_vollib` (MIT), depend on it | 3a |
| Defined-risk spread arithmetic: maximum loss, break-evens, long legs at the ask and short legs at the bid. Avoid its bugs: quantity read from one leg, and the sign bug in `span.rs` | `joaquinbejar/OptionStratLib` (MIT), rebuild the idea | 3b |
| Strategy version lifecycle: immutable versions, an edit is a new version, a versioned hash domain, refusals by name | inflect-compliance `src/lib/agentic/agent-profile.ts`, `src/app-layer/usecases/agent-profiles.ts`, `prisma/migrations/20261026100000_agent_profiles/migration.sql`, `prisma/schema/agentic.prisma` (pattern, no code copied) | 3c |
| Invariant tests ported as behaviour: write-once pin, lifecycle immutability | inflect-compliance `tests/integration/agent-profiles.test.ts`, `tests/integration/workflow-run-skill-pin.test.ts` (reference) | 3c |
| Simulator structure | `DuFanYin/optra` (Apache-2.0), take the idea | 3d |
| Fill model: after the signal, all legs or none, a fraction inside the spread, capped at shown size, no fill on crossed or missing quotes | `lambdaclass/options_portfolio_backtester` `fill_model.py` (MIT); optra (Apache-2.0) | 3d2 |
| Parity contract test between live and backtest | `ml4t` `tests/contracts/test_causal_strategy_parity.py` (MIT) | 3d2 |
| Deflated Sharpe, PSR, PBO | `ml4t-diagnostic` (MIT), pinned dependency with golden tests | 3e |
| Pre-registration and scoring discipline | `BichengWang/RL-pricing` (MIT), take ideas | 3e |
| Evaluation arena: baselines, seeded random null, sealed holdout | `BijectiveLabs/bitra` (MIT, keep notice) | 3e, 3f |
| Evaluation hygiene, placebo books | `davidalmeida90/glassbench` (Apache-2.0), take ideas | 3f |
| Seeded, flagged simulation outputs: store the seed actually used; also a counter-example (a seed that defaults to 1 but is stored as null; zero items giving all-zero percentiles) | inflect-compliance `src/app-layer/usecases/monte-carlo.ts`, `src/lib/fair-math.ts`, `src/lib/risk/per-risk-results.ts` (reference, no code copied) | 3e |
| Backtest, paper and shadow evaluation record: keyed on strategy version, code, data snapshot and revisions; the reader recomputes every figure | inflect-compliance `src/lib/ai/evals/rag-record.ts`, `src/lib/ai/evals/parse-record.ts`, `src/app-layer/ai/identity-match/evaluation-record.ts` (pattern) | 3e |
| Metric-definition registry with permanent ids | inflect-compliance `src/lib/agentic/report-definitions.ts`, `src/lib/agentic/report-definition-text.ts`, `src/lib/agentic/pack-document.ts` (pattern) | 3e |
| Entry-calendar robustness harness, and the methodology pitfall checklist as backtest acceptance criteria | `lambdaclass/options_portfolio_backtester` `analytics/robustness.py`, `docs/METHODOLOGY.md` (MIT, keep the notice) | 3f |
| Outcome order; zero is never complete. Counter-example kept out: `judgeUnit`'s "no evidence = PASS" | inflect-compliance `src/lib/agentic/audit-procedure-library.ts` (`judgeUnit`, `decideConclusion`) (pattern) | 3g |
| Process exam: the research pipeline run on a pure-noise world and on a planted-edge world | `DuFanYin/optra` `research/exam.py` (Apache-2.0), take the idea | 3g |

No file is copied from a copyleft or unlicensed repository (G33). Code copied from a
permissive repository keeps its licence notice.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-41 | How the listed exit values are read until the owner says otherwise |
| OD-69 | Verdict rules: smallest sample, the holdout, purges, unsettleable days, replacing a verdict |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 3R | Re-baseline Phase 3 | 2H-review | Standard | pre-soak |
| 3a | Pricing and Greeks (European) | 3R, 5a0 | Significant | pre-soak |
| 3b | Structure arithmetic and candidates | 3a | Significant | pre-soak |
| 3c | Strategy definition: the XSP rules twin v1 | 3b, 2c | Significant | pre-soak |
| 3d0 | Validator backtest instance | 3c, 4b2 | Significant | in-soak |
| 3d | Simulator: event loop and expiry settlement | 3d0, 2c2 | Significant | in-soak |
| 3d2 | Fill model, fees and the parity contract test | 3d | Significant | in-soak |
| 3e | Experiment ledger and statistics | 3d2 | Significant | in-soak |
| 3f | Baselines and the first registered backtest | 3e | Significant | in-soak |
| 3f2 | Dealer gamma exposure (shadow research feature) | 3f | Significant | in-soak |
| 3g | Edge verdict | 3f | Significant | pre-live |
| 3H-review | Hardening review of Phase 3 (two sittings) | 3c (sitting 2: 3g) | Significant | pre-soak (sitting 2: in-soak) |
| 3H-evidence | Operational evidence of Phase 3 | 3g | Standard | pre-live |

Every step in `py/quant` or `services/validator` is Significant: both are soak-frozen
(G42), and 3b's arithmetic is mirrored by the Validator (G14).

3d0 is split out of 3d (the outline's 3d): it changes `services/validator`
(TypeScript, a security boundary), while 3d is the Python simulator. One pull request
for both would mix two languages and two review questions. 3d's scope is otherwise
unchanged.

Where code runs. The `quant` zone reaches nothing and has no database role
(02-architecture.md §3.2, §3.4). Every `py/quant` function in this phase is pure: it
takes its inputs (snapshot, policy-key values, positions, history rows) as arguments
and returns values. Database reads and ledger writes happen in the caller: the worker
for the live cycle, and the backtest runner (3d) for backtests.

### Step 3R — Re-baseline Phase 3

**Goal.** Bring this file in line with Phase 2 as built, the 5a0 probe result and every
decision taken since it was written.

**Depends on.** 2H-review (sitting 1).

**Change class.** Standard (documentation only).

**Open decisions.** Reads OD-04, OD-60, OD-41, OD-47, OD-02. Decides none.

```text
You are implementing Step 3R of the granivan roadmap: Re-baseline Phase 3.

This step changes documentation only. It edits
docs/roadmap/phases/phase-03-strategy-backtest.md and nothing else.

Read as built first. For every contract this phase relies on, read the code and the
docs as they are now, not as this file assumes:
- Snapshot v1 and its field shapes (Step 2a), including `src`, licence class,
  event time and receipt time on every field (G17, G19).
- The tape and history layout (Steps 2b, 2c2), and how a THETADATA field is stored
  in vendor_blob (G43).
- The fee, tick, strike and settlement tables (Step 2d): their file or table names,
  units and keys.
- The cost report (Step 2c): its COST_DRAG definition, the account-value floor it
  computed, the measured XSP strike interval, the measured spreads, and whether the
  parity forward reproduces SPX before 2022-01-01.
- The 5a0 report, if Step 5a0 is merged: did IBKR paper accept XSP combinations?
- The skeleton strategy, candidate id and candidate generator of Step 1c in py/quant,
  the envelope configuration of Step 1d, and the Python ledger client and canonical
  JSON of Step 0d2 in py/core (granivan_core). 3b, 3c, 3e and 3g extend these; name
  the real module paths in their prompts.
- 00-decisions.md: the status of OD-04, OD-60, OD-41, OD-47, OD-02, OD-50, OD-53 and
  any decision added since this file was written; and whether docs/decisions/OD-41.md
  defines the loss exit and the time exit exactly.
- 01-facts.md, generated from docs/facts/: MK-1, MK-2, MK-3, MK-7, MK-17, MK-19,
  MK-21, MK-25, DV-5, DV-6, DV-7, IB-32, IB-36.
- If Steps 4a, 4b and 4b2 are merged: the reason-code names, and whether the
  measurement-stage budget code is `LOSS_BUDGET_EXHAUSTED` (02-architecture.md §6.3)
  or another name. Rewrite 3g to the name as built.

Then update this phase file:
1. Rewrite every prompt sentence that names a contract that differs from the code.
   Name the real file, table or type.
2. If the 2c COST_DRAG definition differs from 02-architecture.md §6.3 or from Step
   4b2's formula (cost_round_trip + 2 × half_spread_at_entry against cost_drag_ratio ×
   mid credit), do not choose one. Record both in the "Open decisions" table as a question for the owner and
   mark 3c as blocked on it.
3. Update the "Facts this phase rests on" list with any fact file added since.
4. If OD-60 is still open, leave 3a's first line as it is.
5. Never rename a step id. If a step must be split, use a digit suffix (3d3) and
   say why in the pull request.
6. Do not change a decision. A decision changes only in 00-decisions.md, by the owner.
7. If Steps 4a, 4b and 4b2 are merged, check that the rule engine can run with no
   signing key, no broker session and no database (what Step 3d0 needs). If it cannot,
   say so in 3d0's prompt.

Do not write code. Do not edit any other roadmap file. Do not write the owner's name,
email address or any account number.

Open one pull request with the diff and a short list of every contract that differed.
```

**Hardening.**

- [ ] Every contract named in a 3a–3g prompt matches a file, type or table that exists
  on main, or the prompt says it is built in that step.
- [ ] The COST_DRAG definition used by 3c is the one 2c built, or the difference is
  recorded as an owner question.
- [ ] Every OD, OA, D, G and fact id cited in this file exists in the roadmap, and every
  "May ship" cell matches 00-decisions.md.
- [ ] No step id was renamed.
- [ ] `docs:lint` (or the repository's doc check) passes on the edited file.

**Exit.** The phase file is merged and every 3a–3g prompt names contracts as built.

### Step 3a — Pricing and Greeks (European)

**Goal.** Price XSP options and compute implied volatility, first-order Greeks and
gamma in `py/quant`, with every value carrying its source, model and as-of time.

**Depends on.** 3R, 5a0.

**Change class.** Significant (soak-frozen `py/quant`, a risk number used by sizing).
The pull request carries a rollback plan and a risk assessment.

**Open decisions.** OD-04 (default may ship). OD-60 (may ship: no).

```text
Do not start until the owner has answered OD-60.

You are implementing Step 3a of the granivan roadmap: Pricing and Greeks (European).

Read as built first. Read docs/roadmap/02-architecture.md §4.3 (Snapshot), §11 (G1,
G2, G3, G12, G13, G15, G19, G33, G49) and §16; 01-facts.md MK-1, MK-2, MK-3, MK-7,
MK-17, MK-19, MK-25, DV-5; Snapshot v1 (Step 2a), the session table and its reader
(Step 1g0) and the clock interface (G3), the settlement table (Step 2d), the existing
py/quant package (Step 1c), and the 5a0 report. If any contract
differs from what this prompt assumes, stop and report the difference. Do not build
on the assumption.

Read docs/decisions/OD-60.md. If the owner chose a venue other than IBKR paper with
XSP, note in the pull request which product the soak uses. This step still prices
XSP; a proxy product (for example SPX at its complex ticks) is priced by the same
code with its own multiplier from the contract type (G2). SPX monthlies are
AM-settled and stop trading the prior business day (MK-2); SPXW is PM-settled (MK-3).
The settlement style and time of each series come from the settlement table, never
from the product name.

Build, in py/quant:
1. A pricer on vollib Black-76 (OD-04 default) over a forward implied by put-call
   parity from the snapshot's XSP option quotes. Pin the vollib version exactly
   (G33), and keep the licence notice of the bundled LetsBeRational code. Depend on the
   py_vollib packages (MIT) only; the original vollib/lets_be_rational C++ repository
   has no licence file, so nothing from it is vendored or copied. The forward
   and the discount factor both come from the parity fit over the expiry's strikes
   (call mid minus put mid against strike). Do not add a published-rate feed in this
   step: a new data source needs a licence register row (OD-50). The forward, the
   discount factor and the strikes used are recorded on every value. Too few strikes
   with both quotes for a fit (state the minimum as a constant in the code and in the
   implementation note) gives no forward and no price, with reason NO_FORWARD (G12).
2. An implied-volatility solver whose result is a typed outcome: CONVERGED (with the
   value), NO_SOLUTION, BELOW_INTRINSIC. A price above the no-arbitrage maximum is
   NO_SOLUTION with that reason. Never a sentinel number, never 0.0, never NaN passed
   on.
3. Time to expiry computed by granivan, in exchange time, from the session table and
   the settlement time of the series in the settlement table (MK-1: expiring XSP stops
   trading at 16:00 ET and settles PM on the official close). The clock is injected
   (G3); every time is a UTC instant, converted through the session table only. Never
   use a vendor's days-to-expiry field. An early-close expiry (13:00 ET, MK-17) and a
   holiday-shifted expiry (MK-19) come from the session table, never from code. At or
   after the series' settlement time the pricer returns no price, with reason
   PAST_SETTLEMENT.
4. First-order Greeks (delta, vega, theta) and gamma, each as a record with value,
   source (`granivan`), model (`black76/<vollib version>`), forward and rate used, and
   as-of time. A missing input fails closed (G12): no Greek, with reason MISSING_INPUT
   naming the field.
5. Non-IBKR vendor Greeks (for example THETADATA or ALPACA_BROKERAGE), when present in
   the snapshot, are logged beside ours with their own source and licence class. They
   are never used for sizing or for a limit. A test proves a sizing call cannot take a
   vendor Greek. IBKR Greeks are never logged, stored or compared here: they are not in
   the snapshot (D39), and quant never reads the src=ibkr partition.

Licence classes. Inputs come from the decision snapshot, which is built from a
non-IBKR feed (OD-13, D39). An IBKR-class field passed to the pricer is refused
(`LICENCE_NOT_CLEARED`). A THETADATA-class Greek may be logged for comparison only;
it may not size, set a limit or train a model.

Tests (§13.6 of 02-architecture.md):
- Golden tests against published values (G15): a Black-76 example from a standard
  textbook (for example the Black's-model futures-option example in Hull, "Options,
  Futures, and Other Derivatives"), with author, edition and page cited in the test
  file. Tolerances stated. A value computed by vollib itself is not a golden value.
- Hypothesis property tests: call minus put equals discounted (F minus K);
  price is monotonic in volatility; delta is in [0, e^(-rT)] for calls and
  [-e^(-rT), 0] for puts.
- Sign checks: vega positive; gamma positive for every long option, equal for a call
  and a put of the same strike and expiry, and largest near the forward; theta of a
  long near-the-money option negative away from expiry. Do not assert a negative theta for a deep in-the-money European option: under
  Black-76 with a positive rate its theta can be positive.
- Known worst cases: a deep in-the-money option, a quote below intrinsic, a quote above
  the no-arbitrage maximum, the last hour before PM settlement, a zero bid, an
  early-close expiry day (13:00 ET), a holiday-shifted expiry, and the weeks when US
  and European daylight-saving dates differ.
- If OD-60 chose an SPX proxy: an AM-settled SPX monthly priced the day before expiry
  has its year fraction end at the opening settlement, not at 16:00 ET.
- A mutation drill: change one input (the multiplier or the year fraction) and show
  that a test fails.
- No test calls a vendor (G49). Use recorded fixtures.
- One failing-path test for each reason: NO_FORWARD, PAST_SETTLEMENT, MISSING_INPUT,
  and `LICENCE_NOT_CLEARED` for an IBKR-class field.

Out of scope: structures, candidates and fees (3b); American exercise (QuantLib, later
for the wheel, MK-25); any change outside py/quant.

Write an implementation note in docs/implementation-notes/. Record a fact file in
docs/facts/ if you measured anything new. Do not write the owner's name, email
address or any account number.

One branch, one pull request. Include a rollback plan (revert the merge; nothing
downstream reads these values before 3b) and a risk assessment (a wrong Greek
mis-sizes a trade; the Validator recomputes maximum loss from legs and never uses a
Greek for it, G14).
```

**Hardening.**

- [ ] The IV solver returns only the three typed outcomes; a property test feeds
  random quotes and finds no NaN, no infinity and no 0.0 sentinel.
- [ ] Golden tests match published values within the stated tolerance (G15).
- [ ] Put-call parity holds as a property over random inputs.
- [ ] Sign checks pass for delta, gamma, vega and theta (G15); call and put gamma agree
  at one strike, a property test.
- [ ] Time to expiry is computed from the session table and the injected clock; a
  test at 15:59 ET on expiry day gives a positive, tiny year fraction.
- [ ] An early-close expiry ends at 13:00 ET and a holiday expiry moves to the prior
  business day, both read from the session table (MK-17, MK-19); a test on each.
- [ ] A test across the weeks when US and European daylight-saving dates differ gives
  the same year fraction as a UTC computation (G3).
- [ ] Settlement style comes from the settlement table; an AM-settled series is not
  priced to 16:00 ET (MK-2), if OD-60 chose an SPX proxy.
- [ ] Too few strikes for the parity fit yields no price and NO_FORWARD (G12); the
  forward and discount factor are on every value; no published-rate feed was added.
- [ ] At or after settlement the pricer returns PAST_SETTLEMENT, tested.
- [ ] No IBKR Greek is logged, stored or compared in py/quant (D39).
- [ ] vollib is pinned exactly and the LetsBeRational notice is kept (G33).
- [ ] A missing forward or missing quote yields no Greek and a reason code (G12, G13).
- [ ] A vendor Greek cannot reach a sizing call (a test proves the refusal).
- [ ] An IBKR-class input is refused (G19, D39).
- [ ] Changing the multiplier in a fixture breaks a test (mutation drill).
- [ ] No test makes a network call (G49).

**Exit.** `py/quant` prices XSP options and returns typed IV outcomes and Greeks with
provenance, merged and green.

### Step 3b — Structure arithmetic and candidates

**Goal.** Compute the risk of verticals and 1-wide iron condors exactly, and generate
deterministic candidates for a strategy version on one snapshot.

**Depends on.** 3a.

**Change class.** Significant (soak-frozen `py/quant`; its arithmetic must equal the
Validator's, G14). The pull request carries a rollback plan and a risk assessment.

**Open decisions.** None.

```text
You are implementing Step 3b of the granivan roadmap: Structure arithmetic and
candidates.

Read as built first. Read the Money type and the contract type in packages/core and
py/core (G1, G2), the CandidateSet contract (02-architecture.md §4.4), §11 (G1, G2,
G12, G13, G14, G15, G16, G49), 01-facts.md MK-1, MK-7, IB-36, the strike, tick and
fee tables (Step 2d), the skeleton strategy, candidate id and candidate generator of
Step 1c in py/quant, and the maximum-loss arithmetic of the Validator v0 (Step 1d,
services/validator). If any contract differs from what this prompt assumes, stop and
report the difference.

Extend the Step 1c code; do not build a second candidate generator or a second
candidate-id function. The skeleton strategy (SPY, Step 1c) keeps working and its
tests stay green; its candidate ids do not change.

Build, in py/quant:
1. Structure types: a vertical (two legs, same expiry, same right) and an iron
   condor (a put vertical and a call vertical in one expiry). The 1-wide iron condor
   is two verticals on adjacent listed strikes (D37, D41). "Adjacent" is read from
   the strike table, never assumed; an expiry with no strike-table row refuses by
   name.
2. Per structure: maximum loss, maximum profit and break-evens, as Money (integer
   minor units, G1) with currency. The multiplier comes from the contract type, never
   a literal 100 (G2). Quantity is read from every leg and the legs must agree;
   unequal quantities, inverted strikes, mixed expiries or mixed multipliers are
   refused by name. Do not read quantity from one leg (the OptionStratLib bug).
   A credit vertical's maximum loss is width × multiplier × quantity − net credit; a
   debit vertical's is the debit. An iron condor's maximum loss is the LARGER wing
   width × multiplier × quantity − total credit (two wings of different width are
   possible; never assume equal wings).
3. Pricing for candidates: long legs at the ask, short legs at the bid. The net
   price is rounded to the product's complex-order tick from the tick table (MK-7:
   0.01 for XSP; 0.05 for SPX complex orders), in the direction that is worse for us:
   a credit is rounded down, a debit up. Mid and natural are both stored.
4. The candidate generator over a grid of short-leg delta, width and DTE, for one
   strategy version and one snapshot. It skips any candidate with a leg whose contract
   (expiry, strike, right) appears in an open structure or a working order, in either
   direction (the LEG_OVERLAP rule of Step 4b2; brokers net positions per contract).
   Positions and working orders are inputs; the generator does not read the broker.
   It proposes only from a `decision_grade` snapshot (G16); at binding PAPER a
   `plumbing_only` snapshot may run, and its candidates carry `plumbing_only=true`.
5. `candidate_id` = SHA-256 over the strategy version, every leg's full identity,
   the ratio and the sides, in canonical JSON. It never depends on the snapshot, so it
   survives re-validation on a fresh snapshot (§4.4).
6. Each candidate carries `cost_round_trip` (from the Step 2d fee table, every leg,
   open and close) and `half_spread_at_entry`, both Money with currency. The
   commission per contract depends on each leg's premium (IB-36: USD 0.65 at 0.10 or
   more, 0.50 at 0.05–0.10, 0.25 below 0.05) and the per-order minimum of USD 1.00
   applies per combo order; the rates come from the fee table, never from code. The
   close is costed even if the plan might hold to expiry. A fee table without a row
   for the product or venue refuses the candidate by name; it never costs zero.

Licence classes. Quotes come from the decision snapshot (non-IBKR, D39). Fee and
strike tables are PUBLIC. No IBKR-class field enters a candidate.

The Validator mirror (G14). The Validator's arithmetic is its own TypeScript and
never calls quant. Write a shared vector file, evals/structure-arithmetic/vectors.json
(legs in, maximum loss, maximum profit and break-evens out, as decimal strings), that
both implementations must pass in CI. Add a property test that generates random legs,
runs them through both implementations and requires equal results. The Validator v0
(Step 1d) covers verticals: run the vectors against it now. If it does not compute an
iron condor yet, mark the condor vectors as Python-only in the file and say in the
pull request that a Phase 4 step adds the TypeScript side (4R names which). Changing Validator
arithmetic is not this step's work.

Tests:
- Known worst cases (G15): a 1-wide put vertical with credit 0.20 has maximum loss
  USD 80 per contract; a 1-wide iron condor has the maximum loss of one vertical, not
  two; a condor with a 1-wide put wing and a 2-wide call wing has the 2-wide loss.
  Sign checks on credit and debit.
- Hypothesis property tests: maximum loss is never negative; for a credit vertical,
  maximum loss plus credit equals width times multiplier times quantity; for a condor,
  maximum loss plus total credit equals the larger wing width times multiplier times
  quantity; the candidate id is stable under re-ordering of the input chain.
- Fee tests: a 1-wide condor whose wings are priced below 0.05 is costed at the lower
  tier and at least the USD 1.00 per-order minimum (IB-36); a vertical round trip with
  every premium above 0.10 has USD 2.60 commission.
- A unit test of the cost model's units by themselves: a known order gives a known
  `cost_round_trip` and `half_spread_at_entry` in minor units, and a premium quoted in
  dollars per share is multiplied by the multiplier exactly once. (A published
  backtest was retracted because a half-spread was charged in the wrong unit.)
- Rounding: a credit is never rounded up and a debit never down.
- LEG_OVERLAP: a candidate whose long leg is a short leg of an open structure is
  skipped.
- A multiplier-tampering test: a leg with a different multiplier is refused.
- A mutation drill: flip the side of one leg in the arithmetic and show a test fails.
- One failing-path test per refusal: unequal quantities, inverted strikes, mixed
  expiries, mixed multipliers, a missing fee row, a missing strike-table row for
  "adjacent".
- No test calls a vendor (G49).

Out of scope: the strategy's entry and selection rules and the strategy registry (3c);
the Validator's own checks (Phase 4); any change to the worker's cycle.

Write an implementation note. Do not write the owner's name, email address or any
account number. One branch, one pull request, with a rollback plan (revert; 3c and
the Validator read these types, so revert them together) and a risk assessment.
```

**Hardening.**

- [ ] Maximum loss, maximum profit and break-evens are exact Money; no float reaches a
  stored value (G1).
- [ ] The multiplier comes from the contract type; a tampered multiplier is refused
  (G2).
- [ ] Unequal quantities, inverted strikes and mixed expiries are refused by name (G13).
- [ ] Known worst cases and sign checks pass for verticals and the 1-wide condor (G15).
- [ ] The shared vector file passes in Python, and in TypeScript once the Validator
  side exists (G14).
- [ ] `candidate_id` is identical across two snapshots for the same legs, and differs
  when a side or a strike changes.
- [ ] The generator never proposes a contract held in an open structure or a working
  order, in either direction.
- [ ] Long legs are priced at the ask and short legs at the bid, rounded to the
  complex-order tick in the direction worse for us (a credit down, a debit up).
- [ ] An iron condor's maximum loss uses the larger wing; unequal wings are tested.
- [ ] `cost_round_trip` covers all legs both ways, uses the premium tier of each leg
  and the per-order minimum (IB-36), and matches the fee table in a test; a missing
  fee row refuses, never costs zero.
- [ ] The cost model's units test passes: known costs in minor units, the multiplier
  applied exactly once.
- [ ] No candidate comes from a non-decision-grade snapshot unless it is marked
  `plumbing_only` (G16).
- [ ] Flipping one leg's side in the arithmetic breaks a test (mutation drill).

**Exit.** Candidates with exact risk, costs and deterministic ids come out of
`py/quant`, and the shared vectors exist for the Validator.

### Step 3c — Strategy definition: the XSP rules twin v1

**Goal.** Define the rules twin v1 as an immutable, hashed strategy version, with a
registry, so that the same version can be backtested, paper-traded and later
approved by the owner's signature.

**Depends on.** 3b, 2c.

**Change class.** Significant (a schema migration for the strategy registry; the
strategy decides what the Validator is asked to accept). The pull request carries a
rollback plan and a risk assessment.

**Open decisions.** OD-41 (default may ship, but the exact meaning of its loss exit and
time exit must be written by the owner; see Owner actions). OD-47 (may ship: no).

```text
Do not start until the owner has answered OD-47 and docs/decisions/OD-41.md states the
loss exit and the time exit exactly.

You are implementing Step 3c of the granivan roadmap: Strategy definition: the XSP
rules twin v1.

Read as built first. Read 02-architecture.md §3.2 and §3.4 (zones, database roles),
§4.4, §6.3 and §6.3.1 (COST_DRAG), §6.4.5 (exits) and §11 (G1, G12, G13, G14, G38,
G41); 00-decisions.md D6, D32, D33, D34, D37, D38, D41 and OD-41, OD-47; 01-facts.md
MK-1 (multiplier, settlement) and IB-36 (commissions); the candidate
generator and structure types (Step 3b), the skeleton strategy and its "skeleton
only" parameter file (Step 1c), the envelope configuration of the Validator v0 (Step
1d), the Prisma schema folder prisma/schema/ and the migrate command (Step 0c), the
2c cost report, docs/decisions/OD-47.md and docs/decisions/OD-41.md, and the COST_DRAG
definition 2c used. If any contract differs from
what this prompt assumes, stop and report the difference. In particular: if the 2c
cost report's COST_DRAG formula is not the one in 02-architecture.md §6.3, stop. The
strategy and the Validator must use one definition, and choosing it is the owner's.

The rules twin is what trades (D33). Models only shadow. It is code, not a prompt.

Shape. The rules twin is a pure function in py/quant: (snapshot, strategy version,
policy-key values, open structures, working orders) in, candidates and at most one
selected proposal out. It reads no file, no database and no network (the `quant` zone
reaches nothing, §3.2). It sits beside the Step 1c skeleton strategy; the skeleton is
not deleted and its tests stay green. This step does not change which strategy the
worker's paper cycle runs: moving the cycle from the skeleton to the rules twin is
not this step's work (say so in the pull request).

Build:
1. A strategy definition for XSP credit spreads (D32): entry window, DTE range
   (21–45), entry rule, selection rule over 3b's candidate grid, and exits from OD-41:
   take profit at 50% of credit, close at the 21 → 7 DTE boundary, loss exit at 2×
   credit. Each value is a versioned parameter. Record in the pull request that
   these listed values count as trials in the experiment ledger (Step 3e).
   The exact meaning of the loss exit (cost to close reaches 2× the credit, or the
   loss reaches 2× the credit) and the DTE at which the time exit closes must be
   written in docs/decisions/OD-41.md. If they are not, stop and ask the owner; do not
   choose. A version whose entry DTE range reaches the time-exit DTE is refused by name
   (an entry must not be due for its time exit on the day it opens).
   The exit design is the live one (02-architecture.md §6.4.5, D38): the profit-take
   rests at the broker as a GTC limit; the loss and time exits are code exits that
   modify it in place or cancel and wait (G38). The version holds the parameters; it
   adds no second exit order.
2. Sizing through the envelope (D34, D37): 0.5% of net liquidation value per trade,
   or one contract of the narrowest spread if its maximum loss is strictly under 2%.
   "Narrowest" is judged from the computed maximum loss of a vertical on adjacent
   listed strikes or a condor of two such verticals (D41), never from a "1-wide"
   label. Maximum loss is in USD; net liquidation value may be in the account's base
   currency, so the comparison converts with `fx.base_per_usd` from the snapshot and
   records the rate (G1); a missing rate refuses. The strategy proposes; the
   Validator decides (G14). Every limit reaches the function as a policy-key value in
   its argument (the caller reads the keys); a missing key refuses (G12). OD-53 is
   decided in Step 4b, after this step: do not read or decide it here.
3. The COST_DRAG grid filter. Use the 2c cost report and the formula of Step 4b2 and
   D41: total costs both ways (`cost_round_trip`, which holds commissions and exchange,
   clearing and regulatory fees for every leg open and close, plus 2 ×
   `half_spread_at_entry` as expected slippage) against `cost_drag_ratio` × mid
   credit. `cost_drag_ratio` is a policy key (in the signed Mandate from Step 4c); its
   template value is 0.5 (D41); there is no value in code (G12). In this step it
   reaches the function as an argument and tests supply it; do not add it with a
   value to any configuration file. Allow only grid cells that clear
   COST_DRAG at the account-value floor OD-47 recorded. Below that floor, no entry is
   proposed.
4. The empty case. If no cell that D37 permits clears COST_DRAG at any account value
   in D6's range (USD 5k–25k), do not build a strategy that cannot trade. End the step
   with a written report to the owner in docs/implementation-notes/, listing each
   cell, its costs and its credit, and open the pull request with the report only.
5. The strategy version. A version is immutable: an edit makes a new version. States
   DRAFT, SUBMITTED, APPROVED, RETIRED. The version hash is SHA-256 over the domain
   string `granivan-strategy-version/1` followed by the canonical JSON
   (granivan_core.canonical_json, Step 0d2) of the definition and parameters. A
   change of hashed content is a new domain string (`/2`), so no old hash ever moves.
   Refusals are named codes, never free text; list them in the implementation note.
6. The strategy registry: a table of versions with hash, canonical content, state,
   parent version and creation time, in the Prisma schema folder (prisma/schema/), with
   an additive, forward-only migration (Step 0c). §3.4 names no application role that
   writes this table. Do not grant INSERT or UPDATE to any application role and do not
   add a role: in this step rows are written only by tests and by the migrator role.
   Insert the rules twin v1 row (state SUBMITTED) with a forward-only data migration
   that stores the content and the hash the code computes; a test loads the row and
   re-hashes it.
   Grant SELECT to `worker` and `validator` only. Say in the pull request which step
   should own a writer role; do not decide it.
7. Approval. Do not build an approval path. The move to APPROVED is made only by the
   owner's signature over the version hash, which arrives with the Mandate (Step 4c)
   and owner signing (Step 4h). In this step, the transition function accepts only a
   verified-signature object type that nothing can yet construct, and a test proves a
   coding session cannot reach APPROVED. When it is wired, the signature is verified
   by the validator signer (G39), never in DESK and never in quant. Backtests (3d–3g)
   run on SUBMITTED versions.
8. The registry migration runs in the paper and the live database separately (G41,
   OD-54). The live database is migrated only while a promoted manifest is applied
   (G31).

Pattern source (read, no code copied): inflect-compliance
src/lib/agentic/agent-profile.ts, src/app-layer/usecases/agent-profiles.ts,
prisma/migrations/20261026100000_agent_profiles/migration.sql and
prisma/schema/agentic.prisma. Strip tenancy, roles, field encryption and the
second-person approval CHECK: there is one operator (D1). Port the invariant tests as
behaviour, rewritten against granivan's tables (no tenant fixtures; a test fails when
behaviour regresses, never by matching source text), from
tests/integration/agent-profiles.test.ts (a version's content cannot change; a re-hash
on every load must equal the stored hash; a mismatch refuses) and
tests/integration/workflow-run-skill-pin.test.ts (a pin is written once and never
changes; here, the strategy version hash a run or backtest names).

Licence classes. The strategy reads only the decision snapshot (non-IBKR, D39) and
PUBLIC tables. It reads no IBKR-class field.

Tests: a case per refusal code; a property test that the version hash is stable
under key re-ordering; a test that an edit produces a new version and leaves the old
one byte-identical; a test that the COST_DRAG filter removes a cell whose costs
exceed the ratio, and one that drops the slippage term and fails; a sizing test at
an account value where the one-lot's maximum loss equals exactly 2% (refused: D37 says
under) and one cent below (allowed); a sizing test with a EUR-based account and a
missing FX rate (refused); a test that an entry DTE range reaching the time-exit DTE
is refused; a test that the strategy function opens no file, socket or database
connection (run it under the outbound-socket guard of Step 0a); a test that the
`desk` and `worker` roles cannot INSERT into the registry; a mutation drill that
changes `cost_drag_ratio` handling and fails a test. No test calls a vendor (G49).

Out of scope: wiring the rules twin into the worker's cycle; the Validator's checks
(Phase 4); the approval path (Steps 4c, 4h); any backtest (3d to 3f).

Write an implementation note, and record the new rules in the CLAUDE.md of the
directory they bind. Do not write the owner's name, email address or any account
number. One branch, one pull request, with a rollback plan (the migration is
additive; revert the code and leave the empty table) and a risk assessment.
```

**Hardening.**

- [ ] Every parameter of the rules twin is a versioned value in the version's hash.
- [ ] A missing policy key refuses the proposal; nothing defaults (G12).
- [ ] The COST_DRAG filter uses the same definition as 2c and Step 4b2, including
  expected slippage both ways, and a test proves a cell above the ratio is removed
  (D41).
- [ ] `cost_drag_ratio` has no value in code; a missing key refuses (G12).
- [ ] No entry is proposed below the OD-47 floor.
- [ ] The one-lot floor is strictly under 2%; the boundary is tested (D37).
- [ ] USD maximum loss is compared with net liquidation value only through a recorded
  FX rate; a missing rate refuses (G1).
- [ ] The loss-exit and time-exit meanings come from docs/decisions/OD-41.md; the step
  did not choose one. An entry DTE range that reaches the time exit is refused.
- [ ] The exits add no second working exit order (G38).
- [ ] The empty case produces a report and no strategy (tested with a fixture where
  every cell fails).
- [ ] A stored version cannot change; an edit creates a new version, and the old hash
  still verifies.
- [ ] A re-hash on load that differs from the stored hash refuses with a named code.
- [ ] The ported invariant tests (content immutability, re-hash on load, write-once
  pin) are behaviour tests against granivan's tables and fail when the behaviour is
  broken.
- [ ] No code path can set APPROVED without the signature type (a test proves it).
- [ ] The migration is additive and forward-only, and runs separately in the paper
  and live databases (G41).
- [ ] No application role can write the registry; `worker` and `validator` can only
  read it (a grant test proves it).
- [ ] The rules twin is a pure function in py/quant (a test under the outbound-socket
  guard), and the skeleton strategy's tests still pass.
- [ ] The strategy reads no IBKR-class field (G19, D39).

**Exit.** The XSP rules twin v1 exists as a SUBMITTED, hashed version in the registry,
or the owner holds a written report that no permitted cell clears COST_DRAG.

### Step 3d0 — Validator backtest instance

**Goal.** Run the Validator's own rule code as a backtest instance that the simulator
can ask for a Verdict, with no signing key, no broker session and no database, so that
the simulator never holds limit arithmetic of its own.

**Depends on.** 3c, 4b2.

**Change class.** Significant (`services/validator` is the GATE and soak-frozen, G42; a
new way to start the Validator's code). The pull request carries a rollback plan and a
risk assessment.

**Open decisions.** OD-02 (may ship: no). Reads OD-53 as Step 4b built it.

```text
Do not start until the owner has answered OD-02. If the owner chose (b) or (c), stop:
this prompt assumes (a), our own simulator that calls the same Validator rules.

You are implementing Step 3d0 of the granivan roadmap: Validator backtest instance.

Read as built first. Read 02-architecture.md §3.2, §3.3, §3.4 (zones, keys, roles),
§4.5 and §4.6 (Proposal, Verdict), §6.3 and §6.3.1 (order of checks and refusal codes),
§11 (G9, G12, G13, G26, G28, G41, G42); docs/decisions/OD-02.md and OD-53.md; the rule
engine (Step 4a), the envelope and its counters (Step 4b), the market and order limits
(Step 4b2), the policy-key reader packages/core/src/policy.ts (Step 4a) and how the
Validator process starts (Step 1d). If any contract differs from what this prompt
assumes, stop and report the difference.

Timing. services/validator is soak-frozen (G42). Merging this step starts a new soak
segment. Confirm in the pull request that the final soak segment has not begun.

Build, in services/validator:
1. A backtest entry point that runs the same rule-engine code, at the same version,
   as the paper and live Validator. It is a separate start command, never a flag on
   the paper or live process.
2. Interface: newline-delimited JSON over stdin and stdout of a child process that the
   backtest runner (Step 3d) starts. Request: a Proposal (§4.5), the snapshot it was
   made on, the policy-key values of the run, and the account state the envelope
   reads (net liquidation value, open structures with their maximum loss, realised
   loss of the day, peak, structure count). Response: a Verdict (§4.6) only. No socket
   is opened, in either direction.
3. Start-up refusals, each a named code and a non-zero exit: a ticket signing key is
   readable (mounted, in the environment, or at the configured path); a database
   connection string is set; a broker service address is set. The instance cannot
   build a Ticket: the ticket-signing module is not imported by this entry point (a
   test reads the import graph).
4. State comes from the request, not from a database. The counters and reservations
   of Step 4b read the request's account state in this mode. Policy keys come from the
   request through the same reader (packages/core/src/policy.ts); a missing key
   refuses entries exactly as live does (G12). No signed Mandate is read; the request
   says so and the Verdict carries `mode: backtest`.
5. Checks that cannot run on history are returned by name in every Verdict, with what
   stands in for each: the broker preview (G9), the VenueQuote re-read and
   `FEED_DISAGREE` (they need IBKR data, D39), and any check that needs a signed
   Mandate. They are never silently passed and never counted as passed.
6. Marking follows OD-53 as Step 4b built it; this step decides nothing about it.

Tests: a fixture Proposal gives the same reason codes from the backtest entry point as
from the paper Validator on the same inputs (one case per reason code the backtest can
produce); start-up with a signing key present, with a database URL set, and with a
broker address set each refuses; the entry point imports no ticket-signing module; a
missing policy key refuses entries; the not-run checks are listed in every Verdict;
the process opens no socket (outbound-socket guard of Step 0a). No test calls a broker
or a vendor (G49).

Out of scope: the simulator, the loader and settlement (3d); fills (3d2); any change to
the paper or live Validator's behaviour. If the rule engine cannot run without a
database as built, stop and report: changing that is a Phase 4 decision.

Write an implementation note. Do not write the owner's name, email address or any
account number. One branch, one pull request, with a rollback plan (revert; nothing but
3d calls this entry point) and a risk assessment (a backtest Validator that differs from
the live one makes every backtest answer a different question).
```

**Hardening.**

- [ ] The backtest entry point runs the same rule code as paper and live; the parity
  case file passes for every reason code it can produce (G13).
- [ ] It refuses to start with a signing key, a database URL or a broker address
  present, each by name (G28, G41).
- [ ] It cannot build a Ticket (import-graph test) and opens no socket.
- [ ] Every check that cannot run on history is named in every Verdict (G13).
- [ ] A missing policy key refuses entries (G12).
- [ ] The paper and live Validator behave exactly as before (their tests are
  unchanged and green).
- [ ] The pull request confirms the merge is before the final soak segment (G42).

**Exit.** The Validator's rules can be asked from a backtest with no key, broker or
database, merged and green.

### Step 3d — Simulator: event loop and expiry settlement

**Goal.** A thin event simulator in `py/quant` that replays history and the tape,
asks the same Validator rules as live, and settles expiries from the official SPX
close.

**Depends on.** 3d0, 2c2 (and through 3d0: 3c, 4b, 4b2).

**Change class.** Significant (soak-frozen `py/quant`, G42; a new local call to the
Validator). The pull request carries a rollback plan and a risk assessment.

**Open decisions.** OD-02 (may ship: no). Reads OD-03, OD-50 and OD-53.

```text
Do not start until the owner has answered OD-02.

You are implementing Step 3d of the granivan roadmap: Simulator: event loop and
expiry settlement.

Read as built first. Read docs/decisions/OD-02.md, the history and tape layout
(Steps 2b, 2c2), vendor_blob (G43), the strategy registry and the rules twin (3c),
the candidate generator (3b), the Validator backtest instance (3d0), the zone and role
tables (02-architecture.md §3.2, §3.4), the licence register or its default
(02-architecture.md §16, deploy/licences.yaml once Step 6i is merged), the settlement
table (2d), the Python ledger client (Step 0d2), 01-facts.md MK-1, MK-21 and IB-36,
and §11 (G1, G3, G11, G12, G13, G16, G17, G18, G19, G26, G38, G42, G43, G45, G49).
Structure pattern: DuFanYin/optra's simulator (Apache-2.0), idea only, no code
copied; optra runs its risk check inside the strategy's thread, which is exactly what
this simulator must not do. If any contract differs from
what this prompt assumes, stop and report the difference. If the owner chose (b) or (c) in OD-02, stop: this prompt
assumes (a), our own simulator, and must be rewritten in a re-baseline.

Timing. py/quant is soak-frozen (G42). Merging this step starts a new soak segment.
Confirm in the pull request that the final soak segment has not begun.

Build, in py/quant:
1. An event loop driven by the tape and the cleaned history: one snapshot at a time,
   in event-time order, with the clock injected (G3). A value is never served before
   its receipt time (G17). Only a snapshot that passes the live `decision_grade` test
   can produce an entry (G16); any other is a recorded no-trade cycle with its reason
   (G26).
2. The strategy version is loaded from the registry by hash and re-hashed on load.
3. Each proposal goes to the Validator backtest instance of Step 3d0 (the Validator's
   own rule code at the same version; no signing key, no broker, no database; a
   Verdict only, never a ticket; G28, G41). The simulator never calls the paper or
   live `validator-<b>`. The simulator supplies the account state the instance asks
   for (open structures, realised loss of the day, peak) from its own simulated book.
   The simulator has no limit arithmetic of its own: two implementations of the limits
   drift apart (OD-02). A refusal is recorded with its reason code like a live refusal
   (G13, G26). The checks the instance names as not run on history are copied into the
   run record; they are never silently passed. Every simulated Proposal carries
   `origin: rules` (§4.5). The simulator builds no `origin=owner` Proposal, and the
   loader drops any recorded owner-originated order: owner orders are kept out of the
   strategy's registered statistics (G45, D52).
3a. The backtest runner. `quant` reaches nothing and has no database role (§3.2,
   §3.4), so the simulator in py/quant is a library of pure functions. The runner is a
   Python command in py/quant (`python -m quant.backtest`, or the module name the
   package uses; name it in the pull request) that the operator starts on the host,
   outside pull-request CI. It reads history and the tape, starts the 3d0 instance as
   a child process, calls the simulator, and appends records through the Python ledger
   client (Step 0d2). §3.4 names no role for it: name the database role it needs and
   the exact grants (read history and tape, read the strategy registry, append ledger
   records) in the pull request. Do not add or widen a role in this step: tests run the
   runner with a test-only role created in the test database. Before the first real
   run (Step 3f), the owner accepts the role and grants this pull request names, or
   names others; 3f stops until then.
4. Expiry settlement at the official SPX close ÷ 10 from the independent public daily
   source Step 2c chose (licence class PUBLIC, MK-1, OD-03). The amount is computed in
   Decimal: (close ÷ 10 − strike) × multiplier is an exact number of cents, with no
   float and no rounding. The parity forward at 15:59 ET is checked against it. A
   difference above 0.05 index points (in the unit Step 2c used; stop and report if
   2c does not say whether that is XSP or SPX points) marks the day `unsettleable`
   with that reason, and the day's trades are excluded from results, never silently
   settled. The run record lists every unsettleable day with the SPX close-to-close
   move of that day, so that a reader can see whether exclusions cluster on large
   moves (which would bias a short-premium result upward).
5. Marks and exits. A structure whose quote is not ok is marked at its maximum loss
   (the OD-53 default marking). An exit that cannot be priced from the history does
   not fill; it is counted and reported, never guessed (G11). At most one working
   exit per structure at any time (G38): a profit-take that fills while a loss exit
   cancels it ends the exit, and the position is never over-closed or reversed.
6. The loader checks every field's licence class against the register for the use
   "backtest" (OD-50, G19; the §16 table is the default until Step 6i, and OD-50 may
   not ship without the owner's answer). It refuses any field with licence IBKR or
   `src=ibkr` (the VenueQuote partition and recorded paper-day IBKR snapshots
   included), any ALPACA_MSA field, and any class with no cleared row, with
   `LICENCE_NOT_CLEARED`. THETADATA fields are allowed once cleared, and every result
   derived from them is tagged THETADATA (G43). A replay that needs purged bytes
   reports `unreplayable: licence_purged`, never a pass.
7. An empty slice of history where data should exist is a failure, not a quiet
   no-trade day (G18).
8. A run record: strategy version hash, code commit, py/quant and Validator digests,
   data snapshot id (hashes of the inputs), the policy-key values used (the envelope
   of D34 and D37 and `cost_drag_ratio`), the starting account value and currency,
   seed, start and end, the licence classes used, the checks that did not run on
   history, and the unsettleable days.

Licence classes and what each may not be used for:
- PUBLIC (official close, calendars, fee and strike tables): no limit.
- THETADATA (history): allowed in a backtest once its "backtest" row is cleared
  (OD-50); results are tagged derived and are purged with the class (G43); not a
  model training input until OA-6 answers.
- ALPACA_BROKERAGE (tape, if OD-13 chose it): allowed in a backtest once its row is
  cleared; derived features only for models.
- IBKR and ALPACA_MSA: never in a backtest, not even derived (D39).

Tests: a fixture day that settles correctly; a fixture day where the forward misses
the close by 0.06 and is marked unsettleable; a field tagged IBKR, a field with
`src=ibkr` and a class with no cleared row are refused by the loader; an empty slice
fails; a settlement amount is exact in cents for an SPX close with two decimals; a
non-decision-grade snapshot produces no entry; the runner stops with a named reason
when the 3d0 instance refuses start-up; the not-run checks of the 3d0 Verdicts appear
in the run record; the simulator opens no socket (outbound-socket guard of Step 0a); a
profit-take that fills during a loss
exit's cancel leaves the position flat, never reversed; an unpriceable exit does not
fill; the same inputs and seed give byte-identical run records; a mutation drill that
removes the licence check and fails a test. No test calls a vendor (G49). Tests run
on recorded fixture days in CI; no test reads the real history store.

Fills. The fill model is Step 3d2. In this step tests use a test-only fill (all legs,
at the natural price) that lives under the tests directory; the runner refuses to
start a real run until the 3d2 fill model exists.

Out of scope: the fill model and fees (3d2); registration, trial counts and statistics
(3e); any real backtest run (3f).

Write an implementation note. Do not write the owner's name, email address or any
account number. One branch, one pull request, with a rollback plan (revert; nothing
live reads the simulator) and a risk assessment (a simulator that settles wrongly
produces a false edge verdict in 3g).
```

**Hardening.**

- [ ] The simulator has no limit arithmetic of its own; every proposal goes to the
  Validator (a test fails if a limit is computed in `py/quant`).
- [ ] The simulator calls only the 3d0 backtest instance, never `validator-<b>`;
  `quant` opens no network connection (G28, G41).
- [ ] The runner's database role and grants are named in the pull request; no role was
  added or widened.
- [ ] Every Validator check that cannot run on history is listed in the run record;
  none is silently passed (G13).
- [ ] Only decision-grade snapshots produce entries (G16).
- [ ] No value is served before its receipt time (G17).
- [ ] The settlement source is PUBLIC and named in each run record; the settlement
  amount is exact Decimal cents (G1).
- [ ] A 0.06-point miss marks the day `unsettleable` and excludes it, and the run
  record lists each such day with that day's SPX move.
- [ ] An IBKR-class, `src=ibkr` or ALPACA_MSA field, and any class with no cleared
  "backtest" row, is refused by the loader (G19, D39, OD-50).
- [ ] A structure with no ok quote is marked at maximum loss; an unpriceable exit does
  not fill; at most one working exit per structure (G11, G38).
- [ ] THETADATA-derived results carry the tag; a purged class gives
  `unreplayable: licence_purged` (G43).
- [ ] An empty slice that should hold data fails (G18).
- [ ] Two runs with the same inputs and seed give identical records.
- [ ] Every refusal is recorded with its reason code (G13, G26).
- [ ] Every simulated Proposal has `origin: rules`; no `origin=owner` order enters a
  run (G45, D52).
- [ ] The pull request confirms the merge is before the final soak segment (G42).

**Exit.** The simulator replays history through the live Validator rules and settles
expiries from the official close, merged and green.

### Step 3d2 — Fill model, fees and the parity contract test

**Goal.** Fill simulated combination orders conservatively, charge the published fees,
and prove that the same snapshot gives the same intents live and in the backtest.

**Depends on.** 3d.

**Change class.** Significant (soak-frozen `py/quant`, G42). The pull request carries a
rollback plan and a risk assessment.

**Open decisions.** None.

```text
You are implementing Step 3d2 of the granivan roadmap: Fill model, fees and the
parity contract test.

Read as built first. Read the simulator and the runner (Step 3d), the candidate
prices (3b), the fee table (Step 2d), 01-facts.md MK-7, MK-21, IB-32, IB-36, and the
live path that turns a snapshot into a Proposal: the worker's cycle in apps/worker
calling the rules twin in py/quant through the `quant` service (Steps 1c, 3c, and the
step that moved the paper cycle to the rules twin). If the worker's cycle does not run
the XSP rules twin yet, stop and report: the parity test has nothing to compare. If any contract differs from what this prompt assumes, stop and report the
difference.

Build, in py/quant:
1. A fill model for combination orders:
   - a fill can happen only on a snapshot after the one that produced the signal;
   - all legs fill or none;
   - the fill price is the natural price moved toward mid by a fill fraction f, one
     of 0, 0.25 or 0.5. f = 0 is the natural price;
   - quotes are XSP's own quotes; SPX options may inform the forward and volatility
     only (OD-03);
   - the filled size is capped at the size shown on every leg;
   - no fill when any leg's quote is crossed, missing or stale;
   - the filled net price is rounded to the complex-order tick (MK-7) in the
     direction worse for us;
   - exit fills use the same model: an exit starts at natural and moves toward mid
     by the same f.
   The same model marks simulated positions. A price the model estimates (rather than
   reads from a quote) is tagged as estimated in the record. Pattern: DuFanYin/optra's
   backtest gateway (Apache-2.0, idea only) and lambdaclass/options_portfolio_backtester
   `execution/fill_model.py` (MIT; keep the notice if code is copied). Neither is
   calibrated: the fractions stay 0, 0.25 and 0.5 until Step 13c calibrates from
   granivan's own live fills.
2. Fees from the Step 2d fee table, per leg, open and close, at each leg's premium
   tier, including the per-order minimum (IB-36). Exchange, clearing and regulatory
   fees are added as the table states. An event with no fee row (for example a cash
   settlement at expiry) refuses the run with a named reason; it is never costed at
   zero.
3. A unit test of the cost model's units by themselves: a known order gives a known
   fee in minor units, and a price in dollars per share is multiplied by the
   multiplier exactly once. (A published backtest was retracted because a half-spread
   was charged in the wrong unit.)
4. The parity contract test: feed one recorded decision snapshot (non-IBKR, D39) to
   the live decision path and to the simulator; require the same intents (candidate
   ids, sides, quantities, limit bounds). Any difference fails the test. The live side
   runs through the worker's cycle code (with the fake broker and the CI database),
   not by calling the py/quant function directly: a test that calls one function
   twice proves nothing. The fixture is never a VenueQuote or any `src=ibkr` record. Pattern: ml4t
   tests/contracts/test_causal_strategy_parity.py (MIT).
5. A measured slippage report from the tape and history: the observed XSP
   half-spread by DTE, delta bucket and time of day. Write it as a fact file under
   docs/facts/ for MK-21. It informs the fill fractions; it does not change them.
   The file holds aggregates only (medians and percentiles per bucket), never a
   quote, and names the licence classes of its inputs; a figure derived from
   THETADATA is tagged so that the purge (Step 6h) can find it (G43). The measurement
   reads history through the 3d loader, so every class it reads needs a cleared
   "backtest" row (OD-50). If a row is not cleared yet, do not bypass the loader:
   merge the report code with its fixture test, and write the fact file in Step 3f
   after the owner clears the row; say so in the pull request.

Licence classes. Quotes come from the history and tape (THETADATA or ALPACA_BROKERAGE,
per Step 2a). THETADATA-derived fills are tagged and purgeable (G43). No IBKR-class
quote is used, even though IBKR paper fills exist: IBKR data is for trading only
(D39), and IBKR paper fills at top of book (IB-32), which says nothing about real
fills.

Tests: hypothesis properties (a fill price lies between natural and mid; a larger f
never gives a worse price for us; size never exceeds the shown size); a crossed quote
gives no fill; a one-leg-missing quote gives no fill; a fill on the signal snapshot
is impossible; the units test above; the parity contract test; a fee event with no
fee row refuses the run; a filled credit is never rounded up; a mutation drill that
fills at mid for f = 0 and fails a test. No test calls a vendor (G49). The slippage
report of item 5 is produced by the runner on the host, not in CI; CI tests its
aggregation on a fixture.

Out of scope: registration and statistics (3e); calibrating the fill fractions from
any paper or live fill (Step 13c does that on live fills).

Timing. py/quant is soak-frozen (G42). Confirm in the pull request that the final soak
segment has not begun.

Write an implementation note. Do not write the owner's name, email address or any
account number. One branch, one pull request, with a rollback plan (revert; the
simulator then refuses to fill) and a risk assessment (an optimistic fill model
creates a false edge).
```

**Hardening.**

- [ ] No fill happens on the signal snapshot (a test proves it).
- [ ] All legs fill or none.
- [ ] Fill price lies between natural and mid for every f, as a property.
- [ ] Filled size never exceeds the shown size on any leg.
- [ ] Crossed, missing or stale quotes give no fill.
- [ ] The cost model's units test passes with a known fee in minor units.
- [ ] Fees match the Step 2d table, at each leg's premium tier, including the
  per-order minimum (IB-36); a missing fee row refuses, never costs zero.
- [ ] Filled prices are rounded to the complex-order tick in the direction worse for
  us; exits use the same fill model.
- [ ] The parity contract test passes on a recorded decision snapshot (never a
  `src=ibkr` record) and fails when the simulator's selection is changed.
- [ ] No IBKR-class quote is used (D39).
- [ ] The MK-21 fact file is written (here, or in 3f if a licence row was not yet
  cleared, as the pull request says) with its method and window, holds aggregates
  only, and names its licence classes (G43).
- [ ] The pull request confirms the merge is before the final soak segment (G42).

**Exit.** The simulator fills conservatively at three fractions with published fees,
and live and backtest produce the same intents from the same snapshot.

### Step 3e — Experiment ledger and statistics

**Goal.** Register every backtest before it runs, count every trial, keep a sealed
holdout, and compute honest statistics from the stored results.

**Depends on.** 3d2.

**Change class.** Significant (soak-frozen `py/quant`; a new record type that the edge
verdict and Step 6f read). The pull request carries a rollback plan and a risk
assessment.

**Open decisions.** None. Reads OD-41 (its listed values are trials).

```text
You are implementing Step 3e of the granivan roadmap: Experiment ledger and
statistics.

Read as built first. Read the simulator's run record and the runner (3d), the fill
model (3d2), the strategy registry (3c), 02-architecture.md §4.13 (ledger record),
§11 (G1, G12, G27, G33, G43, G45, G49) and §19.2 (statistics), the ledger (packages/ledger,
Step 0d) and its Python client granivan_core.ledger with
granivan_core.canonical_json (py/core, Step 0d2). If any contract differs from what this prompt assumes, stop and report the
difference.

Where it lives. The statistics and the record shapes are pure code in py/quant. The
records are ledger records (§4.13): registrations, trials, holdout reads,
reproductions and evaluation records are each a ledger record `type` with a
`schema_version`, sealed by the runner (3d) through granivan_core.ledger. Name each
type in the implementation note. No new database table is needed; if one is, stop and
report.

Ideas taken, no code copied unless a notice is kept: pre-registration and scoring
discipline from BichengWang/RL-pricing (MIT); the experiment ledger of DuFanYin/optra
(Apache-2.0: register each trial before it runs; the trial hash includes code identity
and a data hash, and a mismatch fails); the evaluation arena of BijectiveLabs/bitra
(MIT, keep the notice if code is copied: only-tighten amendments, a sealed holdout
read through counted reports, "sample too small" below a floor; bitra's floor is 30
independent bets, here the registration states the number).

Only Proposals with `origin: rules` enter a trial's results. An `origin=owner` order
never enters the strategy's registered statistics (G45, D52); a record that holds one
is refused.

Build:
1. A pre-registration record, written before any run reads results: strategy version
   hash, metric, window, baseline, decision threshold, smallest effect it can detect,
   fill fractions, the fill fraction the edge criterion is judged at (0 or 0.25; a
   registration naming 0.5 is refused, D42), the criterion for NEGATIVE, the minimum
   number of independent expiry clusters below which no figure is reported, the
   largest share of unsettleable expiries the result may carry, the starting account
   value or values (inside D6's USD 5k–25k, including the OD-47 floor), and the
   holdout rule. Every one of these is required; a missing one refuses the
   registration (G12). It is append-only, and only tightening amendments are allowed
   (a tighter threshold, a smaller window); anything else is a new registration.
2. Trial records. A trial hash covers the code commit, the data snapshot id and the
   parameters. Every grid point is a trial, including the OD-41 listed values and
   every variant tried and discarded. The trial count is read from the ledger, never
   typed in (G27). A result without its trial count is not reported.
3. The holdout. The last 24 months of available history are sealed. The boundary is
   written as a fixed date in the first registration of the strategy family and never
   moves as history grows; data after it stays in the holdout. (A moving boundary
   would turn holdout data that was already read into tuning data.) All tuning uses
   earlier data. The holdout can be read by exactly one counted report per strategy
   version; a second read is refused with a named code. Every holdout read, across all
   versions of the family, is counted in the ledger, and every report states that
   count: an edit that makes a new version must not buy a silent second look.
   A reproduction (Step 3H-evidence) re-runs a registration from its stored inputs and
   outputs only "equal" or "differs" per record; it is recorded as a reproduction, is
   not a report and is not a second holdout read.
4. Statistics, from ml4t-diagnostic (the MIT package of ml4t/diagnostic), pinned
   exactly (G33); confirm its licence in the CI licence check before depending on it,
   and stop if it is not permissive. Deflated Sharpe ratio, probabilistic Sharpe ratio,
   probability of backtest overfitting. Wrap each call; add golden tests from the
   library's reference fixtures (DSR formulas changed in 2026, so the golden values
   pin the formula). Trades on the same expiry are not independent: count independence
   by expiry cluster, and use a block (stationary) bootstrap over expiry clusters for
   confidence intervals. Below the registered minimum of independent expiry clusters,
   the figure is "sample too small", never a number. No Sharpe-type figure is reported
   without its trial count, its deflated value and the stated cadence (daily, per
   trade or per expiry cluster) it was computed at.
5. The evaluation record: keyed on strategy version, code, data snapshot, and library
   revision. It stores raw per-trade results; every figure is recomputed by the reader,
   never trusted from storage. An empty or truncated run never passes. Pattern (read,
   no code copied): inflect-compliance src/lib/ai/evals/rag-record.ts,
   src/lib/ai/evals/parse-record.ts and
   src/app-layer/ai/identity-match/evaluation-record.ts. Drop every retrieval and
   identity metric; use granivan_core.canonical_json, never another package's.
6. A metric-definition registry: each metric has a permanent id and a written
   definition that states its population, its moment, and what it includes and
   excludes (fees, paper, unsettleable days, `origin=owner`). A changed definition
   gets a new id. Registrations and reports cite metric ids. Pattern: inflect-compliance
   src/lib/agentic/report-definitions.ts, src/lib/agentic/report-definition-text.ts
   and src/lib/agentic/pack-document.ts (keep the idea that a truncated report says so
   first).
7. Seeds: every stochastic step stores the seed it actually used. Reference:
   inflect-compliance src/app-layer/usecases/monte-carlo.ts, src/lib/fair-math.ts and
   src/lib/risk/per-risk-results.ts, read also as a counter-example: there a seed
   defaults to 1 but is stored as null, and zero items give all-zero percentiles. Here a
   stored seed is never null, and zero items give "sample too small", never zeros.

Licence classes. Records carry the licence classes of their inputs. A THETADATA-
derived result is tagged and purgeable (G43); the record survives a purge as
`unreplayable: licence_purged`. No record holds raw vendor bytes; it holds hashes.

Tests: a run without a registration is refused; a loosening amendment (a wider window
or a lower threshold) is refused; a run whose result lacks a trial count is not
reported; a second holdout read is refused; the
trial count increases with every grid point; DSR and PSR match the reference fixtures;
an empty run and a truncated run both fail; a stored figure changed by hand is caught
by the recompute; a registration missing any required field, or naming 0.5 as the
judged fill fraction, is refused; the holdout boundary does not move when history is
extended; a holdout read by a second version of the family is counted and shown; a
reproduction is not counted as a holdout read; money in per-trade results is Decimal
with currency (G1); a trial record that holds an `origin=owner` result is refused
(G45); a Sharpe-type figure without its trial count, deflated value or cadence is not
printed; a stored seed is never null; a mutation drill that skips counting one trial
fails a test. No test calls a vendor (G49).

Out of scope: baselines and any real backtest (3f); the verdict (3g); model evaluation
records (Phase 6).

Timing. py/quant is soak-frozen (G42). Confirm in the pull request that the final soak
segment has not begun.

Write an implementation note, and the new rules in the CLAUDE.md of py/quant. Do not
write the owner's name, email address or any account number. One branch, one pull
request, with a rollback plan (revert; no verdict exists yet) and a risk assessment
(an uncounted trial inflates the edge).
```

**Hardening.**

- [ ] No result can be computed without a prior registration (G27).
- [ ] The trial count comes from the ledger and counts every grid point.
- [ ] Amendments can only tighten; a loosening is refused.
- [ ] The holdout is readable once per strategy version; a second read is refused.
- [ ] The holdout boundary is a fixed date; reads across versions of the family are
  counted and reported.
- [ ] A registration lacking any required field (judged fill fraction, NEGATIVE
  criterion, minimum clusters, unsettleable share, starting account value) is
  refused (G12).
- [ ] DSR, PSR and PBO match reference fixtures (G15); the library is pinned exactly
  and passes the licence check (G33).
- [ ] Independence is counted by expiry cluster; below the registered minimum, the
  output is "sample too small".
- [ ] Per-trade money is Decimal with currency; no float reaches a stored money value
  (G1).
- [ ] The pull request confirms the merge is before the final soak segment (G42).
- [ ] The reader recomputes every figure; a hand-edited figure is detected.
- [ ] An empty or truncated run never passes.
- [ ] Every record stores the seed it used; none is null.
- [ ] No `origin=owner` result enters registered statistics (G45, D52).
- [ ] Every Sharpe-type figure carries its trial count, deflated value and cadence.
- [ ] Records carry licence tags and survive a purge as `unreplayable: licence_purged`
  (G43).

**Exit.** Every backtest is registered, counted and recomputable, and the holdout is
sealed.

### Step 3f — Baselines and the first registered backtest

**Goal.** Run the first registered backtest of the rules twin v1 against baselines, at
three fill fractions, and record it whatever it shows.

**Depends on.** 3e.

**Change class.** Significant (soak-frozen `py/quant`; the result feeds the edge
verdict and Step 6f). The pull request carries a rollback plan and a risk assessment.

**Open decisions.** OD-50 (may ship: no): every licence class the run reads needs a
cleared "backtest" row before the run.

```text
You are implementing Step 3f of the granivan roadmap: Baselines and the first
registered backtest.

Read as built first. Read the experiment ledger and statistics (3e), the simulator
and fill model (3d, 3d2), the strategy registry (3c), the 2c report on history depth
and parity before 2022, the DV-7 fact if OA-6 has answered, the backtest runner and
the role it uses (3d), the licence register (deploy/licences.yaml, Step 6i, or the §16
default) and 01-facts.md DV-5, DV-6, DV-7, IB-36, MK-21. If any contract differs from what this
prompt assumes, stop and report the difference.

Before the run, check: the owner has accepted the runner's database role and grants
named in the 3d pull request (if not, stop and ask); every class the run reads has a
cleared "backtest" row (OD-50).

Build:
1. Baselines, each a registered strategy version:
   - no trade;
   - a fixed-delta calendar baseline: the same structure entered on a fixed calendar
     at a fixed short delta, without the selection rule;
   - random same-footprint books: seeded random entries with the same structure,
     DTE and size distribution (a placebo).
   Each baseline version's content carries `kind: BASELINE` inside the hashed
   content (the rules twin's is `kind: STRATEGY`; add the field with a new hash domain
   if 3c's content has no `kind`, per 3c item 5). A baseline version can never leave
   SUBMITTED: the approval transition refuses it with BASELINE_NOT_APPROVABLE, so no
   Mandate can name it. Baseline rows are inserted the way 3c inserted the rules twin
   v1 (a forward-only data migration); no application role writes the registry.
   Ideas for the baselines and the placebo: BijectiveLabs/bitra's versioned baselines
   and seeded random null (MIT, keep the notice if code is copied) and
   davidalmeida90/glassbench's placebo books (Apache-2.0, idea only).
2. An entry-calendar robustness harness: every schedule phase and day offset; report
   the mean, the worst and the spread. Source: lambdaclass/options_portfolio_backtester
   analytics/robustness.py (MIT, keep the notice). Entry-calendar luck alone moved one
   published result from -0.84 to +0.72 percentage points a year, so the report puts
   the spread beside the headline figure. Use that repository's docs/METHODOLOGY.md
   pitfall checklist as acceptance criteria: list each item in the implementation note
   with how this backtest meets it or why it does not apply. Do not use its bundled
   data-v1 dataset (provenance unknown, research only).
3. A regime report: results split by volatility regime and by year. The regime comes
   from the history's own implied volatility; no new data source is added without a
   cleared licence row (OD-50).
4. The window. Set it from the measured history depth: DV-6 (index history from
   2022-01-01 on Standard), DV-5 (options from 2016-01-01) and 2c's finding on the
   parity forward before 2022. Write the window and the reason into the registration
   before the run. The last 24 months stay sealed (3e).
5. The first registered backtest of the rules twin v1. Before it runs, every licence
   class it reads must have a cleared "backtest" row (OD-50: a vendor answer or the
   owner's signed `TERMS_READING_ACCEPTED`); otherwise stop and ask the owner. Register
   it first. Run it. Record the result in the experiment ledger whatever it shows; a
   bad result is not re-run with new parameters under the same registration.
6. Reporting: every figure at fill fractions 0, 0.25 and 0.5, with the published
   per-leg fees, the trial count, the holdout-read count of the family, the licence
   classes used and their register rows, the starting account value, the Validator
   refusals by reason code, the checks that did not run on history, and the
   unsettleable expiries with their share against the registered limit.
7. If Step 3d2 deferred the MK-21 slippage fact file (a licence row was not cleared),
   write it now with the 3d2 report code, after the rows are cleared.
8. The power inputs for Step 6f: the measured variance of per-trade results and the
   correlation between overlapping trades, written as a named output with its
   definition.

Licence classes. THETADATA history is allowed for backtests; the results are tagged
derived and purgeable (G43). PUBLIC data (closes, calendars, fees) has no limit. IBKR
and ALPACA_MSA data are refused by the loader (D39).

Tests: the baselines are deterministic under their seed; the robustness harness
reports every phase; the report refuses to print a figure without its trial count;
a run against a fixture with a known answer returns it; a baseline version refuses
APPROVED with BASELINE_NOT_APPROVABLE. No test calls a vendor (G49).

The real run. It is not a CI test. The operator starts the runner (3d) on the host,
outside pull-request CI, from the head commit of this pull request after CI is green.
The run record names that commit and the py/quant and Validator digests. The run
writes ledger records only: the registration, the trials and the results;
THETADATA-derived per-trade results go to vendor_blob and are referenced by
`payload_refs` (G43). Nothing derived from vendor data goes into git. The pull request
adds to the implementation note only the ledger seq numbers, record hashes and run
ids; the figures stay in the ledger, because a figure derived from THETADATA must be
purgeable with the class (G43) and git cannot purge. If the head commit changes after
the run (a review fix), the run is void: append a ledger record that names the run,
the code change and "void", register again and run again. The void run's trials still
count (3e), and its result is shown beside the new one in the report.

Timing. py/quant is soak-frozen (G42). Confirm in the pull request that the final soak
segment has not begun.

Write an implementation note. Do not write the owner's name, email address or any
account number. One branch, one pull request, with a rollback plan (revert the code;
the recorded result stays in the ledger, which is append-only) and a risk assessment.
```

**Hardening.**

- [ ] The registration predates the run (ledger order proves it, G27).
- [ ] The three baselines are registered strategy versions with stored seeds, and none
  can reach APPROVED.
- [ ] Every licence class the run read had a cleared "backtest" row before the run
  (OD-50, G19); the rows are named in the report.
- [ ] The report shows the unsettleable share against the registered limit and the
  refusals by reason code.
- [ ] The pull request confirms the merge is before the final soak segment (G42).
- [ ] Every reported figure appears at all three fill fractions with fees.
- [ ] Every reported figure carries its trial count.
- [ ] The window and its reason are in the registration.
- [ ] The holdout was not read by this step (or exactly once, counted).
- [ ] The result is recorded whatever it shows; no second run under the same
  registration.
- [ ] The variance and correlation outputs exist with definitions for Step 6f.
- [ ] The robustness spread is reported beside the headline figure, and every
  METHODOLOGY checklist item is answered in the implementation note.
- [ ] Results carry THETADATA tags where derived from it (G43).
- [ ] The backtest runs outside pull-request CI (G49, G50), from the pull request's
  head commit, which the run record names; a void run is recorded as void and its
  trials still count.
- [ ] The runner's database role was accepted by the owner before the run.
- [ ] No figure or per-trade result derived from vendor data is in git (G43).

**Exit.** The first registered backtest of the rules twin v1 and its baselines are in
the experiment ledger at three fill fractions.

### Step 3f2 — Dealer gamma exposure (shadow research feature)

**Goal.** Estimate the options market's dealer gamma exposure (GEX) on the XSP
underlying from open interest and granivan's own gamma, record it on every cycle, and
register an evaluation of whether it tells anything about the next days' moves,
around quarterly expiries above all. Nothing decides on it.

**Depends on.** 3f.

**Change class.** Significant (soak-frozen `py/quant`). The pull request carries a
rollback plan and a risk assessment.

**Open decisions.** OD-103 (default may ship: shadow only). OD-102 (default may
ship). OD-50 (may ship: no): every licence class the evaluation reads needs a cleared
"backtest" row before it runs.

```text
You are implementing Step 3f2 of the granivan roadmap: Dealer gamma exposure (shadow
research feature).

Read as built first. Read docs/roadmap/02-architecture.md §4.3 (Snapshot), §9 (what a
model may see), §11 (G1, G3, G12, G13, G15, G17, G19, G20, G27, G43, G47, G49) and
§16; docs/roadmap/00-decisions.md OD-50, OD-101, OD-102, OD-103; the gamma record of
3a, the open-interest field of 2a and its fact file, the session table's
quarterly-expiry flags (1g0), the QUARTERLY_EXPIRY flags of 2e, the history of 2c2,
and the experiment ledger and runner of 3e and 3f. If any contract differs from what
this prompt assumes, stop and report the difference.

Before you change anything, check that 2a's chain records carry open interest with
its date, and that 3a's gamma record exists. If either is missing, stop and report it.

Build, in py/quant, pure functions as the rest of this phase:
1. A dealer-positioning assumption, named and versioned in the code (for example
   `customer_long_calls_short_puts/v1`: dealers are short the calls and long the puts
   customers hold). The assumption is a parameter of every result and is recorded on
   it, because GEX is an estimate, never a fact. Add a second assumption only with its
   source.
2. Per contract: gamma × open interest × multiplier × underlying² × 0.01, signed by the
   assumption, as Money per 1% move with currency (G1, G2). Per expiry and in total:
   the sum, the strike where the cumulative sum changes sign (the zero-gamma level, or
   none with a reason), and the strikes with the largest absolute exposure. A contract
   with a missing gamma or open interest is left out and counted, never filled with
   zero; a total built from fewer than a configured share of the open interest is
   unavailable with a reason (G12, G18).
3. A bucket: NEGATIVE, NEUTRAL or POSITIVE, from thresholds that are config keys with
   no code default (G12). No model reads the value or the bucket in this step (OD-103,
   G47); offering the bucket to the Analyzer is a later decision.
4. Known strikes. A committed PUBLIC table, deploy/known-strikes.yaml: underlying,
   expiry, strike, what it is (for example a large published collar), source URL and
   read date. A row without a source is refused. The owner keeps it by hand; no code
   fetches it. Each cycle records the distance from the underlying to every live row.
5. Record. The worker writes the GEX record beside each cycle's snapshot (its inputs'
   snapshot id, the assumption, the totals, the bucket, the known-strike distances).
   A guard test proves that no Validator rule, sizing call or model request reads it.
6. History. If the 2c2 history carries no open interest, ingest ThetaData's
   open-interest history under OD-102 (b) through the collector, with its licence class,
   after its "backtest" row is cleared (OD-50). Derived values are purgeable with the
   class (G43).
7. Registered evaluation (G27). Before reading any result, register in the experiment
   ledger: the questions (does the NEGATIVE bucket precede a larger realised move over
   the next 1 and 5 trading days; does the move after a quarterly expiry differ by
   bucket), the window, the metric, the trial count, and that the holdout stays sealed
   (3e). Run it once with the 3f runner and record the result whatever it shows.

Licence classes. The value inherits the classes of its inputs. THETADATA-derived
history and results are tagged derived and purgeable (G43); no figure goes into git.
IBKR open interest or Greeks are never read (D39).

Tests: a hand-computed GEX for a three-strike fixture with a known sign and a known
zero-gamma level (G15); the sign flips when the assumption flips; a missing gamma or
open interest is left out and counted, never zero; too little covered open interest
gives unavailable; a missing threshold key refuses (G12); a known-strike row without a
source is refused; the guard test that nothing on the decision path reads the record;
a quarterly expiry fixture records its flag beside the bucket. Recorded fixtures only
(G49).

Write an implementation note. Do not write the owner's name, email address or any
account number. One branch, one pull request, with a rollback plan (revert the merge;
nothing reads the record) and a risk assessment (a shadow value that a later change
reads by mistake; the guard test is the defence).
```

**Hardening.**

- [ ] Every GEX value names its dealer-positioning assumption; flipping it flips the sign (test).
- [ ] A hand-computed fixture matches the total and the zero-gamma level (G15).
- [ ] A contract with no gamma or no open interest is counted and left out, never zero; low coverage gives unavailable (G12, G18).
- [ ] The bucket thresholds are config keys with no code default (G12).
- [ ] A guard test proves no Validator rule, sizing call or model request reads the record (OD-103).
- [ ] Every known-strike row has a source URL and a read date; a row without one is refused.
- [ ] The evaluation was registered before it ran, with its trial count (G27); the holdout stayed sealed.
- [ ] No figure derived from vendor data is in git (G43).

**Exit.** Each cycle records a dealer gamma exposure estimate with its assumption, and
one registered evaluation of it is in the experiment ledger; nothing decides on it.

### Step 3g — Edge verdict

**Goal.** Write one edge verdict for the rules twin v1 into the ledger, net of costs,
from its registered backtest (D42).

**Depends on.** 3f.

**Change class.** Significant (a ledger record that gates live trading through Step 13a
and the Validator code `EDGE_NEGATIVE`). The pull request carries a rollback plan and a
risk assessment.

**Open decisions.** None. The loss budget for `NO_EVIDENCE` is a Mandate field (D42,
Step 4c), not decided here.

```text
You are implementing Step 3g of the granivan roadmap: Edge verdict.

Read as built first. Read the experiment ledger and the registration of the first
backtest (3e, 3f), 01-facts.md IB-36 (the fees "net of costs" means) and MK-21 (the
slippage fact file 3d2 or 3f wrote), the ledger record format (02-architecture.md §4.13), the Validator
codes EDGE_NEGATIVE and LOSS_BUDGET_EXHAUSTED (§6.3.1), the Mandate's loss-budget
field (Step 4c), and how Step 4c's EDGE_NEGATIVE check reads a verdict today (the
record type and the key it looks up; 4c treats a missing or unreadable verdict at LIVE
as NEGATIVE). The verdict this step writes must be the record 4c reads. If 4c reads a
different shape, or does not apply the worst-of rule of item 6, stop and report: the
reader and the writer must not disagree. If any contract differs from what this prompt assumes,
stop and report the difference.

Build:
1. A verdict function that reads only the registration and the stored per-trade
   results, recomputes every figure (3e), and returns one of:
   - EDGE: the pre-registered criterion is met at the fill fraction the registration
     names for judging, which is 0.25 or 0 (never 0.5), net of the published fees and
     of the expected slippage the fill model charges;
   - NEGATIVE: the pre-registered criterion for a negative result is met;
   - NO_EVIDENCE: anything else.
2. The outcome order, from inflect-compliance src/lib/agentic/audit-procedure-
   library.ts (judgeUnit, decideConclusion; read, no code copied): precondition
   first (registration present, trial count present, run complete), then NEGATIVE,
   then untestable (sample too small against the registered minimum of expiry
   clusters; an unsettleable share above the registered limit; an input class whose
   "backtest" row is not cleared at the time of the verdict), then EDGE. Zero is
   never complete: a backtest with no trades, or with fewer than the registered
   minimum, can never be EDGE. It is NO_EVIDENCE with the reason named. inflect's
   `judgeUnit` treats "no evidence" as a pass; that is the counter-example, not the
   pattern (G13, G18).
3. The holdout. If the registration names the holdout as the confirmation window,
   the verdict makes the single counted holdout read (3e). Otherwise it does not read
   the holdout.
4. The ledger record: verdict, strategy version hash, registration id, the fill
   fraction the criterion was judged at, the trial count, the licence classes of the
   inputs, and the reasons. Written once per (strategy version, registration). A
   second verdict for the same pair is refused. A new verdict needs a new
   registration.
5. The reader for Step 13a and the Validator, keyed on the exact strategy version hash
   the Mandate names. NEGATIVE blocks live entries (EDGE_NEGATIVE, binding LIVE).
   NO_EVIDENCE allows only the measurement stage under the Mandate's signed loss
   budget (D42; default 3% of the account and 30 round trips), enforced by
   LOSS_BUDGET_EXHAUSTED (use the name as built in Step 4b if it differs, and say so).
   No verdict for that hash is not NO_EVIDENCE: the reader reports none, and live
   entries for that version are refused (G12). The read function lives in py/core
   (granivan_core) for the Python side and matches the TypeScript reader 4c uses in
   services/validator; a shared fixture file of verdict records and expected answers
   runs against both in CI. If the TypeScript reader lacks the worst-of rule of item
   6, the change to it belongs in this pull request only if it narrows (never widens)
   what LIVE may do; otherwise stop and report.
6. Several verdicts for one version. A new registration can produce a new verdict, so
   the reader must not let a run of registrations fish for EDGE. It returns the worst
   (NEGATIVE, then NO_EVIDENCE, then EDGE) of the version's verdicts that are not
   superseded. A verdict is superseded only by a ledger record that names it, names
   the defect (an issue) that made it wrong, and points to a new registration whose
   trial count includes every trial of the registrations before it (3e). A
   reproduction failure from Step 3H-evidence is such a record and makes an EDGE read
   as NO_EVIDENCE until a fixed run reproduces; it never turns NEGATIVE into
   anything weaker.

Writing the real verdict. It is not a CI test. As in 3f, the operator runs the
verdict command on the host through the runner's role (3d), from the head commit of
this pull request, only after review is finished and CI is green on that commit,
against the 3f registration. It appends one
ledger record that names that commit. The same pull request records in
docs/hardening/phase-3.md the verdict, its ledger seq and record_hash, the strategy
version hash, the registration id and the commit: that entry is "the 3g verdict file"
Step 13a reads. If the head commit changes afterwards, the verdict cannot be re-written
for the same registration (item 4): stop and ask the owner.

Licence classes. A verdict derived from THETADATA history carries that tag (G43). If
the class is purged, the verdict stays in the ledger and replay reports
`unreplayable: licence_purged`; the reader then reports an EDGE as NO_EVIDENCE until a
new registered backtest on cleared data exists, and a NEGATIVE stays NEGATIVE. A purge
never weakens a block. Say this in the implementation note.

Timing. A merge to py/quant or services/validator starts a new soak segment (G42).
Confirm in the pull request that the final soak segment has not begun.

Tests: a case per outcome; an empty backtest is never EDGE; a backtest that clears
the criterion only at fill fraction 0.5 is not EDGE; a verdict without a registration
is refused; a second verdict for the same registration is refused; a hand-edited
stored figure does not change the verdict (recompute); a version with no verdict is
refused for live, never read as NO_EVIDENCE; a NEGATIVE and a later EDGE under a new
registration read as NEGATIVE unless a supersession record exists; a purged NEGATIVE
stays NEGATIVE and a purged EDGE reads NO_EVIDENCE; an input class whose "backtest"
row is withdrawn makes the verdict untestable; a process exam (the idea of
DuFanYin/optra research/exam.py, Apache-2.0, no code copied): seeded synthetic
per-trade results with zero mean are not EDGE, and seeded results with a planted edge
well above the registered threshold are EDGE, both through the same registration,
recompute and verdict code; a mutation drill that judges at 0.5 fails a test. No test
calls a vendor (G49).

Write an implementation note. Do not write the owner's name, email address or any
account number. One branch, one pull request, with a rollback plan (the record is
append-only; a wrong verdict is superseded only by a new registration and a new
verdict, never edited) and a risk assessment (a false EDGE removes the measurement
stage's budget limit).
```

**Hardening.**

- [ ] No verdict can be written without a registration and a trial count (G27).
- [ ] EDGE requires the criterion at fill fraction 0.25 or worse.
- [ ] An empty or under-sized backtest is never EDGE.
- [ ] The outcome order is precondition, NEGATIVE, untestable, EDGE, each tested.
- [ ] The process exam passes: a pure-noise world is not EDGE; a planted-edge world is.
- [ ] Every figure is recomputed from stored per-trade results.
- [ ] One verdict per (strategy version, registration); a second is refused.
- [ ] The holdout is read at most once, and only if the registration says so.
- [ ] NEGATIVE makes the read function report a block for LIVE (EDGE_NEGATIVE).
- [ ] NO_EVIDENCE reports the measurement stage and the budget source (D42).
- [ ] A purged licence class makes the verdict non-replayable, never a silent pass
  (G43); a purge reads an EDGE as NO_EVIDENCE and leaves a NEGATIVE as NEGATIVE.
- [ ] The reader is keyed on the exact strategy version hash; no verdict refuses live
  entries (G12).
- [ ] The written verdict is the record Step 4c's EDGE_NEGATIVE check reads; the
  Python and TypeScript readers pass one shared fixture file.
- [ ] docs/hardening/phase-3.md holds the verdict with its ledger seq, record_hash,
  strategy version hash, registration id and commit.
- [ ] The reader returns the worst non-superseded verdict of the version; a
  supersession needs a named defect and a new registration that carries the earlier
  trial count.
- [ ] The pull request confirms the merge is before the final soak segment (G42).

**Exit.** The ledger holds one edge verdict for the rules twin v1, and Step 13a has a
reader for it.

### Step 3H-review — Hardening review of Phase 3

**Goal.** A fresh session tries to break Phase 3's numbers and records what it found.

**Depends on.** Sitting 1: 3c. Sitting 2: 3g.

**Change class.** Significant (it may add tests to soak-frozen `py/quant`, G42).

**Sittings.** Sitting 1 covers 3a–3c and blocks Phase 4. Sitting 2 covers 3d0, 3d,
3d2, 3e, 3f and 3g, and closes before Step 13a.

```text
You are implementing Step 3H-review of the granivan roadmap: Hardening review of
Phase 3. State at the top of your pull request which sitting this is: sitting 1
(Steps 3a, 3b, 3c) or sitting 2 (Steps 3d0, 3d, 3d2, 3e, 3f, 3g).

Read as built first. Read every merged step of the sitting, its pull request, its
hardening checklist and its tests. If a step's code differs from its prompt in this
phase file, record the difference as a finding; do not fix it silently.

Part 1 — Adversarial review. Try to break the phase. For each attempt, write what you
tried, what you expected, and what happened.
Sitting 1:
- Feed the IV solver quotes below intrinsic, zero bids, crossed quotes and the last
  minute before PM settlement. Look for a NaN, a 0.0 or a vendor value used instead.
- Feed 3b structures with unequal quantities, mixed expiries, a tampered multiplier,
  inverted strikes and a short leg priced at the ask.
- Compare the Python and TypeScript arithmetic on random legs (G14).
- Try to move a strategy version to APPROVED without a signature, and to change a
  stored version in place.
- Check the cost model's units by hand for one 1-wide condor at a USD 5k account:
  eight legs of commission at each leg's premium tier (IB-36), fees, and 2 × half
  spread, against `cost_drag_ratio` × mid credit (D41).
- Price an expiry on an early-close day and on a holiday-shifted day; price across a
  daylight-saving week where US and EU dates differ.
- Size a one-lot at an account where its maximum loss is exactly 2% (D37), and with a
  EUR-based account and no FX rate (G1).
- Propose a candidate whose leg is the opposite side of an open structure's leg.
Sitting 2:
- Feed the simulator a field tagged IBKR, one with `src=ibkr` (a recorded VenueQuote),
  one tagged ALPACA_MSA, and a class with no cleared "backtest" row.
- Try to make the simulator's Validator instance produce a ticket, or reach a
  binding's database or a broker.
- Try to read the holdout twice for one strategy version; then make a new version and
  read it again, and check the count shows two.
- Try to write a verdict with no registration, and a second verdict for one
  registration. Register a second time after a NEGATIVE and produce an EDGE: the reader
  must still return NEGATIVE.
- Try to make an empty backtest produce EDGE.
- Try to fill on the signal snapshot, on a crossed quote, and above shown size.
- Fill the profit-take while the loss exit is cancelling it: the position must end
  flat, never reversed (G38).
- Read the MK-21 slippage fact file: check it names its method, window and licence
  classes, holds aggregates only, and did not change the fill fractions 0, 0.25 and
  0.5.
- Put an `origin=owner` order into a backtest's inputs: it must not reach the
  registered statistics (G45, D52).

Part 2 — Drills. Run each drill listed for this sitting under "Drills" in the Step
3H-review section of docs/roadmap/phases/phase-03-strategy-backtest.md, on a branch
that is never merged. Each has an expected
outcome; record the actual outcome. A drill whose outcome differs is a finding.

Part 3 — Report. Write docs/hardening/phase-3.md (append a section per sitting):
findings with severity, each drill and its result, and each fix with the pull request
that made it. A finding of high severity blocks the gate this sitting closes until it
is fixed or the owner accepts it in writing.

No test calls a vendor (G49). Do not write the owner's name, email address or any
account number. One branch, one pull request per sitting.
```

**Drills.**

Sitting 1:

- [ ] Mutate one pricing input (the year fraction): expected, a golden or property test
  fails.
- [ ] Set a leg's multiplier to 10 in a fixture: expected, the structure is refused (G2).
- [ ] Flip one leg's side in the 3b arithmetic: expected, a known-worst-case test fails
  (G15).
- [ ] Break the Python/TypeScript parity on one vector: expected, the shared vector
  test fails (G14).
- [ ] Change the fee unit by a factor of 100: expected, the 3b cost model's units test
  fails (in sitting 2, the 3d2 units test fails too).
- [ ] Remove `cost_drag_ratio` from the policy store: expected, no candidate is proposed
  (G12).
- [ ] Round a candidate credit up instead of down: expected, the rounding test fails.
- [ ] Compute a condor's maximum loss from the narrower wing: expected, the unequal-wing
  test fails (G15).
- [ ] Price every leg at the USD 0.65 tier: expected, the premium-tier fee test fails
  (IB-36).
- [ ] Change the one-lot test to "at most 2%": expected, the boundary test fails (D37).
- [ ] Pass an IBKR Greek to the logger: expected, a refusal (D39).

Sitting 2:

- [ ] Tag a history field IBKR: expected, the loader refuses with
  `LICENCE_NOT_CLEARED` (D39).
- [ ] Read the holdout a second time: expected, a named refusal.
- [ ] Write a verdict with no registration: expected, a refusal.
- [ ] Run a backtest over an empty window: expected, a failure (G18) and never EDGE.
- [ ] Shift the settlement price by 0.06 index points: expected, the day is
  `unsettleable`.
- [ ] Change the fill model to fill at mid for f = 0: expected, a test fails.
- [ ] Feed a recorded VenueQuote (`src=ibkr`) to the loader: expected,
  `LICENCE_NOT_CLEARED` (D39).
- [ ] Remove the "backtest" row of THETADATA from the register fixture: expected, the
  loader refuses and the verdict reads untestable (OD-50).
- [ ] Give the 3d0 Validator backtest instance a signing key: expected, the start-up
  check refuses (G28).
- [ ] Purge THETADATA with a stored NEGATIVE verdict: expected, the reader still
  reports NEGATIVE (G43).
- [ ] Ask the reader for a version with no verdict: expected, live entries refused,
  never NO_EVIDENCE (G12).
- [ ] Fill the profit-take during a loss exit's cancel: expected, flat, never reversed
  (G38).
- [ ] Add an `origin=owner` result to a trial record: expected, the record is refused
  (G45).

**Exit.** `docs/hardening/phase-3.md` has a section for the sitting, every drill has a
recorded result, and no high-severity finding is open. Sitting 1 unblocks Phase 4;
sitting 2 closes before Step 13a.

### Step 3H-evidence — Operational evidence of Phase 3

**Goal.** Show from real runs, not tests, that the registered backtest reproduces and
that the simulator's plumbing agrees with the first paper fills.

**Depends on.** 3g.

**Change class.** Standard (observation and recording only).

```text
You are implementing Step 3H-evidence of the granivan roadmap: Operational evidence of
Phase 3.

Read as built first. Read the experiment ledger, the first registered backtest and its
verdict (3f, 3g), the simulator (3d, 3d2), and where paper fills are recorded in the
journal. If any contract differs from what this prompt assumes, stop and report the
difference. Nothing in this step is ticked from a test.

Part 1 — Observation.
- Re-run the first registered backtest as a reproduction (3e: outputs only "equal" or
  "differs", not a report, not a second holdout read) on the py/quant and Validator
  digests named by the release manifest Step 13a would promote, from the stored data
  snapshot and seed. Compare the run record and every per-trade result bit for bit
  with the stored record. A later merge to py/quant or services/validator restarts
  this item.
- Read the 3g verdict through the read function on the same digests, for the strategy
  version the Mandate names, once, and record what it returned.
- Take the paper entries of the rules twin from the soak (`origin: rules` only; owner
  orders, G45, and model-originated entries are left out): at least the first 10, or
  every one up to the day of this step if there are more. For each, run the simulator
  on the decision snapshot or the tape of that cycle (never a VenueQuote or any
  `src=ibkr` record, D39) and compare: did the simulator propose the same candidate,
  and would it have filled? This is a plumbing check only. It is never fill
  calibration: IBKR paper fills at top of book, has limited combo trading and no
  penny trading for US options (IB-32), so paper prices say nothing about real fills.
  Do not tune the fill model from it.

Part 2 — Collection and recording.
- Write each observation with its date, the digests, the run ids and the counts.
  Counts and ids only; no account number, no prices from IBKR data in any shared
  report (D39).
- Record them in the operational evidence list of docs/hardening/phase-3.md.

Part 3 — What to do on a fail.
- A reproduction that differs is a defect: open an issue and append a ledger record
  naming the verdict and the issue (3g, item 6). The reader then reports an EDGE as
  NO_EVIDENCE until a fixed run reproduces; a NEGATIVE stays NEGATIVE. Do not edit the
  stored record.
- A plumbing mismatch (different candidate for the same snapshot) is a defect in the
  parity contract (3d2): open an issue and fix it before Step 13a.
- A fill mismatch alone is expected and is not a defect.

Do not write the owner's name, email address or any account number. One branch, one
pull request with the recorded evidence.
```

**Operational evidence.**

- [ ] The first registered backtest reproduced bit for bit as a reproduction, on the
  py/quant and Validator digests of the manifest to be promoted, with no later merge
  to either (run ids, digests and date recorded).
- [ ] The verdict read function, run once on those digests, returned the stored
  verdict for the strategy version the Mandate names (recorded).
- [ ] A simulator-against-paper-entries report exists over at least the first 10 paper
  entries of the rules twin, run on non-IBKR inputs only, labelled a plumbing check
  only, with the count of matching and differing candidates.
- [ ] Every differing candidate has an issue or a written explanation; no candidate
  mismatch is open.

**Exit.** Every item is recorded with dates, digests and run ids before Step 13a.
