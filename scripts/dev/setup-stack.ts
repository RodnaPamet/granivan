// The dev stack's database setup, one shot after Postgres is healthy (Step 1a2).
//
//   node scripts/dev/setup-stack.ts --secrets <volume root> --host <postgres host> --port <port>
//       --day-file <recorded day>
//
// 1. Bootstraps the paper binding's roles and database (scripts/db/bootstrap-roles.ts), one
//    password file per role in <root>/db (OD-91). The dev stack holds the paper database only.
// 2. Migrates granivan_paper through the one migration runner (scripts/db/migrate.ts).
// 3. Copies each zone service's own files into <root>/proc/<process>/, mode 0400: the only
//    part of the volume that service mounts at /run/secrets (G28). The files are the ones the
//    registry declares for it on the paper binding; the migrator's file is copied nowhere.
// 4. Step 1c: the paper account row (alias paper-main, scripts/db/insert-paper-account.ts)
//    with a made-up account number drawn here at random into <root>/dev, never a real one
//    and never in the repository; and one reconciled_state row from the recorded day
//    (scripts/db/seed-reconciled-state.ts, as the executor), the stand-in for the
//    Reconciler of Step 1e2 that the worker's cycle reads.
// 5. Step 1d: the paper ticket key pair, drawn once into <root>/keys by the one-off
//    generator (deploy/keys/ticket-keys.ts), then copied, mode 0400, to the one process that
//    declares each half: the signing key to validator-paper alone, the public key to
//    executor-paper (G28). A fresh stack draws a fresh pair; no key is in the repository.
// 6. Step 1f: the replay console's directory, <root>/console/, holding a copy of
//    validator_paper's database password file only (the role that reads the ledger and both
//    blob tables and writes none): `make dev-smoke` runs `granivan replay --day` with it,
//    without mounting validator-paper's own directory and its signing key (G28).
//
// Idempotent: a second run reads the passwords already there. Run inside the stack as root,
// by `make dev` (deploy/compose.dev.yml, service db-setup).
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { declaredSecrets, PROCESSES, type ProcessEntry } from '../../packages/core/src/process-registry.ts';
import { PAPER_PUBLIC_KEY, PAPER_SIGNING_KEY, writeTicketKeyPair } from '../../deploy/keys/ticket-keys.ts';

/** The zone services of the dev stack: desk and every paper process. */
export const DEV_PROCESSES: readonly ProcessEntry[] = Object.values(PROCESSES).filter((e) => !e.orderPath || e.binding === 'paper');

/** The database password files a dev process mounts: its own, on the paper binding. */
export function devSecretFiles(entry: ProcessEntry): string[] {
  return declaredSecrets(entry)
    .filter((d) => d.kind === 'db-password' && d.binding === 'paper')
    .map((d) => d.name);
}

/** The ticket key files a dev process mounts: the halves it declares, on the paper binding. */
export function devKeyFiles(entry: ProcessEntry): string[] {
  return declaredSecrets(entry)
    .filter((d) => (d.kind === 'signing-key' || d.kind === 'ticket-public-key') && d.binding === 'paper')
    .map((d) => d.name);
}

/** The one file of the replay console's directory: validator_paper's database password (Step 1f). */
export const REPLAY_PASSWORD_FILE = 'db-validator-paper';

/** The dev account's alias: the worker's dev configuration names it (observer.account_alias). */
export const DEV_ACCOUNT_ALIAS = 'paper-main';

/** A made-up paper account number (two letters, seven digits), drawn fresh for each stack. */
export function devAccountNumber(draw: (max: number) => number = randomInt): string {
  let digits = '';
  for (let i = 0; i < 7; i++) digits += String(draw(10));
  return 'DU' + digits;
}

function run(script: string, args: readonly string[]): void {
  const r = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${path.basename(script)} exited ${String(r.status)}`);
}

function main(): void {
  const { values } = parseArgs({ options: { secrets: { type: 'string' }, host: { type: 'string' }, port: { type: 'string' }, 'day-file': { type: 'string' } }, strict: true });
  const root = values.secrets;
  const host = values.host;
  const port = values.port;
  const dayFile = values['day-file'];
  if (root === undefined || host === undefined || port === undefined || dayFile === undefined) throw new Error('usage: setup-stack.ts --secrets <dir> --host <h> --port <p> --day-file <path>');
  const db = path.join(root, 'db');
  const scripts = path.join(import.meta.dirname, '..', 'db');
  run(path.join(scripts, 'bootstrap-roles.ts'), ['--binding', 'paper', '--host', host, '--port', port, '--superuser', 'postgres', '--superuser-password-file', path.join(root, 'postgres', 'pg-superuser'), '--secrets-dir', db]);
  run(path.join(scripts, 'migrate.ts'), ['--binding', 'paper', '--host', host, '--port', port, '--secrets-dir', db]);
  const keys = path.join(root, 'keys');
  mkdirSync(keys, { recursive: true, mode: 0o700 });
  writeTicketKeyPair(path.join(keys, PAPER_SIGNING_KEY), path.join(keys, PAPER_PUBLIC_KEY));
  for (const entry of DEV_PROCESSES) {
    const dir = path.join(root, 'proc', entry.name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const files = [...devSecretFiles(entry).map((n) => [db, n] as const), ...devKeyFiles(entry).map((n) => [keys, n] as const)];
    for (const [from, name] of files) {
      if (!existsSync(path.join(from, name))) throw new Error(`the setup wrote no ${name}`);
      copyFileSync(path.join(from, name), path.join(dir, name));
      chmodSync(path.join(dir, name), 0o400);
    }
  }
  const consoleDir = path.join(root, 'console');
  rmSync(consoleDir, { recursive: true, force: true });
  mkdirSync(consoleDir, { recursive: true, mode: 0o700 });
  copyFileSync(path.join(db, REPLAY_PASSWORD_FILE), path.join(consoleDir, REPLAY_PASSWORD_FILE));
  chmodSync(path.join(consoleDir, REPLAY_PASSWORD_FILE), 0o400);
  const dev = path.join(root, 'dev');
  mkdirSync(dev, { recursive: true, mode: 0o700 });
  const accountFile = path.join(dev, 'ibkr-account-id-paper');
  if (!existsSync(accountFile)) writeFileSync(accountFile, devAccountNumber(), { mode: 0o400 });
  run(path.join(scripts, 'insert-paper-account.ts'), ['--host', host, '--port', port, '--secrets-dir', db, '--alias', DEV_ACCOUNT_ALIAS, '--account-id-file', accountFile]);
  run(path.join(scripts, 'seed-reconciled-state.ts'), ['--host', host, '--port', port, '--secrets-dir', db, '--alias', DEV_ACCOUNT_ALIAS, '--day-file', dayFile]);
  process.stdout.write(`setup-stack: granivan_paper is migrated and seeded; secrets for ${DEV_PROCESSES.map((e) => e.name).join(', ')}\n`);
}

if (import.meta.main) main();
