/**
 * Metrics (Step 0f, spec 2.6): the closed table of metric names, their label keys, and
 * the closed sets of label values. Only an interface and two sinks live here (a no-op
 * one and an in-memory one for tests); there is no exporter. Metrics live in Postgres
 * from Step 7f (02-architecture, observability).
 *
 * Why closed: a label value is stored and shown with every sample, so an open one is a
 * channel for an account id, an alias or an order id. No label key here names an id,
 * and every key accepts only the values of its set; a value outside it is recorded as
 * `other` and the replacement is counted. A label key the metric does not declare, or
 * a declared key left out, is a type error and, at run time, a refusal: the sample is
 * not recorded, and the refusal is counted.
 *
 * The values of `job` (the job classes of apps/worker) and `stage` (the shutdown stage
 * names) are not known to this package; the process passes them when it builds its sink
 * (`labelValues`). Until then every value of those keys is `other`.
 */
import { BINDINGS } from '../binding-token.ts';
import { EGRESS_RULE_IDS } from '../egress-scan.ts';
import { PROCESSES } from '../process-registry.ts';

export type LabelKey = 'job' | 'outcome' | 'process' | 'binding' | 'stage' | 'rule' | 'kind';
export const LABEL_KEYS: readonly LabelKey[] = ['job', 'outcome', 'process', 'binding', 'stage', 'rule', 'kind'];

export type MetricKind = 'counter' | 'histogram' | 'gauge';

export interface MetricDef {
  readonly kind: MetricKind;
  readonly unit: '1' | 'ms' | 's';
  readonly labels: readonly LabelKey[];
}

export const METRICS = {
  'job.runs': { kind: 'counter', unit: '1', labels: ['job', 'outcome'] },
  'job.duration_ms': { kind: 'histogram', unit: 'ms', labels: ['job'] },
  'queue.enqueued': { kind: 'counter', unit: '1', labels: ['job', 'outcome'] },
  'queue.errors': { kind: 'counter', unit: '1', labels: ['kind'] },
  'ledger.records_sealed': { kind: 'counter', unit: '1', labels: ['kind'] },
  'log.lines_dropped': { kind: 'counter', unit: '1', labels: ['rule'] },
  'shutdown.stages': { kind: 'counter', unit: '1', labels: ['stage', 'outcome'] },
} as const satisfies Record<string, MetricDef>;

export type MetricName = keyof typeof METRICS;
export type MetricLabelKey<N extends MetricName> = (typeof METRICS)[N]['labels'][number];
/** Exactly the label keys the metric declares; an extra key in a literal is a type error. */
export type LabelsOf<N extends MetricName> = { readonly [K in MetricLabelKey<N>]: string };

/** The value a label takes when the given one is outside its set. */
export const OTHER_LABEL_VALUE = 'other';

/** The outcomes of a run, an enqueue or a stage. */
export const OUTCOME_VALUES: readonly string[] = ['ok', 'failed', 'refused', 'skipped', 'duplicate', 'timeout', 'cancelled'];
/** The kinds of queue.errors and ledger.records_sealed. A new kind is added here. */
export const KIND_VALUES: readonly string[] = ['spool', 'transaction', 'enqueue', 'fetch', 'complete', 'schedule', 'start', 'stop', 'heartbeat'];

export type LabelValues = { readonly [K in LabelKey]: readonly string[] };

/** The default sets: the process-independent ones filled in, `job` and `stage` empty until a process names them. */
export const DEFAULT_LABEL_VALUES: LabelValues = {
  job: [],
  outcome: OUTCOME_VALUES,
  process: Object.keys(PROCESSES).sort(),
  binding: BINDINGS,
  stage: [],
  rule: EGRESS_RULE_IDS,
  kind: KIND_VALUES,
};

export interface MetricSink {
  counter<N extends MetricName>(name: N, value: number, labels: LabelsOf<N>): void;
  histogram<N extends MetricName>(name: N, value: number, labels: LabelsOf<N>): void;
  gauge<N extends MetricName>(name: N, value: number, labels: LabelsOf<N>): void;
}

