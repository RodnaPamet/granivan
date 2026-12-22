// The configuration and secret checker (Step 0e, items 2, 4 and 5; G12, G28, G41, OD-91).
// Pure: it judges values already read (the file text, the secrets directory listing, the
// file stats and the start-required secrets' bytes); read.ts does the reading. Its order
// is fixed (spec 2.1, start steps 4 to 9), so a file with several faults always reports
// the same one first:
//   4 the YAML subset        5 the profile          6 the binding key
//   7 connection strings, secrets-root paths, empty strings as unset, then the schema
//   8 foreign binding tokens in values, and the database name
//   9 secrets: foreign names, undeclared names, file type, mode, missing, contents,
//     repeated values, a configuration value equal to a secret
// Every refusal names a key path, a secret's file name or a line; never a value.
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  bindingTokensIn,
  declaredSecrets,
  otherBinding,
  tokensOf,
  type Binding,
  type ErrorCode,
  type ProcessEntry,
  type SecretDecl,
} from '@granivan/core';
import type { z } from 'zod';
import { ConfigRefusal } from './refusal.ts';
import { SCHEMAS_BY_KIND, PROFILES, type Profile } from './schemas/index.ts';
import { parseStrictYaml, type YamlMap, type YamlValue } from './strict-yaml.ts';

export const RUN_SECRETS_PREFIX = '/run/secrets/';
export const SECRET_MAX_BYTES = 4096;

export interface SecretStat {
  readonly isFile: boolean;
  readonly isSymbolicLink: boolean;
  readonly mode: number;
  readonly size: number;
}

export interface SecretsSnapshot {
  /** Every name in the secrets directory. */
  readonly names: readonly string[];
  /** lstat of the declared start-required and checked-if-present names that exist. */
  readonly stats: ReadonlyMap<string, SecretStat>;
  /** The bytes of the declared start-required names that are regular files of a sane size. */
  readonly contents: ReadonlyMap<string, Uint8Array>;
}

export interface ConfigInputs {
  readonly entry: ProcessEntry;
  readonly file: string;
  readonly text: string;
  readonly dev: boolean;
  readonly secretsRoot: string;
  readonly secrets: SecretsSnapshot;
}

export interface ConnectionConfig {
  readonly host: string;
  readonly port: number;
  readonly name: string;
  readonly poolSize: number;
  readonly connectTimeoutMs: number;
  readonly lockWaitTimeoutMs: number;
  readonly transactionTimeoutMs: number;
  readonly applicationName: string;
}

export interface LedgerConfig {
  readonly spoolRoot: string;
  readonly sealerChildEntry: string;
  readonly lockTimeoutMs: number;
  readonly passIntervalMs: number;
  readonly sealerSeenLimitMs: number;
  readonly oldestUnsealedLimitMs: number;
}

export interface ShutdownConfig {
  /** The ceiling a container's grace period must cover (Step 7b checks stop_grace_period). */
  readonly graceMs: number;
  /** One budget per stage this kind runs, keyed by the configuration key (e.g. stop_sealer_ms). */
  readonly stages: Readonly<Record<string, number>>;
}

/** Step 1a2: the replay clock service a dev-profile file names; null in paper and live. */
export interface DevReplayClockConfig {
  readonly host: string;
  readonly port: number;
  readonly pollIntervalMs: number;
  readonly timeoutMs: number;
}

export interface CommonConfig {
  readonly profile: Profile;
  readonly devReplayClock: DevReplayClockConfig | null;
  readonly probe: { readonly host: string; readonly port: number; readonly checkTimeoutMs: number };
  readonly shutdown: ShutdownConfig;
}

/** A job class's policy, as configured (Step 0f). */
export interface JobPolicyConfig {
  readonly retryLimit: number;
  readonly retryDelaySeconds: number;
  readonly retryBackoff: boolean;
  readonly retryDelayMaxSeconds: number;
  readonly expireSeconds: number;
  readonly retentionSeconds: number;
  readonly deleteAfterSeconds: number;
  readonly concurrency: number;
  readonly heartbeatLimitSeconds: number;
}

/** The worker's queue section (Step 0f). Job classes are keyed by their class name (hyphens). */
export interface WorkerQueueConfig {
  readonly poolSize: number;
  readonly pollingIntervalSeconds: number;
  readonly jobs: Readonly<Record<string, JobPolicyConfig>>;
}

