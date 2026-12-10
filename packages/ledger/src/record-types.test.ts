// The registered record types (Step 0f adds system.queue-sample v1): a well-formed payload
// prepares; an unknown key, a missing period and a malformed date are refused, never stripped.
import { systemChain } from './chain-id.ts';
import { prepareRecord } from './record.ts';
import { LEDGER_RECORD_TYPES, QUEUE_SAMPLE_TYPE } from './record-types.ts';

const codeOf = (fn: () => unknown): string => {
  try {
    fn();
    return 'accepted';
  } catch (e) {
    return (e as { code?: string }).code ?? 'no code';
  }
};
const sample = (payload: unknown) => ({ chainId: systemChain, type: QUEUE_SAMPLE_TYPE, schemaVersion: 1, payload, payloadRefs: [] });

test('system.queue-sample v1: a New York date prepares, as canonical JSON', () => {
  const p = prepareRecord(sample({ period: '2026-12-10' }), LEDGER_RECORD_TYPES);
  expect(p.payloadText).toBe('{"period":"2026-12-10"}');
});

test.each([
  ['an unknown key', { period: '2026-12-10', extra: 'x' }],
  ['no period', {}],
  ['a period that is not a date', { period: '2026-12-10T00:00' }],
])('system.queue-sample v1 refuses %s', (_why, payload) => {
  expect(codeOf(() => prepareRecord(sample(payload), LEDGER_RECORD_TYPES))).toBe('LEDGER_PAYLOAD_SCHEMA_INVALID');
});
