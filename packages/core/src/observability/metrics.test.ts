// T24 (Step 0f, spec 2.6): metric names, label keys and label values are closed. A key
// the metric does not declare is a type error and a run-time refusal; a value outside its
// set is recorded as `other` and counted; no metric declares an id-bearing key.
import { LABEL_KEYS, METRICS, InMemoryMetrics, OTHER_LABEL_VALUE, checkSample, noopMetrics, type MetricSink } from './metrics.ts';

describe('label keys', () => {
  test('a label key outside the definition is a type error and a run-time refusal', () => {
    const m = new InMemoryMetrics();
    // @ts-expect-error -- job.runs has no `account` label
    m.counter('job.runs', 1, { job: 'x', outcome: 'ok', account: 'x' });
    // @ts-expect-error -- a declared key left out
    m.counter('job.runs', 1, { job: 'x' });
    // @ts-expect-error -- not a metric name
    m.counter('job.unknown', 1, { job: 'x' });
    expect(m.records).toEqual([]);
    expect(m.refused).toBe(3);
  });

  test('a sample of the wrong kind, or a value that is not finite, is refused', () => {
    const m = new InMemoryMetrics();
    m.histogram('job.runs', 1, { job: 'x', outcome: 'ok' });
    m.counter('job.runs', Number.NaN, { job: 'x', outcome: 'ok' });
    expect(m.records).toEqual([]);
    expect(m.refused).toBe(2);
    expect(checkSample('job.runs', 'counter', 1, null)).toEqual({ ok: false, reason: 'label-keys' });
    expect(checkSample('toString', 'counter', 1, {})).toEqual({ ok: false, reason: 'unknown-metric' });
  });

  test('no METRICS definition lists an id-bearing key, and every key is a LabelKey', () => {
    for (const def of Object.values(METRICS)) {
      for (const key of def.labels) {
        expect(LABEL_KEYS).toContain(key);
        expect(key).not.toMatch(/id|account|acct|alias|order|name|user|key/i);
      }
    }
  });

  test('the metrics Step 0f names are in the table with their label keys', () => {
    expect(Object.fromEntries(Object.entries(METRICS).map(([n, d]) => [n, [d.kind, [...d.labels]]]))).toMatchObject({
      'job.runs': ['counter', ['job', 'outcome']],
      'job.duration_ms': ['histogram', ['job']],
      'queue.enqueued': ['counter', ['job', 'outcome']],
      'queue.errors': ['counter', ['kind']],
      'ledger.records_sealed': ['counter', ['kind']],
      'log.lines_dropped': ['counter', ['rule']],
      'shutdown.stages': ['counter', ['stage', 'outcome']],
    });
  });
});

describe('label values', () => {
  test('a value outside its set becomes other, and the replacement is counted', () => {
    const m = new InMemoryMetrics({ job: ['sample-daily-seal'] });
    m.counter('job.runs', 1, { job: 'sample-daily-seal', outcome: 'ok' });
    m.counter('job.runs', 1, { job: 'U1234567', outcome: 'order-42' });
    m.counter('log.lines_dropped', 1, { rule: 'alpaca-key-id' });
    m.counter('log.lines_dropped', 1, { rule: 'an-invented-rule' });
    expect(m.records.map((r) => r.labels)).toEqual([
      { job: 'sample-daily-seal', outcome: 'ok' },
      { job: OTHER_LABEL_VALUE, outcome: OTHER_LABEL_VALUE },
      { rule: 'alpaca-key-id' },
      { rule: OTHER_LABEL_VALUE },
    ]);
    expect(m.replaced).toMatchObject({ job: 1, outcome: 1, rule: 1 });
  });

  test('job and stage are empty sets until the process names them', () => {
    const m = new InMemoryMetrics();
    m.counter('shutdown.stages', 1, { stage: 'drain', outcome: 'ok' });
    expect(m.records[0]?.labels).toEqual({ stage: OTHER_LABEL_VALUE, outcome: 'ok' });
    const named = new InMemoryMetrics({ stage: ['drain'] });
    named.counter('shutdown.stages', 1, { stage: 'drain', outcome: 'timeout' });
    expect(named.records[0]?.labels).toEqual({ stage: 'drain', outcome: 'timeout' });
  });

  test('sum adds the values of matching samples', () => {
    const m = new InMemoryMetrics();
    m.counter('queue.errors', 2, { kind: 'enqueue' });
    m.counter('queue.errors', 3, { kind: 'fetch' });
    m.histogram('job.duration_ms', 40, { job: 'x' });
    expect(m.sum('queue.errors')).toBe(5);
    expect(m.sum('queue.errors', { kind: 'fetch' })).toBe(3);
  });
});

test('noopMetrics accepts every call and records nothing', () => {
  const sink: MetricSink = noopMetrics;
  expect(() => sink.counter('job.runs', 1, { job: 'x', outcome: 'ok' })).not.toThrow();
  expect(() => sink.gauge('queue.errors', 1, { kind: 'x' })).not.toThrow();
});
