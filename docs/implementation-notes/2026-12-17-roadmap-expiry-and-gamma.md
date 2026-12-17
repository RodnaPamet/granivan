# 2026-12-17 — Roadmap: quarterly expiry, open interest and dealer gamma (OD-101 to OD-103)

Not a roadmap step. The owner asked to add three proposals to the plan of record:
a quarterly-expiry ("triple witching") flag, open interest beside granivan's own gamma,
and an estimate of dealer gamma exposure as a shadow research feature. No code changes.

## The open decisions

| OD | Question | Recommended default | Decide by |
| --- | --- | --- | --- |
| OD-101 | What a quarterly expiry day changes for entries | A typed flag, recorded, never a gate | Step 2e |
| OD-102 | Where per-contract open interest comes from | The decision feed for snapshots, ThetaData history for backtests, each under its licence row | Step 2a |
| OD-103 | Whether a dealer gamma exposure estimate enters granivan | A shadow research feature: computed, recorded, evaluated, never read by a rule, a size or a model | Step 3f2 |

All three may ship on their defaults. None is settled, so no file is added under
`docs/decisions/`.

## What changed in the plan

- **Step 1g0.** Session-table rows carry a quarterly-expiry flag and a
  post-quarterly-expiry flag, derived by the generator (holiday shift per MK-19).
- **Step 2a.** Chain records carry open interest with the source's date as its event
  time (G17); it is not a required field, because no rule reads it.
- **Step 2e.** The risk-event calendar gains QUARTERLY_EXPIRY and POST_QUARTERLY_EXPIRY,
  written from the session table. On the OD-101 default they refuse nothing; if the
  owner chooses a gate, it reuses `EVENT_BLACKOUT` with a detail, so §6.3.1 gains no code.
- **Step 3a.** Gamma was already in scope (item 4); the goal now says so, and the sign
  checks cover it.
- **Step 3f2 (new).** Dealer gamma exposure under a named, versioned
  dealer-positioning assumption, a bucket, an owner-kept table of known strikes (such as
  large published collars), a guard that nothing on the decision path reads it, and one
  registered evaluation (G27). Off the critical path.
- **02-architecture §4.3.** The chain-slice and calendar rows name open interest and the
  quarterly-expiry flags.
