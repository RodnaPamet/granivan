// Runs a database CLI under the network guard (G49) and returns its exit status and
// output. The privileged arguments come from the tamper context (t.dbCli()).
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { REPO_ROOT } from '../repo-files.ts';

export interface CliRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export function runDbCli(script: string, args: readonly string[], env: Readonly<Record<string, string>> = {}): CliRun {
  const r = spawnSync(
    process.execPath,
    ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', join(REPO_ROOT, 'tests/setup/network-guard.setup.ts'), join(REPO_ROOT, 'scripts/db', script), ...args],
    { cwd: REPO_ROOT, encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', ...env }, timeout: 120_000 },
  );
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

export function lastJsonLine<T = Record<string, unknown>>(stdout: string): T {
  const lines = stdout.trim().split('\n');
  return JSON.parse(lines[lines.length - 1] ?? 'null') as T;
}
