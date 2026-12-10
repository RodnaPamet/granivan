// The job envelope (Step 0f, spec 2.3.1): strict, and the trace and key are present exactly on
// an enqueued job. The carrier is checked with packages/core's isTraceCarrier.
import { parseEnvelope, scheduledEnvelope } from './envelope.ts';

const TRACE = { traceId: '0af7651916cd43dd8448eb211c80319c', spanId: 'b7ad6b7169203331' };
const codeOf = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return 'accepted';
};

test('a scheduled envelope carries no trace and no key, and parses', () => {
  expect(parseEnvelope(scheduledEnvelope(), 'schedule')).toEqual({ v: 1, payload: {}, trace: null, idempotencyKey: null });
});

test('an enqueued envelope carries its trace and key through', () => {
  expect(parseEnvelope({ v: 1, payload: { a: 1 }, trace: TRACE, idempotencyKey: 'k:1' }, 'enqueue')).toEqual({ v: 1, payload: { a: 1 }, trace: TRACE, idempotencyKey: 'k:1' });
});

test.each([
  ['not an object', 'x', 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['an extra key', { v: 1, payload: {}, trace: TRACE, idempotencyKey: 'k', x: 1 }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['a missing key field', { v: 1, payload: {}, trace: TRACE }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['version 2', { v: 2, payload: {}, trace: TRACE, idempotencyKey: 'k' }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['a null key on an enqueued job', { v: 1, payload: {}, trace: TRACE, idempotencyKey: null }, 'enqueue', 'JOB_IDEMPOTENCY_KEY_MISSING'],
  ['a key with a space', { v: 1, payload: {}, trace: TRACE, idempotencyKey: 'a b' }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['a key over 200 characters', { v: 1, payload: {}, trace: TRACE, idempotencyKey: 'k'.repeat(201) }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['no trace on an enqueued job', { v: 1, payload: {}, trace: null, idempotencyKey: 'k' }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['an all-zero trace id', { v: 1, payload: {}, trace: { traceId: '0'.repeat(32), spanId: TRACE.spanId }, idempotencyKey: 'k' }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['an upper-case span id', { v: 1, payload: {}, trace: { traceId: TRACE.traceId, spanId: 'B7AD6B7169203331' }, idempotencyKey: 'k' }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['an extra carrier field', { v: 1, payload: {}, trace: { ...TRACE, sampled: true }, idempotencyKey: 'k' }, 'enqueue', 'JOB_PAYLOAD_INVALID'],
  ['a trace on a scheduled job', { v: 1, payload: {}, trace: TRACE, idempotencyKey: null }, 'schedule', 'JOB_PAYLOAD_INVALID'],
  ['a key on a scheduled job', { v: 1, payload: {}, trace: null, idempotencyKey: 'k' }, 'schedule', 'JOB_PAYLOAD_INVALID'],
] as const)('refused: %s', (_why, data, trigger, code) => {
  expect(codeOf(() => parseEnvelope(data, trigger))).toBe(code);
});