/** The worker's cycle sections (Step 1c): the Observer's and the Analyzer's inputs. */
export interface WorkerCycleConfig {
  readonly accountAlias: string;
  readonly marketData: { readonly host: string; readonly port: number; readonly connectTimeoutMs: number; readonly callTimeoutMs: number };
  readonly parametersFile: string;
  readonly quant: { readonly host: string; readonly port: number; readonly deadlineMs: number };
  /** IB-36's v0 fee row, USD decimal strings. */
  readonly feeRow: { readonly perContract: string; readonly perOrderMinimum: string };
  /** The dev stack's recorded day file whose `session_table` the cycle reads; null on paper and live. */
  readonly devSessionTableDayFile: string | null;
  /** Step 1g0: the committed session table (py/quant's generator) on paper and live; null under the dev profile. */
  readonly sessionTableFile: string | null;
  /** Step 1g2: the exit ladder's policy keys (§6.4.5), checked at the worker's start too. */
  readonly exits: { readonly exitStepSeconds: number; readonly exitMaxMinutes: number };
}

/**
 * The Validator signer's section (Step 1d). The envelope and policy figures stay decimal
 * strings here; services/validator parses them into its own decimals (G1).
 */
export interface ValidatorConfig {
  readonly accountAlias: string;
  readonly pollIntervalMs: number;
  readonly batchLimit: number;
  /** OD-08's TICKET_TTL_S. */
  readonly ticketTtlSeconds: number;
  readonly ibkrRead: { readonly host: string; readonly port: number; readonly connectTimeoutMs: number; readonly callTimeoutMs: number };
  readonly envelope: {
    readonly perTradeMaxLossFraction: string;
    readonly oneLotFloorFraction: string;
    readonly dailyLossFraction: string;
    readonly openRiskFraction: string;
    readonly drawdownFraction: string;
    readonly maxStructures: number;
  };
  readonly policy: {
    readonly nlvToleranceFraction: string;
    readonly snapshotMaxAgeSeconds: number;
    readonly quoteMaxAgeMs: number;
    readonly spreadMax: string;
    readonly limitBand: string;
    readonly limitTick: string;
    readonly marginHouseFactor: string;
    readonly entryWindow: { readonly afterOpenMinutes: number; readonly beforeCloseMinutes: number };
  };
}

/**
 * The Executor's section (Step 1e). The tick stays a decimal string here; services/executor
 * parses it into its own Price (G1).
 */
export interface ExecutorConfig {
  readonly accountAlias: string;
  readonly pollIntervalMs: number;
  readonly batchLimit: number;
  readonly leaseTtlMs: number;
  readonly ibkrOrders: { readonly host: string; readonly port: number; readonly connectTimeoutMs: number; readonly callTimeoutMs: number };
  readonly hardCapsFile: string;
  readonly quoteMaxAgeMs: number;
  readonly limitTick: string;
  /** §6.4.5 point 1's policy key: no code default. */
  readonly exitReconMaxAgeSeconds: number;
  /** Step 1g2: the exit ladder's policy keys (§6.4.5). */
  readonly exitStepSeconds: number;
  readonly exitMaxMinutes: number;
  /** Step 1e2: RECON_INTERVAL_S, the Reconciler's timer. */
  readonly reconIntervalSeconds: number;
  /** §6.4.6's `leg_skew_s`. */
  readonly legSkewSeconds: number;
  readonly skeletonParametersFile: string;
  /** Dev only: whether the Reconciler runs (paper and live: always true). */
  readonly reconcilerRuns: boolean;
  readonly gatewayRestart: { readonly timeEt: string; readonly windowBeforeMinutes: number; readonly windowAfterMinutes: number };
  /** Step 1g: the owner-control directory (the HALT sentinel and the signed command files). */
  readonly ownerControlDir: string;
  /** Step 1g: `ladder_widen_dwell_s`. */
  readonly ladderWidenDwellSeconds: number;
  /** Step 1g: the NTP reference; null on the dev stack only. */
  readonly clockSkew: { readonly ntpHost: string; readonly ntpPort: number; readonly timeoutMs: number; readonly intervalSeconds: number; readonly maxSkewMs: number } | null;
}

export interface OrderPathConfig extends CommonConfig {
  readonly kind: 'order-path';
  readonly binding: Binding;
  readonly database: ConnectionConfig;
  /** Present for the worker, the executor and the validator (Step 1d). */
  readonly ledger: LedgerConfig | null;
  /** Present for the worker. */
  readonly queue: WorkerQueueConfig | null;
  /** Present for the worker (Step 1c). */
  readonly cycle: WorkerCycleConfig | null;
  /** Present for the validator (Step 1d). */
  readonly validator: ValidatorConfig | null;
  /** Present for the executor (Step 1e). */
  readonly executor: ExecutorConfig | null;
}

/** A desk connection: the database and the account desk shows and halts there (Step 1h). */
export interface DeskConnectionConfig extends ConnectionConfig {
  readonly accountAlias: string;
}

