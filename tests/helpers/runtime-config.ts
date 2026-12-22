// Fixtures for the Step 0e runtime tests: a valid configuration document for each process
// kind and profile, a renderer to the YAML subset, the shared vectors, and a temporary
// secrets directory written with the modes a test asks for.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ProcessKind } from '../../packages/core/src/process-registry.ts';
import { REPO_ROOT } from './repo-files.ts';

export type Profile = 'dev' | 'paper' | 'live';
export type Doc = { [key: string]: string | number | boolean | Doc };

export interface SecretFile {
  readonly name: string;
  readonly mode: string;
  readonly content: string;
}

export interface LoaderVector {
  readonly name: string;
  readonly process: string;
  readonly dev: boolean;
  readonly config: string;
  readonly secrets: readonly SecretFile[];
  readonly expected: { readonly code: string | null; readonly key_path?: string; readonly secret?: string };
}

export const CHILD_ENTRY = path.join(REPO_ROOT, 'packages/ledger/src/sealer/child-main.ts');

export function configVectors(): { tokens: unknown[]; yaml: unknown[]; loader: LoaderVector[] } {
  return JSON.parse(readFileSync(path.join(REPO_ROOT, 'evals/config/vectors.json'), 'utf8')) as {
    tokens: unknown[];
    yaml: unknown[];
    loader: LoaderVector[];
  };
}

export function connection(binding: 'paper' | 'live', applicationName: string, over: Partial<Doc> = {}): Doc {
  return {
    host: '127.0.0.1',
    port: 5432,
    name: `granivan_${binding}`,
    pool_size: 2,
    connect_timeout_ms: 5000,
    lock_wait_timeout_ms: 2000,
    transaction_timeout_ms: 7000,
    application_name: applicationName,
    ...over,
  } as Doc;
}

/** Step 1h: the desk's view sections. */
export const DESK_VIEW_FIXTURE: Doc = {
  http: { host: '127.0.0.1', port: 0 },
  session: { allowed_login_file: '/run/granivan/desk/allowed-login', ttl_s: 43_200 },
  stream: { poll_ms: 1000 },
  display: { stale_after_s: 300 },
};

/** Step 1a2: the dev profile's replay clock section. */
export const DEV_REPLAY_CLOCK_FIXTURE: Doc = { host: 'replay-clock', port: 7300, poll_interval_ms: 1000, timeout_ms: 2000 };

/** A valid document for a kind and profile; order-path kinds take the profile's binding (dev: paper). */
export function validConfig(kind: ProcessKind, profile: Profile): Doc {
  const common: Doc = { profile, probe: { host: '127.0.0.1', port: 0, check_timeout_ms: 2000 }, shutdown: shutdownFixture(kind) };
  if (profile === 'dev') common['dev_replay_clock'] = DEV_REPLAY_CLOCK_FIXTURE;
  if (kind === 'desk') return { ...common, connections: { paper: connection('paper', 'desk', { account_alias: 'paper-main' }), live: connection('live', 'desk', { account_alias: 'live-main' }) }, ...DESK_VIEW_FIXTURE };
  const binding = profile === 'live' ? 'live' : 'paper';
  const doc: Doc = { ...common, binding, database: connection(binding, `${kind}-${binding}`) };
  if (kind === 'worker' || kind === 'executor' || kind === 'validator') {
    doc['ledger'] = {
      spool_root: '/var/lib/granivan/spool',
      sealer_child_entry: CHILD_ENTRY,
      lock_timeout_ms: 2000,
      pass_interval_ms: 500,
      sealer_seen_limit_ms: 5000,
      oldest_unsealed_limit_ms: 60_000,
    };
  }
  if (kind === 'worker') {
    doc['queue'] = { pool_size: 2, polling_interval_s: 1 };
    doc['jobs'] = { sample_daily_seal: jobPolicyFixture(), skeleton_cycle: jobPolicyFixture(), calendar_check: jobPolicyFixture(), market_tick: jobPolicyFixture() };
    doc['observer'] = OBSERVER_FIXTURE(binding);
    doc['analyzer'] = ANALYZER_FIXTURE;
    doc['exits'] = { exit_step_s: 30, exit_max_min: 10 };
    if (profile === 'dev') doc['dev_session_table'] = { day_file: path.join(REPO_ROOT, 'deploy/dev/days/2026-12-14.json') };
    else doc['session_table'] = { file: path.join(REPO_ROOT, 'py/quant/calendar/session-table.json') };
  }
  if (kind === 'validator') doc['validator'] = VALIDATOR_FIXTURE(binding);
  if (kind === 'executor') doc['executor'] = EXECUTOR_FIXTURE(binding);
  if (kind === 'executor' && profile === 'dev') doc['dev_reconciler'] = { run: false };
  if (kind === 'executor' && profile !== 'dev') doc['clock_skew'] = CLOCK_SKEW_FIXTURE;
  return doc;
}

