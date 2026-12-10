// The job envelope (Step 0f, spec 2.3.1): what a job row's data holds. A scheduled job carries
// neither a trace nor a key (its key is the period key derived at run time, and a stored trace
// would make every run of a schedule one trace); an enqueued job carries both. The handler
// receives only the payload; the trace carrier never reaches it or a ledger payload.
import { GranivanError, isTraceCarrier, type TraceCarrier } from '@granivan/core';

export type { TraceCarrier };

export interface JobEnvelope<P = unknown> {
  readonly v: 1;
  readonly payload: P;
  readonly trace: TraceCarrier | null;
  readonly idempotencyKey: string | null;
}

export type JobTriggerKind = 'schedule' | 'enqueue';

export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9:._-]{1,200}$/;

const invalid = (why: string): never => {
  throw new GranivanError('JOB_PAYLOAD_INVALID', why);
};

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Strict: exactly the four keys, and the trace and key present exactly for an enqueued job. */
export function parseEnvelope(data: unknown, trigger: JobTriggerKind): JobEnvelope {
  if (!isObject(data)) return invalid('the envelope is not an object');
  const keys = Object.keys(data).sort().join(',');
  if (keys !== 'idempotencyKey,payload,trace,v') return invalid('the envelope keys are not v, payload, trace, idempotencyKey');
  if (data['v'] !== 1) return invalid('the envelope version is not 1');
  const trace = data['trace'];
  const key = data['idempotencyKey'];
  if (trigger === 'schedule') {
    if (trace !== null) return invalid('a scheduled envelope carries a trace');
    if (key !== null) return invalid('a scheduled envelope carries an idempotency key');
    return { v: 1, payload: data['payload'], trace: null, idempotencyKey: null };
  }
  if (key === null || key === undefined) throw new GranivanError('JOB_IDEMPOTENCY_KEY_MISSING', 'an enqueued job has no idempotency key');
  if (typeof key !== 'string' || !IDEMPOTENCY_KEY_RE.test(key)) return invalid('the idempotency key is malformed');
  if (!isObject(trace) || Object.keys(trace).sort().join(',') !== 'spanId,traceId' || !isTraceCarrier(trace)) return invalid('the trace carrier is malformed');
  return { v: 1, payload: data['payload'], trace: { traceId: trace.traceId, spanId: trace.spanId }, idempotencyKey: key };
}

/** The stored envelope of a schedule: no trace, no key. */
export function scheduledEnvelope(): JobEnvelope<Record<string, never>> {
  return { v: 1, payload: {}, trace: null, idempotencyKey: null };
}
