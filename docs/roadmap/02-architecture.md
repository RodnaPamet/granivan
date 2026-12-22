# granivan — architecture and global rules

This is the design every phase builds toward. It says what the parts are, what each
may and may not do, and the rules that bind every step. The phase files say how and in
what order. Decisions are cited by id from `00-decisions.md` (D, OD, OA). Facts are
cited by id from `01-facts.md` (IB, AL, MK, DV, RG, S1, S2, MH, UI, DT). Step ids are
the ones the phase files use.

Where this file names a value "policy key", the value lives in the signed Mandate
(§4.11) and has no default in code (G12). Where it names a value as "unverified, to be
probed in Step X", nothing may rely on it before that step records it as a fact.

## 1. What granivan is

An options trading agent for one owner. It trades defined-risk option structures
through Interactive Brokers and Alpaca, on paper first and then with real money. It
runs on the owner's Apple Silicon Mac, reachable only over a private VPN (D18), with a
web desk and, later, a native iOS client.

One entry decision is one pass through five layers:

```
 trigger (session window or risk event, on the session table)
   │
   ▼
 OBSERVER ── builds a content-addressed Snapshot from non-IBKR feeds and the account's own
   │          reconciled records; every field carries its source and licence class
   ▼
 ANALYZER ── code generates candidate structures; the rules twin picks one or NO_TRADE;
   │          models pick too, in shadow, until a registered test gives them authority
   ▼
 VALIDATOR ─ re-reads the broker from its own zone and checks the proposal independently:
   │          arithmetic, mandate, envelope, costs, preview, review verdicts. Signs a
   │          single-use ticket, asks the owner to sign an ApprovalRequest, or records the refusal.
   ▼
 EXECUTOR ── deterministic. Holds the sender lease, verifies the ticket and the hard caps,
   │          journals, sends one combination order, supervises it, reconciles.
   ▼
 RECORDER ── hash-chained ledger of what was seen, proposed, validated, sent and what
              happened, for refusals and no-trade cycles too. Supports replay.
```

Exits take a shorter path. An exit rule, the reconciler or an owner command writes an
ExitIntent (§4.7). The Executor checks it itself (§6.4.5) and sends it. No Validator
ticket is needed, so no gate on entries can stop an exit.

The validation is computed independently of any model's explanation. The Validator
never reads the Analyzer's rationale.

## 2. Principles

1. **The model proposes; code disposes.** No model output is an order. A model picks a
   candidate id from a list that code generated, or answers a typed question. Sizes,
   prices and legs come from code.
2. **Rules trade; models shadow (D33).** A rules-only twin of every strategy is what
   trades. Models run beside it on the same snapshots. They earn authority only by a
   test written before their first answer (§19).
3. **Fail closed for new risk. Do not block risk reduction.** A missing reading, an
   exception or an outage of a model that holds authority means no new risk. Exits
   continue. Only three things stop an automatic exit: the owner's HALTED, a FROZEN
   structure and SEND_BLOCKED (§5.3). A multi-leg exit is worked as one combination,
   because closing one leg can leave a naked short.
4. **Unknown is a state.** An order whose outcome is unknown is UNKNOWN until the
   broker's own records say otherwise (§4.8). It is never retried and never guessed.
   Null is not zero. Stale is not fresh. Indicative is not a quote.
5. **Seal before send.** The decision record is hashed and written before the Executor
   may send. SEND_ATTEMPTED is committed before the first byte reaches the broker.
6. **One sender per binding.** Exactly one Executor process per binding (paper or live)
   can write to a broker, and only while it holds the sender lease (§6.4.1). It trusts
   only its own binding's ticket key.
7. **Everything replays.** A snapshot is the exact bytes a layer saw, addressed by their
   hash. Deterministic layers give the same output for the same input. Model outputs
   are recorded and replayed from the record.
8. **Evidence before authority.** Two ladders, one for execution and one for models
   (§5). Widening is one rung at a time, signed, with a dwell. Narrowing is instant.
9. **Narrowing is cheap, widening is signed.** Any authenticated session can narrow in
   one tap. Widening needs a fresh owner signature verified by the process that acts,
   and the widenings listed in §15 point 7 wait out a hold.
10. **Zero is never complete.** An empty chain, an empty position list from a broker
    that did not answer, or a scan that read nothing is a failure, not a clean result.
11. **Data goes only where its licence allows (D39, D49).** Every market-data field
    carries a licence class (§16). IBKR-delivered data prices and places orders at IBKR
    and goes nowhere else. Models get derived, non-identifying features only.

## 3. Processes and zones

A zone is a set of processes with the same secrets and the same network reach. A
process never holds a secret from another zone. Most processes run in Linux containers
on the Mac, on private container networks per zone. Three things run natively: the
updater, the GPU library services and the host console. Apple GPU work cannot run in a
Linux container on macOS (MH-3, S1-35).

### 3.1 Bindings: paper and live are separate stacks

Every process on the order path exists once per **binding** (`paper`, `live`). The two
stacks share no signing key, no broker credential and no database (G41). The ticket's
`binding` field is a second check, not the only one.

| Per binding | Paper | Live |
| --- | --- | --- |
| Signer | `validator-paper`, its own Ed25519 key | `validator-live`, its own Ed25519 key |
| Reviewer | `validator-review-paper` | `validator-review-live` |
| Sender | `executor-paper`, trusts only the paper public key | `executor-live`, trusts only the live public key |
| Cycle runner | `worker-paper` | `worker-live` |
| Order services | `ibkr-orders-paper`, `alpaca-orders-paper` | `ibkr-orders-live`, `alpaca-orders-live` |
| Read services | `ibkr-read-paper`, `alpaca-read-paper` | `ibkr-read-live`, `alpaca-read-live` |
| IB Gateways | `ibgw-paper` | `ibgw-live` (order username), `ibgw-read` (read-only username, OD-10) |
| Database | `granivan_paper` | `granivan_live` |

Storage follows OD-54 (settled: one Postgres cluster, two databases, separate roles,
separate migration runs). The live database is migrated only while a promoted release
manifest is applied (G31). Postgres roles belong to the cluster, not to one database,
so every role of §3.4 exists once per binding with the binding in its name
(`worker_paper`, `worker_live`); §3.4 gives the base name.

### 3.2 Zone table

| Zone | Process | Runs as | Holds | May reach |
| --- | --- | --- | --- | --- |
| DESK | `desk`: view API (`/api/v1`) and web desk | container | session secret; passkey relying-party configuration | its database roles (read projections; append to `owner_command`); nothing else |
| BRAIN | `worker-<b>`: Observer, Analyzer, exit rules, execution supervisor, Recorder jobs, the job queue | container | Anthropic and Jev keys; the account **alias**, never the number | its database; `quant`; `library`; `library-gpu` (token); `model-read-<b>`; model vendors through the egress proxy |
| BRAIN | `model-read-<b>`: the model read layer (Step 10a0) | container | nothing | read-only views of its database that the licence register clears for model requests |
| GATE | `validator-<b>`: the signer | container | the binding's ticket **signing** key | its database; `ibkr-read-<b>`, `alpaca-read-<b>`. **No model vendor, no internet egress.** |
| GATE | `validator-review-<b>`: the Validator's System 1 and System 2 slots | container | its own model keys; no signing key | its database (writes only `review_verdict`); `model-read-<b>`; model vendors through the egress proxy |
| VAULT | `executor-<b>`: sender, reconciler, exit checks | container | the binding's ticket **public** key; nothing to sign with | its database; the binding's order services. No model vendor, no internet egress. |
| VAULT | `ibkr-orders-<b>`, `alpaca-orders-<b>`, `ibgw-<b>` | container | broker write credentials and sessions of that binding | the broker only; accepts exactly one client, its Executor |
| VENUE | `ibkr-read-<b>`, `alpaca-read-<b>`, `ibgw-read` | container | read sessions | the broker only |
| QUANT | `quant`: pricing, Greeks, candidate arithmetic, simulator, statistics, session-table generator | container | nothing | nothing (pure compute) |
| QUANT | backtest runner (Step 3d): the simulator, which starts the Validator's backtest entry point as a child process (Step 3d0: no signing key, no database, no broker address) | container or the development machine, never a binding's stack | nothing | its database role (history, tape, strategy registry; appends backtest records) |
| DATA | `collector`: feeds and the tape | container | data-vendor keys | its database role (the tape and `vendor_blob`); data vendors; `alpaca-read-<b>` for licence-cleared Alpaca data |
| LIB | `library`: parser, chunker, BM25 | container | its `library-gpu` caller token | its database role (the library database, OD-71); `library-gpu` for embeddings and reranking |
| LIB | `library-gpu`: embeddings, reranker, local System 1 | **native**, macOS user `granivan-lib` | nothing; no keychain; no read access to the secrets directory | nothing outbound (pf). Listens on a Unix socket or 127.0.0.1 with a per-caller token |
| OPS | `egress-proxy` | container | per-zone allowlists | the allowlisted hosts only |
| OPS | `notifier` | container | the APNs `.p8` key | `api.push.apple.com:443` only (UI-18); reads `alert_outbox` |
| OPS | `heartbeat` | container | the heartbeat-service check URLs | the heartbeat service only (MH-28, OA-10); its database role. It also delivers PAGE-tier alerts (§18.2) |
| OPS | `postgres` | container | database superuser (never mounted elsewhere) | nothing |
| OPS | `backup` | container | a write-only backup-target credential; the backup encryption key stays in owner custody | the backup target only (Step 7e) |
| OPS | `updater` | **native launchd job**, operator account | release-verification key; owner signature verifier | the image registry only (OD-33) |
| HOST | `granivan` host-console CLI | operator account, by hand | nothing stored | the local database socket; the sentinel directory |

`<b>` is the binding. `ibgw-read` serves the live binding only (§14 says what paper
shares). Every process that connects to a database, the native `updater` and the
host-console CLI included, also reads the password file of each database role it uses
(§3.3, OD-91); the Holds column does not repeat it.

Language: `desk`, `worker`, `model-read`, both validator processes, `executor`,
`notifier` and the host-console CLI are TypeScript. The broker read and order services,
`quant`, `collector` and both library services are Python (§10).

Job queue: a Postgres-backed queue (D45; Step 0f picks pg-boss or graphile-worker).
There is no Redis. Only BRAIN processes enqueue. An enqueue may share a transaction
with a ledger write the same process makes (this is how D45's "journal or ledger write"
is read: the journal belongs to the Executor, which holds no queue client). The
Executor and the Validator neither enqueue nor take work from the queue (G48).

### 3.3 Keys

| Key | Kind | Lives only in | Made in |
| --- | --- | --- | --- |
| Ticket signing key, paper | Ed25519 private | `validator-paper` | Step 1d |
| Ticket signing key, live | Ed25519 private | `validator-live` | Step 7c |
| Ticket public keys | Ed25519 public | the executor of the same binding | with the private key |
| Broker write credentials | API keys, IBKR usernames | the order services and gateway of their binding | owner, Step 1b2 / 5a / 7c |
| Model keys (production) | API keys | `worker-<b>`, `validator-review-<b>` | Step 10a / 11a |
| Model keys (development) | API keys with a monthly cap | developer machines and the scheduled evaluation job (G52) | Step 0a |
| APNs key | `.p8` | `notifier` | Step 7c |
| Release-verification key | public | `updater` | Step 7d |
| Owner credentials | passkeys and Secure Enclave P-256 keys | the owner's devices; public halves in the device registry | Step 4h, Phase 9 |
| Backup encryption key | symmetric | owner custody, never on the Mac's disk unencrypted (OD-74 records how this is read for pgBackRest's repository cipher, MH-27) | Step 7e |
| Host-console stub signing key | Ed25519 private | an operator-only file on the host, outside every mount. Paper only. It signs owner commands until Step 4h and is deleted there; every record it signed is re-signed or marked as stub-signed | Step 1e |
| Live account id | a file, not a key | owner-only file in the secrets directory, mounted into `executor-live`, `validator-live`, `ibkr-orders-live` and `ibkr-read-live` only (G37, OD-93). Whether the number is stored anywhere else is OD-89, decided by Step 5f | owner, Step 5f |
| Blind-sample HMAC key | symmetric | `worker-<b>` | Step 15b2 |
| Release-signing key | cosign key pair (OD-73) | the private half in CI secrets; the public half is the release-verification key above | Step 7d |
| Database passwords | SCRAM-SHA-256 password, one per LOGIN role per binding (OD-91) | one secret file per role, named with the binding as its last token (`db-<base>-paper`, `db-<base>-live`), mounted only into that role's process; the migrator's file is mounted into no service. A process reads the password from the file path, never from a connection URL. CI generates throwaway values per run and never commits them | Step 0c, by the role bootstrap |

Each secret file is mounted only into its zone, mode `0400` (MH-25). The secrets
directory is never backed up.

### 3.4 Database roles

