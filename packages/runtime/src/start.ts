// The start sequence (Step 0e, spec 2.1; G12, G28, G31, G41). Every main calls
// startProcess, which runs these steps in this order and makes no socket before step 12:
//    1 argv              1b no PG* variable      2 the registry entry and kind
//    3 the live brake    4-9 the configuration and the secrets (config/check.ts)
//   10 the actor context 11 the spool (worker, executor): where its root resolves, then open
//   12 connect, and check current_database() and the database_binding row
//   13 the sealer child (worker, executor)       13b the process's own start (the worker's queue)
//   14 the probe server, then one line
// A running process stops in the stages of shutdown.ts (Step 0f): stop taking work, finish or
// release the job in flight (worker), stop the sealer child (killed if its budget runs out),
// close the database, flush the logs.
// A refusal writes one line, `refused <CODE>: <reason>`, and exits with statusOf(code).
// The reason names a flag, a key, a file name or a line, never a value.
//
// runStart is the same sequence with its constants as parameters, for in-process tests
// (Q15). A main cannot reach another secrets root: the argv parser has no flag for it.
import path from 'node:path';
import {
  codeOf,
  createLogger,
  databasePasswordDecl,
  GranivanError,
  LIVE_BINDING_ENABLED,
  lookupProcess,
  roleOf,
  noopMetrics,
  runStages,
  serviceContext,
  systemClock,
  type ActorContext,
  type Binding,
  type Clock,
  type ErrorCode,
  type Logger,
  type MetricSink,
  type ProcessEntry,
  type ProcessKind,
  type ShutdownStage,
} from '@granivan/core';
import { createDbClient, type DbClient, type DbClientOptions } from '@granivan/db';
import { createLedgerWritableReader, type SealerChildHandle, type SealerEvent, type SpoolHealth, type SpoolWriter } from '@granivan/ledger';
import { checkProcessConfig, type ConnectionConfig, type DeskConfig, type OrderPathConfig, type ProcessConfig } from './config/check.ts';
import { readConfigText, readSecretsSnapshot, type SecretsFs } from './config/read.ts';
import { formatRefusal } from './config/refusal.ts';
import { checkDatabaseBinding, databaseBindingCheck, databaseCheck } from './database-binding.ts';
import { checkSpoolRootBinding, forkSealer, ledgerReadyCheck, openProcessSpool, watchSealer } from './ledger-ready.ts';
import { startProbeServer, type ProbeServer } from './probe-server.ts';
import { singleFlightReadiness, type ReadinessReport, type ReadyCheck } from './readiness.ts';
import { startReplayClock } from './replay-clock-source.ts';
import { installShutdown, STAGE_ORDER, type StageName } from './shutdown.ts';

export const RUN_SECRETS_ROOT = '/run/secrets';

export type ExitStatus = 0 | 64 | 65 | 66 | 69 | 70;

const CONFIG_CODES: readonly ErrorCode[] = [
  'CONFIG_REFUSED',
  'BINDING_MISMATCH',
  'SECRET_NOT_IN_ZONE',
  'SECRET_BINDING_MISMATCH',
  'SECRET_FILE_MODE',
  'SECRET_FILE_INVALID',
];

/** The exit status of a refusal; total over the union (spec 2.1, the exit table). */
export function statusOf(code: ErrorCode): ExitStatus {
  if (code === 'LIVE_NOT_ENABLED') return 64;
  if (CONFIG_CODES.includes(code)) return 65;
  if (code === 'DATABASE_BINDING_MISMATCH') return 66;
  if (code === 'DATABASE_UNREACHABLE') return 69;
  return 70;
}

/** What a process adds to the runtime's sequence. */
export interface StartContext {
  readonly entry: ProcessEntry;
  readonly config: ProcessConfig;
  readonly actor: ActorContext;
  readonly secretsRoot: string;
}

/** A desk's connections (step 12): its readiness checks and how to close them. */
export interface Connected {
  readonly checks: readonly ReadyCheck[];
  close(): Promise<void>;
}

/** Step 1h: what desk's connect step is given beside the start context: its clock (G3) and logger. */
export interface DeskStartContext extends StartContext {
  /** The process clock: the replay clock on the dev stack (Step 1a2), else the system clock. */
  readonly clock: Clock;
  readonly log: Logger;
}