/** Step 1e: the executor's section (its hard-caps file path is never read by a config test). */
export const EXECUTOR_FIXTURE = (binding: 'paper' | 'live'): Doc => ({
  account_alias: `${binding}-main`,
  poll_interval_ms: 1000,
  batch_limit: 10,
  lease_ttl_ms: 10_000,
  ibkr_orders: { host: '127.0.0.1', port: 7103, connect_timeout_ms: 1000, call_timeout_ms: 5000 },
  hard_caps_file: `/etc/granivan/hard-caps/hard-caps-${binding}.json`,
  quote_max_age_ms: 10_000,
  limit_tick: '0.01',
  exit_recon_max_age_s: 300,
  exit_step_s: 30,
  exit_max_min: 10,
  recon_interval_s: 60,
  leg_skew_s: 10,
  skeleton_parameters_file: '/app/py/quant/skeleton/spy_skeleton.json',
  gateway_restart: { time_et: '23:45', window_before_minutes: 5, window_after_minutes: 20 },
  owner_control_dir: '/run/granivan/owner-control',
  ladder_widen_dwell_s: 86_400,
});

/** Step 1g: the clock-skew check's reference (paper and live executors; never asked by a config test). */
export const CLOCK_SKEW_FIXTURE: Doc = { ntp_host: '127.0.0.1', ntp_port: 123, timeout_ms: 2000, interval_s: 300, max_skew_ms: 1000 };

/** Step 1d: the validator's section, D34's envelope and OD-08's 120 s ticket. */
export const VALIDATOR_FIXTURE = (binding: 'paper' | 'live'): Doc => ({
  account_alias: `${binding}-main`,
  poll_interval_ms: 1000,
  batch_limit: 10,
  ticket_ttl_s: 120,
  ibkr_read: { host: '127.0.0.1', port: 7102, connect_timeout_ms: 1000, call_timeout_ms: 2000 },
  envelope: {
    per_trade_max_loss_fraction: '0.005',
    one_lot_floor_fraction: '0.02',
    daily_loss_fraction: '0.015',
    open_risk_fraction: '0.06',
    drawdown_fraction: '0.10',
    max_structures: 4,
  },
  policy: {
    nlv_tolerance_fraction: '0.005',
    snapshot_max_age_s: 300,
    quote_max_age_ms: 10_000,
    spread_max: '0.20',
    limit_band: '0.05',
    limit_tick: '0.01',
    margin_house_factor: '1.02',
    entry_after_open_minutes: 15,
    entry_before_close_minutes: 30,
  },
});

/** Step 1c: the worker's Observer section (the account alias is per binding). */
export const OBSERVER_FIXTURE = (binding: 'paper' | 'live'): Doc => ({
  account_alias: `${binding}-main`,
  market_data: { host: '127.0.0.1', port: 7101, connect_timeout_ms: 1000, call_timeout_ms: 2000 },
});

