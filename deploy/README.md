# deploy

Zone networks, egress allowlists, launchd plists and the licence register arrive in later
steps.

- `dev-model-budget.yaml`: the development model budget (Step 0a).
- `licence-allowlist.yaml`, `similarity-sources.yaml`: the licence audit (Step 0a2).
- `postgres/`: the pinned Postgres image (Step 0c).
- `config/<process>.yaml`: one configuration file per process of the registry
  (`packages/core/src/process-registry.ts`), checked at start by `@granivan/runtime`
  (Step 0e). Each names its profile and, for an order-path process, its binding. No file
  holds a password, a connection string or a secret path; the role and the password file
  are derived from the registry. The live files are valid but cannot start until Step 7d
  (`LIVE_NOT_ENABLED`).
- `config/dev/<process>.yaml`: the dev stack's files (Step 1a2), below.
- `compose.dev.yml`, `dev/`: the dev stack (Step 1a2), below.
- `compose.paper.yml`, `ibgw/`, `egress/`: the paper stack's broker zone (Step 1b0), below.

## The dev stack

One command brings up the whole system against fakes and a recorded market day, for every
developer and for CI (`ci.yml`, job `dev-stack`). Development and CI only: paper and live
run the stack Step 7b builds.

```bash
make dev                    # build the images and start the stack; waits until it is healthy
make dev-seed               # load the recorded day into both fake brokers
make dev-smoke              # the smoke test, from inside the stack's network, then one
                            # skeleton cycle to its sealed Proposal (Step 1c) and the
                            # Validator's Verdict on it (Step 1d)
make dev-down               # stop it and remove its volumes (database, secrets, spools)
make dev DAY=2026-12-14     # replay another recorded day (deploy/dev/days/<DAY>.json);
                            # pass the same DAY to dev-seed and dev-smoke
```

It needs Docker with Compose v2 and `make`. The images build native `linux/arm64` (MH-1):
on the Mac they run as they are; CI builds them on GitHub's hosted arm64 runner.

### Services

Every service is on one network, `granivan-dev`, which is `internal`: it has no gateway,
so nothing on it reaches the internet (G49), and the smoke test proves that first. No port
is published to the host; reach a service with `docker compose -f deploy/compose.dev.yml
exec <service> ...` or a `docker compose run` on the same network.

| Service | Image | Port | What it is |
| --- | --- | --- | --- |
| `postgres` | the pinned Postgres image | 5432 | the paper database only (`granivan_paper`) |
| `secrets-init` | python | — | one shot: the stack's secrets volume and a throwaway superuser password |
| `db-setup` | node | — | one shot: the paper roles (`scripts/db/bootstrap-roles.ts`), the migrations (`scripts/db/migrate.ts`), each zone service's own password file, the paper ticket key pair drawn per stack (`deploy/keys/ticket-keys.ts`; the signing key copied to validator-paper's directory only, the public key to executor-paper's), the paper account row `paper-main` with a made-up account number drawn per stack, and one `reconciled_state` row from the recorded day (`scripts/dev/setup-stack.ts`) |
| `replay-clock` | python | 7300 | the replayed day: `GET /v1/now`, `POST /v1/advance` (`granivan_devstack.replay_clock_service`) |
| `fake-broker-alpaca` | python | 7101 | the fake broker, `alpaca` personality, MCP over TCP |
| `fake-broker-ibkr` | python | 7102 | the fake broker, `ibkr` personality, MCP over TCP |
| `quant` | python | 7500 | py/quant's skeleton: `POST /v1/skeleton/analyze`, `GET /healthz` (Step 1c) |
| `fake-claude` | python | 7400 | answers only recorded fixtures (`dev/fixtures/claude/`) |
| `fake-jev` | python | 7401 | answers only recorded fixtures (`dev/fixtures/jev/`) |
| `worker-paper` | node | 8081 | probes `/livez`, `/readyz` |
| `validator-paper` | node | 8082 | probes `/livez`, `/readyz` (its signing key and its ledger); polls sealed Proposals and re-reads `fake-broker-ibkr` (Step 1d) |
| `validator-review-paper` | node | 8083 | |
| `executor-paper` | node | 8084 | |
| `desk` | node | 8080 | its live connection stays closed while the live brake holds |
| `seed`, `smoke` | python | — | one-shot tools (`make dev-seed`, `make dev-smoke`) |
| `cycle` | node | — | one shot, run by `make dev-smoke` after the smoke test: enqueues one `skeleton-cycle` as the worker and checks its sealed `analyzer.proposal` (origin rules, every slot OFF and ABSENT, its ALPACA_MSA blobs present, then waits for validator-paper's `validator.verdict` on it: a SIGN with its `validator.ticket`, or a REFUSE listing every failed check; the account chain verified; `scripts/dev/cycle-check.ts`) |

Each zone service starts with its file in `config/dev/` (profile `dev`, `--dev`, paper
binding only); a missing or wrong key refuses the start (G12). Each mounts only its own
directory of the secrets volume at `/run/secrets`, mode 0400 (G28); the migrator's
password stays in the setup's directory and is mounted into no service. The secrets are
random per stack and live only in its Docker volume.

### Time

The replay clock runs the recorded day at 60 times real speed, from the day file's
`start`. Every service of the stack reads its time from it through its injected clock
(G3): the TypeScript services through `dev_replay_clock` in their dev file
(`packages/runtime/src/replay-clock-source.ts`), the fake brokers through
`--replay-clock` (`granivan_core.replay_clock`). Each reads it every second and runs at the
rate in between; a jump (`POST /v1/advance`) reaches it with the next reading. A
duration or a budget (a timeout, a back-off) stays real time.

Two things do not follow it, and run in real time on this stack:

- **Postgres keeps its own clock.** The rules that read the database clock (the ticket
  expiry, the sender lease, every stored ledger instant) run at real speed, not at 60
  times. Their own tests use real Postgres with a skewed process clock (Steps 1d, 1e).
- **The worker's schedules.** pg-boss evaluates its crons on its own clock, and the
  worker's heartbeat compares them with the database clock; both stay on real time. The
  worker's own clock (its logs, its jobs' `now`) is the replay clock.

