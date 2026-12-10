// granivan-ledger verify (Step 0d item 7, spec 2.7): argument parsing and the run, apart
// from the entry (cli.ts) so Jest can load them.
//
//   granivan-ledger verify --database <name> (--chain <id> | --all)
//     --host <h> --port <p> --role <worker|validator|executor|registrar|updater> --password-file <path>
//
// The binding comes from the database name; the LOGIN role is <role>_<binding>; the
// password is read from the file (OD-91), so the CLI runs inside the container of the
// role it names, or in CI with throwaway values. Output: one JSON line per chain. Exit 0
// when every chain verifies, 2 on any break, 1 on any error.
import { isTestDatabaseName, LEDGER_ROLES, type Binding, type DbClientOptions } from '@granivan/db';
import { isChainId } from '../chain-id.ts';
import { verifyChainWithTail, type ChainPageSource, type StatusTailSource, type VerifyResult } from './verify.ts';

export interface VerifyArgs {
  readonly database: string;
  readonly binding: Binding;
  readonly target: { readonly chain: string } | { readonly all: true };
  readonly host: string;
  readonly port: number;
  readonly role: (typeof LEDGER_ROLES)[number];
  readonly passwordFile: string;
}

export class VerifyArgsError extends Error {
  readonly code = 'LEDGER_VERIFY_ARGS_INVALID';
  constructor(detail: string) {
    super(`LEDGER_VERIFY_ARGS_INVALID: ${detail}`);
    this.name = 'VerifyArgsError';
  }
}

const FLAGS = ['--database', '--chain', '--all', '--host', '--port', '--role', '--password-file'] as const;

export function bindingOfDatabase(name: string): Binding | null {
  for (const b of ['paper', 'live'] as const) if (name === `granivan_${b}` || isTestDatabaseName(name, b)) return b;
  return null;
}

export function parseVerifyArgs(argv: readonly string[]): VerifyArgs {
  const [command, ...rest] = argv;
  if (command !== 'verify') throw new VerifyArgsError('the only command is verify');
  const values = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i] as string;
    if (!(FLAGS as readonly string[]).includes(flag)) throw new VerifyArgsError(`unknown argument ${JSON.stringify(flag)}`);
    if (values.has(flag)) throw new VerifyArgsError(`${flag} is given twice`);
    if (flag === '--all') {
      values.set(flag, 'true');
      continue;
    }
    const v = rest[i + 1];
    if (v === undefined || v.startsWith('--')) throw new VerifyArgsError(`${flag} needs a value`);
    values.set(flag, v);
    i++;
  }
  const need = (flag: string): string => {
    const v = values.get(flag);
    if (v === undefined) throw new VerifyArgsError(`${flag} is required`);
    return v;
  };
  const database = need('--database');
  const binding = bindingOfDatabase(database);
  if (binding === null) throw new VerifyArgsError(`--database ${JSON.stringify(database)} is not granivan_paper, granivan_live or a test database`);
  const chain = values.get('--chain');
  const all = values.has('--all');
  if ((chain === undefined) === !all) throw new VerifyArgsError('give exactly one of --chain <id> and --all');
  if (chain !== undefined && !isChainId(chain)) throw new VerifyArgsError('--chain is "system" or an account id (a lowercase UUID v4)');
  const host = need('--host');
  const port = Number(need('--port'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new VerifyArgsError('--port must be an integer from 1 to 65535');
  const role = need('--role');
  if (!(LEDGER_ROLES as readonly string[]).includes(role)) throw new VerifyArgsError(`--role must be one of ${LEDGER_ROLES.join(', ')}`);
  const passwordFile = need('--password-file');
  return {
    database,
    binding,
    target: chain === undefined ? { all: true } : { chain },
    host,
    port,
    role: role as VerifyArgs['role'],
    passwordFile,
  };
}

/** The CLI's own client limits: one connection, short reads, no lock waits worth the name. */
export function verifyClientOptions(a: VerifyArgs): DbClientOptions {
  return {
    host: a.host,
    port: a.port,
    database: a.database,
    role: `${a.role}_${a.binding}`,
    passwordFile: a.passwordFile,
    binding: a.binding,
    applicationName: 'granivan-ledger-verify',
    poolSize: 1,
    connectTimeoutMs: 5000,
    lockWaitTimeoutMs: 5000,
    transactionTimeoutMs: 60_000,
  };
}

export function resultLine(r: VerifyResult): string {
  return JSON.stringify(
    r.ok
      ? { chain: r.chainId, result: 'OK', records: r.records.toString() }
      : { chain: r.chainId, result: 'BREAK', seq: r.seq.toString(), code: r.code, detail: r.detail },
  );
}

/** Verifies the target and writes one line per chain; returns the exit code (0 or 2). */
export async function runVerify(
  target: VerifyArgs['target'],
  source: ChainPageSource,
  status: StatusTailSource,
  write: (line: string) => void,
  pageSize?: number,
): Promise<0 | 2> {
  let broke = false;
  const one = async (chain: string) => {
    const r = await verifyChainWithTail(source, status, chain, pageSize);
    if (!r.ok) broke = true;
    write(resultLine(r));
  };
  if ('chain' in target) {
    await one(target.chain);
  } else {
    let after: string | null = null;
    for (;;) {
      const chains = await source.nextChains(after, 100);
      for (const c of chains) await one(c);
      const last = chains.at(-1);
      if (last === undefined) break;
      after = last;
    }
  }
  return broke ? 2 : 0;
}
