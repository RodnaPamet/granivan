# services/executor

The VAULT sender and reconciler (`docs/roadmap/02-architecture.md` §10). The root
[CLAUDE.md](../../CLAUDE.md) holds the index of every G rule, what enforces each one,
the working agreements and the commands; §11 holds the full text. This file names the
rules that bind this directory. A new rule that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment.
  The change-class path rule classes every change here Significant.
- **G48.** Takes no work from a queue: it polls its own tables and verifies every
  object. It imports no queue client: nothing reachable from `src/` loads `pg-boss` or
  `apps/worker` (`tests/guards/order-path-takes-no-queue.test.ts`), and its role holds no
  privilege on the queue (`tests/db/queue-privileges.test.ts`).
- **G51.** Money path: a flaky test here is never quarantined; it is fixed first.
- **G6.** Journal before send: the client order id and SEND_ATTEMPTED commit before the
  broker sees the order. **G25:** if the journal cannot be written, nothing is sent.
- **G7.** An UNKNOWN outcome is never retried and never ages out. The lint rule
  `local/no-retrying-http` is on for this directory (`eslint.config.mjs`).
- **G8.** A status moves only on broker evidence. **G10:** a break sets REDUCING and
  freezes; a broker position is adopted only by a signed ADOPT_POSITION.
- **G5.** Limit orders only for options; never leg into or out of a spread.
  **G38:** at most one working exit order per structure.
- **G11.** Exits are never blocked by an entry gate, by REDUCING or by a model outage.
- **G4.** No model, no retrieval and no model-vendor call on the send path.
- **G1, G2, G3.** Integer minor units with the currency in the type; the multiplier in
  the type; an injected clock, and the database clock for expiries and the lease.
- **G28, G37, G41.** Broker write credentials live only in VAULT; this process may see
  the account number; paper and live are separate processes, keys and databases.
- **G31.** A live process refuses to start on a manifest the owner did not promote.
- **G39.** It verifies the owner signatures it acts on (lifts, unfreezes,
  ADOPT_POSITION); DESK never does.

## As built

- Step 1d: the `ticket_public_key` readiness check (`src/checks.ts`,
  `packages/runtime/src/signing-key.ts`) reads `ticket-public-key-<binding>`, mode 0400,
  one Ed25519 SPKI PEM: absent is TICKET_PUBLIC_KEY_ABSENT, unparsable TICKET_KEY_INVALID.
  Verifying a ticket and consuming its nonce (`ticket_nonce`) are Step 1e's.

## Tests here (§13.6)

Real Postgres and the fake broker in both personalities; crash tests that kill at each
journal state; no journal mocks; a mutation test per hard cap.
