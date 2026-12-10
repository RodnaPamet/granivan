// A pg connection with the password read from its secret file (OD-91), never a URL.
import pg from 'pg';
import { readPasswordFile } from '../../../packages/db/src/password-file.ts';

export interface ConnectOptions {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly passwordFile: string;
  readonly database: string;
  readonly applicationName: string;
}

export async function connectWithFile(o: ConnectOptions): Promise<pg.Client> {
  const client = new pg.Client({
    host: o.host,
    port: o.port,
    user: o.user,
    database: o.database,
    password: readPasswordFile(o.passwordFile),
    application_name: o.applicationName,
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  return client;
}
