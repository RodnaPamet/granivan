// Spec 2.6: a span carries random ids (never the clock), a child keeps its parent's
// trace, a malformed parent starts a new trace, and the carrier cannot be changed
// through the span.
import { SteppingClock } from '../clock.ts';
import { Instant } from '../instant.ts';
import { InMemoryTracer, isTraceCarrier, noopTracer } from './trace.ts';

const clock = () => new SteppingClock(Instant.parse('2026-12-10T16:00:00.000000Z'), 1000n);

test('a root span has a 32-hex trace id and a 16-hex span id, both random', () => {
  const a = noopTracer.startSpan('job.run').carrier();
  const b = noopTracer.startSpan('job.run').carrier();
  expect(isTraceCarrier(a)).toBe(true);
  expect(a.traceId).toMatch(/^[0-9a-f]{32}$/);
  expect(a.spanId).toMatch(/^[0-9a-f]{16}$/);
  expect(a.traceId).not.toBe(b.traceId);
});

test('a child keeps the parent trace and records the parent span; a malformed parent starts a new trace', () => {
  const t = new InMemoryTracer(clock());
  const root = t.startSpan('job.run');
  const child = t.startSpan('ledger.seal', root.carrier());
  child.end('ok');
  root.end('failed');
  const [c, r] = t.spans;
  expect(c?.traceId).toBe(r?.traceId);
  expect(c?.parentSpanId).toBe(r?.spanId);
  expect(r?.parentSpanId).toBeNull();
  expect(r?.outcome).toBe('failed');
  expect(c?.durationNs).toBeGreaterThan(0n);
  const orphan = t.startSpan('job.run', { traceId: 'U1234567', spanId: '0'.repeat(16) });
  orphan.end('ok');
  expect(t.spans[2]?.parentSpanId).toBeNull();
  expect(isTraceCarrier({ traceId: '0'.repeat(32), spanId: '1'.repeat(16) })).toBe(false);
});

test('a span ends once; the carrier it hands out is a copy; a name that is not a name is replaced', () => {
  const t = new InMemoryTracer(clock());
  const s = t.startSpan('Not a name!');
  const carrier = s.carrier() as { traceId: string };
  carrier.traceId = 'changed';
  expect(s.carrier().traceId).not.toBe('changed');
  s.end('ok');
  s.end('failed');
  expect(t.spans).toHaveLength(1);
  expect(t.spans[0]?.name).toBe('span.name_invalid');
});
