// The dev stack's database setup, one shot after Postgres is healthy (Step 1a2).
//
//   node scripts/dev/setup-stack.ts --secrets <volume root> --host <postgres host> --port <port>
//
// 1. Bootstraps the paper binding's roles and database (scripts/db/bootstrap-roles.ts), one
//    password file per role in <root>/db (OD-91). The dev stack holds the paper database only.
// 2. Migrates granivan_paper through the one migration runner (scripts/db/migrate.ts).
// 3. Copies each zone service's own files into <root>/proc/<process>/, mode 0400: the only
//    part of the volume that service mounts at /run/secrets (G28). The files are the ones the
//    registry declares for it on the paper binding; the migrator's file is copied nowhere.
//
// Idempotent: a second run reads the passwords already there. Run inside the stack as root,
// by `make dev` (deploy/compose.dev.yml, service db-setup).
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { declaredSecrets, PROCESSES, type ProcessEntry } from '../../packages/core/src/process-registry.ts';

/** The zone services of the dev stack: desk and every paper process. */
export const DEV_PROCESSES: readonly ProcessEntry[] = Object.values(PROCESSES).filter((e) => !e.orderPath || e.binding === 'paper');

/** The database password files a dev process mounts: its own, on the paper binding. */
export function devSecretFiles(entry: ProcessEntry): string[] {
  return declaredSecrets(entry)
    .filter((d) => d.kind === 'db-password' && d.binding === 'paper')
    .map((d) => d.name);
}

function run(script: string, args: readonly string[]): void {
  const r = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${path.basename(script)} exited ${String(r.status)}`);
}

function main(): void {
  const { values } = parseArgs({ options: { secrets: { type: 'string' }, host: { type: 'string' }, port: { type: 'string' } }, strict: true });
  const root = values.secrets;
  const host = values.host;
  const port = values.port;
  if (root === undefined || host === undefined || port === undefined) throw new Error('usage: setup-stack.ts --secrets <dir> --host <h> --port <p>');
  const db = path.join(root, 'db');
  const scripts = path.join(import.meta.dirname, '..', 'db');
  run(path.join(scripts, 'bootstrap-roles.ts'), ['--binding', 'paper', '--host', host, '--port', port, '--superuser', 'postgres', '--superuser-password-file', path.join(root, 'postgres', 'pg-superuser'), '--secrets-dir', db]);
  run(path.join(scripts, 'migrate.ts'), ['--binding', 'paper', '--host', host, '--port', port, '--secrets-dir', db]);
  for (const entry of DEV_PROCESSES) {
    const dir = path.join(root, 'proc', entry.name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const name of devSecretFiles(entry)) {
      const from = path.join(db, name);
      if (!existsSync(from)) throw new Error(`the bootstrap wrote no ${name}`);
      copyFileSync(from, path.join(dir, name));
      chmodSync(path.join(dir, name), 0o400);
    }
  }
  process.stdout.write(`setup-stack: granivan_paper is migrated; secrets for ${DEV_PROCESSES.map((e) => e.name).join(', ')}\n`);
}

if (import.meta.main) main();