/** What an order-path process's own start (step 13b) is given. */
export interface ExtendContext extends StartContext {
  readonly config: OrderPathConfig;
  /** The process clock: the replay clock on the dev stack (Step 1a2), else the system clock. */
  readonly clock: Clock;
  readonly binding: Binding;
  readonly db: DbClient;
  readonly dbOptions: DbClientOptions;
  readonly log: Logger;
  readonly metrics: MetricSink;
  /**
   * Step 1e: this process's spool writer (null without a ledger section). The Executor seals
   * an exit's record here when the ledger is unwritable (G25); `seal` resolves after fsync.
   */
  readonly spool: SpoolWriter | null;
}

/** A process's own work on top of the runtime's (the worker's queue, Step 0f). */
export interface ProcessExtension {
  readonly checks: readonly ReadyCheck[];
  /** Stage stop_taking_work: take no new work. */
  stopTakingWork(): Promise<void>;
  /** Stage finish_or_release_job: let the work in flight finish; `signal` aborts on the cut. */
  drain(signal: AbortSignal): Promise<void>;
  /** The drain's cut: abandon what is still running (its transaction rolls back). */
  onDrainCut(): void;
}

export interface StartOptions {
  readonly kind: ProcessKind;
  readonly argv: readonly string[];
  /** Step 13b: an order-path process's own start, after the sealer and before the probe server. */
  readonly extend?: (ctx: ExtendContext) => Promise<ProcessExtension>;
  /** Checks after the runtime's own (the validator's signing_key). */
  readonly extraChecks?: (ctx: StartContext) => readonly ReadyCheck[];
  /** Desk only: opens its connections and checks the paper binding (step 12); Step 1h starts its view API there. */
  readonly connectDesk?: (config: DeskConfig, ctx: DeskStartContext, brake: boolean) => Promise<Connected>;
}

export interface RunStartOptions extends StartOptions {
  readonly secretsRoot: string;
  /** Read only for the PG* check of step 1b. */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdout: (line: string) => void;
  readonly stderr: (line: string) => void;
  /** Tests only; the main passes LIVE_BINDING_ENABLED. */
  readonly brake?: boolean;
  /** Tests only: the sealer child's execArgv (the network guard). */
  readonly sealerExecArgv?: readonly string[];
  /** Tests only: an fs spy for the secrets reads. */
  readonly secretsFs?: SecretsFs;
  /** Tests only: a spy for the configuration file read. */
  readonly readConfig?: (file: string) => string;
  /** The flush_logs stage: resolves once stdout and stderr have drained. */
  readonly flush?: () => Promise<void>;
}

export interface RunningProcess {
  readonly processName: string;
  readonly binding: Binding | null;
  readonly probe: { readonly host: string; readonly port: number };
  readonly sealer: SealerChildHandle | null;
  /** shutdown.grace_ms: the ceiling of the whole shutdown. */
  readonly shutdownGraceMs: number;
  readonly log: Logger;
  readiness(): Promise<ReadinessReport>;
  /** The shutdown stages of this process, in order, with their configured budgets. */
  stages(): readonly ShutdownStage[];
  /** Runs the stages; true when every one was ok. */
  stop(): Promise<boolean>;
}

export type StartOutcome =
  | { readonly kind: 'refused'; readonly code: ErrorCode | null; readonly status: ExitStatus; readonly line: string }
  | { readonly kind: 'running'; readonly handle: RunningProcess };

interface Argv {
  readonly process: string;
  readonly config: string;
  readonly dev: boolean;
}

const refuseArg = (reason: string, keyPath = '--process'): never => {
  throw new GranivanError('CONFIG_REFUSED', reason.length > 0 ? reason : keyPath);
};