### A recorded day

`dev/days/<date>.json` holds one day: a header that states its source and licence class
and that it holds no vendor-licensed bytes, the day, the instant the replay starts at, the
rate, and the seed the fake brokers take (account, positions, chain slices, quotes and
calendar). A committed day is synthetic or `OWN` data; `granivan_devstack.day` refuses a
header that says otherwise. To replay a different day, add its file and run
`make dev DAY=<date>`, then `make dev-seed DAY=<date>`.

A day may also hold `session_table` (Step 1c): the dev stack's stand-in for the committed
session and ex-dividend table py/quant generates (Step 1g0), in the session-table document
form, `PUBLIC`.
`granivan_devstack.day` refuses one that does not hold the day's session as
`market_hours` states it. The worker's dev file names the 2026-12-14 day
(`dev_session_table.day_file`); replaying another day needs that key changed too, or the
cycle is refused SESSION_NOT_OPEN. The cycle reads the session as the replay clock reaches
it: `make dev-smoke` runs it after the smoke test advances the clock through the open, and
the session closes about six and a half real minutes later.

### The fake models

`fake-claude` and `fake-jev` answer a request only when a file in
`dev/fixtures/<name>/` records it (`{"request": {method, path, body}, "response": {status,
body}}`; the body matches as JSON, whatever its key order). Any other request is refused
with 404 `no_fixture`, never answered with a made-up reply. They read no header.

## The paper stack

Step 1b0 (OD-97) runs IB Gateway for the IBKR paper username and the read service over it,
in `compose.paper.yml`; Step 1b2 adds the order service and Step 1i takes the file over as
the Mac's production compose file. Paper only: there is no live gateway, no read-only
username and no `ibgw-read` before Phase 5 (OD-10), and every live process refuses to
start (G31). Nothing here runs in CI (G49).

### Services

