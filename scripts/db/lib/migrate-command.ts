// The checks of the migrate command, in order, each before the next step (Step 0c,
// items 1 and 2). Pure; scripts/db/migrate.ts runs them and then applies.
import { ArgsError, parseArgs, port, required } from './args.ts';
import { isTestDatabaseName, tradingDatabase, type Binding } from '../../../packages/db/src/roles.ts';

export const LIVE_FLAG = 'i-am-applying-a-promoted-manifest';

export class MigrateRefusal extends Error {
  readonly code: 'LIVE_MIGRATION_NOT_ALLOWED' | 'MIGRATE_DATABASE_NAME_REFUSED';
  constructor(code: MigrateRefusal['code'], detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'MigrateRefusal';
    this.code = code;
  }
}

export interface MigrateArgs {
  readonly binding: Binding;
  readonly host: string;
  readonly port: number;
  readonly secretsDir: string;
  readonly database: string;
}

export function parseMigrateArgs(argv: readonly string[]): MigrateArgs {
  const code = 'MIGRATE_ARGS_INVALID';
  const { values, flags } = parseArgs(argv, { values: ['binding', 'host', 'port', 'secrets-dir', 'database'], flags: [LIVE_FLAG] }, code);
  const b = required(values, 'binding', code);
  if (b !== 'paper' && b !== 'live') throw new ArgsError(code, '--binding must be paper or live');
  // G41: the live database is never migrated by habit. Step 7d replaces this flag with
  // the promoted-manifest check (G31). Refused before the secrets are read or a socket opened.
  if (b === 'live' && !flags.has(LIVE_FLAG)) {
    throw new MigrateRefusal('LIVE_MIGRATION_NOT_ALLOWED', `--binding live needs --${LIVE_FLAG}`);
  }
  if (b === 'paper' && flags.has(LIVE_FLAG)) throw new ArgsError(code, `--${LIVE_FLAG} is for --binding live only`);
  const database = values.get('database') ?? tradingDatabase(b);
  if (database !== tradingDatabase(b) && !isTestDatabaseName(database, b)) {
    throw new MigrateRefusal('MIGRATE_DATABASE_NAME_REFUSED', `${database} is neither ${tradingDatabase(b)} nor a test database of ${b}`);
  }
  return {
    binding: b,
    host: required(values, 'host', code),
    port: port(required(values, 'port', code), code),
    secretsDir: required(values, 'secrets-dir', code),
    database,
  };
}
