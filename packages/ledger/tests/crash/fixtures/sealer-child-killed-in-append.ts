// A crash-test child sealer (Step 0d, spec 3.4): child-main.ts with a port hook that
// SIGKILLs the process inside appendAndRecord, after ledger_append and before the commit.
import { runSealerChild } from '../../../src/sealer/child-run.ts';

runSealerChild({
  afterAppend: async () => {
    process.kill(process.pid, 'SIGKILL');
    await new Promise<never>(() => undefined);
  },
});
