#!/usr/bin/env node
// The entry of granivan-ledger (Step 0d item 7). Run as `node packages/ledger/src/verify/cli.ts
// verify …`; never imported by a test (the logic is in cli-lib.ts). Exit 0 verified, 2 a
// break, 1 an error.
import { createDbClient } from '@granivan/db';
import { parseVerifyArgs, runVerify, verifyClientOptions, VerifyArgsError } from './cli-lib.ts';
import { postgresChainSource, postgresStatusTailSource } from './verify.ts';

async function main(argv: readonly string[]): Promise<number> {
  let args;
  try {
    args = parseVerifyArgs(argv);
  } catch (err) {
    process.stderr.write(`${err instanceof VerifyArgsError ? err.message : String(err)}\n`);
    return 1;
  }
  const db = createDbClient(verifyClientOptions(args));
  try {
    return await runVerify(args.target, postgresChainSource(db), postgresStatusTailSource(db), (line) => process.stdout.write(`${line}\n`));
  } catch (err) {
    process.stderr.write(`granivan-ledger: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  } finally {
    await db.close().catch(() => undefined);
  }
}

process.exitCode = await main(process.argv.slice(2));
