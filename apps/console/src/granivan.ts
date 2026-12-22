// `granivan`, the host-console CLI (Step 1e; the "Placements this phase fixes" table: TypeScript,
// apps/console). It is run by the owner on the host, never by a process of the stack: it reads
// no environment variable and no prompt, only its arguments and the files they name. Its first
// command is the hard-caps stub signer (hard-caps.ts); Steps 1f and 1g add `replay`, `halt`
// and the ladder and lift signer.
//
// Exit status: 0 done, 1 refused (a verification that failed, a key file that is unsafe), 2
// arguments that do not parse. A refusal prints its code and detail, never a key byte.
import { codeOf } from '@granivan/core';
import { hardCapsCommand, type Io } from './hard-caps.ts';

export function main(argv: readonly string[], io: Io): number {
  const [command, ...rest] = argv;
  try {
    if (command === 'hard-caps') return hardCapsCommand(rest, io);
    io.out('usage: granivan hard-caps keygen|sign|verify');
    return 2;
  } catch (err) {
    const code = codeOf(err) ?? 'CONSOLE_ARGS_INVALID';
    io.out(`granivan: ${err instanceof Error ? err.message : code}`);
    return code === 'CONSOLE_ARGS_INVALID' ? 2 : 1;
  }
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2), { out: (line) => process.stdout.write(`${line}\n`) });
}
