// `granivan`, the host-console CLI (Step 1e; the "Placements this phase fixes" table: TypeScript,
// apps/console). It is run by the owner on the host, never by a process of the stack: it reads
// no environment variable and no prompt, only its arguments and the files they name. Its first
// command is the hard-caps stub signer (hard-caps.ts); Step 1f adds `replay` (replay/), Step
// 1g `halt` and the ladder and lift signer.
//
// Exit status: 0 done, 1 refused (a verification that failed, a key file that is unsafe, a
// cycle not found), 2 arguments that do not parse, 3 a replay that did not match (a DIFF, an
// absent blob or a chain break). A refusal prints its code and detail, never a key byte.
import { codeOf, systemClock, type Clock } from '@granivan/core';
import { hardCapsCommand, type Io } from './hard-caps.ts';
import { ownerCommand } from './owner-command.ts';
import { replayCommand } from './replay/command.ts';

function refused(err: unknown, io: Io): number {
  const code = codeOf(err) ?? 'CONSOLE_ARGS_INVALID';
  io.out(`granivan: ${err instanceof Error ? err.message : code}`);
  return code === 'CONSOLE_ARGS_INVALID' ? 2 : 1;
}

/** `clock` is the host's: the console is run by the owner, not by a process of the stack. */
export function main(argv: readonly string[], io: Io, clock: Clock = systemClock): number | Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === 'hard-caps') return hardCapsCommand(rest, io);
    if (command === 'halt' || command === 'command') return ownerCommand(command, rest, io, clock);
    if (command === 'replay') return replayCommand(rest, io).catch((err: unknown) => refused(err, io));
    io.out('usage: granivan hard-caps keygen|sign|verify | granivan replay <cycle-id>|--day <date> ... | granivan halt --dir <dir> | granivan command sign lift|unfreeze|ladder|adopt ...');
    return 2;
  } catch (err) {
    return refused(err, io);
  }
}

if (import.meta.main) {
  void Promise.resolve(main(process.argv.slice(2), { out: (line) => process.stdout.write(`${line}\n`) })).then((code) => {
    process.exitCode = code;
  });
}
