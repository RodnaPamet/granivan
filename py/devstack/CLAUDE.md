# py/devstack

The dev stack's own services (Step 1a2; `docs/roadmap/02-architecture.md` §10 and §13.6):
the replay clock, the fake Claude and the fake Jev, the recorded-day loader, the seed
command and the smoke test. Development and CI only: no registry process imports it, and
it runs only in the dev stack's image (`deploy/dev/python/Dockerfile`,
`deploy/compose.dev.yml`). The root [CLAUDE.md](../../CLAUDE.md) holds the index of every G
rule, what enforces each one, the working agreements and the commands; §11 holds the full
text. This file names the rules that bind this directory. A new rule that binds it goes here.

## Rules that bind this directory

- **G3.** The replay clock service (`replay_clock_service.py`) is the clock of the stack:
  it is the one module here that reads the process's monotonic clock, to run the replayed
  day. Every other service reads it through its injected clock
  (`granivan_core.replay_clock`, `packages/runtime/src/replay-clock-source.ts`). The replayed
  day never steps backwards: a jump back is refused (409)
  (`tests/guards/processes-take-the-clock-from-the-start-sequence.test.ts`).
- **G22.** A fake model server answers only from a recorded fixture file in
  `deploy/dev/fixtures/<name>/` and refuses any other request with 404 `no_fixture`: never
  a made-up answer, so a missing answer reaches the caller as missing. It reads no header,
  so a key a caller sends goes nowhere.
- **G19.** A recorded day (`deploy/dev/days/<date>.json`) states its source and its licence
  class in its header, holds no vendor-licensed bytes (`vendor_bytes: false`), and is `OWN`
  or `PUBLIC`; `day.py` refuses any other. Vendor data never enters the repository.
- **G3 (Step 1c).** A recorded day's `session_table` is the dev stack's session table (paper
  and live read py/quant's committed one from Step 1g0); `day.py` refuses one its reader
  refuses or that disagrees with the day's `market_hours`.
- **G49.** The stack's network is internal: nothing on it reaches the internet, and the
  smoke test proves it before anything else. Tests here use loopback only.
- **G7.** The seed command waits for a fake broker to listen, but never resends a call.

## Layout

`src/granivan_devstack/`: `replay_clock_service.py`, `model_fixtures.py`, `day.py`,
`seed.py`, `smoke.py`, `secrets_init.py` (the stack's secrets volume, before Postgres
starts). Tests in `tests/`, on loopback.