/** Step 1: `--process <name> --config <absolute path> [--dev]`, each at most once; nothing else. */
export function parseArgv(argv: readonly string[]): Argv {
  let proc: string | undefined;
  let config: string | undefined;
  let dev = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--process' || a === '--config') {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) refuseArg(`${a} needs a value`);
      if ((a === '--process' ? proc : config) !== undefined) refuseArg(`${a} given more than once`);
      if (a === '--process') proc = v;
      else config = v;
      i++;
    } else if (a === '--dev') {
      if (dev) refuseArg('--dev given more than once');
      dev = true;
    } else if (a.startsWith('--')) {
      // Name the flag only: never what follows an `=`.
      refuseArg(`unknown flag ${a.split('=')[0] as string}`);
    } else {
      refuseArg(`unexpected argument at position ${String(i + 1)}`);
    }
  }
  if (proc === undefined) refuseArg('--process is required');
  if (config === undefined) refuseArg('--config is required');
  return { process: proc as string, config: config as string, dev };
}

/** Step 1b: no PG* variable and no NODE_PG_FORCE_NATIVE. Names the variable, never its value. */
export function checkEnvironment(env: Readonly<Record<string, string | undefined>>): void {
  const names = Object.keys(env)
    .filter((k) => env[k] !== undefined && (k.startsWith('PG') || k === 'NODE_PG_FORCE_NATIVE'))
    .sort();
  if (names.length > 0) throw new GranivanError('CONFIG_REFUSED', `environment variable ${names[0] as string} is set`);
}

export function dbClientOptionsOf(c: ConnectionConfig, role: string, passwordFile: string, binding: Binding): DbClientOptions {
  return {
    host: c.host,
    port: c.port,
    database: c.name,
    role,
    passwordFile,
    binding,
    applicationName: c.applicationName,
    poolSize: c.poolSize,
    connectTimeoutMs: c.connectTimeoutMs,
    lockWaitTimeoutMs: c.lockWaitTimeoutMs,
    transactionTimeoutMs: c.transactionTimeoutMs,
  };
}

/**
 * The clock a process runs on (G3): the dev stack's replay clock when a dev-profile file names
 * one (Step 1a2; the key exists only in dev schemas), else the system clock. This and
 * packages/ledger's sealer child (which reads only monotonic time) are the only places under
 * apps/, services/, packages/runtime and packages/ledger that name systemClock
 * (tests/guards/processes-take-the-clock-from-the-start-sequence.test.ts).
 */
export async function processClock(config: ProcessConfig, closers: (() => Promise<void>)[]): Promise<Clock> {
  if (config.devReplayClock === null) return systemClock;
  const rc = config.devReplayClock;
  const running = await startReplayClock({ host: rc.host, port: rc.port, pollIntervalMs: rc.pollIntervalMs, timeoutMs: rc.timeoutMs });
  closers.push(() => {
    running.stop();
    return Promise.resolve();
  });
  return running.clock;
}

function refusalLine(err: unknown): { code: ErrorCode | null; line: string } {
  const code = codeOf(err);
  if (err instanceof GranivanError) return { code, line: formatRefusal(err) };
  // A package's own error class: its code only, never its message (it may hold driver text).
  if (code !== null) return { code, line: `refused ${code}` };
  const name = err instanceof Error ? err.name : typeof err;
  return { code: null, line: `refused: internal error (${name})` };
}

