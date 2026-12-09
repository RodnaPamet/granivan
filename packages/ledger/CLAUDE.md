# packages/ledger

The append-only ledger, chain verification, Merkle roots and the `vendor_blob`
interface (`docs/roadmap/02-architecture.md` §10). The root [CLAUDE.md](../../CLAUDE.md)
holds the index of every G rule, what enforces each one, the working agreements and the
commands; §11 holds the full text. This file names the rules that bind this directory.
A new rule that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment.
  The change-class path rule classes every change here Significant.
- **G51.** Money path: a flaky test here is never quarantined; it is fixed first.
- **G25.** The ledger is append-only and hash-chained. If it cannot be written, the
  account goes REDUCING; exits continue and their records are spooled and sealed when
  it returns.
- **G26.** Refusals and no-trade cycles are recorded as fully as trades.
- **G43.** Vendor-licensed bytes live in `vendor_blob(licence, sha256, bytes)`,
  referenced by hash, so a licence class can be purged without breaking verification.
- **G1, G3.** Money is stored as `bigint` minor units and hashed as decimal strings;
  every time is a UTC instant from an injected clock.
- **G41.** Paper and live are separate databases.

## Tests here (§13.6)

Tamper tests; kill mid-append; the verify CLI on a fixed chain.
