/**
 * Traces (Step 0f, spec 2.6): a carrier of two ids, a tracer that starts spans, a span
 * that ends with an outcome. No exporter and no network endpoint: Step 7f picks the
 * store. The ids come from crypto.randomBytes, never from the clock (G3): a trace id is
 * 16 random bytes (32 hex), a span id 8 (16 hex), as W3C trace context writes them.
 *
 * A span keeps its carrier in a private field, so code that holds a span can pass its
 * carrier on (`span.carrier()`) but cannot change it.
 */
import { randomBytes } from 'node:crypto';
import type { Clock } from '../clock.ts';
import { OUTCOME_VALUES } from './metrics.ts';

export interface TraceCarrier {
  readonly traceId: string;
  readonly spanId: string;
}

/** A span name has the grammar of a log event name: lower-case dotted words. */
export type SpanName = string;
export type SpanOutcome = 'ok' | 'failed' | 'refused' | 'skipped' | 'duplicate' | 'timeout' | 'cancelled';

export interface Span {
  readonly name: SpanName;
  carrier(): TraceCarrier;
  end(outcome: SpanOutcome): void;
}

export interface Tracer {
  startSpan(name: SpanName, parent?: TraceCarrier): Span;
}

const TRACE_ID = /^[0-9a-f]{32}$/;
const SPAN_ID = /^[0-9a-f]{16}$/;
const SPAN_NAME = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;
const INVALID_SPAN_NAME = 'span.name_invalid';

/** A carrier read from outside (a job envelope): well-formed, and not the all-zero ids W3C reserves. */
export function isTraceCarrier(x: unknown): x is TraceCarrier {
  if (typeof x !== 'object' || x === null) return false;
  const { traceId, spanId } = x as Record<string, unknown>;
  return typeof traceId === 'string' && typeof spanId === 'string' && TRACE_ID.test(traceId) && SPAN_ID.test(spanId) && /[1-9a-f]/.test(traceId) && /[1-9a-f]/.test(spanId);
}

export const newTraceId = (): string => randomBytes(16).toString('hex');
export const newSpanId = (): string => randomBytes(8).toString('hex');

/** The child's carrier: the parent's trace when the parent is well-formed, else a new trace. */
function childCarrier(parent: TraceCarrier | undefined): { carrier: TraceCarrier; parentSpanId: string | null } {
  const traced = parent !== undefined && isTraceCarrier(parent);
  return { carrier: { traceId: traced ? parent.traceId : newTraceId(), spanId: newSpanId() }, parentSpanId: traced ? parent.spanId : null };
}

const spanName = (name: string): SpanName => (name.length <= 80 && SPAN_NAME.test(name) ? name : INVALID_SPAN_NAME);

class BasicSpan implements Span {
  readonly name: SpanName;
  readonly #carrier: TraceCarrier;
  readonly #onEnd: ((outcome: SpanOutcome) => void) | null;
  #ended = false;

  constructor(name: SpanName, carrier: TraceCarrier, onEnd: ((outcome: SpanOutcome) => void) | null) {
    this.name = name;
    this.#carrier = carrier;
    this.#onEnd = onEnd;
  }

  carrier(): TraceCarrier {
    return { traceId: this.#carrier.traceId, spanId: this.#carrier.spanId };
  }

  /** The first end counts; a later one is ignored. */
  end(outcome: SpanOutcome): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#onEnd?.(OUTCOME_VALUES.includes(outcome) ? outcome : 'failed');
  }
}

/** Ids are made and carried, and nothing is recorded. */
export const noopTracer: Tracer = {
  startSpan(name, parent) {
    return new BasicSpan(spanName(name), childCarrier(parent).carrier, null);
  },
};

export interface SpanRecord {
  readonly name: SpanName;
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId: string | null;
  readonly outcome: SpanOutcome;
  /** From the clock's monotonic reading; never stored outside the process. */
  readonly durationNs: bigint;
}

/** Records every ended span; for tests. */
export class InMemoryTracer implements Tracer {
  readonly #clock: Clock;
  readonly #spans: SpanRecord[] = [];

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  get spans(): readonly SpanRecord[] {
    return this.#spans;
  }

  startSpan(name: SpanName, parent?: TraceCarrier): Span {
    const { carrier, parentSpanId } = childCarrier(parent);
    const started = this.#clock.monotonicNs();
    const checked = spanName(name);
    return new BasicSpan(checked, carrier, (outcome) => {
      this.#spans.push({ name: checked, traceId: carrier.traceId, spanId: carrier.spanId, parentSpanId, outcome, durationNs: this.#clock.monotonicNs() - started });
    });
  }
}