export async function runStart(o: RunStartOptions): Promise<StartOutcome> {
  // On a refusal part-way, what was opened is closed in reverse; a running process stops in stages.
  const closers: (() => Promise<void>)[] = [];
  const work: Record<StageName, { run: (signal: AbortSignal) => Promise<void>; cut?: () => void }[]> = {
    stop_taking_work: [],
    finish_or_release_job: [],
    stop_sealer: [],
    close_database: [],
    flush_logs: [],
  };
  let stopping = false;
  const closeAll = async () => {
    const all = closers.splice(0).reverse();
    for (const c of all) await c().catch(() => undefined);
  };
  try {
    // 1, 1b.
    const args = parseArgv(o.argv);
    checkEnvironment(o.env);
    // 2.
    const entry = lookupProcess(args.process);
    if (entry === null) throw new GranivanError('CONFIG_REFUSED', '--process names no registered process');
    if (entry.kind !== o.kind) throw new GranivanError('BINDING_MISMATCH', `--process ${entry.name} is not a ${o.kind} process`);
    // 3. Before any file is read (G31).
    const brake = o.brake ?? LIVE_BINDING_ENABLED;
    if (entry.orderPath && entry.binding === 'live' && !brake) throw new GranivanError('LIVE_NOT_ENABLED', `${entry.name} cannot start until Step 7d`);
    // 4-9.
    const text = readConfigText(args.config, o.readConfig);
    const secrets = readSecretsSnapshot(o.secretsRoot, entry, o.secretsFs);
    const config = checkProcessConfig({ entry, file: path.basename(args.config), text, dev: args.dev, secretsRoot: o.secretsRoot, secrets });
    // 10.
    const actor = serviceContext(entry);
    const ctx: StartContext = { entry, config, actor, secretsRoot: o.secretsRoot };
    // No exporter until Step 7f; the sinks are wired so a stage, a seal and a job are counted.
    const metrics: MetricSink = noopMetrics;
    const clock = await processClock(config, closers);
    const log = createLogger({
      clock,
      sink: { write: (line) => o.stderr(line) },
      process: entry.name,
      binding: entry.orderPath ? entry.binding : null,
      level: 'warn',
      metrics,
    });
    const timeoutMs = config.probe.checkTimeoutMs;
    const checks: ReadyCheck[] = [];
    let sealer: SealerChildHandle | null = null;

    if (entry.orderPath && config.kind === 'order-path') {
      const binding = entry.binding;
      // 11.
      let writer: SpoolWriter | null = null;
      let wake = () => {};
      let health: (h: SpoolHealth) => void = () => {};
      if (config.ledger !== null) {
        checkSpoolRootBinding(config.ledger.spoolRoot, binding);
        writer = await openProcessSpool(
          { binding, database: config.database.name, processName: entry.name, ledger: config.ledger },
          () => wake(),
          (h) => health(h),
        );
        const w = writer;
        closers.push(() => w.close());
        // After the sealer child: the child stops before the writer releases the owner lock.
        work.stop_sealer.push({ run: () => w.close() });
      }
      // 12.
      const dbOptions = dbClientOptionsOf(config.database, roleOf(entry), path.join(o.secretsRoot, databasePasswordDecl(entry).name), binding);
      const db: DbClient = createDbClient(dbOptions);
      closers.push(() => db.close());
      work.close_database.push({ run: () => db.close() });
      await checkDatabaseBinding(db, { binding, database: config.database.name }, timeoutMs);
      checks.push(databaseCheck(db, timeoutMs), databaseBindingCheck(db, { binding, database: config.database.name }, timeoutMs));
      // 13.
      if (config.ledger !== null) {
        const ledger = config.ledger;
        const events = (e: SealerEvent) => {
          if (e.type === 'sealer.halted') o.stderr(`sealer halted ${e.code}`);
          if (e.type === 'sealer.sealed') metrics.counter('ledger.records_sealed', 1, { kind: 'spool' });
        };
        const handle = await forkSealer({ binding, database: config.database.name, processName: entry.name, ledger }, dbOptions, events, o.sealerExecArgv ?? []);
        sealer = handle;
        wake = () => handle.wake();
        health = (h) => handle.reportSpoolHealth(h);
        // The child stops before the writer releases the owner lock its sealer checks.
        closers.push(async () => {
          await handle.stop();
        });
        // Its cut kills the child: every unsealed line stays in the spool for the next start.
        work.stop_sealer.unshift({
          run: async () => {
            stopping = true;
            await handle.stop();
          },
          cut: () => handle.kill(),
        });
        void handle.exited.then((e) => {
          if (!stopping) o.stderr(`sealer exited code ${String(e.code)} signal ${String(e.signal)} halt ${String(e.haltCode)}`);
        });
        const reader = createLedgerWritableReader({
          db,
          processName: entry.name,
          sealerSeenLimitMs: ledger.sealerSeenLimitMs,
          oldestUnsealedLimitMs: ledger.oldestUnsealedLimitMs,
        });
        checks.push(ledgerReadyCheck(reader, watchSealer(handle)));
      }
      // 13b.
      if (o.extend !== undefined) {
        const ext = await o.extend({ ...ctx, config, binding, db, dbOptions, log, metrics, clock, spool: writer });
        checks.push(...ext.checks);
        closers.push(async () => {
          await ext.stopTakingWork();
          await ext.drain(new AbortController().signal);
        });
        work.stop_taking_work.push({ run: () => ext.stopTakingWork() });
        work.finish_or_release_job.push({ run: (signal) => ext.drain(signal), cut: () => ext.onDrainCut() });
      }
    } else if (!entry.orderPath && config.kind === 'desk') {
      if (o.connectDesk === undefined) throw new GranivanError('CONFIG_REFUSED', 'desk started without its connections');
      const connected = await o.connectDesk(config, { ...ctx, clock, log }, brake);
      closers.push(() => connected.close());
      work.close_database.push({ run: () => connected.close() });
      checks.push(...connected.checks);
    }
    checks.push(...(o.extraChecks?.(ctx) ?? []));

    // 14.
    const binding = entry.orderPath ? entry.binding : null;
    const readiness = singleFlightReadiness(checks, timeoutMs, binding);
    const probe: ProbeServer = await startProbeServer(config.probe.host, config.probe.port, readiness);
    closers.push(() => probe.close());
    // The probe closes first: an orchestrator stops sending to a process that is leaving.
    work.stop_taking_work.unshift({ run: () => probe.close() });
    work.flush_logs.push({ run: () => o.flush?.() ?? Promise.resolve() });
    const budgets = config.shutdown.stages;
    for (const name of STAGE_ORDER) {
      if (work[name].length > 0 && budgets[`${name}_ms`] === undefined) throw new GranivanError('CONFIG_REFUSED', `shutdown.stages.${name}_ms is required for this process`);
    }
    const stages = (): ShutdownStage[] =>
      STAGE_ORDER.filter((name) => budgets[`${name}_ms`] !== undefined).map((name) => {
        const items = work[name];
        return {
          name,
          budgetMs: budgets[`${name}_ms`] as number,
          // In order (the sealer child before the spool writer); a failed step does not stop the rest.
          run: async (signal: AbortSignal) => {
            let failed = 0;
            for (const i of items) await i.run(signal).catch(() => void failed++);
            if (failed > 0) throw new GranivanError('SHUTDOWN_STAGE_TIMEOUT', `${name}: ${String(failed)} step(s) failed`);
          },
          onCut: () => {
            for (const i of items) i.cut?.();
          },
        };
      });
    o.stdout(entry.orderPath ? `started ${entry.name} ${entry.binding} probe ${probe.host}:${String(probe.port)}` : `started desk probe ${probe.host}:${String(probe.port)}`);
    const handle: RunningProcess = {
      processName: entry.name,
      binding,
      probe: { host: probe.host, port: probe.port },
      sealer,
      shutdownGraceMs: config.shutdown.graceMs,
      log,
      readiness,
      stages,
      stop: async () => {
        stopping = true;
        closers.splice(0);
        return (await runStages(stages(), { metrics })).ok;
      },
    };
    return { kind: 'running', handle };
  } catch (err) {
    await closeAll();
    const { code, line } = refusalLine(err);
    o.stderr(line);
    return { kind: 'refused', code, status: code === null ? 70 : statusOf(code), line };
  }
}

/** The entry of every main: runStart with the constants, then exit on a refusal. */
export async function startProcess(opts: StartOptions): Promise<void> {
  const outcome = await runStart({
    ...opts,
    secretsRoot: RUN_SECRETS_ROOT,
    env: process.env,
    stdout: (l) => process.stdout.write(`${l}\n`),
    stderr: (l) => process.stderr.write(`${l}\n`),
    flush: async () => {
      await new Promise<void>((r) => process.stdout.write('', () => r()));
      await new Promise<void>((r) => process.stderr.write('', () => r()));
    },
  });
  if (outcome.kind === 'refused') {
    process.exitCode = outcome.status;
    // Let stderr drain, then leave: a refusal never keeps the process alive.
    setImmediate(() => process.exit(outcome.status));
    return;
  }
  const running = outcome.handle;
  installShutdown({
    stages: () => running.stages(),
    graceMs: running.shutdownGraceMs,
    exit: (s) => process.exit(s),
    onStage: (r) => {
      if (r.outcome !== 'ok') running.log.warn('shutdown.stage_not_ok', { stage: r.name, outcome: r.outcome });
    },
  });
}
