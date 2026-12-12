# py/broker_ibkr

The IBKR read service and order service on ib_async (`docs/roadmap/02-architecture.md`
§10). The root [CLAUDE.md](../../CLAUDE.md) holds the index of every G rule, what
enforces each one, the working agreements and the commands; §11 holds the full text.
This file names the rules that bind this directory. A new rule that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment.
  The change-class path rule classes every change here Significant.
- **G51.** Money path: a flaky test here is never quarantined; it is fixed first.
- **G7.** No order, modify or cancel is re-sent after its first byte; a timeout after
  send is UNKNOWN. The TypeScript lint rule does not cover Python: not yet enforced,
  Step 1b2 (the paper order service, moved from Step 5c by OD-97).
- **G5.** Limit orders only for options; a combination is one order, never leg by leg.
- **G8.** A status moves only on broker evidence, never on an error code alone.
- **G9.** The broker's WhatIf preview decides margin and buying power (Step 5c2). Until
  then the paper order service's preview answers `unsupported` and the Validator applies
  the Phase 1 rule (Step 1d; OD-97).
- **G17, G18, G19.** Every field carries event time and receipt time; an empty result
  that should have data is a failure; every market-data field carries its licence class.
- **G28, G29, G41.** Credentials live in one zone; outbound connections go through the
  egress proxy's allowlist; paper and live are separate stacks.
- **G32, G49.** Third-party suites never run on a host with live credentials; CI never
  calls the broker, so tests use recorded cassettes and the fake broker. Live-paper
  probes (`probes/`) run only in a scheduled job.
