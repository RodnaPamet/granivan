# apps/console

The `granivan` host-console CLI (TypeScript, the Phase 1 "Placements this phase fixes"
table). The owner runs it on the host; no process of the stack runs it. The root
[CLAUDE.md](../../CLAUDE.md) holds the index of every G rule, what enforces each one, the
working agreements and the commands; §11 holds the full text. This file names the rules
that bind this directory.

## Rules that bind this directory

- **G28.** A key it signs with lives in a file readable by the operator only, outside every
  repository and every container mount; it is read from the path an argument names, never
  from an environment variable or a prompt, and no output carries a byte of it
  (`apps/console/src/hard-caps.test.ts`,
  `tests/guards/hard-caps-signing-key-stays-with-the-operator.test.ts`).
- **G12.** What it signs is checked against its schema first; a hard-caps file that does
  not verify refuses every entry at the Executor.
- **G3.** It reads no clock for anything it signs.
- **G41.** It draws paper keys only in this phase: the public half must carry the name
  executor-paper declares.

## As built

- Step 1e: `granivan hard-caps keygen|sign|verify` (`src/hard-caps.ts`), the v0 hard-caps
  stub signer (§6.4.4). It signs the body's content id (`granivan.hard-caps/1`) with
  Ed25519, the ticket's suite. Every file is written exclusively; nothing is overwritten.
  Step 4c renames it `granivan mandate sign`; Step 4h retires it.

- Step 1f: `granivan replay <cycle-id>` and `granivan replay --day <date>` (`src/replay/`):
  as `validator_<binding>` (the one role that reads the ledger and both blob tables and
  writes none), with the password from `--password-file`, and py/quant at `--quant`. It
  re-runs SESSION, SNAPSHOT, CANDIDATES, RULES (every model slot ABSENT), VALIDATOR and
  OUTCOME from the recorded inputs and the recorded clock and prints one canonical JSON
  line per cycle, per chain and a summary (the day report). An absent blob is BLOB_ABSENT,
  never a match, and the replay continues. Exit 0 a full match with every chain verified,
  3 otherwise. On the dev stack `make dev-smoke` runs it (service `replay`, mounting only
  `console/`, the copy of validator_paper's password file).

## Rules that bind the replay

- **G3.** It reads no clock: every instant is a recorded one; its output is the same on
  every run (`tests/tamper/recorded-day-replays-and-verifies-without-blobs.test.ts`).
- **G19, G43.** It reads IBKR bytes (the VenueQuote) only under the Validator's role, the
  one that may read them, and writes no byte anywhere.
- **G26.** A refused or NO_TRADE cycle replays like a trade.

## Its codes (tool codes of packages/core/src/errors.ts)

| Code | Raised by | When |
| --- | --- | --- |
| `CONSOLE_ARGS_INVALID` | `src/granivan.ts`, `src/hard-caps.ts` | An unknown command or option, a missing argument, or an output file that exists (exit 2) |
| `REPLAY_CYCLE_NOT_FOUND` | `src/replay/command.ts` | No `recorder.cycle` record carries the cycle id asked for (exit 1) |
| `HARD_CAPS_KEY_UNSAFE` | `src/hard-caps.ts` | The private key file is inside a git work tree, is not a regular file, has a group or other permission bit, or is not one Ed25519 key (exit 1) |

- Step 1g: `granivan halt --dir <owner-control>` writes the HALT sentinel (mode 0444) that
  executors read; `granivan command sign lift|unfreeze|ladder|adopt` (`src/owner-command.ts`)
  signs one owner command with the hard-caps key under `granivan.owner-command/1` and
  writes it once to `<dir>/commands/<id>.json`. It takes the command's time from
  `--issued-at <UTC instant>` and reads no clock (G3); its life is 240 s, under the
  Executor's 5-minute limit. A negative `--quantity` is written `--quantity=-1`.
