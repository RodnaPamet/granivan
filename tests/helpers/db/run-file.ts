// The harness's run record (Step 0c, item 8), written by tests/setup/db-global-setup.ts
// and read by the worker side. Holds no secret: the role secrets directory it names
// holds the 26 application-role files only. Non-privileged.
import { readFileSync } from 'node:fs';
import type { Binding } from '../../../packages/db/src/roles.ts';

export interface RunRecord {
  readonly runId: string;
  readonly host: string;
  readonly port: number;
  /** Per binding, the clone of Jest worker n at index n - 1. */
  readonly databases: Readonly<Record<Binding, readonly string[]>>;
  readonly templates: Readonly<Record<Binding, string>>;
  readonly roleSecretsDir: string;
  readonly runDir: string;
}

export class HarnessError extends Error {
  readonly code: string;
  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'HarnessError';
    this.code = code;
  }
}

export const RUN_FILE_VARIABLE = 'GRANIVAN_TEST_RUN_FILE';

export function runFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const path = env[RUN_FILE_VARIABLE];
  if (path === undefined || path === '') {
    throw new HarnessError(
      'HARNESS_NOT_INITIALISED',
      `${RUN_FILE_VARIABLE} is not set: the Jest global setup did not run (GRANIVAN_DB_HARNESS=off?)`,
    );
  }
  return path;
}

export function readRunRecord(env: NodeJS.ProcessEnv = process.env): RunRecord {
  return JSON.parse(readFileSync(runFilePath(env), 'utf8')) as RunRecord;
}