/** Step 1h: the view API and the web desk. */
export interface DeskViewConfig {
  /** Loopback only: Tailscale Serve on the same host is the one caller (OD-99, G30). */
  readonly http: { readonly host: '127.0.0.1' | '::1'; readonly port: number };
  /** The host file holding the one allowed Tailscale login, and the session's life. */
  readonly session: { readonly allowedLoginFile: string; readonly ttlS: number };
  readonly stream: { readonly pollMs: number };
  readonly display: { readonly staleAfterS: number };
}

export interface DeskConfig extends CommonConfig {
  readonly kind: 'desk';
  readonly connections: { readonly paper: DeskConnectionConfig; readonly live: DeskConnectionConfig };
  readonly view: DeskViewConfig;
}

export type ProcessConfig = OrderPathConfig | DeskConfig;

const refuse = (code: ErrorCode, reason: string, fields: ConstructorParameters<typeof ConfigRefusal>[2] = {}): never => {
  throw new ConfigRefusal(code, reason, fields);
};

/** Every leaf of a parsed document, with its dotted key path. */
export function leaves(map: YamlMap, prefix = ''): [string, Exclude<YamlValue, YamlMap>][] {
  const out: [string, Exclude<YamlValue, YamlMap>][] = [];
  for (const [k, v] of Object.entries(map)) {
    const p = prefix === '' ? k : `${prefix}.${k}`;
    if (typeof v === 'object') out.push(...leaves(v, p));
    else out.push([p, v]);
  }
  return out;
}

/** A value that is, or carries, a database connection string (OD-91: never a URL with a password). */
export function isConnectionString(v: string): boolean {
  return v.includes('://') || /[^\s/@:]+:[^\s/@]*@/.test(v) || /password=/i.test(v);
}

function namesSecretsPath(v: string, root: string): boolean {
  if (v.startsWith(RUN_SECRETS_PREFIX) || v === '/run/secrets') return true;
  if (!v.startsWith('/')) return false;
  const resolved = path.resolve(v);
  const r = path.resolve(root);
  return resolved === r || resolved.startsWith(`${r}/`);
}

function withoutEmptyStrings(map: YamlMap): YamlMap {
  const out: Record<string, YamlValue> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v === '') continue;
    out[k] = typeof v === 'object' ? withoutEmptyStrings(v) : v;
  }
  return out;
}

function hasPath(map: YamlMap, keyPath: readonly PropertyKey[]): boolean {
  let cur: YamlValue | undefined = map;
  for (const k of keyPath) {
    if (typeof cur !== 'object' || !Object.hasOwn(cur, String(k))) return false;
    cur = (cur as YamlMap)[String(k)];
  }
  return true;
}

/** A Zod issue as a refusal: the path and the kind of fault, never the input. */
function issueRefusal(issue: z.core.$ZodIssue, data: YamlMap): never {
  const p = issue.path.map(String).join('.');
  if (issue.code === 'unrecognized_keys') {
    const key = [...issue.keys].sort()[0] ?? '';
    return refuse('CONFIG_REFUSED', `unknown key ${p === '' ? key : `${p}.${key}`}`, { keyPath: p === '' ? key : `${p}.${key}` });
  }
  if (!hasPath(data, issue.path)) return refuse('CONFIG_REFUSED', `missing required key ${p}`, { keyPath: p });
  const what =
    issue.code === 'invalid_type' ? 'has the wrong type' : issue.code === 'too_small' || issue.code === 'too_big' ? 'is out of range' : issue.code === 'invalid_format' ? 'is malformed' : 'is not an allowed value';
  return refuse('CONFIG_REFUSED', `${p} ${what}`, { keyPath: p });
}

function connectionOf(c: Record<string, unknown>): ConnectionConfig {
  return {
    host: c['host'] as string,
    port: c['port'] as number,
    name: c['name'] as string,
    poolSize: c['pool_size'] as number,
    connectTimeoutMs: c['connect_timeout_ms'] as number,
    lockWaitTimeoutMs: c['lock_wait_timeout_ms'] as number,
    transactionTimeoutMs: c['transaction_timeout_ms'] as number,
    applicationName: c['application_name'] as string,
  };
}

function commonOf(d: Record<string, unknown>, profile: Profile): CommonConfig {
  const probe = d['probe'] as Record<string, number | string>;
  const sd = d['shutdown'] as { grace_ms: number; stages: Record<string, number> };
  const rc = d['dev_replay_clock'] as Record<string, string | number> | undefined;
  return {
    profile,
    devReplayClock:
      rc === undefined
        ? null
        : { host: rc['host'] as string, port: rc['port'] as number, pollIntervalMs: rc['poll_interval_ms'] as number, timeoutMs: rc['timeout_ms'] as number },
    probe: { host: probe['host'] as string, port: probe['port'] as number, checkTimeoutMs: probe['check_timeout_ms'] as number },
    shutdown: { graceMs: sd.grace_ms, stages: { ...sd.stages } },
  };
}