- `ibgw-paper`: `ghcr.io/gnzsnz/ib-gateway`, pinned by digest in `ibgw/image.yaml`
  (OD-09's `latest` channel, 10.51 or later, IB-29). No published port; on an internal
  network with `ibkr-read-paper` and nothing else, and on an egress network whose only
  allowed hosts are its block in `egress/vault.yaml` (G29; Step 7b puts the proxy there).
  `TRADING_MODE=paper`, order precautions on (no `BYPASS_WARNING`, never
  `bypassOrderPrecautions`), incoming API connections it does not trust refused, no VNC,
  no new privileges and no capabilities (the image's NOPASSWD sudo can raise nothing). The
  start hook `ibgw/scripts/start/10-refuse-unsafe-settings.sh` stops the container before
  IBC starts if any of that is not so; `ibgw/scripts/ibc/90-scrub-password.sh` blanks the
  password in IBC's `config.ini` once the API answers. The guard
  `tests/guards/paper-gateway-keeps-order-precautions-and-publishes-no-port.test.ts` holds
  the settings the step names.
- `ibkr-read-paper`: `py/broker_ibkr` (`py/broker_ibkr/CLAUDE.md`), the broker contract's
  read tools over MCP on TCP, for the Validator signer only (§3.5). It runs the health
  check at start and on every reconnect, and stops if the gateway opens any account but
  the configured paper account.
- `ibkr-orders-paper`: `py/broker_ibkr` (Step 1b2), the broker contract's order tools
  (place, cancel, replace, get; preview answers `unsupported` until Step 5c2) and the reads
  the Executor needs, over MCP on TCP, for the Executor only: the first message of a
  connection must carry the client token, and a second connection, or one without the
  token, is dropped unanswered and logged (§3.5). It sends each order as one guaranteed
  SMART BAG at a limit on the orders clientId, never retries a write, and refuses every
  write with `GATEWAY_RESTART_WINDOW` in the daily restart window. It refuses to start
  until probe (a) (`py/broker_ibkr/probes/combo_price_sign.py`) has recorded the sign
  convention of a combination's limit as a fact file. On an internal network with the
  gateway, and on `ibkr-orders-paper-clients`, which Step 1i joins to executor-paper.

### What the host provides

- `/run/secrets/ibkr-password-paper` (mode 0400): the paper password, mounted only into
  `ibgw-paper`, read by the image as `TWS_PASSWORD_FILE`.
- `/run/secrets/ibkr-account-id-paper` (mode 0400): the paper account id, mounted only
  into `ibkr-read-paper` and `ibkr-orders-paper`.
- `/run/secrets/ibkr-orders-client-token-paper` (mode 0400): at least 32 characters, made
  on the host (for example `openssl rand -hex 32`), mounted only into `ibkr-orders-paper`
  and, from Step 1i, `executor-paper`.
- The paper ticket key pair (Step 1d), drawn once on the host by the one-off generator,
  which prints the paths it wrote and never a byte of either key, and refuses to overwrite
  a key:
  `node deploy/keys/ticket-keys.ts --signing-key <validator-paper's secrets directory>/ticket-signing-key-paper --public-key <executor-paper's secrets directory>/ticket-public-key-paper`.
  Both files are mode 0400; the signing key is mounted only into `validator-paper` (G28),
  the public key only into `executor-paper`. No live key exists before Phase 7 (G41). To
  rotate, remove both files and draw again; tickets signed under the old key stop
  verifying.
- `/etc/granivan/ibkr-orders-paper.yaml`: the order service's configuration, ibkr-read's
  keys plus `write_deadline_ms` and `client_first_line_ms`.
- `IBGW_PAPER_USERNAME` in the environment of `make`: the image has no file form of the
  username. It is never written into a tracked file.
- `/etc/granivan/ibkr-read-paper.yaml`: ibkr-read's configuration
  (`granivan_broker_ibkr.settings`): the gateway's host and port, the account's alias,
  one clientId per role (read, orders, health) and the master client id, the daily
  restart time in New York time and its window, the deadlines.
- `cosign` on the PATH, and Node and uv as for the rest of the repository.

Never log the paper username in to Client Portal or a second trading application while
the gateway runs (MH-12): IBKR ends the other session.

### Bringing it up

```bash
make paper-up      # verify the image's digest and cosign signature, write the env file, start ibgw-paper
make paper-check   # once the gateway has logged in (and any second factor is answered)
make paper-read    # the health check again, then ibkr-read-paper
make paper-orders  # the health check again, then ibkr-orders-paper (refuses until probe (a) is recorded)
make paper-down
```

`paper-up` refuses (`IBGW_IMAGE_PIN_INVALID`, `IBGW_IMAGE_SIGNATURE_MISMATCH`,
`IBGW_IMAGE_DIGEST_MISMATCH`) unless the compose file runs the pinned digest and cosign
verifies its keyless signature against the publisher identity in `ibgw/image.yaml`
(`scripts/deploy/verify-ibgw-image.ts`). It then writes `IBGW_AUTO_RESTART_TIME` and
`IBGW_MASTER_CLIENT_ID` from ibkr-read's configuration (`python -m
granivan_broker_ibkr.deploy env`), so the daily restart is configuration, never a local
clock (G3). `paper-check` prints `healthy`, or `GATEWAY_NOT_STARTED`, `GATEWAY_UNHEALTHY`
or `BINDING_MISMATCH` and exits non-zero; a gateway that cannot start is a refusal, never
a fallback, and the gateway is not restarted into a loop (`restart: "no"`).

### The paper account row

Every account-chain record needs the paper account's `account` row, and no application
role writes `account` before Step 5f (G37). The owner inserts it once, as the paper
database's migrator (`scripts/db/README` beside the bootstrap and migrate commands):

```bash
node scripts/db/insert-paper-account.ts --alias paper-main
```

It reads the account id from `/run/secrets/ibkr-account-id-paper` and prints the row's
`account_id`, never the account number.

### The hand probes

`py/broker_ibkr/probes/` holds the probes of Step 1b0 (a second client on one clientId,
an order of another clientId seen on the master client id, live or delayed paper market
data). They run by hand on the machine that holds the paper login (OA-31), never in CI;
each refuses any account but the configured paper account and prints output safe to
paste into a fact file (no password, no account id). `py/broker_ibkr/CLAUDE.md` says how.