/** Step 1c: the worker's Analyzer section. */
export const ANALYZER_FIXTURE: Doc = {
  parameters_file: path.join(REPO_ROOT, 'py/quant/skeleton/spy_skeleton.json'),
  quant: { host: '127.0.0.1', port: 7500, deadline_ms: 3000 },
  fee_row: { per_contract: '0.65', per_order_minimum: '1.00' },
};

/** Step 0f: the stage budgets each kind runs, within a 20 s grace ceiling. */
export const STAGE_FIXTURE: Readonly<Record<ProcessKind, Readonly<Record<string, number>>>> = {
  worker: { stop_taking_work_ms: 1000, finish_or_release_job_ms: 4000, stop_sealer_ms: 2000, close_database_ms: 1000, flush_logs_ms: 500 },
  executor: { stop_taking_work_ms: 1000, finish_or_release_job_ms: 4000, stop_sealer_ms: 2000, close_database_ms: 1000, flush_logs_ms: 500 },
  validator: { stop_taking_work_ms: 1000, finish_or_release_job_ms: 4000, stop_sealer_ms: 2000, close_database_ms: 1000, flush_logs_ms: 500 },
  'validator-review': { stop_taking_work_ms: 1000, close_database_ms: 1000, flush_logs_ms: 500 },
  desk: { stop_taking_work_ms: 1000, close_database_ms: 1000, flush_logs_ms: 500 },
};

export function shutdownFixture(kind: ProcessKind): Doc {
  return { grace_ms: 20_000, stages: { ...STAGE_FIXTURE[kind] } };
}

export function jobPolicyFixture(): Doc {
  return {
    retry_limit: 1,
    retry_delay_s: 1,
    retry_backoff: false,
    retry_delay_max_s: 1,
    expire_s: 60,
    retention_s: 3600,
    delete_after_s: 3600,
    concurrency: 1,
    heartbeat_limit_s: 259_200,
  };
}

export function processNameOf(kind: ProcessKind, profile: Profile): string {
  return kind === 'desk' ? 'desk' : `${kind}-${profile === 'live' ? 'live' : 'paper'}`;
}

/** Renders a document in the configuration subset (strings double-quoted, no backslash). */
export function renderYaml(doc: Doc, indent = ''): string {
  let out = '';
  for (const [k, v] of Object.entries(doc)) {
    if (typeof v === 'object') out += `${indent}${k}:\n${renderYaml(v, `${indent}  `)}`;
    else if (typeof v === 'string') out += `${indent}${k}: "${v}"\n`;
    else out += `${indent}${k}: ${String(v)}\n`;
  }
  return out;
}

export function clone(doc: Doc): Doc {
  return JSON.parse(JSON.stringify(doc)) as Doc;
}

/** Every leaf key path of a document. */
export function leafPaths(doc: Doc, prefix = ''): string[] {
  return Object.entries(doc).flatMap(([k, v]) => {
    const p = prefix === '' ? k : `${prefix}.${k}`;
    return typeof v === 'object' ? leafPaths(v, p) : [p];
  });
}

export function setPath(doc: Doc, keyPath: string, value: string | number | boolean | undefined): Doc {
  const out = clone(doc);
  const parts = keyPath.split('.');
  let cur: Doc = out;
  for (const p of parts.slice(0, -1)) {
    if (typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p] as Doc;
  }
  const last = parts[parts.length - 1] as string;
  if (value === undefined) {
    Reflect.deleteProperty(cur, last);
    return out;
  }
  cur[last] = value;
  return out;
}

export interface TempDir {
  readonly dir: string;
  remove(): void;
}

export function tempDir(prefix: string): TempDir {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A secrets directory holding exactly these files, with these modes. */
export function secretsDir(files: readonly SecretFile[]): TempDir {
  const t = tempDir('granivan-secrets-');
  for (const f of files) {
    const file = path.join(t.dir, f.name);
    writeFileSync(file, f.content, { encoding: 'latin1', mode: 0o600 });
    chmodSync(file, Number.parseInt(f.mode, 8));
  }
  return t;
}