| Role | May write | May not |
| --- | --- | --- |
| `desk` | append to `owner_command`; its session table; as built in Step 1h: INSERT on `owner_command` (one unsigned `{"kind":"HALT"}` row per tap, for its account; the Executor's poll acts on it and ignores any other unsigned row), SELECT on its six read projections `desk_cycle`, `desk_order`, `desk_journal_event`, `desk_position`, `desk_trigger` and `desk_ledger_tail` (each joins `account`, so none is updatable, and none carries the broker account number, an order's evidence or a ledger payload beyond a cycle's outcome), and the three account columns of Step 0c; no grant on the tables under the views, and its sessions live in the process, not a table | INSERT or UPDATE on `device_registry`, `mandate`, `ladder_state`, `slot_authority`, `trading_state`, `trading_trigger` (holds and clears, OD-88), `promotion` |
| `worker` | cycles, snapshots, proposals, candidate sets, exit intents, model-call records, trigger holds it detects (INSERT on `trading_trigger`, never UPDATE; OD-88), queue tables; `vendor_blob` rows of class `ALPACA_MSA` it read (Step 1c, the owner's ruling of 2026-12-12; it reads `reconciled_state`, never writes it); as built in Step 1f: the `recorder.cycle` record of each cycle, and a `vendor_blob` row of class `PUBLIC` holding the session table's document the cycle read; as built in Step 1g0: INSERT (account_id, code, scope, structure_id) on `trading_trigger` for the CALENDAR_NOT_COVERED hold of its daily calendar check and of a cycle whose day the session table does not cover, and SELECT on `trading_trigger` (the owner's ruling of 2026-12-22) so it places that hold only when none of its code is held for the account; as built in Step 1g: the same grant holds DATA_STALE when a cycle is refused SNAPSHOT_INPUT_MISSING at the records or market-data stage, never HALT; as built in Step 1g2: INSERT (account_id, structure_id, rule, rule_day, intent_hash, body) on `exit_intent`, no SELECT (one row per structure, rule and New York day; append-only), and SELECT on `reconciliation` (the structures its exit rules read; it writes none) | the tables `desk` may not write, except a hold inserted into `trading_trigger`; clearing a hold (UPDATE on `trading_trigger`, OD-88); journal; tickets |
| `validator` | verdicts, tickets, approval requests, nonces, `mandate` (after verifying), `slot_authority` (after verifying), trigger holds it detects; as built in Step 1d: INSERT on `verdict`, `ticket` and `trading_trigger` (a ticket row carries its nonce; `executor` inserts into `ticket_nonce` when it consumes one, Step 1e), its own `validator_account_lock` row (the count-then-write lock), `vendor_blob` rows of class `IBKR` it read; it reads the `ALPACA_MSA` blobs of the Proposal it checks (G16's PAPER exception); as built in Step 1f: the `validator.inputs` record sealed with each Verdict (no new grant). Its login role is also the one `granivan replay` (the host console) connects as: SELECT on the ledger, `vendor_blob` and `vendor_blob_ibkr`, so a replay reads `IBKR` bytes only where the Validator already may | journal; `review_verdict`; clearing a hold (UPDATE on `trading_trigger`) |
| `validator_review` | `review_verdict`; its own model-call records and spend reservations (one row per call, under a per-path lock); a trigger hold for the outage of a slot it runs at VETO or SELECT (§5.5) | everything else |
| `executor` | journal, sender lease, reconciliation (`reconciled_state`, the records the Observer reads, Step 1c; INSERT only, no SELECT), `trading_state` and trigger clears (after verifying), `ladder_state` (after verifying); as built in Step 1e: UPDATE (holder, epoch, expires_at) on `sender_lease`, INSERT and UPDATE (state) on `order_journal` (a trigger admits only the transition table's moves), INSERT on `order_journal_event`, `executor_ticket_refusal`, `ticket_nonce` and `trading_trigger` (in the journal change's transaction), SELECT on `restore_epoch` (never written: only the restore procedure raises it), `vendor_blob` rows of class `IBKR` it read; as built in Step 1e2 (the Reconciler): SELECT and INSERT only on `order_execution`, `order_fill`, `reconciliation` and `reconciler_finding`, each append-only, and it never clears a trigger it holds; as built in Step 1f (the Recorder step): SELECT and INSERT (account_id, source, source_id, record_seq, record_hash) on `recorder_seal`, append-only, one row per outcome row it has sealed; as built in Step 1g: SELECT and INSERT (account_id, venue, strategy, command_id, body) on `ladder_state` (one owner-signed LADDER_MOVE per row, stored after it verified the signature and the move's rules; append-only), SELECT and INSERT on `executor_owner_command` (every owner command it took, once, with its outcome; append-only), SELECT on `owner_command` (its poll, OD-07), UPDATE (cleared_at) on `trading_trigger` only from its owner-control step, after a signed lift or unfreeze it verified; only `executor` may insert the `HALT` trigger (the table's stamp refuses it for every other role); as built in Step 1g2: SELECT on `exit_intent` (its poll of the worker's ExitIntents, G48), SELECT and INSERT (account_id, intent_id, kind, subject, client_order_id, oer_actions, body) on `exit_intent_event` (what it did with each intent: REFUSED, CANCEL_REQUESTED, SENT, ENDED; append-only) | tickets; verdicts; `mandate`; `restore_epoch` |
| `model_read` | nothing | everything (read-only on cleared views) |
| `notifier` | delivery status of `alert_outbox` rows | everything else |
| `registrar` | `device_registry` | everything else; held only by the host-console CLI and the executors. An executor uses it only after verifying an enrolment or revocation signature (G39); no other application role holds it |
| `updater` | `promotion` (after verifying) | everything else |
| `collector` | feed records, the tape, `vendor_blob` rows of the classes it collects | every authority row; journal; tickets; proposals |
| `heartbeat` | a `DISK` trigger hold; `alert_outbox` rows it raises; delivery status of PAGE rows | everything else. Reads counts and trading state only |
| `backtest` | backtest runs and results; ledger records of kind backtest | everything on a binding's order path. Reads history, the tape and the strategy registry |
| `migrator` | schema changes | data. On paper it is used by the deploy job. On live it is used only by the updater while it applies a promoted manifest (G31), with the apply token of Step 7d2 |
| `licence_purge` | DELETE on `vendor_blob` and on tables marked as derived from a licence class | everything else. Held only by the host-console CLI (Step 6h) |
| `library` | the library database (OD-71) | every table of a trading database |

`vendor_blob` is written by the role that fetched the bytes (`collector`; `worker` for
the `ALPACA_MSA` bytes its Observer reads, Step 1c; `validator` and `executor` for class
`IBKR`) and deleted only by `licence_purge`. `ledger_status`
holds one row per chain and sealing process and is written only through its own
SECURITY DEFINER function; each sealer writes its own row (OD-86). A step that needs a
role this table lacks adds the row in its pull request.

The ledger tables are append-only for every role. `ledger_status` is not one of them:
its rows are updated in place (OD-86). The account id visible to the `worker`,
`model_read` and `validator_review` roles is an alias (G20, G37). A guard test writes
each authority row with the `desk` and `worker` roles and proves the write is refused,
and that the validator and executor ignore a row that lacks a valid owner signature.
The one exception is a hold the `worker` inserts into `trading_trigger` (OD-88): the
insert succeeds and the hold counts. Setting a trigger needs no owner signature;
lifting one needs a verified owner signature, except where §5.5 says the trigger lifts
itself.

### 3.5 Rules that follow from the tables

- **Order services.** They are MCP servers that accept exactly one client, their
  binding's Executor, and drop a second connection. Every broker tool is classified
  read or write in a default-deny table. A server refuses to start if a tool appears
  that the table does not list.
- **Read services have exactly two clients:** the Observer's collector
  (`alpaca-read` only, for licence-cleared data) and the Validator signer. The Executor
  takes its VenueQuote from its own order service, the only broker service its zone
  reaches (§3.2). The IBKR WhatIf preview is a tool of `ibkr-read-<b>`, because it
  places no order (Step 5c2). No model tool calls a broker read service. Models read only granivan's model read layer
  (Step 10a0), which serves licence-cleared, non-identifying derived fields. A guard
  test lists every MCP client of `ibkr-read` and `alpaca-read`; a model tool among them
  fails CI. Alpaca's official MCP server is not mounted for models (OD-57 default).
- **The Snapshot's account, position and order fields** come from granivan's own
  reconciled records (licence class `OWN`), written by the Executor's reconciler. The
  worker reads no broker service for them.
- **The Validator is split.** The signer makes no model call and has no internet
  egress. `validator-review` makes the Validator's own System 1 and System 2 calls, on
  the sealed proposal and the model view of the snapshot, and writes typed verdicts to
  `review_verdict`. The signer reads them. A review verdict can only add a veto, and
  only at the slot's authority: at SHADOW it changes nothing. An absent verdict is an
  absent answer (G22). The Validator never accepts a model verdict computed in BRAIN.
- **The Executor layer has two parts (OD-01).** The sender lives in VAULT and never
  calls a model. The execution supervisor lives in BRAIN. Its slots start at SHADOW
  (G46). With authority, they may only ask for a working entry order to be cancelled
  or for REDUCING. Code checks that the request reduces risk before it is honoured.
- **No container mounts the Docker socket.** Docker Desktop file sharing is limited to
  the granivan data and secrets directories.
- **The operator account is bare.** It has no email, browser or development tooling.
  Development happens on another machine.
- **Native services are fenced.** `library-gpu` runs as `granivan-lib`. pf blocks its
  outbound traffic. Its models load from safetensors only, with `trust_remote_code`
  off, and are downloaded and pinned by hash in a separate step. Step 7b proves that a
  native service can neither read a secret file nor open an outbound connection. If pf
  cannot hold this, §14 records the weakening instead of claiming isolation.
- **The updater** stops the old Executor and confirms it exited before starting the
  new one (§6.4.1).
- **A failed egress proof refuses start, except on the exit path.** A process whose
  egress proof fails (Step 7b) does not start. The Executor, the order services and the
  gateways start anyway, record the failure and PAGE, because exits are never blocked
  (G11).

## 4. Data contracts

### 4.1 Encoding

Every object below is a versioned schema (Zod in TypeScript; the same JSON Schema
generates pydantic models in Python and, through OpenAPI, Swift types). It is
serialised as RFC 8785 canonical JSON and identified by the SHA-256 of those bytes.

- In every hashed object, money, prices, quantities, rates and implied volatility are
  JSON **strings** in a fixed decimal format: no exponent, and the trailing-zero rule
  stated per type. Money carries an ISO 4217 currency beside its amount.
- JSON numbers appear only for counts and enum codes with |n| < 2^53.
- Model API cost is smaller than one minor unit per call (S1-15). It is stored as an
  integer count of micro-dollars (`cost_micro_usd`), never as Money and never as a
  float; reports convert sums to Money.
- Every time is a UTC instant in RFC 3339 form (§17).
- No schema uses a construct the Swift generator cannot map: no `oneOf` without a
  discriminator, no unbounded `anyOf` (UI-25).
- Every object carries `schema_version`, `account_alias` where it belongs to an account
  (G37), and `binding` where it is on the order path.

### 4.2 Object index

| Object | Written by | Section |
| --- | --- | --- |
| Snapshot | Observer (worker) | 4.3 |
| CandidateSet | Analyzer (code, in `quant`) | 4.4 |
| Proposal | Analyzer (worker). For `origin=owner` the desk appends an `owner_command` naming a candidate and the worker writes the Proposal (§9.4) | 4.5 |
| Verdict | Validator signer | 4.6 |
| ExitIntent | worker exit rules, the reconciler, an owner command | 4.7 |
| Journal entry and events | Executor | 4.8 |
| VenueQuote | Validator signer and Executor | 4.9 |
| ApprovalRequest | Validator signer | 4.10 |
| Mandate | owner (signed) | 4.11 |
| Ticket | Validator signer | 4.12 |
| Ledger record | Recorder (every writer appends through the sealing API) | 4.13 |
| Device registry entry | host-console CLI or an executor, after verification | 4.14 |
| Release manifest | CI builds it; the owner signs its promotion | 4.15 |
| Owner command | desk (bytes only); verified by the acting process | 4.16 |

### 4.3 Snapshot

The exact view a cycle decides on. It is built only from non-IBKR feeds and from the
account's own reconciled records.

| Field group | Content |
| --- | --- |
| Header | `snapshot_id` (hash), `as_of`, `binding`, `account_alias`, strategy instances in scope, session-table hash |
| Account (`OWN`) | Net liquidation value, buying power, cash by currency, as last reconciled, with the reconciliation time |
| Positions and open orders (`OWN`) | Per structure and per contract, from the reconciler |
| Underlying | Level and its source. For XSP: the parity-implied forward (OD-03) or the ThetaData index plan (DV-6) |
| Chain slices | Per contract: bid, ask, sizes, last, implied volatility, Greeks, open interest with its date (OD-102), as delivered |
| Forward and volatility summary | Computed in `quant` from the chain; licence class inherited from its inputs |
| Calendar and settlement facts | From the session table and the settlement table (`PUBLIC`), including the quarterly-expiry flags (OD-101) |
| Risk-event flags | Typed flags from the collector and the Observer's triage (§6.1) |
| FX | `fx.base_per_usd` with source and time, present when the account's base currency is not USD |
| Quality | `decision_grade`, `plumbing_only` |

Every field carries:

| Attribute | Meaning |
| --- | --- |
| `src` | The feed that delivered it (for example `alpaca_opra`, `thetadata_terminal`, `reconciler`) |
| `licence` | Licence class (§16): `OWN`, `ALPACA_BROKERAGE`, `ALPACA_MSA`, `THETADATA`, `PUBLIC`. Never `IBKR` |
| `event_time` | When the venue or vendor says the value was true |
| `receipt_time` | When granivan received it (database clock) |
| `quality` | `ok`, `stale`, `unavailable` or `indicative` |

`decision_grade` is false if any required field is not `ok`. `plumbing_only` is true for
every snapshot built from the Alpaca free plan (AL-25) or any other indicative source.
Such a snapshot may run the loop at binding PAPER only (G16).

### 4.4 CandidateSet

The structures a strategy version may trade on one snapshot, generated by code.

| Field | Content |
| --- | --- |
| `candidate_id` | SHA-256 of the strategy version, every leg's identity, the ratio and the sides. It does not depend on the snapshot, so it survives re-validation on a fresh snapshot |
| Legs | Full contract identity: underlying, expiry, strike, right, **multiplier**, style, settlement, the broker's contract id per venue |
| Ratio, side, position intent | Per leg |
| Net price bounds | Mid, natural, and the bound the strategy allows |
| Risk | Maximum loss, maximum profit, break-evens, Greeks, as money with currency |
| Costs | `cost_round_trip` from the fee table (Step 2d) and `half_spread_at_entry`, money with currency |

The generator skips any strike already held or already in a working order.

### 4.5 Proposal

| Field | Content |
| --- | --- |
| `origin` | `rules`, `model` or `owner`: who selected the candidate that goes forward |
| Rules choice | The rules twin's choice, always present (`candidate_id` or `NO_TRADE`) |
| Model choices | Per slot: the answer or `ABSENT`, the slot's authority at the time, the model call record hashes |
| Selected | The candidate that goes to the Validator, or `NO_TRADE` with a reason (`OWNER_ABSENT`, `NO_CANDIDATE`, and so on) |
| References | Strategy version, snapshot hash, CandidateSet hash, library chunks cited |
| Quantity | Computed by code from the envelope (§6.3); never from a model |

No free-text field is read by any later layer. A Proposal with `origin=owner` comes only
from the desk order form (§9.4) and always becomes its own ApprovalRequest. Every cycle
record, and the cycle's ledger record, carries the same `origin`, copied from its
Proposal.

### 4.6 Verdict

Every check that ran (§6.3), each with a stable reason code and the numbers it used. It
also holds: the broker re-read values (an IBKR VenueQuote appears only as a hash
reference into the `src=ibkr` partition), the FX rate used with source and time, the
broker preview, every review verdict read with its slot authority, and the decision:
`SIGN`, `ASK_OWNER` (an ApprovalRequest follows), or `REFUSE`. A refusal is a Verdict
too, and lists every failing check.

### 4.7 ExitIntent

| Field | Content |
| --- | --- |
| `structure_id` | The structure to close or reduce |
| `reason` | `PROFIT_TAKE`, `LOSS`, `TIME`, `EXPIRY_RULE`, `RECONCILER_REPAIR`, `OWNER_CLOSE`, `FLATTEN` |
| `quantity` | Requested; the Executor caps it (§6.4.5) |
| `price_policy` | `EXIT_LADDER` or `FLATTEN` |
| `origin` | `rules`, `reconciler`, `owner` (an owner origin carries the verified command hash) |

An ExitIntent carries no Validator ticket. The Executor checks it (§6.4.5). A failed
check refuses and pages; it never falls back to the Validator.

### 4.8 Journal entry and events

One order's life. A journal entry holds: `client_order_id` (§6.4.2), binding, venue,
intent (`entry` or `exit`), the ticket hash or ExitIntent hash, the structure, the
order as sent, the VenueQuote hash used for its limit, the sender epoch, the `origin`
of its Proposal or ExitIntent (§4.5, §4.7), and `paper_artifact` where paper rounded a
tick (Step 2d). The VenueQuote's bytes live in `vendor_blob` under their licence class;
the journal entry and its ledger record carry the hash only (G43).

| Event | Written when |
| --- | --- |
| `RESERVED` | The ticket's nonce is consumed and the epoch checked, in one transaction |
| `SEND_ATTEMPTED` | Committed **before** the first byte reaches the broker |
| `ACKNOWLEDGED` | The broker returns an order status carrying the client id |
| `PARTIALLY_FILLED`, `FILLED` | An execution report |
| `MODIFY_ATTEMPTED`, `MODIFIED` | An in-place modify is committed before sending, then confirmed by the broker |
| `CANCEL_ATTEMPTED`, `CANCELLED` | Same rule for cancels |
| `REJECTED`, `EXPIRED` | The broker's status |
| `UNKNOWN` | The outcome cannot be read from broker evidence |
| `RECONCILED_PRESENT` | One broker record carrying the client id is found |
| `RECONCILED_ABSENT` | The evidence rule below is met |

Rules:

- Only broker evidence (an order status, an execution, an activity) moves a state
  (G8). An error code alone never does.
- On restart, every entry in `SEND_ATTEMPTED` with no broker evidence becomes
  `UNKNOWN`. An entry in `RESERVED` with no `SEND_ATTEMPTED` row is `definitely_unsent`:
  it is closed as never sent, its nonce stays used, and nothing is sent again from it.
- **`RECONCILED_ABSENT` needs every one of these:**
  1. two lookups by client id that do not find it: Alpaca by `client_order_id`; IBKR
     by `orderRef` across `reqOpenOrders`, `reqCompletedOrders` and `reqExecutions` on
     the master client id;
  2. the second lookup at least 60 s after the send attempt, and after a fresh session
     connect;
  3. positions unchanged against the record taken before the send;
  4. at Alpaca, the `status=all` order list for the window does not contain it.
- An `UNKNOWN` never ages out. One older than one IB Gateway restart is resolved from
  the Flex statement or by the owner under a named runbook (OD-06). While it stands,
  the account is REDUCING and its structure FROZEN (§5.5).

### 4.9 VenueQuote

The venue's own quote for a combination, read at check time or send time.

| Field | Content |
| --- | --- |
| Legs | Each leg's identity and quote |
| Combination | Bid, ask, mid, natural |
| `receipt_time` | Database clock |
| `src` | The read or order session it came from (`ibkr`, `alpaca`) |

A ticket's worst price and every exit price derive from a VenueQuote, never from the
snapshot. An IBKR VenueQuote is stored only in a ledger partition tagged `src=ibkr`,
inside the journal and ledger record of the order it priced (DT-26: local storage for
own trading use). A guard test excludes that partition from every export, model
request, tape row, backtest, dataset and evaluation.

### 4.10 ApprovalRequest

Written by the Validator signer after a passing Verdict when the authority is
APPROVE_EACH, and for every Proposal with `origin=owner`.

| Field | Content |
| --- | --- |
| Identity | Account alias, venue, binding, strategy version, `origin`, `candidate_id` |
| Order | Every leg's full identity, side, ratio, quantity, net limit, the price bound (worst acceptable price) |
| Risk | Maximum loss and maximum profit in minor units with currency (computed by the Validator), break-evens, envelope use after the trade |
| References | Mandate version, Proposal hash, Verdict hash |
| Replay guard | `nonce`, `issued_at`, `expires_at` = min(`issued_at` + 10 min, end of the entry window) |

Rules:

- The client that collects the signature renders the card from the canonical bytes and
  computes the SHA-256 itself; the challenge is that hash (§15). It never signs a hash
  supplied alone.
- The signer verifies the assertion (G39), then re-validates on a fresh snapshot. It
  signs a 120 s ticket only if the `candidate_id` is unchanged and the fresh VenueQuote
  price is inside the request's price bound. Otherwise it refuses `APPROVAL_STALE` and
  may issue a new request.
- A request that expires unsigned records `NO_TRADE: OWNER_ABSENT`. A nonce is consumed
  once. A signature for an expired request is recorded and ignored.
- A trade approval has no widening hold (§15).

### 4.11 Mandate

Signed, frozen data. One current version per account. It holds:

| Section | Content |
| --- | --- |
| Scope | Strategy versions allowed, universe, structures, DTE band, venues, bindings, session windows |
| Envelope | D34 and D37 numbers |
| Hard caps (read by the Executor) | Per-trade maximum loss in money, maximum contracts per order, venues, accounts and bindings, universe |
| Loss budget (D42) | For a measurement stage: total realised loss in currency (default 3% of the account) and a maximum count of round trips (default 30) |
| Policy keys | Every tunable value the code reads (`cost_drag_ratio`, `exit_step_s`, `exit_max_min`, `exit_recon_max_age_s`, `leg_skew_s`, ladder dwell per rung, order-meter and OER limits, the widening hold, and so on). Each key declares its safe direction |
| Lifetime | `expires_at`; hash of the previous version; the owner's signature |

Rules:

- A new version without a fresh owner signature is allowed only through listed
  **tighten operations**: remove an element from a set; lower a numeric cap; shorten
  the expiry; narrow a DTE band or a window; move a policy key in its declared safe
  direction. The Validator checks the operation list, not a diff heuristic.
- A widening version needs a fresh owner signature and waits out the hold (§15 point 7).
- Expiry sets the affected strategy to REDUCING. Exits continue under the expired
  mandate's exit rules.
- Its signature is verified by the process that acts on it: the Validator for scope and
  envelope; the Executor for the hard-caps section (G39).
- `cost_drag_ratio` is set to 0.5 by D41. The widening hold defaults to 10 minutes
  (OD-63).

### 4.12 Ticket

An Ed25519 signature by the binding's key over the hash of:

- account, venue, binding;
- every leg's contract identity, ratio, side and position intent;
- quantity, the net limit and the worst acceptable price (from a VenueQuote);
- time in force;
- strategy instance, Proposal hash, Snapshot hash, Verdict hash, mandate version;
- in APPROVE_EACH and for `origin=owner`: the ApprovalRequest hash and the signing
  credential id;
- `expires_at` (120 s, OD-08) and a nonce.

Rules:

- Single use. The nonce is consumed in the same database transaction that reserves the
  journal entry and checks the sender epoch.
- Expiry is compared with the database clock, never a container clock.
- In APPROVE_EACH and for `origin=owner` the Executor re-verifies the owner's signature
  bound into the ticket, and refuses such a ticket without it
  (`APPROVAL_SIGNATURE_MISSING`).
- Each binding has its own key. An Executor trusts only its own binding's public key.

### 4.13 Ledger record

Append-only. Each record hashes the one before it.

| Field | Content |
| --- | --- |
| `seq`, `prev_hash`, `record_hash` | The chain |
| `type`, `schema_version` | What the record is |
| `payload` | Non-vendor content |
| `payload_refs[]` | `{sha256, licence}` for every vendor-licensed byte string, which lives in `vendor_blob` (G43), not in the ledger |
| `written_at` | Database clock |

The ledger holds every object in this section, fills, settlements, trigger holds and
clears, trading-state changes, ladder moves, mandate versions, owner commands with what
the acting process verified, device-registry changes, release promotions, licence
register changes, purges, and a reference to every model call. A model call record
carries the vendor, the pinned and the served model id, request and response hashes,
the measured cost and the `retention_class` (OD-51).

The chain verifies with referenced blobs absent. A daily Merkle root is computed from
Step 6a; the RFC 3161 timestamp over it is added in Step 13d3 (OD-19).

### 4.14 Device registry entry

Hash-chained, held in a small database `granivan_authority` that only the `registrar`
role may write.

| Field | Content |
| --- | --- |
| `credential_id` | Opaque id |
| `kind` | `passkey` (WebAuthn, may be synced through the owner's Apple ID) or `secure_enclave_p256` |
| `public_key` | Public half |
| `rp_id` | For a passkey: the tailnet HTTPS host name (UI-28) |
| `enrolled_by` | An enrolled credential id, or `console` |
| `enrolled_at`, `effective_at`, `revoked_at` | Lifecycle; `effective_at` is after the hold |
| `prev_hash`, `entry_hash` | The chain |

Every change is a ledger record and a PUSH to every other enrolled credential's device.

### 4.15 Release manifest

| Field | Content |
| --- | --- |
| Images | The digest of every process on the live path: `validator-live`, `validator-review-live`, `executor-live`, the live order and read services, `ibgw-live`, `ibgw-read`, `worker-live` |
| Source | Git commit, CI run id |
| Schema | Migration ids, schema version, and the schema range the manifest accepts |
| Change summary | Which soak-frozen components changed (G42) |
| Paper evidence | The dwell record (D47): 5 trading days on paper, zero reconciliation breaks; or the `tighten_only` flag, which skips the dwell |
| Lineage | Hash of the previous promoted manifest |
| Promotion | The owner's signature over the manifest hash, verified by the updater; effective after the hold |

Rollback is the same signed command naming an earlier manifest. A rollback target must
have run against the current schema.

### 4.16 Owner command

The desk appends a command's canonical bytes and, for widening, the owner's assertion
to `owner_command`. DESK only carries bytes. The acting process verifies, applies, and
writes to the ledger what it verified. The desk shows the verified object read back
from the acting process, never its own copy. Classes and verifiers are in §9.3 and §15.

## 5. The two ladders, and trading state

### 5.1 Execution: binding and authority

Each (venue, strategy) pair has two stored fields.

| Field | Values | Meaning |
| --- | --- | --- |
| `binding` | `PAPER`, `LIVE` | Which stack (§3.1) runs it |
| `authority` | `DISABLED` → `DRY_RUN` → `APPROVE_EACH` → `AUTOMATIC` | How far the stack may act |

- `DRY_RUN` runs the whole cycle and builds the order, but constructs no sender.
- `APPROVE_EACH` needs the owner's signed ApprovalRequest (§4.10) for each entry. Exits
  do not wait for the owner. APPROVE_EACH on PAPER is a real state, and the soak
  exercises it (G42).
- `AUTOMATIC` acts inside the signed Mandate (D25). On LIVE, the move from APPROVE_EACH
  to AUTOMATIC follows OD-38.
- `LIVE` needs: a promoted release manifest (G31); the soak evidence (G42); the D47
  dwell for a later manifest; and an edge verdict from Step 3g that is not `NEGATIVE`
  (D42).
- An edge verdict of `NO_EVIDENCE` allows only a **measurement stage**: LIVE at one lot
  under the Mandate's loss budget. When the budget's loss or round-trip count is used
  up, the binding drops to `PAPER` automatically. The Validator refuses an entry that
  could exceed the remaining budget, and the Executor's hard caps enforce it again.
- A move from PAPER to LIVE stores authority at most `APPROVE_EACH`.

Authority widens one rung at a time, with a dwell (policy key) before the next widen.
A widening move of either field is an owner command, signed, verified by the Executor
and held (§15). Narrowing is instant and needs only a session. A stored value the code
does not recognise reads as `DISABLED`, and an unrecognised binding as `PAPER`. A
source constant caps each field as a brake.

**Brakes and the soak (OD-65).** The first live promotion runs the exact digests the
soak covered (G42, D47), so no source constant can change between the final soak
segment and Step 13b. Step 8f3 therefore raises the brakes to their stage-1 values
(LIVE at most `APPROVE_EACH`; owner orders allowed on LIVE) before the final segment
starts. From then on, three things hold LIVE at `DISABLED` until the first promotion,
each one checked by code that was itself soaked:

1. the stored authority, which only an owner-signed, held ladder move can raise;
2. the manifest check: a live process whose digest is outside a promoted manifest does
   not start (`MANIFEST_NOT_PROMOTED`, G31);
3. the go record: `executor-live` refuses a LIVE ladder move above `DISABLED` unless a
   verified, owner-signed `GO_NO_GO` record with result GO names the running manifest
   (`GO_RECORD_MISSING`).

A brake for a later product (the wheel, 0DTE, a second venue) stays a source constant,
and raising it is a new release with its own dwell (D47).

### 5.2 Model authority

Per slot (layer, system, question): `OFF` → `SHADOW` → `VETO` → `SELECT`.

| Rung | Effect |
| --- | --- |
| `SHADOW` | The answer is recorded and scored and changes nothing. An outage is a missing answer, scored as the fallback; trading continues by rules (D43) |
| `VETO` | The answer can block an entry. It can never cause one. System 1 stops here (D9). The Validator's reviewer stops here |
| `SELECT` tier A | The model's candidate choice replaces the rules twin's, only while the execution authority is `APPROVE_EACH`, so the owner approves each pick (D44) |
| `SELECT` tier B | The same at `AUTOMATIC` (D44). Refused by a source constant until OA-13 C1 is answered or the owner signs `AUP_READING_ACCEPTED` (OD-61) |

- Only the Analyzer's System 2 can reach SELECT. If execution authority widens to
  AUTOMATIC while a slot holds tier A, its choice is not used and the rules twin's
  choice goes forward until tier B is granted.
- No slot is created above SHADOW (G46), the Validator's reviewer and the execution
  supervisor included.
- Promotion is judged only on the fixed review dates in the pre-registration (Step 6f;
  §19). Each promotion is a widening owner command, verified by the Validator signer
  and held.
- Demotion is continuous (§19). It is automatic, without a test, on a model pin change,
  a served model that differs from the pin, a non-poolable cohort boundary, or the
  calibration gate failing on two consecutive review dates.
- Only a slot that holds VETO or SELECT can stop entries by its outage (D43).

### 5.3 Trading state

Trading state is stored per account and binding, sticky across restarts.

| State | Meaning | Who sets it |
| --- | --- | --- |
| `ACTIVE` | Normal | an owner-signed lift |
| `REDUCING` | No new risk. Exits continue | every automatic trigger; the owner (one tap); `AWAY` |
| `HALTED` | Nothing is sent except cancels of entry orders, owner-signed closes and FLATTEN | **only the owner**: one tap with a session, the sentinel file (OD-07), or the host-console command `granivan halt` |
| `FROZEN` (per structure) | Automatic actions on that structure stop | the triggers listed in §5.5 |
| `SEND_BLOCKED` | Not stored. A precondition: while the journal or the trading state cannot be read and written, the Executor sends nothing at all and pages | the Executor, by its own check before every send |

- State that cannot be read reads as `HALTED`.
- D36's word HALT names REDUCING. HALTED is the owner's state only.
- Triggers are held separately. The state is the highest one held, where
  ACTIVE < REDUCING < HALTED.
- Entering REDUCING or HALTED cancels every working **entry** order in its scope.
  Resting exits stay at the broker.
- The sentinel only narrows. Its presence sets HALTED; its absence means nothing. It
  lives in a host directory mounted read-only into the Executors only.
- One scheduled job may set HALTED: the daily HALT drill (Step 4e). It runs on a paper
  drill account that holds no strategy (OA-26), never on an account a stack trades,
  and lifts its own HALT when the drill has recorded its result.

### 5.4 What each state allows

| Action | ACTIVE | REDUCING | HALTED | FROZEN structure | SEND_BLOCKED |
| --- | --- | --- | --- | --- | --- |
| New entries (rules, model or owner origin) | yes | no | no | n/a | no |
| Automatic exits (loss, time, expiry rules) | yes | yes | no | no, on that structure | no |
| Resting profit-take at the broker | rests; an exit may modify it in place | same | rests untouched | rests untouched | rests |
| Reconciler places a missing profit-take | yes | yes | no | no | no |
| Cancel a working entry order | yes | yes | yes | yes | no |
| Owner-signed close of a structure | yes | yes | yes | yes, after the owner has seen broker against journal | no; use the broker's app |
| FLATTEN (signed, second confirmation) | yes | yes | yes | yes | no |

### 5.5 Triggers

Every automatic trigger sets REDUCING, plus FROZEN where listed. Lifting REDUCING or
HALTED, and unfreezing, needs a fresh owner signature with a reason, verified by the
Executor (G40), except where the table says the trigger lifts itself. A trigger that
lifts itself is still cleared by a role that §3.4 lets clear one, never by `worker`,
which may set a hold but never clear one (OD-88).

| Trigger | Detected by | Sets | Scope | Lifts |
| --- | --- | --- | --- | --- |
| Envelope limit breached by the account's actual state: daily loss (OD-53), 10% drawdown from peak, open risk or structure count as reconciled. A Proposal refused because it would breach a limit is only a refusal and sets nothing | validator signer, reconciler | REDUCING | account | signed |
| Stale or unavailable decision data; feed outage (as built Step 1g: code `DATA_STALE`, an account row, held when a cycle is refused `SNAPSHOT_INPUT_MISSING` at the records or market-data stage) | worker | REDUCING. Exits price from the VenueQuote (G11) | account or venue | signed |
| Outage of a slot at VETO or SELECT (D22, D43) | worker, validator-review | REDUCING | account | **itself**, when the canary passes and no other trigger is held |
| Reconciliation break, including an order at the broker that the journal does not know (`untracked_orders`, §6.4.6) (as built Step 1e2: code `RECONCILIATION_BREAK`, an account row and a row per structure; the break recorded in `reconciler_finding`) | reconciler | REDUCING; FROZEN on the structures it touches or whose contracts it names; every structure at that venue FROZEN if attribution fails; PAGE | account | signed; `ADOPT_POSITION` is a separate signed command |
| UNKNOWN order (as built Step 1e: code `ORDER_OUTCOME_UNKNOWN`, an account row and a structure row, held in the transaction that moves the order to UNKNOWN) | executor | REDUCING (scope per OD-06); FROZEN on its structure | account | when reconciled, then signed |
| Broker event: assignment, exercise, expiry activity, auto-liquidation, an administrative order (as built Step 1e2: code `BROKER_EVENT`, recorded once with its activity id; an activity that posts after the position changed, AL-16, is recorded as the explanation of the held break and lifts nothing) | reconciler | REDUCING; FROZEN on that structure; PAGE | account | signed |
| Ledger unwritable while the journal is writable (as built Step 1e: the Executor holds code `LEDGER_UNWRITABLE`) | any writer | REDUCING. Exits continue; their records are spooled and sealed on recovery | account | signed |
| Journal or trading state unwritable or unreadable (as built Step 1e: a flag in the Executor's process, not a row, since the table it would go in is the one that failed) | executor | SEND_BLOCKED | binding | clears when both read and write |
| Clock skew above 1 s in any container (as built Step 1g: code `CLOCK_SKEW`, an account row, held by the Executor's check at start and every `clock_skew.interval_s` against `clock_skew.ntp_host`; the worker and the Validator do not run the check yet) | each process | REDUCING | account | signed |
| IBKR username without a session, or a gateway down, outside the scheduled restart window | executor, worker | REDUCING | venue | signed |
| Weekly IBKR login not done by the OD-11 deadline (default 19:45 ET on Sunday, 30 minutes before XSP Global Trading Hours open, MK-8) | worker | REDUCING; PAGE | venue | signed |
| A broker refuses a credential (HTTP 401 or 403, or a login refused) | the service that holds the credential, through its Executor or the worker | REDUCING; PAGE | venue | signed |
| The Mandate in force does not hash to its signed version (`POLICY_DRIFT`) | validator signer, executor | REDUCING | account | signed |
| Session table not covering today, or disagreeing with the broker's own hours | worker | REDUCING (`CALENDAR_NOT_COVERED`) | account | signed |
| Disk at 80% | heartbeat | REDUCING (at 90%: PAGE; a failed journal write then gives SEND_BLOCKED) | host | signed |
| Mandate expired | validator signer | REDUCING | strategy | a new signed Mandate |
| Executor hard cap disagrees with a signed ticket (as built Step 1e: code `HARD_CAP_EXCEEDED`) | executor | REDUCING; PAGE | account | signed |
| `AWAY(from, to)` owner command | owner | REDUCING, no ApprovalRequests issued | account | at `to`; leaving early is signed |
| Measurement-stage loss budget used up (D42) | validator signer, executor | binding → PAPER | strategy | a new signed Mandate and ladder move |

A missing heartbeat is not a row: when the host is down nothing can write a trigger,
and the external service pages (§18.1). A step that adds a trigger adds its row to this
table in the same pull request (Phases 16, 17 and 18 do).

### 5.6 No failover

When the Mac or its database is down, granivan sends nothing. The broker's own app is
the exit channel; the runbook (Step 7f2) says how to close a structure by hand as a
combination in each broker's app. A resting profit-take stays at the broker (D38).

## 6. The layers in detail

Each layer has its own library shelf, a System 1 slot and a System 2 slot. What a slot
may do is capped per layer. Every slot starts at SHADOW or OFF (G46).

| Layer | Library shelf | System 1 (Jev: typed `choice`, `noul`, `score`) | System 2 (Claude, tier per D26) | Highest authority |
| --- | --- | --- | --- | --- |
| Observer | Vendor data documentation, calendar and settlement notes, the owner's notes on sources | Is this headline a risk event for this underlying? Is this reading anomalous? | Haiku 5.5 reduces untrusted news to typed fields | Flags and routing only |
| Analyzer | Trading books, papers, the owner's playbook | Regime class, only as a next-5-trading-day realised-volatility bucket; setup quality, only from text or bucketed facts (G47) | Opus 5.5 picks a candidate id and cites its evidence | `SELECT` tier A, then tier B, inside the Mandate |
| Validator | Broker and exchange rulebooks as owner-reviewed rules; the owner's risk rules | Veto questions on text-derived facts in the snapshot (risk-event flags) only | A different model (Sonnet 5.5) reviews independently and never sees the Analyzer's rationale. Starts at SHADOW; reaches VETO only through the veto test (§19) | `VETO` |
| Executor | Broker API and order-handling documents, compiled into reviewed code and configuration. No runtime retrieval | Supervisor only: should this working entry be cancelled? | Supervisor only: post-trade execution review | Cancel an unfilled entry; request REDUCING |
| Recorder | Accounting and tax rules, the journal taxonomy, the owner's review notes | Outcome tags; lesson routing | Opus 5.5, nightly through the Batch API: journal narrative, proposed lessons | Nothing changes behaviour without the owner |

A System 1 question takes only text, or facts that code has already bucketed into named
categories. A question whose answer code can compute is refused by the question
registry (G47).

### 6.1 Observer

Collectors call vendor SDKs from code, page to completion under one as-of time, and
store the raw response in `vendor_blob` under its licence class. Decision data never
passes through a third-party MCP server. The decision snapshot is built from non-IBKR
feeds:

| Period | Feed | Note |
| --- | --- | --- |
| Phase 1 | Alpaca free plan, through a free account used for market data only (OD-98) | `plumbing_only=true`; paper only (AL-25, G16); the venue is IBKR paper (OD-97) |
| From Step 2a | Alpaca Algo Trader Plus (OPRA, includes index options; DV-10) | unless OA-6 and the licence register clear ThetaData real time first (OD-13) |

News is untrusted text. It enters through the collector as typed flags; raw text is
`local_only`. It reaches a model only inside a fenced envelope, and only typed fields
come out (G21). The collector also sets FOMC, CPI and jobs-report blackout flags
(OD-31).

### 6.2 Analyzer

A strategy is a versioned, pure function from a Snapshot to a CandidateSet, plus a
rules-only selection rule and exit rules. Its version hash covers code, parameters,
prompts, model ids and the library snapshot.

- Library snapshot, prompts and lessons are frozen per cohort. Uploads, prompt edits
  and approved lessons enter a staging snapshot that becomes active for the trading
  models only on the first trading day of each quarter (D51). Desk search and reading
  see uploads at once.
- A model's prompt never contains the rules twin's choice.
- Candidates are shown to a model in an order shuffled by a keyed HMAC of the snapshot
  hash. The order is recorded with the call.
- Quantity is computed by code from the envelope. A model never sees a quantity, NLV or
  P&L figure (OD-59 default); size appears at most as one of three buckets (`small`,
  `medium`, `at_limit`) and never with a money maximum loss.

### 6.3 Validator

The signer runs every check every time and records every failure with its reason code
(G13). Its arithmetic is its own TypeScript; it never calls `quant` (G14). Local margin
arithmetic is a pre-filter; the broker's preview decides (G9).

**Broker re-read.** Before the envelope check, the signer re-reads from the broker, from
its own zone: the account values it sizes from (NLV, buying power), positions, open
orders, and a VenueQuote for every leg. Limits are computed from these reads, never from
the snapshot. Any position, order or leg difference from the snapshot, or an NLV
difference above 0.5%, refuses with `SNAPSHOT_DISAGREES_WITH_BROKER`. A failed broker
read refuses with `BROKER_READ_FAILED`.

**Order of checks:** schema; licence of every field used; decision grade; broker
re-read; structure arithmetic recomputed from the legs; defined risk; Mandate (scope,
expiry, D42 edge verdict and loss budget); envelope with in-flight reservations (D34,
D37, daily loss per OD-53, FX conversion recorded); market-data fitness; feed agreement;
cost drag; leg overlap; order meters; calendar and expiry rules; broker preview (IBKR
WhatIf on the whole combination, asked through `ibkr-read-<b>`, IB-15; that WhatIf
works for a BAG is unverified and is probed in Step 5c2, and until then
`PREVIEW_UNAVAILABLE` refuses; whether it works on the read-only live username is
OD-66; the documented Alpaca rule, OD-14); review
verdicts at their slot authority; trading state; then `SIGN`, `ASK_OWNER` or `REFUSE`.

**Thresholds named by rule:**

| Rule | Refuses when |
| --- | --- |
| `COST_DRAG` (D41) | `cost_round_trip` + 2 × `half_spread_at_entry` > `cost_drag_ratio` × mid credit. `cost_round_trip` is every commission and fee of every leg, to open and to close, from the fee table (an unknown fee counts at its upper bound). `half_spread_at_entry` is half the combination's natural width and stands for expected slippage, once on the way in and once on the way out. Mid credit is the combination mid at entry. `cost_drag_ratio` is a Mandate policy key, 0.5 at first. This is the one definition; D41's words "total costs both ways" mean this sum |
| `FEED_DISAGREE` | \|snapshot combination mid − VenueQuote combination mid\| > max(2 ticks, 0.25 × VenueQuote natural width) |
| `LEG_OVERLAP` | any leg's contract appears in an open structure or a working order, in either direction |
| `ORDER_METER_LIMIT` | every submitted option order and every replace counts one, per venue and in total; the calendar-month daily average would reach the limit (policy key; starts at 100) (OA-12, AL-20, MK-20) |
| `OER_LIMIT` | actions ÷ max(executions, 1), per day and rolling 20 days, would reach the limit (policy key; starts at 15) (IB-17) |
| `EXPIRY_TOO_NEAR` | an XSP structure would open with expiry inside the next 7 trading days |
| `DATA_NOT_DECISION_GRADE` | the snapshot is not decision-grade, or is `plumbing_only`, and the binding is LIVE (G16) |

Entry repricing is bounded: at most 3 reprices per window by modify, and at most one
entry attempt per window per strategy instance (policy keys; `ENTRY_ATTEMPT_LIMIT`).
Greek limits run in shadow (OD-05). The preview's margin is compared with the computed
one inside a venue-rule tolerance (a policy key), because IBKR's house requirement is
above the exchange formula (IB-5, IB-6).

#### 6.3.1 Refusal codes

One table for every refusal the Validator signer and the Executor raise. A code is
stable once written; a new refusal gets a new code. A step that adds a code adds its
row here in the same pull request. Codes of tools that are not on the order path (the
dataset builder, the report scanner, the backtest entry point's start-up refusals)
live in that tool's own document, not here. A ledger row's "the sealing APIs", "the spool
reader", "the spool writer", "the sealer" and "the verifier" name both languages' clients:
`packages/ledger` and its Python twin in `py/core` raise the same codes (Step 0d2).

| Code | Raised by | Meaning |
| --- | --- | --- |
| `SCHEMA_INVALID` | validator, executor | An object fails its schema |
| `LICENCE_NOT_CLEARED` | validator, model-read, every export path | A field's licence class has no register row clearing this use (§16) |
| `DATA_NOT_DECISION_GRADE` | validator, executor | Not decision-grade or `plumbing_only` at LIVE |
| `BROKER_READ_FAILED` | validator | The broker re-read did not complete |
| `SNAPSHOT_DISAGREES_WITH_BROKER` | validator | Position, order or leg difference, or NLV difference above 0.5% |
| `SNAPSHOT_STALE` | validator | The snapshot's `as_of` is further from the evaluation clock than `snapshot_max_age_s` (Step 1d) |
| `QUOTE_MISSING` | validator | ibkr-read's quote answer does not hold each leg exactly once in USD; recorded as the re-read's code under `BROKER_READ_FAILED` (Step 1d) |
| `IBKR_CONTRACT_ID_ABSENT` | validator | ibkr-read's `resolve_contracts` did not give each leg its own IBKR conId (a leg missing, out of order, with other terms or without a conId), so the leg cannot be quoted; recorded as the re-read's code under `BROKER_READ_FAILED` (Step 1d; the lookup since the owner's ruling of 2026-12-22) |
| `NOT_DEFINED_RISK` | validator, executor | A short leg is not covered by a long leg of the same right and expiry |
| `ARITHMETIC_MISMATCH` | validator | A proposer-stated number differs from the recomputed one |
| `NOT_IN_MANDATE` | validator | Strategy, underlying, structure, DTE, venue, binding or window outside the Mandate |
| `MANDATE_EXPIRED` | validator | The Mandate has expired |
| `EDGE_NEGATIVE` | validator | The D42 verdict is `NEGATIVE` and the binding is LIVE |
| `LOSS_BUDGET_EXHAUSTED` | validator, executor | The measurement-stage budget cannot cover this entry's maximum loss or round trip |
| `ENVELOPE_PER_TRADE` | validator | Maximum loss above 0.5% of NLV and outside the D37 one-lot floor |
| `ENVELOPE_DAILY_LOSS` | validator | Daily loss limit reached (OD-53) |
| `ENVELOPE_OPEN_RISK` | validator | Total open risk would exceed 6% of NLV, in-flight reservations included |
| `ENVELOPE_DRAWDOWN` | validator | 10% drawdown from peak reached |
| `ENVELOPE_STRUCTURE_COUNT` | validator | Four structures already open or reserved |
| `USD_CASH_SHORT` | validator | Not enough USD cash for the order; also pages |
| `QUOTE_STALE` | validator, executor | A VenueQuote is older than its policy age |
| `SPREAD_TOO_WIDE` | validator | Combination natural width above its policy limit |
| `LIMIT_OUTSIDE_BAND` | validator, executor | The limit is outside the band around the VenueQuote; for the executor, the limit derived from a fresh VenueQuote is outside the ticket's net limit or worst acceptable price |
| `FEED_DISAGREE` | validator | See the threshold table |
| `COST_DRAG` | validator | See the threshold table |
| `LEG_OVERLAP` | validator | See the threshold table |
| `ORDER_METER_LIMIT` | validator, executor | See the threshold table. The Executor counts again before each send and each replace (Step 5e) |
| `OER_LIMIT` | validator, executor | See the threshold table |
| `CALENDAR_NOT_COVERED` | validator, worker | The session table does not cover today |
| `OUTSIDE_WINDOW` | validator | Not inside an entry window on the session table |
| `EVENT_BLACKOUT` | validator | Inside a FOMC, CPI or jobs-report blackout (OD-31) |
| `EXPIRY_TOO_NEAR` | validator | See the threshold table |
| `PREVIEW_REFUSED` | validator | The broker preview rejects or shows a margin or commission above the computed one |
| `PREVIEW_UNAVAILABLE` | validator | The broker preview did not answer |
| `MODEL_VETO` | validator | A slot at VETO vetoed; names the slot |
| `REVIEW_ABSENT` | validator | A slot at VETO gave no answer; fails closed for entries |
| `TRADING_STATE_FORBIDS` | validator, executor | §5.4 does not allow this action now |
| `APPROVAL_STALE` | validator | After a signature, the candidate changed or the fresh price is outside the bound |
| `APPROVAL_SIGNATURE_INVALID` | validator, executor | The owner's assertion does not verify, or names a revoked credential |
| `APPROVAL_SIGNATURE_MISSING` | executor | An APPROVE_EACH or `origin=owner` ticket without its bound signature |
| `TICKET_INVALID` | executor | Signature does not verify under this binding's key |
| `TICKET_KEY_INVALID` | validator, executor | The ticket signing key or public key file is not one Ed25519 key in PEM; its readiness check fails and nothing is signed (Step 1d) |
| `TICKET_PUBLIC_KEY_ABSENT` | executor | The ticket public key file is absent, unreadable or not mode 0400; the Executor's readiness check fails (Step 1d) |
| `TICKET_EXPIRED` | executor | Expired by the database clock |
| `NONCE_USED` | executor | The ticket's nonce was consumed before |
| `LEASE_NOT_HELD` | executor | The sender epoch does not match the lease (§6.4.1) |
| `HARD_CAP_EXCEEDED` | executor | A Mandate hard cap disagrees with the ticket; also sets REDUCING and pages |
| `MANIFEST_NOT_PROMOTED` | executor, every live process at start | A running live-path digest is outside the promoted manifest (G31) |
| `SCHEMA_OUT_OF_RANGE` | executor | The database schema is outside the manifest's accepted range |
| `GATEWAY_RESTART_WINDOW` | executor, ibkr-orders | Inside the 10 minutes before the scheduled daily Gateway restart. ibkr-orders refuses every place, cancel and replace with it before anything reaches the gateway, in the daily restart window of ibkr-read's configuration (Step 1b0); nothing was sent (Step 1b2) |
| `SEND_BLOCKED` | executor | The journal or the trading state cannot be read and written |
| `EXIT_RECON_STALE` | executor | The structure was not broker-reconciled within `exit_recon_max_age_s` |
| `EXIT_STRUCTURE_FROZEN` | executor | The structure is FROZEN |
| `EXIT_STRUCTURE_UNKNOWN` | executor | The structure or its entry is UNKNOWN |
| `EXIT_LEGS_MISMATCH` | executor | The exit's legs or ratio are not exactly the reconciled open legs |
| `EXIT_QUANTITY_EXCEEDS_OPEN` | executor | Quantity above the reconciled open quantity minus every working close |
| `EXIT_PRICE_OUTSIDE_POLICY` | executor | Not a limit inside the exit price policy |
| `EXIT_NO_VENUE_QUOTE` | executor | No fresh VenueQuote; nothing sent, PAGE, the profit-take stays |
| `EXIT_WORKING_EXIT_EXISTS` | executor | Another exit is working on the structure and cannot be modified or confirmed cancelled (G38) |
| `POLICY_KEY_MISSING` | validator | A policy key an entry check reads is absent from the Mandate (G12). Entries only: an exit whose key is missing uses the key's built-in safe value and pages (G11) |
| `POLICY_DRIFT` | validator, executor | The Mandate in force does not hash to its signed version; also sets REDUCING (§5.5) |
| `MANDATE_PAUSED` | validator | A quantitative Mandate bound is reached that only a new signed Mandate can reopen |
| `CONTRACT_LIMIT` | validator | The contract count would exceed its Mandate cap |
| `PREMIUM_CAP` | validator | Premium at risk would exceed its Mandate cap |
| `CONCENTRATION_LIMIT` | validator | Too much open risk in one expiry or one underlying |
| `ACCOUNT_BELOW_FLOOR` | validator | Net liquidation value is below the stage's smallest account value (OD-47) |
| `ENTRY_ATTEMPT_LIMIT` | validator | One entry attempt was already made in this window for this strategy instance |
| `MARKET_HALT` | validator | A market-wide or product halt is in force, or ended less than the blackout tail ago (Step 2e) |
| `OWNER_ORDER_NOT_ALLOWED` | worker, validator | An owner order for a binding or an authority rung that does not take one (§9.4) |
| `GO_RECORD_MISSING` | executor | A LIVE ladder move above DISABLED without a verified GO record for the running manifest (§5.1) |
| `WRONG_ACCOUNT` | executor | The broker session reports an account other than the binding's (Step 5f). Refuses every send, exits included, and pages |
| `LEG_CONTRACT_MISMATCH` | executor | A leg's contract details at the broker differ from the ticket's (Step 5c) |
| `LEDGER_PAYLOAD_SECRET` | every ledger writer | A ledger payload matched the egress scanner; the record is refused, never written redacted |
| `APPEND_ONLY_VIOLATION` | the database, to every writer | UPDATE, DELETE or TRUNCATE on an append-only table, for every role, its owner included (Step 0c; SQLSTATE 23001) |
| `ACCOUNT_BINDING_MISMATCH` | the database, to every writer | An account row whose binding differs from the database's `database_binding` (Step 0c; 23514) |
| `ACCOUNT_ID_NOT_GENERATED` | the database, to every writer | An account insert that supplies `account_id`; the database draws it (Step 0c; 23514) |
| `ACCOUNT_ID_IMMUTABLE` | the database, to every writer | An update that changes `account_id` (Step 0c; 23514) |
| `DATABASE_BINDING_UNKNOWN` | a migration | The migrating role is not a migrator, or the database name does not match its binding (Step 0c; P0001) |
| `LIVE_MIGRATION_NOT_ALLOWED` | the migrate command (run by the updater on the live path) | `--binding live` without the explicit flag; Step 7d replaces the flag with the promoted-manifest check (Step 0c) |
| `LEDGER_LOCK_TIMEOUT` | `ledger_append` callers (55P03) | The chain lock was not acquired within the configured lock timeout; a sealer records it as a failed seal attempt and retries (Step 0d) |
| `LEDGER_LICENCE_UNKNOWN` | `ledger_append`, the sealing APIs, the `vendor_blob` store | A licence class outside the closed enum of §16 (Step 0d) |
| `LEDGER_PAYLOAD_NOT_CANONICAL` | the sealing APIs, the spool reader, the verifier | Payload or refs text is not canonical JSON, or a record type's schema changed it (Step 0d) |
| `LEDGER_PAYLOAD_INVALID` | `ledger_append` (22023) | The payload is not a JSON object (Step 0d) |
| `LEDGER_PAYLOAD_REFS_INVALID` | `ledger_append` (22023) | `payload_refs` is not an array of `{licence, sha256}` (Step 0d) |
| `LEDGER_PAYLOAD_SCHEMA_INVALID` | the sealing APIs | The record type's schema refused the payload; the message names issue paths, never values (Step 0d) |
| `LEDGER_TYPE_UNKNOWN` | the sealing APIs, the spool reader | `(type, schema_version)` is not registered (Step 0d) |
| `LEDGER_CHAIN_UNKNOWN` | `ledger_append` (22023) | `chain_id` is neither `system` nor an account of this database (Step 0d) |
| `LEDGER_CLOCK_REGRESSION` | `ledger_append` (22008) | The database clock is behind the chain's last `written_at`; a sealer retries, never halts (Step 0d) |
| `LEDGER_ISOLATION_INVALID` | `ledger_append` (25001) | Called outside READ COMMITTED (Step 0d) |
| `LEDGER_ARGUMENT_INVALID` | `ledger_append`, `ledger_status_write` (22023), the ledger package | A null, out-of-range or malformed argument (Step 0d) |
| `LEDGER_RECORD_TOO_LARGE` | the sealing APIs | The encoded spool line would exceed 1 MiB (Step 0d) |
| `LEDGER_SPOOL_UNWRITABLE` | the spool writer | The line could not be written or fsynced; it is not acknowledged, and the process's `ledger_status` rows read UNWRITABLE (Step 0d) |
| `LEDGER_SPOOL_CORRUPT` | the spool reader; `ledger_append` (a repeated `spool_id` with other content, 23505) | A damaged spool line; the sealer stops at it and never skips it (Step 0d) |
| `LEDGER_SPOOL_BINDING_MISMATCH` | the spool reader, the sealer's start | A spool line or a database of the other binding; the sealer stops (Step 0d) |
| `LEDGER_SPOOL_NOT_OWNED` | the sealer | A spool file, line or owner lock that is not this process's (Step 0d) |
| `LEDGER_SPOOL_DIR_UNSAFE` | the spool writer, the sealer | The spool directory is a symlink, foreign-owned or group/other-accessible (Step 0d) |
| `LEDGER_SPOOL_LOCKED` | the spool writer, the sealer | A live process holds the spool directory (Step 0d) |
| `LEDGER_STATUS_NOT_OWNER` | `ledger_status_write` (42501) | A `ledger_status` row written by a role that did not create it; the sealer halts (Step 0d, OD-86) |
| `LEDGER_SEQ_GAP` | the verifier | A chain break: the next row's `seq` is not the expected one (Step 0d) |
| `LEDGER_PREV_HASH_MISMATCH` | the verifier | A chain break: `prev_hash` is not the previous row's `record_hash` (Step 0d) |
| `LEDGER_HASH_MISMATCH` | the verifier | A chain break: the recomputed record hash differs from the stored one (Step 0d) |
| `VENDOR_BLOB_IMMUTABLE` | the database, to every writer | UPDATE on a `vendor_blob` table; DELETE stays open for the purge of Step 6h (Step 0d; 23001) |
| `LIVE_NOT_ENABLED` | every live process at start | `LIVE_BINDING_ENABLED` is false; checked before any file is read. Step 7d removes the constant (OD-90) (Step 0e) |
| `BINDING_MISMATCH` | every process at start | The main's kind, the process name, the profile, the `binding` key or a configuration value disagree on the binding (Step 0e) |
| `DATABASE_BINDING_MISMATCH` | every process at start and in readyz | The database name is not `granivan_<binding>`, or the `database_binding` row names another binding, whatever the name (Step 0e) |
| `CONFIG_REFUSED` | every process at start | A missing, empty, unknown or invalid key; a connection string; a repeated secret value; a bad argument; a `PG*` variable set; a dev profile without `--dev` (Step 0e) |
| `SECRET_NOT_IN_ZONE` | every process at start | A secret file, name or path the process does not declare (Step 0e) |
| `SECRET_BINDING_MISMATCH` | every order-path process at start | A secret name or path that carries the other binding's token (Step 0e) |
| `SIGNING_KEY_ABSENT` | validator readyz | The ticket signing key file is absent (Step 0e); deploy/keys/ticket-keys.ts writes it (Step 1d) |
| `LEDGER_UNWRITABLE` | worker, validator and executor readyz | The process's own `ledger_status` row on `system` reads UNKNOWN or UNWRITABLE, or its sealer child exited (Step 0e, OD-86) |
| `DATABASE_UNREACHABLE` | every process at start and in readyz | The database did not answer within `connect_timeout_ms`, or the read failed (Step 0e) |
| `READY_CHECK_TIMEOUT` | readyz | A readiness check did not finish within `probe.check_timeout_ms` (Step 0e) |
| `SECRET_FILE_MODE` | every process at start and in readyz | A secret file's mode is not exactly 0400 (Step 0e) |
| `SECRET_FILE_INVALID` | every process at start and in readyz | A secret file is not a regular file, is empty or over 4096 bytes, or a password holds a NUL, CR or LF (Step 0e) |
| `BROKER_TOOL_UNCLASSIFIED` | every broker service and broker client at start | The remote lists a tool the broker tool classification table does not name; the server or client does not start (Step 1a) |
| `BROKER_TOOL_DRIFT` | every broker service and broker client at start | A tool's definition differs from its pin, or its pin is not APPROVED; a `readOnlyHint` flip is drift (Step 1a) |
| `BROKER_REQUEST_INVALID` | every broker service | The arguments fail the contract: any order type other than limit, a stop field, a leg whose ContractId lacks the serving broker's id, an unknown key (Step 1a) |
| `BROKER_CLIENT_ORDER_ID_REUSED` | every broker service | A place or replace names a client order id the broker has already seen (Step 1a) |
| `BROKER_ORDER_NOT_FOUND` | every broker service | No order carries the given client order id; never read as "not sent" without the journal's evidence rule (G8; Step 1a) |
| `BROKER_ORDER_REJECTED` | every broker service | The venue rejected the order; the broker's reason is kept as received (Step 1a) |
| `BROKER_CALL_FAILED` | every broker service and broker client | The broker did not answer, answered with an error the contract has no code for, or the call timed out; an outcome is not inferred from it (G7, G8; Step 1a). On a place, cancel or replace it means the write may have reached the broker: its outcome is unknown, never retried (Step 1b2) |
| `BROKER_RESPONSE_INVALID` | every broker client | A tool result fails the contract's output schema; the result is not used (Step 1a) |
| `REPLAY_CLOCK_UNREACHABLE` | start, dev profile only | The dev stack's replay clock service gave no reading at start; the process does not start on another clock (G3; Step 1a2) |
| `GATEWAY_NOT_STARTED` | ibkr-read, ibkr-orders, at start and on every reconnect | The IB Gateway health check found nothing listening on the gateway's API port: the gateway is not started. The service does not start, or the call fails; never a fallback to another gateway (Step 1b0). On an ibkr-orders write it means nothing was sent (Step 1b2) |
| `GATEWAY_UNHEALTHY` | ibkr-read, ibkr-orders, at start and on every reconnect | The gateway accepted the TCP connection, but the API handshake failed or `reqCurrentTime` did not answer within its deadline. The service does not start, or the call fails (Step 1b0). On an ibkr-orders write it means nothing was sent: the session was down, stopping, or the write was over its pacing budget (Step 1b2) |
| `SNAPSHOT_INPUT_MISSING` | worker | A required input of the snapshot is missing or empty where its source should have data (the reconciled records, the underlying quote, a chain slice the session table names): the cycle stops before any row exists, and nothing is defaulted to zero (G18; Step 1c) |
| `SESSION_NOT_OPEN` | worker | The session table covers today, but the cycle's as-of time is outside today's session (Step 1c) |
| `QUANT_CALL_FAILED` | worker | py/quant did not answer within the deadline, or the connection failed; the call is not repeated (G7; Step 1c) |
| `QUANT_RESPONSE_INVALID` | worker | py/quant's answer fails its one reader: its schema, its version, an echoed pin or snapshot id, a candidate or candidate-set id the worker recomputes, or a maximum loss the worker recomputes; nothing from it is used (Step 1c) |
| `QUANT_REQUEST_INVALID` | quant, to the worker | The request body is not canonical JSON or fails its schema (Step 1c) |
| `STRATEGY_PARAMETERS_INVALID` | worker, quant | The skeleton's parameter file is missing, not marked `skeleton_only`, fails its schema, or names a minimum credit below 0.02 (Step 1c) |
| `STRATEGY_VERSION_MISMATCH` | quant, to the worker | The strategy version or parameter-file hash the cycle pinned at admission is not the one quant loaded (Step 1c) |
| `SNAPSHOT_ID_MISMATCH` | quant, to the worker | The snapshot id in the request is not the content id quant computes from the snapshot it was sent (Step 1c) |
| `MODEL_SLOT_ABOVE_SHADOW` | worker, validator-review, at start | A model slot would be created above SHADOW (G46; Step 1c) |
| `CYCLE_RECORD_NOT_SEALED` | executor | The cycle record a ticket names is not sealed in the ledger, or its seal could not be read; nothing is reserved or sent. The record the ticket names is its sealed Proposal, found by its record hash on the account's chain (Step 1e); since Step 1f the `recorder.cycle` record is sealed in the same transaction, right after it, so the check holds for both (Step 1f) |
| `OUTCOME_RECORD_NOT_SEALED` | executor (the Recorder step) | The Executor could not seal its outcomes (journal events, ticket refusals, fills) as ledger records at the end of a pass; the rows wait unsealed and the next pass seals them. It pages once until a pass seals again and blocks no send and no exit (G11; Step 1f) |
| `JOURNAL_STATE_CONFLICT` | executor | A journal settle updated zero rows: the entry was not in the state the settle expected. It raises and the Executor stops sending; it is never only logged (Step 1e) |
| `JOURNAL_TRANSITION_INVALID` | the database, to the executor | A journal state change outside the one transition table, or an UPDATE of any other column of an `order_journal` row (Step 1e; 23514) |
| `HARD_CAPS_UNVERIFIED` | executor | The hard-caps file or its public key is missing, unreadable or malformed, or the signature does not verify; every entry is refused and pages, every exit continues (G11, G12; Step 1e) |
| `ORDER_OUTCOME_UNKNOWN` | executor | A send whose outcome is not known (no broker record carrying its client order id answered it): the journal row goes UNKNOWN, never retried and never aged out (G7); the account is REDUCING and its structure FROZEN by held triggers of this code (OD-06's default, `UNKNOWN_SCOPE`), and it pages (Step 1e) |
| `RECONCILIATION_BREAK` | executor (the Reconciler) | A reconciliation break: a contract whose broker net differs from the journalled fills and the explained broker events, a leg skew older than `leg_skew_s`, an execution of an order the journal says never filled, an attribution that fails, or an order at the broker the journal does not know (7a). The account is REDUCING and the structures it touches FROZEN (every structure at the venue when no structure can carry it, G10) by held triggers of this code; it pages; it lifts only by a signed command (Step 1e2) |
| `BROKER_EVENT` | executor (the Reconciler) | A typed broker event, recorded once with its activity id (the broker order id for an auto-liquidation or an administrative order): an assignment, exercise or expiry activity, an auto-liquidation or an administrative order. The account is REDUCING and the structures it touches FROZEN by held triggers of this code; it pages; it lifts only by a signed command; an exercise is never automated (Step 1e2) |
| `PROFIT_TAKE_MISSING` | executor (the Reconciler) | An OPEN structure without a working exit whose profit-take was not placed, recorded once with its reason (Step 1b2's facts missing, the entry still working, the structure FROZEN, the repair already spent, the entry price missing, the exit refused with its code); it pages the first time (G38; Step 1e2) |
| `ADOPT_POSITION_UNAVAILABLE` | executor | ADOPT_POSITION is an owner-signed command; since Step 1g the Executor verifies and records it, and refuses its effect with this code until the step that writes the adoption (the reconciled structure a broker position becomes) is built: no code path adopts a broker position, and an unexplained one stays FROZEN (G10; Step 1e2, Step 1g) |
| `AUTHORITY_DISABLED` | executor | The execution ladder of the ticket's venue and strategy reads DISABLED (nothing stored, a row whose owner signature does not verify, an unrecognised authority, another stack's binding, or the binding's source cap); the entry is refused and recorded, never sent. Exits are not gated (G11; Step 1g) |
| `AUTHORITY_DRY_RUN` | executor | The ladder reads DRY_RUN: the entry is checked and priced, its order is built and logged, and no sender is constructed (Step 1g) |
| `LADDER_MOVE_REFUSED` | executor | A signed ladder move that widens two rungs, widens before `ladder_widen_dwell_s` since the last stored move, widens above the binding's source cap, or names another stack's binding; recorded, nothing stored (Step 1g) |
| `OWNER_COMMAND_UNSIGNED` | executor | An owner command other than HALT without an owner signature the Executor verifies (schema, signature, binding, account, expiry at most five minutes after issue, an unused nonce); recorded and ignored, because only a narrowing acts without a signature (G39, G40; Step 1g) |
| `OWNER_COMMAND_REFUSED` | executor | A verified owner command whose effect cannot be applied: a lift of `ORDER_OUTCOME_UNKNOWN` while an UNKNOWN journal row is unresolved, a lift of `HALT` while the sentinel is present, or a lift or unfreeze that names nothing held; recorded, nothing cleared (G40; Step 1g) |
| `OWNER_CONTROL_UNREADABLE` | executor | The owner-control directory (the HALT sentinel and the signed command files) cannot be read; the pass reads HALTED and pages (OD-07, §5.3; Step 1g) |
| `DATA_STALE` | worker | A cycle refused for a missing or stale decision input at the records or market-data stage (`SNAPSHOT_INPUT_MISSING`); the account is REDUCING by a held trigger of this code, lifted only by a signed command (§5.5; Step 1g) |
| `CLOCK_SKEW` | executor | The process clock differs from the NTP reference by more than the policy's limit (1 s); the account is REDUCING by a held trigger of this code, lifted only by a signed command (§5.5, §17; Step 1g) |
| `CLOCK_REFERENCE_UNREACHABLE` | executor | The NTP reference did not answer within its deadline; logged and paged, nothing is held on it and nothing is retried before the next check (Step 1g) |
| `EXIT_OPEN_ON_EXPIRY_DAY` | worker | A structure is still open at a position check on its expiry day: it pages every 30 minutes (each check at :00 and :30 New York) until the structure is closed, and its EXPIRY_DAY ExitIntent is emitted (§6.4.5, IB-19, IB-9; Step 1g2) |
| `EXIT_RULE_NOT_COVERED` | worker | A time-exit rule cannot be placed: the session table does not cover the trading day before the expiry, or the ex-dividend table does not cover the days to the expiry; the rule is read as due now, its ExitIntent is emitted and it pages, never a guessed day (G3; Step 1g2) |

Codes reserved for later phases; each is added with its step: `MODEL_PICK_NOT_IN_CANDIDATESET`
(15c); `EXIT_SHAPE_NOT_PROVEN`, `ASSIGNMENT_MARGIN_SHORTFALL`, `WHEEL_SCOPE_UNDECIDED`
(16b2); `CROSS_VENUE_OVERLAP`, `VENUE_EVIDENCE_MISSING` (17a2, 17c2);
`LATENCY_PROBE_LIMIT` (18a2); `ACCOUNT_SCOPE_MISMATCH` (19H-review). The
measurement-stage refusal is `LOSS_BUDGET_EXHAUSTED`; an earlier outline called it
`STAGE_BUDGET_EXHAUSTED`, and that name is not used.

Non-refusal outcomes that use the same vocabulary: `NO_TRADE: OWNER_ABSENT` (an
ApprovalRequest expired unsigned), `NO_TRADE: NO_CANDIDATE`, `unsettleable: licence`,
`unreplayable: licence_purged`, `BLOB_ABSENT` (a `vendor_blob` read whose bytes are not
stored, G43; Step 0d).

### 6.4 Executor

The sender is deterministic and holds no model key. For an entry it reads a fresh
VenueQuote, derives the limit from it, and sends only if that limit is inside the
ticket's net limit and worst acceptable price; otherwise it sends nothing and records
`QUOTE_STALE` or `LIMIT_OUTSIDE_BAND`. It verifies, journals, sends one
combination order (an IBKR BAG, IB-12; an Alpaca `mleg`, AL-5; never legs), classifies
the send (`definitely_unsent`, `may_have_written`, `unknown`), supervises with a bounded
reprice budget that never widens past the ticket and never goes to market, places the
resting profit-take (D38), and reconciles on every connect, after every restart and on
a timer.

#### 6.4.1 Sender lease and epoch

- The sender holds a lease row (`venue`, `binding`, `holder`, `epoch`), taken by a
  conditional update on the database clock and renewed while it runs.
- Every journal reservation checks the epoch in the same transaction that consumes the
  nonce. A second Executor against the same database reserves nothing and sends
  nothing (`LEASE_NOT_HELD`).
- At IBKR each binding's order session uses one fixed configured `clientId`, so the
  Gateway refuses a second order connection with that id and orders stay modifiable
  across restarts. Reconciliation reads completed orders and executions on the master
  API client id. (The Gateway's behaviour on a duplicate `clientId` is unverified, to
  be probed in Step 5a.)
- Order services accept one client and drop a second.
- An update stops the old Executor and confirms it exited before starting the new one.
  The updater restarts live processes only outside entry windows ±10 minutes and only
  with no working entry order.

#### 6.4.2 Client order id

Format: `<binding>-<restore_epoch>-<uuidv7>`, for example `live-3-0190f4c2-…`. It is
minted and journalled before the send. It goes into Alpaca's `client_order_id` and
IBKR's `orderRef`. The restore epoch is raised by the restore procedure under an owner
signature, so an id can never collide with an order already at the broker after a
restore.

#### 6.4.3 Gateway restart window

IB Gateway restarts daily (MH-10). Its scheduled time is configuration. The Executor
sends nothing in the 10 minutes before it (`GATEWAY_RESTART_WINDOW`). The heartbeat's
trading-ready check excludes the window. A session lost outside it is a trigger (§5.5).

#### 6.4.4 Entry hard caps

Before an entry, the Executor checks from the owner-signed Mandate, whose signature it
verifies itself:

- the structure is defined-risk: every short leg is covered by a long leg of the same
  right and expiry;
- maximum loss recomputed from the legs is at most the Mandate's per-trade cap in money;
- quantity is at most the Mandate's maximum contracts;
- venue, account and binding equal its own;
- the underlying is in the universe;
- at a measurement stage, the loss budget covers the entry's maximum loss.

A disagreement with a signed ticket refuses (`HARD_CAP_EXCEEDED`), sets REDUCING and
pages.

#### 6.4.5 Exits

The Executor sends an ExitIntent only if every check passes:

1. the structure was broker-reconciled within `exit_recon_max_age_s` and is not FROZEN,
   not UNKNOWN, and its entry is not UNKNOWN;
2. the exit is one combination whose legs are exactly the reconciled open legs, ratio
   preserved, with close intent (Alpaca `position_intent` close; IBKR `openClose=C`);
3. quantity ≤ reconciled open quantity − every working close of the structure;
4. it is a limit inside the exit price policy, never a market order;
5. §5.4 allows it.

A failed check refuses with its `EXIT_*` code and pages. It never falls back to the
Validator. Exit quantity follows the reconciled fill, never the ticket.

**One working exit per structure (G38).**

- At IBKR a code exit modifies the resting profit-take in place.
- Where modify is unavailable, the Executor cancels and waits for the broker's cancel
  confirmation before it sends (G8).
- A cancel refused because the order filled ends the exit.
- At IBKR every exit order of a structure also shares one OCA group, as a second guard.
- Invariant: every open structure has exactly one working exit or a recorded reason.
  After a fill or a restart the reconciler places a missing profit-take through this
  same path.

**Exit price ladder.** Start at the combination mid from a fresh VenueQuote. Step one
tick toward the natural every `exit_step_s`. Reach the natural within `exit_max_min`.
Never pay more than the width to close a credit spread; never accept less than zero to
close a debit spread. With no fresh VenueQuote: no send, PAGE, the profit-take stays.
The entry rules "never flip credit to debit" and "minimum credit" never apply to exits.

**FLATTEN** uses the ladder with `exit_max_min` = 5. Its second confirmation may allow
natural + 2 ticks. Every exit sets `outsideRth=false` at IBKR. A broker-side
combination stop, if ever used, follows OD-58 (default: STP LMT only, decided on live
one-lot evidence; none until then).

**Expiry.** On the second trading day before an XSP structure's expiry, any structure
still open is escalated by the heartbeat: a PAGE every 30 minutes until it is closed or
acknowledged (§18). Exercise is never automated (OD-12).

#### 6.4.6 Reconciler

Reconciliation runs first at contract-net level, then attributes to structures. A leg
skew is `IN_FLIGHT` for `leg_skew_s` (policy key, starting at 10 s). Assignment,
exercise, expiry activity (AL-16), auto-liquidation and administrative orders are typed
broker events: each is reconciled as an explained change with its activity id and is a
trigger (§5.5). A position change with no such event is a break. A break is never
adopted except by the owner's signed `ADOPT_POSITION` (G10).

As built in Step 1e2 (`services/executor/src/reconciler.ts`, `contract-net.ts`): the
Reconciler runs inside the Executor's pass, under its lease, after a restart, after a
connect that follows a failed one, and every `recon_interval_s` on the database clock.
It reads positions twice and skips a run whose two reads differ; a read that fails pages
`BROKER_READ_FAILED` and holds nothing. In one transaction it keeps every execution once
(`order_execution`, since IBKR reports a day's executions only), compares contract-net,
attributes to structures, records each break and event once in `reconciler_finding` and
holds its triggers, records the fill beside each order (`order_fill`; a missing figure is
null), moves an UNKNOWN row RECONCILED_PRESENT only when exactly one broker record carries
its client order id, and writes `reconciliation` and, where the order service lists
`get_account`, `reconciled_state`. A journal it cannot read or write sets SEND_BLOCKED.
After the commit an OPEN structure without a working exit gets its profit-take through
the exit path, once (D38, G38), or a `PROFIT_TAKE_MISSING` reason; while Step 1b2's two
fact files are missing it records the reason and sends nothing. The order services that
do not list `get_activities` leave every position change a break.

### 6.5 Recorder

Sealing is a pipeline step, not a tool a model may call. Outcomes, labels and lessons
are new records, never edits. Settlement is a pure function that returns `settled`,
`immature`, `gap` or `unsettleable` with a reason.

- Settlement and outcome labels of traded structures come from `OWN` data (fills,
  cash-settlement amounts on broker statements) and `PUBLIC` data (the official SPX
  close ÷ 10 for XSP). The parity forward at 15:59 ET is checked against it; a
  difference above 0.05 index points marks the day unsettleable (OD-03).
- Counterfactual marks of untraded candidates come only from a source whose licence row
  clears evaluation. Otherwise the candidate is `unsettleable: licence`.
- Tax export uses `OWN` data only (Step 6d2). FX follows OD-39.
- A label or an evaluation target inherits the licence classes of every input used to
  compute it (G19).

As built in Step 1f (v0):

- **The cycle record.** The worker seals one `recorder.cycle` record per cycle in the
  cycle's claim transaction, whatever its outcome: `PROPOSED` and `NO_TRADE` right after
  the Proposal it names, `REFUSED` with its code and stage (the cycle's refusal codes,
  `CYCLE_REFUSAL_CODES`) and every input read up to there, in place of the rolled-back
  job of Step 1c (the job ends `refused-recorded` and pages with the code). It holds the
  cycle's instant, the strategy pin and entry window, the fee row and the reconciled
  records inline (`OWN`), and the session table (`PUBLIC`), each market-data answer, the
  snapshot and py/quant's answer (`ALPACA_MSA`) by hash in `payload_refs` only. The ticket
  names the Proposal, as in Step 1d; the Executor's sealed check of Step 1e is unchanged
  and the cycle record is sealed in the same transaction as the Proposal.
- **The Verdict's inputs.** The signer seals `validator.inputs` beside each Verdict: the
  broker re-read (`OWN`, inline), the VenueQuote by hash (`IBKR`, in `vendor_blob_ibkr`),
  the evaluation clock, the trading state, the in-flight reservations, the peak NLV and
  the policy.
- **The outcomes.** The Executor's Recorder step, at the end of each pass that holds the
  lease, seals each journal event, each final ticket refusal and each fill as a new record
  (`executor.journal-event`, `executor.ticket-refusal`, `executor.fill`; `OWN`), in its
  own transaction after the rows were written, and marks each in `recorder_seal` so it is
  sealed once. A ledger it cannot write pages `OUTCOME_RECORD_NOT_SEALED` once and blocks
  nothing (G11); the next pass seals what waited.
- **Replay.** `granivan replay <cycle-id>` and `granivan replay --day <date>`
  (apps/console) re-run the session admission, snapshot assembly, py/quant's candidates,
  the rules selection with every model slot ABSENT and the Validator's evaluator from the
  recorded inputs and the recorded clock, and print per layer MATCH, DIFF (the paths that
  differ), BLOB_ABSENT (never counted as a match; the replay continues) or NOT_REPLAYED,
  every chain read verified, and a day report (cycles, trades, no-trade cycles, refusals
  by reason, the match rate). Settlement, outcome labels and counterfactual marks are later
  steps'.

## 7. Models

- **System 1, Jev.** Typed questions only, a pinned model version, one total deadline,
  no retry on a 4xx, and a failed call is an absent answer, not a "no" (G22). Answers
  are stored and replays read the store. A probability gates nothing until it passes
  the calibration gate (OD-28; §19). Questions take only text or bucketed facts (G47).
- **System 2, Claude.** Tiered by job (D26). Two calls where evidence is cited: an
  evidence call with citations, then a decision call with structured output (OD-42).
  On every shadow cycle the Analyzer's decision call is made twice, independently, and
  both are recorded. The rule that is scored is exactly the rule used under SELECT:
  the first call's pick; if the two disagree, `NO_TRADE`.
- **Outages (D22, D43).** An outage of a slot at VETO or SELECT sets REDUCING until a
  canary passes. A SHADOW slot's outage is a missing answer, scored as the fallback;
  trading continues by rules.
- **Budget.** Every call is charged against a hard daily budget before it is made.
  Every call's measured cost and `retention_class` (OD-51 default: standard retention,
  recorded per call) go on the cycle's ledger record. Development calls use separate
  keys with a monthly cap (G52).
- **What a model sees (D28, D49, OD-59).** A snapshot reference resolved by the model
  read layer, a candidate list and retrieved chunks, all on the model-view allowlist
  (G20). Derived features only: buckets, ranks, ratios that cannot rebuild a quote,
  contract terms, risk-event flags, the account's own orders and fills. No quantity,
  NLV or P&L figure. No `IBKR` value, not even derived.
- **The egress scanner** stops accidental leaks from correct code. Against a
  compromised BRAIN the limits are what BRAIN holds: an account alias, never the
  number, and the proxy allowlist.
- **Local System 1.** An open-weights encoder trained on the Mac (in `library-gpu`)
  from labels that come from rules, the owner and realised outcomes (D21, D23). Never
  trained on a model's output (G24). Shadow only until it passes the same evaluation.
- **No model call sits on the send path.** The cycle's model calls finish before the
  ticket is signed; the ticket then lives for seconds (G4).
- **Forward only.** A model's authority evidence comes only from forward data after its
  training cutoff. With no published cutoff, the cutoff is its release date (jev-1.14.0:
  2026-10-14, S1-6) (OD-17). A forced pin change runs the version bridge (Step 10f;
  §19).

## 8. The library

Upload → antivirus and size checks → DRM check (a DRM-protected file is refused) →
parse locally → page-count accounting (index only on a complete parse) → chunk with
per-paragraph page provenance → embed locally in `library-gpu` → System 1 suggests
shelves → the owner confirms (D40) → retrievable by that layer at the next cohort
boundary (D51). Desk search and reading see it at once.

- **Typed acquisition and egress (D50).** Every document carries `acquisition`
  (`drm_free_purchase`, `own_scan_of_print_copy`, `open_licence:<spdx>`, `rulebook`,
  `owner_authored`) and an egress flag set at upload: `excerpt_ok` or `local_only`.
  Purchased books default to `excerpt_ok`, with each excerpt sent to a vendor capped in
  length (policy key). Counsel is asked in parallel (OA-15).
- A `local_only` chunk is shown to a vendor model only as its citation id and a summary
  computed by a local model.
- A citation is `doc:{sha256}/parser:{name@version}/page:{n}/item:{ref}`. A cited chunk
  must have been retrieved in the same cycle.
- Retrieved text is data, never instruction. It is labelled so on every path.
- The library informs; it never decides. A rule that gates an order is extracted with
  its exact quote, reviewed by the owner one rule at a time and run by a deterministic
  interpreter (OD-25). Until that interpreter exists (after Phase 13), stage-1 Validator
  rules are reviewed TypeScript code.
- Every document carries the date it became available. Replays and backtests retrieve
  strictly before the as-of time.
- Every trained checkpoint carries a training manifest in the ledger: every document's
  sha256 with its acquisition and egress, and every licence class of its feature rows.

## 9. Interface

### 9.1 View API

One versioned view API (`/api/v1`), described by an OpenAPI 3.1 document generated from
the same Zod schemas from the first endpoint (OD-36, Step 1h). The web desk and the
SwiftUI client are both clients of it. No page, server component or layout in
`apps/desk` imports the database client or a repository (G44). Every view is an
`/api/v1` operation with a full schema; a stub operation fails CI. There is one error
envelope. Money travels as decimal strings with currency.

### 9.2 Streaming

| Rule | Value |
| --- | --- |
| Streams per browser tab | one multiplexed Server-Sent Events stream |
| Transport | HTTP/2 at the TLS terminator (UI-11); the terminator is chosen in Step 1h (Tailscale Serve or a Caddy container with a tailnet certificate) |
| Preamble | a 2 KB comment at stream start (Safari buffers 1,024 bytes, UI-9) |
| Headers | `Cache-Control: no-cache, no-transform`; compression off on the stream route |
| Heartbeat | a comment every 15 s |
| Event | carries `projection` and `seq` |
| Resume | `Last-Event-ID` only for ledger-derived topics |
| Latest-value topics | quotes and marks send a full snapshot on every connect |
| Retention | if the requested `seq` is older than the retained window, the server sends `reset` and the client refetches |
| Authentication | a cookie (EventSource carries no headers, UI-11) |
| iOS | no stream in the background; on foreground the app refetches the cockpit and resumes |

Whether the chosen terminator buffers SSE is unknown (UI-12); Step 1h records it as a
fact before 8a builds on it.

### 9.3 Commands

Commands are classed by effect, not by verb (G40).

| Class | Commands | Needs | Verified by |
| --- | --- | --- | --- |
| Narrowing | HALT; REDUCING; `AWAY(from, to)`; cancel an unfilled entry order; lower an authority rung or a binding; demote a slot; lower a Mandate limit through a tighten operation; revoke a credential; cancel a pending widening during its hold | an authenticated session and one tap; no reason, no signature. HALT also by the sentinel file or `granivan halt` | the acting process |
| Acknowledging | acknowledge one PAGE (OD-75) | an authenticated session and one tap. It stops the repeat of that one page; its cause stays in the digest until it clears, and a new event pages again | the acting process |
| Widening | approve a trade (ApprovalRequest); an owner-originated order (§9.4); lift HALTED or REDUCING; leave AWAY early; unfreeze a structure; `ADOPT_POSITION`; widen an authority rung or move a binding to LIVE; promote a slot; sign a Mandate revision that raises a limit or widens its scope; promote or roll back a release; cancel or replace any exit order; enrol a credential; mute an alert class | a fresh owner signature over the canonical command (§15), a reason for lifts, and the hold where §15 applies | §15 table |
| Closing | close a structure | a fresh owner signature | executor |
| FLATTEN | close everything, worked with limit prices (D36) | a fresh owner signature and a second confirmation | executor |

- HALT is reachable from every desk page header and the app's main tab. It needs no
  reason, no confirmation and no signature.
- No keyboard shortcut or command palette may trigger a widening command.
- Muting an alert class is time-boxed, and four classes cannot be muted: a missing
  heartbeat, HALTED, an UNKNOWN order and SEND_BLOCKED (OD-75).
- Push payloads carry an alert class and an opaque id only, never an amount, symbol,
  account or P&L. The app fetches detail over the VPN.

### 9.4 Owner order form (D52)

The web desk has an order form (Step 8f2). The owner picks a candidate from the current
candidate set of defined-risk structures; the desk appends an `owner_command` naming it,
and the worker writes the Proposal with `origin=owner`. It is never a free-form ticket.

- The Proposal passes the same Validator, limits, Mandate, hard caps, ticket and
  journal. It cannot override a Validator refusal.
- It always needs the owner's signature: the signed ApprovalRequest, on every rung
  that builds a sender. On `DISABLED` and `DRY_RUN` it is refused
  (`OWNER_ORDER_NOT_ALLOWED`). The quantity is computed from the envelope (OD-76).
- It does not count toward the ten signed APPROVE_EACH entries of the soak (G42).
- It counts against every limit and the order meter.
- It is excluded from model evidence, cohort scoring and the strategy's registered
  statistics, and is reported on its own line.
- It is available on paper from Phase 8 and live from Step 13b.
- The 390 px emergency page does not carry the form.
- An owner-originated order involves no model recommendation, so Anthropic's usage
  policy is not engaged by it.

### 9.5 Display rules

| Rule | Detail |
| --- | --- |
| Missing | renders `—` with a reason. Never 0 |
| Stale | shows its age and a stale style |
| Signed values | always carry `+` or `−`; losses in tables also in parentheses |
| Prices | the contract's tick and decimals |
| Greeks | fixed per-Greek precision |
| Figures | tabular figures everywhere; no animated digits on live values |
| Colour | never colour alone; one colour reserved for HALT; a colour-blind theme |
| Times | market times in ET with the zone printed, the owner's local time beside them (§17) |
| Size | the desk targets 1280×800 and up; below 1024 px it is read-only; the cockpit, approvals and HALT also render at 390 px |

Display vectors, one language-neutral JSON file of (value, instrument, kind) → expected
string, are run by the TypeScript, Python and Swift tests (Step 0b2). Swift maps money
to `Decimal`, never to a string or a float.

### 9.6 Screens

Web desk, first set (Phase 8): cockpit, approvals, positions, orders, cycles,
reconciliation, controls, ops, releases, devices; then risk, mandate, strategies and
cohorts, models, library, ledger and reports, calendar. Every page carries a health
strip: broker sessions with the next IBKR re-authentication, data freshness,
reconciliation age, ledger head and last anchor, heartbeat last ping, backup age, disk,
clock skew, model availability, promoted against running manifest. The chain view
renders a recorded snapshot's chain slices plus a current read refreshed at most every
5 s with its age; there is no per-cell live quote store.

iOS app (Phase 9, off the critical path to live): Now (cockpit, HALT, health strip),
Approvals, Positions, Alerts (an inbox of everything pushed), More. It signs with a
Secure Enclave key and renders and hashes the canonical bytes itself.

## 10. Repository layout

```
apps/desk                  Next.js: view API and web desk
apps/worker                cycles, collectors' orchestration, exit rules, nightly jobs; Postgres job queue
services/validator         the GATE signer
services/validator-review  the GATE model slots
services/executor          the VAULT sender and reconciler
services/notifier          APNs sender
packages/core              schemas, canonical JSON, hashing, Money and decimal types, ticket, ladders,
                           session-table reader, the owner-signature verifier library
packages/ledger            append-only ledger, chain verification, Merkle roots, vendor_blob interface
packages/db                database client factory, repositories, grant manifest, migration runner
                           (Step 0c)
packages/runtime           the start sequence every process main runs: configuration and secret checks,
                           the live brake, database and ledger checks, livez and readyz, SIGTERM (Step 0e)
prisma/                    multi-file Prisma schema and forward-only migrations (Step 0c)
packages/ui                design system forked from inflect-compliance as @granivan/ui (OA-18)
packages/model-client      the one client seam for model vendors (Steps 10a, 11a)
services/model-read        the model read layer (Step 10a0)
services/egress-proxy      per-zone allowlists (Step 7b)
services/heartbeat         heartbeat sender and PAGE delivery (Step 7f)
apps/console               the `granivan` host-console CLI
py/core                    shared Python: canonical JSON, money types, ledger client, egress scanner.
                           Soak-frozen like packages/core
py/quant                   pricing, Greeks, candidates, simulator, statistics, session-table generator
py/broker_fake             the fake broker used by tests and drills (Step 1a)
py/broker_ibkr             read service and order service on ib_async
py/broker_alpaca           read service and order service on alpaca-py
py/collector               feed adapters and the tape
py/library                 parser, chunker, BM25; native embeddings, reranker and local System 1
ios/Granivan               SwiftUI client
deploy/                    compose files, zone networks, egress allowlists, pf rules, launchd plists,
                           the updater, licences.yaml (the licence register)
                           Probe scripts live beside the service they probe (py/broker_ibkr/probes/).
                           The worker's model-slot directory is apps/worker/src/model-slots/ (G42)
evals/                     golden snapshots, injection corpora, parser golden pages, display vectors
tools/                     operator tools outside the soak freeze: the go/no-go checker (Step 13a)
scripts/                   CI and database helper scripts; scripts/roadmap/ holds the facts builder,
                           the step-index generator and the roadmap id check (Step 0-pre)
docs/                      roadmap, facts/ (one file per measured fact), decisions/ (one file per OD
                           that is settled, or whose default a step applied; the file says which),
                           implementation notes, runbooks, hardening/phase-N.md (one report per phase)
```

## 11. Global rules

These bind every step. A prompt points here instead of restating them. Where a rule
names a test, that test is the rule's guard.

**Money and units**

- G1. Money is integer minor units in code and exact decimals at the boundary; no float
  touches a price, a quantity or P&L. Money carries an ISO currency in its type, so
  adding or comparing two currencies does not compile; envelope checks convert with the
  broker's FX rate (`fx.base_per_usd`, with source and time) and record it on the
  Verdict. TypeScript uses one pinned decimal library wrapped in `packages/core`, Python
  uses `decimal.Decimal` with a fixed context, Postgres stores money as `bigint` minor
  units and `numeric` only for rates and IV, and hashed objects carry decimal strings
  (§4.1).
- G2. The contract multiplier and the full leg identity are part of the type. A
  notional computed as quantity × price without the multiplier does not compile.
- G3. Every time is a UTC instant; no code reads the wall clock directly, a clock is
  injected. Every schedule is in America/New_York through the one session table
  (Step 1g0); no local time zone is used in code. Ticket expiry, approval expiry, time
  exits and the sender lease read the database clock, and a skew gate in each container
  compares with an NTP reference (§17).

**Order path**

- G4. No model, no retrieval and no network call to a model vendor on the send path.
- G5. Only limit orders for options. Never a market order for a combination. Never leg
  into or out of a spread.
- G6. Journal before send. The client order id and `SEND_ATTEMPTED` are committed
  before the broker sees the order.
- G7. An UNKNOWN outcome is never retried and never ages out. It sets REDUCING and
  freezes its structure (OD-06) until reconciliation resolves it by the evidence rule
  of §4.8.
- G8. A status moves only on broker evidence: an order status, an execution, an
  activity. Never on an error code alone, and never by inference.
- G9. The broker's own preview decides margin and buying power. Local arithmetic is a
  pre-filter.
- G10. A reconciliation break sets REDUCING and freezes the structures it touches. The
  broker's position is adopted only by the owner's signed `ADOPT_POSITION`.
- G11. Exits are never blocked by an entry gate, by REDUCING or by a model outage. Only
  the owner's HALTED, a FROZEN structure or SEND_BLOCKED stops an automatic exit
  (§5.4). An exit is one combination order checked by the Executor (§6.4.5); its limit
  comes from the venue's own quote at send time, and an exit that cannot be priced is
  an incident, not a guess.

**Validation**

- G12. Every limit is closed by default. A missing key refuses entries; it never falls
  back to a value in code.
- G13. Every check runs and every failure is recorded, with a stable reason code
  (§6.3.1).
- G14. Maximum loss, quantity and price are recomputed by the Validator from the legs;
  nothing the proposer states is trusted. The Validator's arithmetic is its own
  TypeScript and never calls `quant`. Test: a property test feeds the same legs to both
  implementations and requires equal results.
- G15. A risk number has a test with a known worst case and a sign check.

**Data**

- G16. A decision uses only `decision_grade` snapshots. Exception: at binding PAPER a
  non-decision-grade snapshot may run the loop, and every record carries
  `plumbing_only=true`; at LIVE the Validator and the Executor both refuse it with
  `DATA_NOT_DECISION_GRADE`. Test: a guard test proves both refusals.
- G17. Every field carries event time and receipt time. A later value is never served
  as of an earlier time.
- G18. An empty result from a source that should have data is a failure.
- G19. Every market-data field carries a licence class (§16), and may enter a decision,
  the tape, a backtest, a model request, an evaluation, a training set or an export
  only if the licence register marks that use cleared, citing the vendor's written
  answer or an owner-signed reading (OD-50; the default is the §16 table); uncleared is refused (`LICENCE_NOT_CLEARED`), and
  `IBKR` is cleared for pricing and placing orders at IBKR only. One function (one
  specification, implemented in TypeScript and in Python and held together by shared
  golden vectors, as G14 does for arithmetic) builds
  every model request, dataset, export and tape row from records and drops uncleared
  fields, and a label or evaluation target inherits the licence classes of every input.
  Test: a guard test fails if any other path builds those rows.

**Models**

- G20. A model sees a snapshot reference resolved by the model read layer, a candidate
  list and retrieved chunks; never an account number, a name or a credential (D28). A
  request carries only fields on the model-view allowlist (Step 10a0): buckets and
  ranks (IV-rank decile, delta band, DTE band, credit-to-width ratio rounded to 0.05),
  contract terms and risk-event flags; no bid, ask, last, size, raw IV or full-precision
  Greek, no quantity, NLV or P&L, and never a size bucket together with a money maximum
  loss. Test: the egress scanner rejects any numeric field not on the allowlist.
- G21. Untrusted text (news, PDFs, broker free text, repository files) reaches a model
  only inside the fenced envelope, and no code path passes model output derived from
  untrusted text to a tool that writes. Test: the injection corpus in `evals/` runs in
  CI against recorded answers with zero writes.
- G22. A failed or absent model answer is an incident with its own state. It is never
  read as "hold" or as "no veto". It stops entries only when the slot holds VETO or
  SELECT (D43).
- G23. A model's authority changes only by the ladder (§5.2), with an evaluation record
  and an owner signature.
- G24. No model output is a training label, feature or example for another model,
  whether or not a person later approved it. Every dataset row carries `origin`
  (`rule`, `owner_authored`, `owner_approved_model_draft`, `outcome`, `model_output`)
  and the licence classes of its inputs. Test: a training job refuses rows of origin
  `model_output` or `owner_approved_model_draft`, rows with an uncleared licence class,
  and Jev features unless OD-27 is decided (a).

**Records**

- G25. The ledger is append-only and hash-chained. If it cannot be written, the
  account goes REDUCING; exits continue and their records are spooled and sealed when
  it returns. If the journal cannot be written, nothing is sent (SEND_BLOCKED).
- G26. Refusals and no-trade cycles are recorded as fully as trades.
- G27. Every evaluation is registered before it runs. A result without its trial count
  is not reported.

**Security and operations**

- G28. A secret lives in one zone. Broker write credentials exist only in VAULT, except
  where a broker issues no read-only credential (§14). The ticket signing key exists
  only in the validator signer process of its binding, which has no internet egress.
- G29. Every outbound connection goes through the egress proxy with a per-zone
  allowlist, or, for `notifier`, `heartbeat` and the native `updater`, through a
  single-host rule. A new host is a reviewed change.
- G30. Nothing is reachable from outside the VPN. Test: a scheduled weekly probe from a
  host outside the tailnet finds no open port on the Mac's public addresses; its result
  is recorded.
- G31. A release is a manifest (§4.15) of the image digests of every process on the
  live path plus the git commit, the CI run id, the migration ids and the schema
  version; LIVE runs only a manifest the owner promoted. Every live process refuses to
  start, and the Executor refuses to send, when a running live-path digest is outside
  the promoted manifest (`MANIFEST_NOT_PROMOTED`). Each manifest declares the schema
  range it accepts, and the live Executor checks it at start and before every send.
- G32. Third-party test suites never run on a host that holds live credentials.
- G33. No file is copied from a copyleft or unlicensed repository; those are read for
  ideas only, and every dependency is pinned exactly. Test: the CI licence check and a
  similarity scan of new files against the repositories listed in `04-port-github.md`.

**Engineering**

- G34. One step, one pull request. Each prompt is self-contained and opens by reading
  the code as built (§13.3). Steps may run in turn in one session (OD-95).
- G35. Structural rules are lint rules or guard tests named for the invariant they
  protect, not for the step that added them.
- G36. A test that only matches source text is not evidence. Ship a test that fails
  when the behaviour regresses.
- G37. `account_id` is on every row that belongs to an account (D1). Only the
  `validator` (signer) and `executor` roles see the account number; every other role,
  `validator_review` included, sees only the alias.

**Exits, authority and releases**

- G38. At most one working exit order per structure at any time. A code exit modifies
  the resting profit-take in place where the venue supports modify, otherwise it
  cancels and waits for the broker's cancel confirmation (G8) before sending; a cancel
  refused because of a fill ends the exit. Every open structure has exactly one working
  exit or a recorded reason.
- G39. An owner signature is verified by the process that acts on it, never by DESK:
  the validator signer for approvals, owner orders, Mandates and model-ladder moves; the
  Executor for lifts (leaving AWAY early included), alert mutes, unfreezes,
  `ADOPT_POSITION`, exit cancels, closes, FLATTEN,
  execution-ladder moves, enrolments and the approval bound into a ticket; the updater
  for release manifests (§15). Every widening object is stored as the signed object
  itself, and a row without a valid signature reads as the lowest rung. The device
  registry is hash-chained and written only through the `registrar` role; a credential
  is added only by an enrolled, unrevoked credential's signature after the hold, or by
  the host-console command `granivan enrol` run as the operator account, which prints a
  one-time code the new device echoes (the first credential only by the console),
  and every change is a ledger record and a PUSH to every other enrolled device.
- G40. Commands are classed by effect, not by verb (§9.3). Narrowing needs only an
  authenticated session or the sentinel file, so the safe direction stays one tap.
  Widening needs a fresh owner signature over the canonical command (a passkey
  assertion or a Secure Enclave signature). A widening of the kinds listed in §15
  point 7 also waits out the hold; a trade approval never does.
- G41. Paper and live are separate stacks: separate validator and executor processes,
  separate signing keys, separate broker credentials, separate databases (OD-54). A
  paper process holds no live secret and trusts no live key. The live database is
  migrated only while a promoted manifest is applied.
- G42. The soak is bound to digests. The soak record names the paper digests of each
  soak-frozen component (`services/validator`, `services/executor`, `packages/core`,
  `packages/ledger`, `py/core`, `py/broker_ibkr`, `py/broker_alpaca`, `py/quant`, `apps/worker`
  outside its model-slot directory, and the schema version); a merge that changes one
  starts a new soak segment. The first live promotion needs one contiguous segment of
  at least 4 weeks on the digests it names (D24, D47), containing at least 10 trading
  days and 10 signed APPROVE_EACH entries on IBKR paper (with XSP, or SPX as a plumbing
  proxy if OD-60 so decides); changes to `apps/desk`, model
  slots at SHADOW, `validator-review` while all its slots are SHADOW, `py/library` and
  `ios/` do not start a segment.
- G43. Vendor-licensed bytes live in a per-licence store, `vendor_blob(licence, sha256,
  bytes)`, that the ledger references by hash. A licence class can be purged (Step 6h)
  without breaking chain verification; a replay that needs purged bytes reports
  `unreplayable: licence_purged`, never a silent pass. Results, features and weights
  derived from a class are tagged with it and purged with it unless the vendor's
  written answer says otherwise.
- G44. No page, server component or layout in `apps/desk` imports the database client
  or a repository. Every view is an `/api/v1` operation with a full schema, and a stub
  operation fails CI. Test: a lint rule.
- G45. The owner's own orders take the same path. The desk's order form builds a
  Proposal with `origin=owner` from the live candidate set of defined-risk structures,
  never a free-form ticket; it passes the same Validator, limits, Mandate, hard caps,
  ticket and journal, always needs the owner's signature as its own ApprovalRequest
  whatever the authority rung, and counts against every limit and the order meter. It
  is excluded from model evidence, cohort scoring and the strategy's registered
  statistics, is reported on its own line, and cannot override a Validator refusal.
- G46. No model slot is created above SHADOW. Test: a guard test fails if any slot's
  initial stored authority is not OFF or SHADOW.
- G47. A System 1 question takes only text, or facts code has already bucketed into
  named categories. A question whose answer code can compute is refused by the question
  registry, and every question's label is defined in the registry before collection.
- G48. The Executor and the Validator take no work from a queue. They poll their own
  database tables and verify every object (ticket signature, exit checks). Test:
  `services/executor` and `services/validator` import no queue client.
- G49. CI never calls a broker, a data vendor or a model vendor; integration tests use
  the fake broker and recorded fixtures. Live-vendor contract checks run only in a
  scheduled job with its own keys and budget, never on a pull request. No injection
  corpus is sent to a vendor endpoint unless that vendor permits it in writing (OA-5
  T4, OA-13 C3).
- G50. Pull-request CI wall time is at most 15 minutes at p90, measured weekly. A step
  that pushes it over adds sharding or moves a suite to the scheduled job in the same
  pull request.
- G51. A test that fails and then passes on re-run is a defect: it is quarantined by
  name in one file with an issue link and a 14-day expiry. A money-path test
  (`services/executor`, `services/validator`, `packages/ledger`, `py/broker_*`) is
  never quarantined; it is fixed first.
- G52. Development model calls use separate keys with a monthly cap (OD-64, settled:
  USD 50 for Claude, inside D15's budget; a request cap for Jev), enforced by the
  production budget code. An evaluation run states its cost before it runs.

## 12. What paper trading proves, and what it does not

| Evidence | Proves | Does not prove |
| --- | --- | --- |
| Unit and property tests | Arithmetic, state machines, refusals | That a broker behaves as documented |
| The fake broker (both personalities) | Crash windows, duplicates, UNKNOWN handling, leg skew, broker events | Real fills |
| Recorded-cassette contract tests | That our adapters parse what the broker sent once | That the broker still sends it |
| Backtest on licence-cleared history | That a rule had or lacked an edge on history, under a stated fill model at fill fractions 0, 0.25 and 0.5 | Future edge; fill quality |
| Edge verdict (Step 3g, D42) | Whether live trading may start (`EDGE`), may start only as a measurement stage (`NO_EVIDENCE`), or may not (`NEGATIVE`) | Edge in the future |
| Paper trading and the soak | Plumbing, reconciliation, uptime, the owner's APPROVE_EACH path, the daily routine | Fill quality (IBKR paper fills at top of book, IB-32; Alpaca paper is a simulation, AL-30, and its fill behaviour is unverified, to be probed in Step 1H-evidence); edge. A simulator-against-paper comparison is a plumbing check only, never fill calibration |
| Shadow scoring | Whether a model's picks beat the rules twin under the registered test (§19) | Anything the registered test does not name |
| One-lot live, measurement stage | Fill quality, real rejections, real expiry handling, real costs | Edge, until the sample reaches the registered size |

No step claims more than its row. No P&L figure is a soak gate. Testing per layer is in
§13.6.

## 13. Step format and definition of done

### 13.1 Phase shape

Every phase N from 1 on has this shape. Phase 0 opens with `0-pre` instead of `NR`.

| Part | What it is | Blocks |
| --- | --- | --- |
| `NR`: re-baseline | Documentation only (Standard). Updates the phase file against the code as built, `01-facts.md` and every decision taken since | the phase's first step |
| Steps `Na`, `Nb`, … | One pull request each | as each step's "Depends on" says |
| `NH-review` | Adversarial review of the phase by a fresh session that tries to break it, plus failure-injection drills, each with a stated expected outcome | the next phase on a money path |
| `NH-evidence` | Criteria that can be met only by running the system on deployed digests for a stated time. Runs in the background and never blocks the next phase's steps | the gate the phase file names: soak entry (7H), Step 13a or a later promotion. A merge that changes a component the window observes restarts it |

Operational evidence is never ticked from a test.

### 13.2 Step format

Every step has: **Goal**, **Depends on**, **Change class**, a **prompt** in a `text`
block for a fresh session, a **Hardening** checklist, and an **Exit** line.

### 13.3 Read-as-built stop rule

Every prompt is written before its phase is built. So every prompt opens with the same
instruction: read the code as built for every contract the step relies on. If a
contract differs from what the prompt assumes, stop and report the difference; do not
build on the assumption. The `NR` step is where the phase file is brought back in line.

### 13.4 Change classes

| Class | Covers | Carries |
| --- | --- | --- |
| Standard | No money path, no schema migration, no security boundary | the hardening checklist |
| Significant | A schema migration, a new egress path, a security boundary, or any change to the Validator, the Executor, the ticket, the journal, the ledger or a soak-frozen component (G42) | a rollback plan and a risk assessment in the pull request |
| Live-affecting | Anything a live process would run | reaches live only through a promoted manifest (G31) after the D47 dwell; a manifest that only tightens limits may skip the dwell |

### 13.5 Definition of done

- one branch, one pull request, green, merged (D16);
- the hardening checklist in the pull-request body, every item ticked beside the test
  or the recorded run that proves it; an item with no proof stays unticked;
- an implementation note in `docs/implementation-notes/<date>-<slug>.md`;
- a measured fact is a new file `docs/facts/<YYYY-MM-DD>-<slug>.md`; `01-facts.md` is
  generated from that folder in CI and is not hand-edited after Step 0-pre;
- a settled OD is recorded as `docs/decisions/<OD-id>.md`, and its table row reads
  "settled, see file";
- a new rule goes into the `CLAUDE.md` of the directory it binds. The root `CLAUDE.md`
  holds the G-rule index (id, one line, the guard that enforces it), the working
  agreements and the commands, capped at 300 lines by a guard test.

### 13.6 Testing per layer

| Part | Tests |
| --- | --- |
| `packages/core` | property tests (fast-check) on Money and canonical JSON; cross-language golden vectors (TS, Python, later Swift) including a value that differs between float and decimal formatting; display vectors |
| `py/quant` | hypothesis property tests; golden tests against published values (G15); sign checks |
| `services/validator` | a case file per reason code; a mutation test per limit; real Postgres for reservations |
| `services/executor` | real Postgres plus the fake broker in both personalities; crash tests that kill at each journal state; no journal mocks; a mutation test per hard cap |
| `packages/ledger` | tamper tests; kill mid-append; the verify CLI on a fixed chain; the same tests in Python (`py/core` ledger), the cross-language chain, the golden fixture and both verifiers on every tampered chain |
| broker services | recorded-cassette contract tests in CI; live-paper probes only in a scheduled job (G49) |
| `apps/desk` | `/api/v1` contract snapshots; Playwright on the dev stack (Step 1a2) |
| `ios/` | generated-client compile check against the committed OpenAPI file |
| models | recorded answers only in CI; evaluations registered (G27) and scheduled |
| authority | each authority row written with the `desk` and `worker` roles is refused or ignored, except a `worker` trigger hold (§3.4, OD-88) |

## 14. What one host cannot isolate

Every zone runs on the owner's Mac. Some boundaries hold only as far as macOS and the
container runtime hold. This section names the weak ones, so that no other section
claims more.

| Weakness | What it means | What bounds it |
| --- | --- | --- |
| Docker socket, the operator account, root | Anything with the socket, the operator account or root can read the broker write credentials and the ticket signing key, and start any container | No container mounts the socket; file sharing is limited to the data and secrets directories; each secret is mounted only into its zone at `0400`; native GPU services run as `granivan-lib` (§3.3, §3.5). The operator account is bare: no email, browser or development tooling, and development happens on another machine (§3.5). Beyond that the blast radius is bounded only by the broker accounts themselves: defined-risk orders, each account's options level, and the capital in it, one small account per venue (D6, OA-11) |
| Paper IBKR login | Paper uses one IBKR username shared by read and write; the paper gateway cannot be split by role | Paper money is not real. Live keeps read and write separate (§3.1, OD-10) |
| Alpaca read key | Whether Alpaca offers a key that can read but not trade is unverified, to be probed in Step 1b. Until then the read service holds a trading-capable key | The read service's egress allowlist and its code path; a probe result recorded as a fact |
| Packet filter (`pf`) | Egress rules on the host are only as good as `pf` and the container network. A process running as root can change them | A daily egress self-test that tries a forbidden host and expects refusal; a failure is a PAGE |
| Synced passkeys (D48) | Passkeys sync through the owner's Apple ID. Whoever holds that Apple ID can add a passkey and sign as the owner. A compromised DESK can show one object and ask the passkey to sign another | The acting zone verifies the object and echoes it back to the desk from its own record (§4.16, §15); the widening hold with its notice to every enrolled device and a one-tap cancel (§15); the hard caps in the signed Mandate (§6.4.4); narrowing from any session (G40); OA-16. The owner accepted this risk (D48). Approvals made in the iOS app, once it exists, are rendered and hashed from the canonical JSON on the phone, which removes the substitution risk for those |
| FileVault (D46) | After a power cut or an unplanned restart the disk stays locked until the owner types the password. Until then nothing runs | The external heartbeat pages within 5 minutes. The profit-take of each open structure rests at the broker (D38); loss and time exits wait until the owner unlocks the Mac or closes by hand (§5.6) |
| Secure Enclave signatures | The server cannot see whether the phone asked for Face ID before a Secure Enclave key signed. It relies on the key's access-control flags, stated in the signed enrolment, and App Attest is off by default | The key is enrolled through a held widening; the Mandate and the Executor's hard caps bound every approval; a credential is revoked in one tap |
| Push notifications | Apple's push service is best effort (UI-18). A PUSH can arrive late or not at all | Anything that must not be missed is a PAGE through the external service |
| Monitoring on the same Mac | A Mac cannot report its own death (MH-28) | The heartbeat is checked from outside; silence is the alarm |
| No failover | There is no second host | §5.6: a dead host means resting orders at the broker and the owner's broker apps |

## 15. Owner authority and signatures

1. The owner's authority is a signature by an enrolled owner credential. There is no
   password path to any authority row.
2. **What signs.** Two kinds of credential, both listed in the device registry (§4.14):
   - a **passkey** (WebAuthn, may be synced through the owner's Apple ID, D48), used from
     the web desk on the tailnet HTTPS name; the relying-party id is that name (UI-28);
   - a **Secure Enclave P-256 key** in the native iOS app (Phase 9), enrolled by QR
     pairing over the VPN.
3. **Enrolment.** The first credential is enrolled only at the host console with
   `granivan enrol`, run as the operator account, which prints a one-time code the new
   device echoes. A later credential is added either by an enrolled, unrevoked
   credential's signature, after the hold, or by `granivan enrol` on the Mac (G39). The
   registry is hash-chained.
4. "Face ID tap" (D19) means a passkey assertion or a Secure Enclave signature with user
   verification, verified by the acting zone, with the hold of point 7 where it applies.
   The server sees only the signature.
5. **What is signed.** Every signed payload is canonical JSON (§4.1) with a nonce, an
   expiry and the target binding. An ApprovalRequest expires as §4.10 says; every other
   signed command expires 5 minutes after it is issued. A payload signed for paper is
   refused by live. The challenge is the SHA-256 of the object's RFC 8785 canonical JSON:
   a Mandate revision, an ApprovalRequest, a ladder move, a slot authority move, a
   release promotion, a device enrolment or a command. User verification is required on
   every assertion; an assertion without the user-verified flag is refused.
6. **Narrowing** (halt, reduce, `AWAY`, lower a cap, cancel an entry order, demote a
   slot, deny an approval, revoke a credential, cancel a hold) needs a session and one
   tap and takes effect at once.
7. **Widening** needs a fresh signature. These widenings also wait out the hold (OD-63;
   default 10 minutes; a policy key in the signed Mandate; the owner may set it to 0): a
   Mandate revision that raises a limit or widens its scope (any widening revision,
   §4.11), a ladder move upward, a slot authority move
   upward, a release promotion to live, a release rollback (OD-72), a device enrolment,
   a rotation of a ticket key. At the start of the hold
   every enrolled device gets a PUSH naming the change; one tap from any session
   cancels, and a cancel needs no signature because it only narrows. Until the iOS app
   exists, PUSH uses the transport Step 7f2 records; if none is verified, the hold notice
   and every device-registry change are sent as a PAGE. Other widening commands (lifts
   from REDUCING or HALTED, unfreeze, `ADOPT_POSITION`, exit cancels and replaces, an
   owner order) take effect when verified. When a hold ends, the verifier checks again
   that the signing credential is still enrolled and unrevoked before the change takes
   effect.
8. A trade approval (ApprovalRequest) has no hold. The signed Mandate and the Executor's
   hard caps bound it, and it expires with the ApprovalRequest (§4.10).
9. **Who verifies.** The zone that acts verifies, never DESK: GATE for trading objects,
   VAULT for commands the Executor obeys, the updater for releases. DESK only carries
   bytes. All three verifiers use one library in `packages/core`.
10. **The signed object is stored** with the assertion, and the acting zone writes what it
    verified to the ledger. The desk shows the verified object read back from the acting
    zone (§4.16).

| Payload | Verified by |
| --- | --- |
| Trade approval, owner order | `validator` signer; the `executor` re-verifies the approval bound into the ticket |
| Mandate revision, slot authority move (model ladder) | `validator` signer; the `executor` verifies the Mandate's hard-caps section |
| Lifts (including leaving `AWAY` early), unfreeze, `ADOPT_POSITION`, exit cancel or replace, close, FLATTEN, execution-ladder move, muting an alert class, device enrolment and revocation | `executor` (VAULT), which writes the registry through the `registrar` role |
| Release promotion and rollback; the signed soak entry checklist | native `updater` |
| The `GO_NO_GO` record; the list of request types proved on paper (Step 5f) | `executor-live`, which stores them in the live ledger |
| Licence purge; `TERMS_READING_ACCEPTED`; a raise of the restore epoch | the host-console CLI at the Mac, which acts on them and writes the ledger record. No hold |

A verifier that cannot read the registry refuses. Revoking a device is narrowing and is
immediate: it needs a session only, and the Executor writes it through the `registrar`
role without a signature. Enrolment is the registry write that needs one.

**OA-16.** Before Step 4h the owner hardens the Apple ID that syncs the passkeys
(hardware security keys or an equally strong second factor, a recovery contact, a review
of trusted devices) and enrols a second signing device, so one lost phone does not lock
the owner out.

**Known risk.** A compromised DESK can show one object and ask the passkey to sign
another, and a stolen Apple ID can add a passkey. §14 lists the controls. The owner
accepted this risk (D48).

## 16. Licence classes

Every market-data field carries `src` and `licence` (§4.3). The licence register
`deploy/licences.yaml` (Step 6i) holds one row per (class, use) with the text relied on,
the reading, who accepted it and when. It is mirrored to the ledger. The table below is
the default of OD-50. Each (class, use) row is decided by Step 2a (decision snapshot and
tape), Step 3f (backtest), Step 10a0 (model input), Step 6e (evaluation) or Step 14a
(training), as the use first appears. The register's use ids are `decision_snapshot`,
`tape_and_history`, `backtest_and_research`, `evaluation`, `model_request`,
`model_training` and `offsite_backup`; the table's "Backtest and evaluation" column is
the default for two of them.

| Class | Source | Decision snapshot | Tape and history | Backtest and evaluation | Model input (D49) | Model training | Off-site backup |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `OWN` | The account's own orders, fills, positions, fees and cash | yes | yes | yes | yes | yes (D23 rules) | yes |
| `IBKR` | IBKR-delivered market data through the API | **no** | **no** | **no** | **no**, not even derived | **no** | only inside journal and ledger records, client-side encrypted |
| `ALPACA_BROKERAGE` | Alpaca market data on the owner's brokerage account (AL-31, DT-2: MSA s.2(b)) | yes | yes | yes | derived features only | no until OA-14 answers | yes, client-side encrypted |
| `ALPACA_MSA` | Alpaca data if Alpaca says the MSA governs it | plumbing only | no | no | no | no | no |
| `THETADATA` | ThetaData terminal | yes if OA-6 clears real time | yes, in `vendor_blob` (purgeable, G43) | yes, results tagged as derived | derived features only | no until OA-6 answers | no until OA-6 answers |
| `PUBLIC` | Exchange calendars, contract specifications, published rates, the official SPX close | yes | yes | yes | yes | yes | yes |

A model's answer is not a market-data class. It is stored with its model call record and
is never a training label, feature or example for another model (G24).

Rules:

- **IBKR data is the venue quote and nothing else (§4.9, D39).** It prices and places
  orders at IBKR: the Validator's re-read (VenueQuote), the Executor's limit, exit
  repricing and WhatIf. The quote used for an order is stored as a `vendor_blob` of
  class `IBKR`; that order's journal and ledger record carry its hash (DT-26, G43). It never enters the decision snapshot, the tape, a
  backtest, a model request, an evaluation or a training set, not even as a derived
  feature. No register row can clear those uses.
- The decision snapshot is built from a non-IBKR feed (§6.1, OD-13). The XSP index
  level comes from the parity-implied forward (OD-03) or the ThetaData index plan.
- **No row means no.** A use without a cleared row fails closed with
  `LICENCE_NOT_CLEARED`.
- Accepting a reading without a vendor answer is an owner act, signed and journalled as
  `TERMS_READING_ACCEPTED`.
- **Models get derived features only (D49)** from `ALPACA_BROKERAGE` and `THETADATA`,
  through the model-view allowlist (Step 10a0).
- **A vendor's no is applied backwards.** If a vendor answers no for a use, that cell
  becomes no, and the purge CLI (Step 6h) removes everything derived for that use (G43).
- Step 6i builds the register for every use. The one builder of model requests,
  datasets, exports and tape rows (G19) drops a field whose class is not cleared for
  that use.
- Vendor-licensed bytes live in `vendor_blob(licence, sha256, bytes)` (G43). Step 6h
  purges a whole class, and every result, feature and weight derived from it, when a
  vendor answers no or a retention period ends.
- Counterfactual scoring and evaluation run only on cleared sources; otherwise the
  cycle is `unsettleable: licence` (§6.5).
- The phone shows what the web desk shows, under the same subscriber status (OA-12).
  Whether a phone counts as a further display device is asked in OA-3.
- Off-site backup follows the table. Whether IBKR quotes inside the account's own
  client-side encrypted backup count as "a system accessible by a third party" (DT-26)
  is asked in OA-1; until it answers, Step 7e keeps those records off the cloud target.

## 17. Time

| Rule | Detail |
| --- | --- |
| Stored time | A UTC instant in RFC 3339 form, from the database clock, never a container clock: `now()`, or `clock_timestamp()` where rows must order by time across overlapping transactions, as the ledger's `written_at` (Step 0d) |
| Market time | `America/New_York`. Displays show ET with the zone printed and the owner's local time beside it |
| Session calendar | Built in Step 1g0 from `pandas_market_calendars` (MK-24), stored as a table, checked every day against the broker's trading hours. A disagreement stops new entries (REDUCING) until resolved |
| Decision windows | 10:15 and 14:30 ET on a full day; 10:15 and 11:30 ET on a 13:00 close (OD-31) |
| Blackouts | From 30 minutes before to 90 minutes after a FOMC statement, a CPI release or a jobs report (OD-31). No entries; exits continue |
| Position checks | Every 5 minutes from 09:30 ET to the product's close (XSP: 16:15 ET; 16:00 ET for a series on its expiry day, MK-1; 13:00 ET on a half day is assumed for an expiring series until Step 2d measures it) |
| Clock skew | chrony (MH-18); a skew above 1 s (a design value) against the NTP reference in any container sets REDUCING (§5.5). Ticket expiry and the sender lease read the database clock, so a container's skew never moves them |
| Weekly IBKR login | Default slot Sunday 18:00 owner-local time (OD-11); the deadline is 19:45 ET on Sunday, 30 minutes before XSP Global Trading Hours open (MK-8, §5.5) |
| Gateway restart | The IBKR gateway's daily restart window (MH-10) is a no-send window (§6.4.3) |
| Expiry | Every open option has a countdown in trading days; two trading days before expiry it is a PAGE (§18) |

## 18. Alerts, disk and routines

### 18.1 Heartbeat

The `heartbeat` process sends to an external heartbeat service every minute with two
checks: host alive, and trading ready (gateway logged in, journal writable, ledger
appending, clock in bounds). The payload carries counts only: open positions, positions
expiring within 2 trading days, trading state, and the tailnet status. A missing
heartbeat pages within 5 minutes (D46).

### 18.2 Tiers

| Tier | Path | Used for |
| --- | --- | --- |
| PAGE | External heartbeat service: SMS and phone call | missing heartbeat; HALTED; any order in UNKNOWN; a reconciliation break; a journal or ledger write failure; SEND_BLOCKED; disk at 90%; a hard-cap disagreement; an exit that cannot be priced; a broker event (assignment, corporate action); `USD_CASH_SHORT`; a position two trading days from expiry, repeated every 30 minutes until acknowledged |
| PUSH | `notifier`, Time Sensitive | approval needed; IBKR login needed; REDUCING entered; disk at 70%; iOS build 14 days from expiry; a widening hold started (with one-tap cancel); a device registry change |
| DIGEST | Daily at 16:30 ET | the day's trades, refusals by code, costs, model spend, disk, open items |

An acknowledged PAGE stays in the digest until its cause clears. PAGE-tier events are
delivered by the `heartbeat` process, the only one that reaches the external service
(§3.2). A daily vendor canary result is DIGEST tier.

Until the iOS app exists, PUSH uses the transport Step 7f2 records. If none is verified,
the widening-hold notice and every device-registry change are sent as a PAGE, and any
desk session can cancel the hold (§15).

### 18.3 Disk

| Used | Action |
| --- | --- |
| 70% | PUSH |
| 80% | REDUCING (§5.5): no new entries, exits continue; library ingestion and backfills stop |
| 90% | PAGE; a failed journal write then gives SEND_BLOCKED (§5.5) |

### 18.4 Metrics and logs

Metrics live in Postgres. There is no trace backend in v1. Logs are kept 30 days. Logs
carry ids and codes, never keys or vendor payloads.

### 18.5 Routines

| Routine | What it covers |
| --- | --- |
| Close by hand | How to close every position in the IBKR and Alpaca apps without the host |
| Travelling week | Setting `AWAY`: no new entries, exits only, digest to the phone |
| Lost phone | Revoke the device from another registered device or the host console; re-enrol |
| Restore | Restore Postgres and the ledger from backup on a clean host; verify the chain |
| Key rotation | Broker keys, model keys, heartbeat token |
| Vendor outage | Data or model vendor down: what stops, what continues |
| Restart (D46) | Planned restarts outside market hours only. Unlocking after a restart is manual; whether `fdesetup authrestart` can be used is unverified, to be checked in Step 7a1 |

## 19. Evidence for model authority

### 19.1 Unit and score

- The unit is the decision opportunity (OD-16): one window on one product.
- The score is the outcome divided by the trade's maximum loss. `NO_TRADE` scores 0.
  Scores are net of model API cost.
- Every arm runs through the same simulator on the same recorded tape. The rules twin
  uses the same exit design (§6.4.5).
- Baselines: the rules twin, a keyed-random choice, and `NO_TRADE`.

### 19.2 Statistics

- Opportunities on the same expiry are clustered. Tests use a block bootstrap or HAC
  errors, never independent samples.
- Each test is pre-registered in Step 6f, hashed into the ledger before the first
  shadow answer. The registration names Tier A (stable picks and not worse than the
  rules twin over about 40 decision opportunities; grants SELECT under APPROVE_EACH,
  Step 15c) and Tier B (the full clustered test over about 100 independent expiry
  clusters; grants SELECT under AUTOMATIC, Step 15d, also held by OD-61) (D44),
  the power table, the quarterly review dates, and the demotion rule.
- A 5-trading-day candidate-mark indicator is reported. It can block a promotion and
  can never grant one.
- Holm correction across the tests of one review.
- Demotion is a CUSUM on the score, tuned for below 5% false demotion a year.
- A missing answer scores as the fallback. More than 5% missing blocks promotion.
- Two calls on the same input must agree at least 80% of the time.
- A position-frequency difference from the rules twin at p < 0.01 blocks promotion.
- Picks are compared among candidates whose maximum loss is within 10% of the rules
  choice's maximum loss, or scores are reported both ways.
- Tier A needs "not worse than the rules twin" (D44, which amends OD-16 for that tier);
  Tier B needs to beat the rules twin and the keyed-random baseline (OD-16).
- The shadow book is descriptive only.
- Owner orders are excluded from every score.
- Step 15a may only tighten these rules.

### 19.3 Veto test

A veto model earns VETO only if trades it would veto have a lower mean normalised
outcome than trades it would pass, one-sided, clustered by expiry, with a veto rate of
at most 25%.

### 19.4 Calibration gate (OD-28)

A probability is used only after at least 500 out-of-time labels, at least 100 in the
minority class, and an expected calibration error whose upper bound is at most 0.05
(five bins, 90% bootstrap). Inside the abstain band the answer is treated as no answer.

### 19.5 Versions and cohorts

- A new model version bridges in Step 10f: it must agree with the old one on at least
  90% of recorded inputs before it inherits evidence.
- Evidence is pooled by quarterly cohort (D51). Only versions on the poolable list
  pool.
- Library ablation (Step 12h) measures whether retrieved context helps. A source whose
  licence is not cleared is not used in a counterfactual.
- G24 and G47 apply to every evaluation.