function queueOf(d: Record<string, unknown>): WorkerQueueConfig | null {
  const q = d['queue'] as Record<string, number> | undefined;
  const jobs = d['jobs'] as Record<string, Record<string, number | boolean>> | undefined;
  if (q === undefined || jobs === undefined) return null;
  return {
    poolSize: q['pool_size'] as number,
    pollingIntervalSeconds: q['polling_interval_s'] as number,
    jobs: Object.fromEntries(
      Object.entries(jobs).map(([k, j]) => [
        k.replaceAll('_', '-'),
        {
          retryLimit: j['retry_limit'] as number,
          retryDelaySeconds: j['retry_delay_s'] as number,
          retryBackoff: j['retry_backoff'] as boolean,
          retryDelayMaxSeconds: j['retry_delay_max_s'] as number,
          expireSeconds: j['expire_s'] as number,
          retentionSeconds: j['retention_s'] as number,
          deleteAfterSeconds: j['delete_after_s'] as number,
          concurrency: j['concurrency'] as number,
          heartbeatLimitSeconds: j['heartbeat_limit_s'] as number,
        },
      ]),
    ),
  };
}

function cycleOf(d: Record<string, unknown>): WorkerCycleConfig | null {
  const o = d['observer'] as { account_alias: string; market_data: Record<string, string | number> } | undefined;
  const a = d['analyzer'] as { parameters_file: string; quant: Record<string, string | number>; fee_row: Record<string, string> } | undefined;
  if (o === undefined || a === undefined) return null;
  const st = d['dev_session_table'] as { day_file: string } | undefined;
  const table = d['session_table'] as { file: string } | undefined;
  const exits = d['exits'] as { exit_step_s: number; exit_max_min: number } | undefined;
  if (exits === undefined) return null;
  return {
    accountAlias: o.account_alias,
    marketData: {
      host: o.market_data['host'] as string,
      port: o.market_data['port'] as number,
      connectTimeoutMs: o.market_data['connect_timeout_ms'] as number,
      callTimeoutMs: o.market_data['call_timeout_ms'] as number,
    },
    parametersFile: a.parameters_file,
    quant: { host: a.quant['host'] as string, port: a.quant['port'] as number, deadlineMs: a.quant['deadline_ms'] as number },
    feeRow: { perContract: a.fee_row['per_contract'] as string, perOrderMinimum: a.fee_row['per_order_minimum'] as string },
    devSessionTableDayFile: st === undefined ? null : st.day_file,
    sessionTableFile: table === undefined ? null : table.file,
    exits: { exitStepSeconds: exits.exit_step_s, exitMaxMinutes: exits.exit_max_min },
  };
}

function validatorOf(d: Record<string, unknown>): ValidatorConfig | null {
  const v = d['validator'] as Record<string, unknown> | undefined;
  if (v === undefined) return null;
  const r = v['ibkr_read'] as Record<string, string | number>;
  const e = v['envelope'] as Record<string, string | number>;
  const p = v['policy'] as Record<string, unknown>;
  return {
    accountAlias: v['account_alias'] as string,
    pollIntervalMs: v['poll_interval_ms'] as number,
    batchLimit: v['batch_limit'] as number,
    ticketTtlSeconds: v['ticket_ttl_s'] as number,
    ibkrRead: { host: r['host'] as string, port: r['port'] as number, connectTimeoutMs: r['connect_timeout_ms'] as number, callTimeoutMs: r['call_timeout_ms'] as number },
    envelope: {
      perTradeMaxLossFraction: e['per_trade_max_loss_fraction'] as string,
      oneLotFloorFraction: e['one_lot_floor_fraction'] as string,
      dailyLossFraction: e['daily_loss_fraction'] as string,
      openRiskFraction: e['open_risk_fraction'] as string,
      drawdownFraction: e['drawdown_fraction'] as string,
      maxStructures: e['max_structures'] as number,
    },
    policy: {
      nlvToleranceFraction: p['nlv_tolerance_fraction'] as string,
      snapshotMaxAgeSeconds: p['snapshot_max_age_s'] as number,
      quoteMaxAgeMs: p['quote_max_age_ms'] as number,
      spreadMax: p['spread_max'] as string,
      limitBand: p['limit_band'] as string,
      limitTick: p['limit_tick'] as string,
      marginHouseFactor: p['margin_house_factor'] as string,
      entryWindow: { afterOpenMinutes: p['entry_after_open_minutes'] as number, beforeCloseMinutes: p['entry_before_close_minutes'] as number },
    },
  };
}

