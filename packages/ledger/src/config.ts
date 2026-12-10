// Required-option validation (Step 0d item 5, spec 2.10). Every key is required, with no
// default; a missing or invalid one is LEDGER_CONFIG_INVALID naming the key. Step 0e's
// typed loader replaces this for production processes.
import { isAbsolute } from 'node:path';
import { isTestDatabaseName, tradingDatabase, type Binding } from '@granivan/db';
import { LedgerError } from './codes.ts';

export const PROCESS_NAME_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export function configInvalid(key: string, why: string): never {
  throw new LedgerError('LEDGER_CONFIG_INVALID', `${key} ${why}`);
}

export function optionsObject(input: unknown, name: string): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) configInvalid(name, 'must be an object');
  return input as Record<string, unknown>;
}

export function requireKey(o: Record<string, unknown>, key: string): unknown {
  const v = o[key];
  if (v === undefined) configInvalid(key, 'is required');
  return v;
}

export function intOption(o: Record<string, unknown>, key: string, min: number, max: number): number {
  const v = requireKey(o, key);
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) configInvalid(key, `must be an integer from ${min} to ${max}`);
  return v;
}

export function absolutePathOption(o: Record<string, unknown>, key: string): string {
  const v = requireKey(o, key);
  if (typeof v !== 'string' || !isAbsolute(v)) configInvalid(key, 'must be an absolute path');
  return v;
}

export function bindingOption(o: Record<string, unknown>): Binding {
  const v = requireKey(o, 'binding');
  if (v !== 'paper' && v !== 'live') configInvalid('binding', 'must be paper or live');
  return v;
}

/** The database must be the binding's own: granivan_<b> or a harness name of the same binding. */
export function databaseOption(o: Record<string, unknown>, binding: Binding): string {
  const v = requireKey(o, 'database');
  if (typeof v !== 'string' || (v !== tradingDatabase(binding) && !isTestDatabaseName(v, binding))) {
    configInvalid('database', `must be ${tradingDatabase(binding)} or a test database of binding ${binding}`);
  }
  return v;
}

export function processNameOption(o: Record<string, unknown>): string {
  const v = requireKey(o, 'processName');
  if (typeof v !== 'string' || !PROCESS_NAME_RE.test(v) || Buffer.byteLength(v, 'utf8') > 63) {
    configInvalid('processName', 'must match ^[a-z][a-z0-9]*(-[a-z0-9]+)*$ and be at most 63 bytes');
  }
  return v;
}

export function functionOption<T>(o: Record<string, unknown>, key: string): T {
  const v = requireKey(o, key);
  if (typeof v !== 'function') configInvalid(key, 'must be a function');
  return v as T;
}

/** The lock wait of item 3: 1..60000 ms, required everywhere it is used. */
export function lockTimeoutOption(o: Record<string, unknown>): number {
  return intOption(o, 'lockTimeoutMs', 1, 60_000);
}
