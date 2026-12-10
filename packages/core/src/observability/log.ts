/**
 * The logger (Step 0f, spec 2.5.2): one JSON object per line, with the fields of the
 * log-line schema (packages/core/schemas/log-line.ts, which Python's logger is generated
 * from). No logger package: building, redacting and scanning a line is this file.
 *
 * Per call: build the line (`ts` from the injected Clock, never the wall clock), redact
 * it (redact.ts), serialise it, and scan it (egress-scan.ts). A line the scan still
 * fires on is dropped: `log.lines_dropped{rule}` is counted once per rule id, and a fixed
 * replacement line is written in its place, carrying the dropped line's event name and
 * the rule ids only (spec T6), so a drop is seen before Step 7f's metrics store exists.
 *
 * An event is a name, never prose: lower-case dotted words, at most 80 characters; any
 * other is written as `log.event_invalid`. A field value is a string, a safe integer, a
 * boolean or null; any other becomes a fixed marker. Logging never throws: a sink or
 * metric that throws is ignored, and a line that fails to build is replaced by a fixed
 * line. `createLogger` itself throws CONFIG_REFUSED for a known secret value that is
 * too short.
 */
import type { Binding } from '../binding-token.ts';
import type { Clock } from '../clock.ts';
import { scan } from '../egress-scan.ts';
import { isErrorCode, type ErrorCode } from '../errors.ts';
import type { MetricSink } from './metrics.ts';
import { createRedactor, type Redactor } from './redact.ts';

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'page'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** The grammar of an event name, as a pattern both the logger and the schema use. */
export const EVENT_NAME_PATTERN = '^[a-z][a-z0-9_]*(\\.[a-z0-9_]+)*$';
export const EVENT_NAME_MAX_LENGTH = 80;
export const INVALID_EVENT = 'log.event_invalid';
export const DROPPED_EVENT = 'log.line_dropped';
export const FAILED_EVENT = 'log.line_failed';
/** A field value that is not a string, a safe integer, a boolean or null. */
export const INVALID_VALUE = '[INVALID_VALUE]';

export type LogFieldValue = string | number | boolean | null;
export type LogFields = Readonly<Record<string, LogFieldValue>>;

/** One line, in the order the fields are written. */
export interface LogLine {
  readonly ts: string;
  readonly level: LogLevel;
  readonly event: string;
  readonly process: string;
  readonly binding: Binding | null;
  readonly code: ErrorCode | null;
  readonly job: string | null;
  readonly job_id: string | null;
  readonly attempt: number | null;
  readonly trace_id: string | null;
  readonly span_id: string | null;
  readonly fields: Readonly<Record<string, LogFieldValue>>;
}

/** What a child logger adds to every line it writes. */
export interface BoundFields {
  readonly job?: string | null;
  readonly job_id?: string | null;
  readonly attempt?: number | null;
  readonly trace_id?: string | null;
  readonly span_id?: string | null;
  readonly fields?: LogFields;
}

/** Where lines go: stderr in a main, an array in a test. */
export interface LineSink {
  write(line: string): void;
}

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, code: ErrorCode, fields?: LogFields): void;
  page(event: string, code: ErrorCode, fields?: LogFields): void;
  child(bound: BoundFields): Logger;
}

export interface LoggerOptions {
  readonly clock: Clock;
  readonly sink: LineSink;
  readonly process: string;
  readonly binding: Binding | null;
  /** The lowest level written. */
  readonly level: LogLevel;
  readonly metrics: MetricSink;
  /** The exact secret values this process holds (its account ids), each 5 characters or more. */
  readonly knownSecretValues?: readonly string[];
  /** Tests only: a redactor in place of the default, to show that the scan still drops what it lets through. */
  readonly redactor?: Redactor;
}

const EVENT_NAME = new RegExp(EVENT_NAME_PATTERN);
const RANK: Readonly<Record<LogLevel, number>> = { debug: 0, info: 1, warn: 2, error: 3, page: 4 };

export const isEventName = (name: unknown): name is string => typeof name === 'string' && name.length <= EVENT_NAME_MAX_LENGTH && EVENT_NAME.test(name);

function fieldValue(v: unknown): LogFieldValue {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number' && Number.isSafeInteger(v)) return v;
  return INVALID_VALUE;
}

const textOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const integerOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

function cleanFields(fields: unknown): Record<string, LogFieldValue> {
  const out: Record<string, LogFieldValue> = {};
  if (typeof fields !== 'object' || fields === null) return out;
  for (const [k, v] of Object.entries(fields)) out[k] = fieldValue(v);
  return out;
}