function executorOf(d: Record<string, unknown>): ExecutorConfig | null {
  const x = d['executor'] as Record<string, unknown> | undefined;
  if (x === undefined) return null;
  const o = x['ibkr_orders'] as Record<string, string | number>;
  const r = x['gateway_restart'] as Record<string, string | number>;
  return {
    accountAlias: x['account_alias'] as string,
    pollIntervalMs: x['poll_interval_ms'] as number,
    batchLimit: x['batch_limit'] as number,
    leaseTtlMs: x['lease_ttl_ms'] as number,
    ibkrOrders: { host: o['host'] as string, port: o['port'] as number, connectTimeoutMs: o['connect_timeout_ms'] as number, callTimeoutMs: o['call_timeout_ms'] as number },
    hardCapsFile: x['hard_caps_file'] as string,
    quoteMaxAgeMs: x['quote_max_age_ms'] as number,
    limitTick: x['limit_tick'] as string,
    exitReconMaxAgeSeconds: x['exit_recon_max_age_s'] as number,
    exitStepSeconds: x['exit_step_s'] as number,
    exitMaxMinutes: x['exit_max_min'] as number,
    reconIntervalSeconds: x['recon_interval_s'] as number,
    legSkewSeconds: x['leg_skew_s'] as number,
    skeletonParametersFile: x['skeleton_parameters_file'] as string,
    reconcilerRuns: (d['dev_reconciler'] as { run?: boolean } | undefined)?.run ?? true,
    gatewayRestart: { timeEt: r['time_et'] as string, windowBeforeMinutes: r['window_before_minutes'] as number, windowAfterMinutes: r['window_after_minutes'] as number },
    ownerControlDir: x['owner_control_dir'] as string,
    ladderWidenDwellSeconds: x['ladder_widen_dwell_s'] as number,
    clockSkew: clockSkewOf(d['clock_skew'] as Record<string, string | number> | undefined),
  };
}

function clockSkewOf(c: Record<string, string | number> | undefined): ExecutorConfig['clockSkew'] {
  if (c === undefined) return null;
  return { ntpHost: c['ntp_host'] as string, ntpPort: c['ntp_port'] as number, timeoutMs: c['timeout_ms'] as number, intervalSeconds: c['interval_s'] as number, maxSkewMs: c['max_skew_ms'] as number };
}

/** A fraction or price key written as all zeros ("0.000"). */
const isZeroText = (t: string): boolean => /^0(\.0+)?$/.test(t);

const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');

/** Step 9's checks over the snapshot; returns nothing but refuses on the first fault. */
function checkSecrets(entry: ProcessEntry, secrets: SecretsSnapshot, data: YamlMap): void {
  const declared = declaredSecrets(entry);
  const byName = new Map<string, SecretDecl>(declared.map((d) => [d.name, d]));
  const names = [...secrets.names].sort();
  // 1. A file of the other binding (order-path processes; desk declares both).
  if (entry.orderPath) {
    const foreign = otherBinding(entry.binding);
    const hit = names.find((n) => tokensOf(n).includes(foreign));
    if (hit !== undefined) refuse('SECRET_BINDING_MISMATCH', `secret ${hit} carries the binding token ${foreign}`, { secretName: hit });
  }
  // 2. A file this process does not declare.
  const undeclared = names.find((n) => !byName.has(n));
  if (undeclared !== undefined) refuse('SECRET_NOT_IN_ZONE', `${undeclared} is not declared by ${entry.name}`, { secretName: undeclared });
  const checked = declared.filter((d) => d.policy === 'start-required' || d.policy === 'checked-if-present').sort((a, b) => (a.name < b.name ? -1 : 1));
  const present = checked.filter((d) => names.includes(d.name));
  // 3. A declared entry that is not a regular file.
  for (const d of present) {
    const st = secrets.stats.get(d.name);
    if (st === undefined || st.isSymbolicLink || !st.isFile) refuse('SECRET_FILE_INVALID', `secret ${d.name} is not a regular file`, { secretName: d.name });
  }
  // 4. The wrong mode.
  for (const d of present) {
    if (((secrets.stats.get(d.name) as SecretStat).mode & 0o777) !== 0o400) {
      refuse('SECRET_FILE_MODE', `secret ${d.name} must have mode 0400`, { secretName: d.name });
    }
  }
  // 5. A start-required file missing.
  for (const d of checked) {
    if (d.policy === 'start-required' && !names.includes(d.name)) refuse('CONFIG_REFUSED', `secret ${d.name} missing`, { secretName: d.name });
  }
  // Contents: size, and no NUL, CR or LF in a password (a key file may hold LF: PEM).
  const digests: [string, string][] = [];
  for (const d of present) {
    const st = secrets.stats.get(d.name) as SecretStat;
    if (st.size < 1 || st.size > SECRET_MAX_BYTES) refuse('SECRET_FILE_INVALID', `secret ${d.name} must hold 1 to ${SECRET_MAX_BYTES} bytes`, { secretName: d.name });
    if (d.policy !== 'start-required') continue;
    const bytes = secrets.contents.get(d.name);
    if (bytes === undefined || bytes.length !== st.size) return refuse('SECRET_FILE_INVALID', `secret ${d.name} could not be read whole`, { secretName: d.name });
    if (bytes.some((b) => b === 0 || b === 0x0a || b === 0x0d)) refuse('SECRET_FILE_INVALID', `secret ${d.name} holds a NUL, CR or LF`, { secretName: d.name });
    digests.push([d.name, sha256(bytes)]);
  }
  for (let i = 0; i < digests.length; i++) {
    for (let j = i + 1; j < digests.length; j++) {
      const [a, da] = digests[i] as [string, string];
      const [b, db] = digests[j] as [string, string];
      if (da === db) refuse('CONFIG_REFUSED', `secrets ${a} and ${b} hold the same value`, { secretName: a });
    }
  }
  for (const [keyPath, v] of leaves(data)) {
    if (typeof v !== 'string') continue;
    const dv = sha256(v);
    const hit = digests.find(([, d]) => d === dv);
    if (hit !== undefined) refuse('CONFIG_REFUSED', `${keyPath} holds the value of secret ${hit[0]}`, { keyPath, secretName: hit[0] });
  }
}