export interface MetricRecord {
  readonly name: MetricName;
  readonly kind: MetricKind;
  readonly value: number;
  readonly labels: Readonly<Record<string, string>>;
}

export type LabelCheck =
  | { readonly ok: true; readonly labels: Readonly<Record<string, string>>; readonly replaced: readonly LabelKey[] }
  | { readonly ok: false; readonly reason: 'unknown-metric' | 'wrong-kind' | 'label-keys' | 'value' };

/**
 * The labels a sample may carry: exactly the metric's keys, each value in its set or
 * replaced by `other`; a finite value. A wrong metric, kind, key set or value is refused.
 */
export function checkSample(name: string, kind: MetricKind, value: number, labels: unknown, sets: LabelValues = DEFAULT_LABEL_VALUES): LabelCheck {
  if (!Object.hasOwn(METRICS, name)) return { ok: false, reason: 'unknown-metric' };
  const def: MetricDef = METRICS[name as MetricName];
  if (def.kind !== kind) return { ok: false, reason: 'wrong-kind' };
  if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, reason: 'value' };
  if (typeof labels !== 'object' || labels === null || Array.isArray(labels)) return { ok: false, reason: 'label-keys' };
  const given = Object.keys(labels).sort();
  const declared = [...def.labels].sort();
  if (given.length !== declared.length || given.some((k, i) => k !== declared[i])) return { ok: false, reason: 'label-keys' };
  const out: Record<string, string> = {};
  const replaced: LabelKey[] = [];
  for (const key of def.labels) {
    const v = (labels as Record<string, unknown>)[key];
    if (typeof v === 'string' && sets[key].includes(v)) out[key] = v;
    else {
      out[key] = OTHER_LABEL_VALUE;
      replaced.push(key);
    }
  }
  return { ok: true, labels: out, replaced };
}

export const noopMetrics: MetricSink = {
  counter: () => undefined,
  histogram: () => undefined,
  gauge: () => undefined,
};

/** Records every accepted sample; for tests. `refused` and `replaced` count what checkSample turned away or rewrote. */
export class InMemoryMetrics implements MetricSink {
  readonly #records: MetricRecord[] = [];
  readonly #sets: LabelValues;
  #refused = 0;
  readonly #replaced: Record<LabelKey, number> = { job: 0, outcome: 0, process: 0, binding: 0, stage: 0, rule: 0, kind: 0 };

  constructor(labelValues: Partial<LabelValues> = {}) {
    this.#sets = { ...DEFAULT_LABEL_VALUES, ...labelValues };
  }

  get records(): readonly MetricRecord[] {
    return this.#records;
  }

  get refused(): number {
    return this.#refused;
  }

  get replaced(): Readonly<Record<LabelKey, number>> {
    return this.#replaced;
  }

  /** The sum of the counter's values whose labels include every pair of `where`. */
  sum(name: MetricName, where: Readonly<Record<string, string>> = {}): number {
    return this.#records.filter((r) => r.name === name && Object.entries(where).every(([k, v]) => r.labels[k] === v)).reduce((a, r) => a + r.value, 0);
  }

  counter<N extends MetricName>(name: N, value: number, labels: LabelsOf<N>): void {
    this.#record(name, 'counter', value, labels);
  }

  histogram<N extends MetricName>(name: N, value: number, labels: LabelsOf<N>): void {
    this.#record(name, 'histogram', value, labels);
  }

  gauge<N extends MetricName>(name: N, value: number, labels: LabelsOf<N>): void {
    this.#record(name, 'gauge', value, labels);
  }

  #record(name: MetricName, kind: MetricKind, value: number, labels: unknown): void {
    const check = checkSample(name, kind, value, labels, this.#sets);
    if (!check.ok) {
      this.#refused += 1;
      return;
    }
    for (const key of check.replaced) this.#replaced[key] += 1;
    this.#records.push({ name, kind, value, labels: check.labels });
  }
}
