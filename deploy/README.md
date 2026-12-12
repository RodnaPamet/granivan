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

## The dev stack

One command brings up the whole system against fakes and a recorded market day, for every
developer and for CI (`ci.yml`, job `dev-stack`). Development and CI only: paper and live
run the stack Step 7b builds.

```bash
make dev                    # build the images and start the stack; waits until it is healthy
make dev-seed               # load the recorded day into both fake brokers
make dev-smoke              # the smoke test, from inside the stack's network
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
| `db-setup` | node | — | one shot: the paper roles (`scripts/db/bootstrap-roles.ts`), the migrations (`scripts/db/migrate.ts`), and each zone service's own password file (`scripts/dev/setup-stack.ts`) |
| `replay-clock` | python | 7300 | the replayed day: `GET /v1/now`, `POST /v1/advance` (`granivan_devstack.replay_clock_service`) |
| `fake-broker-alpaca` | python | 7101 | the fake broker, `alpaca` personality, MCP over TCP |
| `fake-broker-ibkr` | python | 7102 | the fake broker, `ibkr` personality, MCP over TCP |
| `fake-claude` | python | 7400 | answers only recorded fixtures (`dev/fixtures/claude/`) |
| `fake-jev` | python | 7401 | answers only recorded fixtures (`dev/fixtures/jev/`) |
| `worker-paper` | node | 8081 | probes `/livez`, `/readyz` |
| `validator-paper` | node | 8082 | live; not ready until Step 1d writes its signing key |
| `validator-review-paper` | node | 8083 | |
| `executor-paper` | node | 8084 | |
| `desk` | node | 8080 | its live connection stays closed while the live brake holds |
| `seed`, `smoke` | python | — | one-shot tools (`make dev-seed`, `make dev-smoke`) |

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

### The fake models

`fake-claude` and `fake-jev` answer a request only when a file in
`dev/fixtures/<name>/` records it (`{"request": {method, path, body}, "response": {status,
body}}`; the body matches as JSON, whatever its key order). Any other request is refused
with 404 `no_fixture`, never answered with a made-up reply. They read no header.