export interface CheckOptions {
  /** Skip step 9 (the deploy-file test checks a committed file without a secrets directory). */
  readonly skipSecrets?: boolean;
}

export function checkProcessConfig(i: ConfigInputs, opts: CheckOptions = {}): ProcessConfig {
  const { entry } = i;
  // 4. The subset.
  const doc = parseStrictYaml(i.text, i.file);
  // 5. The profile.
  const profile = doc['profile'];
  if (profile === undefined || profile === '') refuse('CONFIG_REFUSED', 'missing required key profile', { keyPath: 'profile' });
  if (typeof profile !== 'string' || !(PROFILES as readonly string[]).includes(profile)) refuse('CONFIG_REFUSED', 'profile is not an allowed value', { keyPath: 'profile' });
  const prof = profile as Profile;
  if (entry.orderPath) {
    const allowed: readonly Profile[] = entry.binding === 'paper' ? ['dev', 'paper'] : ['live'];
    if (!allowed.includes(prof)) refuse('BINDING_MISMATCH', `profile ${prof} is not allowed for the ${entry.binding} process ${entry.name}`, { keyPath: 'profile' });
  }
  if (prof === 'dev' && !i.dev) refuse('CONFIG_REFUSED', 'profile dev needs --dev on the command line', { keyPath: 'profile' });
  if (prof !== 'dev' && i.dev) refuse('CONFIG_REFUSED', '--dev needs profile dev', { keyPath: '--dev' });
  // 6. The binding key.
  if (entry.orderPath && typeof doc['binding'] === 'string' && doc['binding'] !== '' && doc['binding'] !== entry.binding) {
    refuse('BINDING_MISMATCH', `binding does not match the process name ${entry.name}`, { keyPath: 'binding' });
  }
  // 7. Connection strings and secret paths in any value, then empty strings as unset, then the schema.
  for (const [keyPath, v] of leaves(doc)) {
    if (typeof v !== 'string') continue;
    if (isConnectionString(v)) refuse('CONFIG_REFUSED', `${keyPath}: a connection string`, { keyPath });
    if (namesSecretsPath(v, i.secretsRoot)) {
      const foreign = entry.orderPath && bindingTokensIn(v).includes(otherBinding(entry.binding));
      refuse(foreign ? 'SECRET_BINDING_MISMATCH' : 'SECRET_NOT_IN_ZONE', `${keyPath} names a path in the secrets directory`, { keyPath });
    }
  }
  const data = withoutEmptyStrings(doc);
  const schema = SCHEMAS_BY_KIND[entry.kind][prof];
  const parsed = schema.safeParse(data);
  if (!parsed.success) issueRefusal(parsed.error.issues[0] as z.core.$ZodIssue, data);
  const d = parsed.data as Record<string, unknown>;
  // Cross-key rules, naming both keys.
  const connections: [string, Record<string, number>][] = entry.orderPath
    ? [['database', d['database'] as Record<string, number>]]
    : Object.entries(d['connections'] as Record<string, Record<string, number>>).map(([b, c]) => [`connections.${b}`, c]);
  for (const [p, c] of connections) {
    if ((c['lock_wait_timeout_ms'] as number) >= (c['transaction_timeout_ms'] as number)) {
      refuse('CONFIG_REFUSED', `${p}.lock_wait_timeout_ms must be below ${p}.transaction_timeout_ms`, { keyPath: `${p}.lock_wait_timeout_ms` });
    }
  }
  // Step 0f: the stage budgets fit the grace ceiling with a 1000 ms margin for the exit.
  const sd = d['shutdown'] as { grace_ms: number; stages: Record<string, number> };
  const stageSum = Object.values(sd.stages).reduce((a, b) => a + b, 0);
  if (stageSum + 1000 > sd.grace_ms) refuse('CONFIG_REFUSED', 'the sum of shutdown.stages plus 1000 must be at most shutdown.grace_ms', { keyPath: 'shutdown.grace_ms' });
  // Step 0f: a job outlives its claim transaction and the drain before pg-boss expires it, so
  // no second attempt starts while the first's transaction is still open; back-off grows.
  const jobsRaw = d['jobs'] as Record<string, Record<string, number | boolean>> | undefined;
  if (jobsRaw !== undefined) {
    const txMs = (d['database'] as Record<string, number>)['transaction_timeout_ms'] as number;
    const drainMs = sd.stages['finish_or_release_job_ms'] ?? 0;
    for (const [k, j] of Object.entries(jobsRaw)) {
      if ((j['expire_s'] as number) * 1000 <= txMs + drainMs) {
        refuse('CONFIG_REFUSED', `jobs.${k}.expire_s x 1000 must exceed database.transaction_timeout_ms + shutdown.stages.finish_or_release_job_ms`, { keyPath: `jobs.${k}.expire_s` });
      }
      if ((j['retry_delay_max_s'] as number) < (j['retry_delay_s'] as number)) {
        refuse('CONFIG_REFUSED', `jobs.${k}.retry_delay_max_s must be at least jobs.${k}.retry_delay_s`, { keyPath: `jobs.${k}.retry_delay_max_s` });
      }
    }
  }
  // Step 1c: a cycle's reads run inside its claim transaction, so one market-data call and
  // the quant call fit in the transaction's timeout.
  const obs = d['observer'] as { market_data: Record<string, number> } | undefined;
  const ana = d['analyzer'] as { quant: Record<string, number> } | undefined;
  if (obs !== undefined && ana !== undefined) {
    const txMs = (d['database'] as Record<string, number>)['transaction_timeout_ms'] as number;
    if ((obs.market_data['call_timeout_ms'] as number) + (ana.quant['deadline_ms'] as number) >= txMs) {
      refuse('CONFIG_REFUSED', 'observer.market_data.call_timeout_ms + analyzer.quant.deadline_ms must be below database.transaction_timeout_ms', {
        keyPath: 'analyzer.quant.deadline_ms',
      });
    }
  }
  // Step 1d: every envelope fraction and price threshold is above zero (a zero would refuse
  // every entry or pass every spread silently), and the per-trade limit sits below the
  // one-lot floor (D37 widens the per-trade limit, never narrows it).
  const val = d['validator'] as { envelope: Record<string, string | number>; policy: Record<string, unknown> } | undefined;
  if (val !== undefined) {
    for (const k of ['per_trade_max_loss_fraction', 'one_lot_floor_fraction', 'daily_loss_fraction', 'open_risk_fraction', 'drawdown_fraction']) {
      if (isZeroText(val.envelope[k] as string)) refuse('CONFIG_REFUSED', `validator.envelope.${k} must be above zero`, { keyPath: `validator.envelope.${k}` });
    }
    for (const k of ['nlv_tolerance_fraction', 'spread_max', 'limit_tick']) {
      if (isZeroText(val.policy[k] as string)) refuse('CONFIG_REFUSED', `validator.policy.${k} must be above zero`, { keyPath: `validator.policy.${k}` });
    }
    const per = val.envelope['per_trade_max_loss_fraction'] as string;
    const floor = val.envelope['one_lot_floor_fraction'] as string;
    if (BigInt(per.slice(2).padEnd(6, '0')) >= BigInt(floor.slice(2).padEnd(6, '0'))) {
      refuse('CONFIG_REFUSED', 'validator.envelope.per_trade_max_loss_fraction must be below validator.envelope.one_lot_floor_fraction', {
        keyPath: 'validator.envelope.one_lot_floor_fraction',
      });
    }
  }
  // Step 1e: the entry limit's tick is above zero, and the lease outlives at least two polls
  // (a lease that lapses between polls would let a second Executor take it mid-run).
  const ex = d['executor'] as Record<string, unknown> | undefined;
  if (ex !== undefined) {
    if (isZeroText(ex['limit_tick'] as string)) refuse('CONFIG_REFUSED', 'executor.limit_tick must be above zero', { keyPath: 'executor.limit_tick' });
    if ((ex['lease_ttl_ms'] as number) <= 2 * (ex['poll_interval_ms'] as number)) {
      refuse('CONFIG_REFUSED', 'executor.lease_ttl_ms must exceed 2 x executor.poll_interval_ms', { keyPath: 'executor.lease_ttl_ms' });
    }
  }
  const ledgerRaw = d['ledger'] as Record<string, number | string> | undefined;
  if (ledgerRaw !== undefined) {
    const db = d['database'] as Record<string, number>;
    if ((db['transaction_timeout_ms'] as number) > (ledgerRaw['lock_timeout_ms'] as number) + 5000) {
      refuse('CONFIG_REFUSED', 'database.transaction_timeout_ms must be at most ledger.lock_timeout_ms + 5000', { keyPath: 'database.transaction_timeout_ms' });
    }
    if ((ledgerRaw['sealer_seen_limit_ms'] as number) <= 2 * (ledgerRaw['pass_interval_ms'] as number)) {
      refuse('CONFIG_REFUSED', 'ledger.sealer_seen_limit_ms must exceed 2 x ledger.pass_interval_ms', { keyPath: 'ledger.sealer_seen_limit_ms' });
    }
  }
  // 8. Foreign binding tokens, and the database name.
  const scan = (map: YamlMap, prefix: string, b: Binding, dbKey: string) => {
    for (const [keyPath, v] of leaves(map, prefix)) {
      if (typeof v !== 'string') continue;
      if (bindingTokensIn(v).includes(otherBinding(b))) {
        refuse(keyPath === dbKey ? 'DATABASE_BINDING_MISMATCH' : 'BINDING_MISMATCH', `${keyPath} carries the binding token ${otherBinding(b)}`, { keyPath });
      }
    }
  };
  const dbName = (c: Record<string, unknown>, keyPath: string, b: Binding) => {
    if (c['name'] !== `granivan_${b}`) refuse('DATABASE_BINDING_MISMATCH', `${keyPath} must be granivan_${b}`, { keyPath });
  };
  if (entry.orderPath) {
    scan(data, '', entry.binding, 'database.name');
    dbName(d['database'] as Record<string, unknown>, 'database.name', entry.binding);
  } else {
    const conns = data['connections'] as YamlMap;
    for (const b of ['paper', 'live'] as const) {
      scan(conns[b] as YamlMap, `connections.${b}`, b, `connections.${b}.name`);
      dbName((d['connections'] as Record<string, Record<string, unknown>>)[b] as Record<string, unknown>, `connections.${b}.name`, b);
    }
    for (const [keyPath, v] of leaves(data)) {
      if (keyPath === 'profile' || keyPath.startsWith('connections.')) continue;
      if (typeof v === 'string' && bindingTokensIn(v).length > 0) refuse('BINDING_MISMATCH', `${keyPath} carries a binding token outside connections`, { keyPath });
    }
  }
  // 9. Secrets.
  if (opts.skipSecrets !== true) checkSecrets(entry, i.secrets, data);

  const common = commonOf(d, prof);
  if (!entry.orderPath) {
    const c = d['connections'] as Record<string, Record<string, unknown>>;
    const deskConn = (x: Record<string, unknown>): DeskConnectionConfig => ({ ...connectionOf(x), accountAlias: x['account_alias'] as string });
    const http = d['http'] as Record<string, unknown>;
    const session = d['session'] as Record<string, unknown>;
    return {
      ...common,
      kind: 'desk',
      connections: { paper: deskConn(c['paper'] as Record<string, unknown>), live: deskConn(c['live'] as Record<string, unknown>) },
      view: {
        http: { host: http['host'] as '127.0.0.1' | '::1', port: http['port'] as number },
        session: { allowedLoginFile: session['allowed_login_file'] as string, ttlS: session['ttl_s'] as number },
        stream: { pollMs: (d['stream'] as Record<string, unknown>)['poll_ms'] as number },
        display: { staleAfterS: (d['display'] as Record<string, unknown>)['stale_after_s'] as number },
      },
    };
  }
  return {
    ...common,
    kind: 'order-path',
    binding: entry.binding,
    database: connectionOf(d['database'] as Record<string, unknown>),
    queue: queueOf(d),
    cycle: cycleOf(d),
    validator: validatorOf(d),
    executor: executorOf(d),
    ledger:
      ledgerRaw === undefined
        ? null
        : {
            spoolRoot: ledgerRaw['spool_root'] as string,
            sealerChildEntry: ledgerRaw['sealer_child_entry'] as string,
            lockTimeoutMs: ledgerRaw['lock_timeout_ms'] as number,
            passIntervalMs: ledgerRaw['pass_interval_ms'] as number,
            sealerSeenLimitMs: ledgerRaw['sealer_seen_limit_ms'] as number,
            oldestUnsealedLimitMs: ledgerRaw['oldest_unsealed_limit_ms'] as number,
          },
  };
}
