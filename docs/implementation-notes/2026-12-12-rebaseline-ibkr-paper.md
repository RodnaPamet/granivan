# 2026-12-12 — Re-baseline: Phase 1 on IBKR paper (OD-97 to OD-100)

Not a roadmap step. After Step 1a2 the owner changed four things in Phase 1, answered
interactively the same day. This change records them and rewrites the plan of record to
match, before any of the affected steps starts. No code changes.

## The rulings

| OD | Question | Answer |
| --- | --- | --- |
| OD-97 | Which broker does Phase 1 trade on? | IBKR paper, then live on IBKR after the paper soak and the owner's signed promotion. The owner first asked for real money; the alternative that keeps G31, D19, D24 and D47 was put to them, and they chose it. Alpaca is not a Phase 1 broker. Amends D31. |
| OD-98 | Which market data does Phase 1 decide from? | A free Alpaca account for market data only (no trading, no options approval), plumbing-only, with the paid decision-grade feed chosen at Step 2a (OD-13). D39 is unchanged: IBKR data never builds the snapshot. |
| OD-99 | How does the owner sign in to the desk? | Tailnet membership plus one allowed Tailscale login; the desk names no identity provider. Replaces the Step 1R wording "Google or Microsoft through Tailscale". |
| OD-100 | Which heartbeat service pages the owner? | Healthchecks.io on the free plan, delivered by a push app (Pushover, ntfy or Telegram); no SMS or call. Amends OA-10 and D38's build note. |

## What changed in the plan

- **Phase 1 steps.** Step 1b0 (new): IB Gateway for the paper username and the
  ibkr-read-paper service, the paper parts of Steps 5a, 5a2 and 5b. Step 1b: alpaca-read,
  market data only (chain, quotes, market hours); its account row, live-brake and
  Validator-client items moved to 1b0. Step 1b2: ibkr-orders-paper, the paper part of Step
  5c (one guaranteed limit BAG per ticket; WhatIf stays in 5c2). Step 1d depends on 1b0 and
  reads the venue quote and buying power from IBKR; its margin rule is OD-14's conservative
  one until 5c2. Steps 1c (the fee row), 1e, 1e2, 1f, 1g2, 1H-review and 1H-evidence now
  name IBKR's facts, orders and behaviour instead of Alpaca's. Step 1h follows OD-99, Step
  1i OD-100. The step index gains 1b0.
- **Phase header.** Purpose, "Ends when", a "Venue" paragraph, the owner actions (OA-31
  and OA-1 for IBKR paper, OA-20 amended, OA-10 amended), the licence-class table (an
  `IBKR` row for the venue quote), the facts the phase rests on, the unknowns it measures,
  and the "Ported from" rows.
- **Phase 5.** A re-baseline note: what Phase 1 now builds, what stays here, and that 5R
  cuts each step before Phase 5 starts. Steps 5b and 5c extend the Phase 1 services.
- **Phase 17.** A re-baseline note: it builds the Alpaca order service and Alpaca's
  account, position and activity reads itself; 17R adds that step.
- **Register.** OD-97 to OD-100 with files in `docs/decisions/`; D31 and D38 amendments;
  OA-1, OA-2, OA-10, OA-20 amended and OA-31 added; the day-one order puts OA-31, OA-1 and
  OA-20 first. §6.1 of the architecture names the data-only account.

## Read as built

Nothing built so far depends on the venue. The broker contract and the fake broker
(Step 1a) are broker-neutral with an `ibkr` personality, and the dev stack (Step 1a2) runs
both personalities. `py/broker_ibkr` exists as a placeholder package.

## Open, and handed on

- OA-3's answer (or a signed reading of DT-23 to DT-26) is still needed before Step 7e
  copies any record that holds an IBKR quote off-site; Phase 1 copies nothing off-site.
- Step 1b0's restart time is a configuration key; Step 1g0 adds the check against the
  session table, as Step 5a did with the 1g0 table.
- Phase 5 and Phase 17 are not rewritten step by step: their NR steps (5R, 17R) do it,
  from the notes added here.
- The research documents (`04-port-github.md`, `port-inflect/`) still describe the
  Alpaca-paper skeleton; they are a record of the research, not the plan.