/**
 * The class name and SQLSTATE of an error, never its message: a message can carry a
 * value (a driver quotes the row it refused). For an `error` line's fields.
 */
export function errorFields(err: unknown): { error_class: string; sqlstate: string | null } {
  let errorClass = 'unknown';
  let sqlstate: string | null = null;
  if (typeof err === 'object' && err !== null) {
    const ctor: unknown = (err as { constructor?: unknown }).constructor;
    const name = typeof ctor === 'function' ? (ctor as { name?: unknown }).name : undefined;
    if (typeof name === 'string' && /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(name)) errorClass = name;
    for (const key of ['sqlstate', 'code'] as const) {
      const v: unknown = (err as Record<string, unknown>)[key];
      if (typeof v === 'string' && /^[0-9A-Z]{5}$/.test(v)) {
        sqlstate = v;
        break;
      }
    }
  } else {
    errorClass = typeof err;
  }
  return { error_class: errorClass, sqlstate };
}

interface Bound {
  readonly job: string | null;
  readonly job_id: string | null;
  readonly attempt: number | null;
  readonly trace_id: string | null;
  readonly span_id: string | null;
  readonly fields: Readonly<Record<string, LogFieldValue>>;
}

const EMPTY: Bound = { job: null, job_id: null, attempt: null, trace_id: null, span_id: null, fields: {} };

export function createLogger(o: LoggerOptions): Logger {
  const redact = o.redactor ?? createRedactor({ knownSecretValues: o.knownSecretValues ?? [] });
  const threshold = RANK[o.level];

  const safeWrite = (text: string): void => {
    try {
      o.sink.write(text);
    } catch {
      // A sink that throws loses the line; logging never throws.
    }
  };

  const now = (): string => {
    try {
      return o.clock.now().toString();
    } catch {
      return '';
    }
  };

  /** The fixed line written in place of one that was dropped or could not be built: names and rule ids only. */
  const fixedLine = (event: string, level: LogLevel, fields: Readonly<Record<string, string>>): string =>
    JSON.stringify({ ts: now(), level, event, process: o.process, binding: o.binding, code: null, job: null, job_id: null, attempt: null, trace_id: null, span_id: null, fields });

  const emit = (bound: Bound, level: LogLevel, event: string, code: ErrorCode | null, fields: LogFields | undefined): void => {
    if (RANK[level] < threshold) return;
    let eventName = INVALID_EVENT;
    try {
      eventName = isEventName(event) ? event : INVALID_EVENT;
      const built: LogLine = {
        ts: o.clock.now().toString(),
        level,
        event: eventName,
        process: o.process,
        binding: o.binding,
        code: isErrorCode(code) ? code : null,
        job: bound.job,
        job_id: bound.job_id,
        attempt: bound.attempt,
        trace_id: bound.trace_id,
        span_id: bound.span_id,
        fields: { ...bound.fields, ...cleanFields(fields) },
      };
      const line = redact(built);
      const text = JSON.stringify(line);
      const hits = scan(line);
      if (hits.length === 0) {
        safeWrite(text);
        return;
      }
      for (const rule of hits) {
        try {
          o.metrics.counter('log.lines_dropped', 1, { rule });
        } catch {
          // A metric sink that throws does not stop the replacement line.
        }
      }
      safeWrite(fixedLine(DROPPED_EVENT, level, { dropped_event: eventName, rules: hits.join(',') }));
    } catch {
      safeWrite(fixedLine(FAILED_EVENT, level, { dropped_event: eventName }));
    }
  };

  const make = (bound: Bound): Logger => ({
    debug: (event, fields) => emit(bound, 'debug', event, null, fields),
    info: (event, fields) => emit(bound, 'info', event, null, fields),
    warn: (event, fields) => emit(bound, 'warn', event, null, fields),
    error: (event, code, fields) => emit(bound, 'error', event, code, fields),
    page: (event, code, fields) => emit(bound, 'page', event, code, fields),
    child: (b) =>
      make({
        job: b.job === undefined ? bound.job : textOrNull(b.job),
        job_id: b.job_id === undefined ? bound.job_id : textOrNull(b.job_id),
        attempt: b.attempt === undefined ? bound.attempt : integerOrNull(b.attempt),
        trace_id: b.trace_id === undefined ? bound.trace_id : textOrNull(b.trace_id),
        span_id: b.span_id === undefined ? bound.span_id : textOrNull(b.span_id),
        fields: { ...bound.fields, ...cleanFields(b.fields) },
      }),
  });

  return make(EMPTY);
}
