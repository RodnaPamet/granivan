# py/quant

Pricing, Greeks, candidates, the simulator and statistics (`docs/roadmap/02-architecture.md`
§10); today the skeleton strategy of Step 1c. The root [CLAUDE.md](../../CLAUDE.md) holds the
index of every G rule, what enforces each one, the working agreements and the commands; §11
holds the full text. This file names the rules that bind this directory. A new rule that
binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment. The
  change-class path rule classes every change here Significant.
- **G14.** The Validator never calls quant: only the worker does (the Placements table of
  Phase 1). The Validator recomputes loss, quantity and price in its own TypeScript.
  `granivan_quant.max_loss_driver` (stdin to stdout, no network) exists for the
  Validator's cross-language property test only
  (`services/validator/tests/max-loss-agrees-with-quant.test.ts`); no process runs it.
- **G15.** A risk number has a test with a known worst case and a sign check:
  `granivan_quant.risk` passes `evals/analyzer/risk.json` (width 1.00, credit 0.10,
  multiplier 100, quantity 1 gives USD 90.00; a credit at or above the width, or a
  non-positive one, is refused, never signed the wrong way), and so does
  `packages/core/src/spread-risk.ts`. A change to a vector changes both languages.
- **G1, G2.** Every price, money and quantity is `granivan_core`'s Decimal, Price, Money or
  Quantity; Python's `decimal` is imported only by `granivan_core.decimals`. Money comes
  from a price only through `notional`, with the multiplier from the ContractId.
- **G13.** Every structure the generator does not propose has a stable skip code
  (`CANDIDATE_SKIP_REASONS`), and every candidate the rules twin sets aside a stable
  rejection code (`RULES_REJECT_REASONS`), both in `packages/core/schemas/analyzer.ts`.
- **G3.** No session time is computed here: the calendar (sessions, early closes, expiry
  days, ex-dividend dates) is the snapshot's, read from the one session table. The service
  log's clock only stamps its lines.
- **G49.** Tests run in process, or as a child on loopback through the guarded helper; the
  service opens no outbound connection and holds no database role (§3.2).

## The skeleton (Step 1c)

- **One parameter file**, `skeleton/spy_skeleton.json`, marked `"skeleton_only": true`, read as
  data here (`granivan_quant.parameters`) and by the worker
  (`apps/worker/src/analyzer/parameters.ts`); both refuse the same files
  (`evals/analyzer/parameters.json`) and pin it as {name, version, parameters_hash}. A
  change to a value changes the version: update the vector's `committed_pin`.
- **Pure functions.** `granivan_quant.skeleton.generate` and `choose` take a snapshot and the
  parameters and return the same bytes for the same input. A candidate's id never includes
  the snapshot id (`granivan_quant.ids`, vectors in `evals/analyzer/ids.json`). A null delta
  is never a candidate for the band: rejected `DELTA_MISSING`, never defaulted.
- **The service.** `python -m granivan_quant --params <file> --listen <host>:<port>` serves
  `POST /v1/skeleton/analyze` (canonical JSON both ways; `granivan_quant.service`) and
  `GET /healthz`. A request for another pin or snapshot id is refused with a QuantError.
