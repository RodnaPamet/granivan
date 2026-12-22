// The clock-skew check (Step 1g item 5; §5.5, §17; G49): the reference is injected, so no socket
// is opened; the SNTP arithmetic is checked on fixed bytes.
import { FixedClock, Instant } from '@granivan/core';
import { CLOCK_SKEW_LIMIT_MICROS, checkClockSkew, ntpTimestampMicros, sntpOffsetMicros } from './clock-skew.ts';

const T = Instant.parse('2026-12-22T15:00:00.000000Z');
const clock = new FixedClock(T);

test.each([
  [2_000_000n, 'SKEWED'],
  [-2_000_000n, 'SKEWED'],
  [1_000_001n, 'SKEWED'],
  [1_000_000n, 'OK'],
  [500_000n, 'OK'],
  [0n, 'OK'],
] as const)('a reference %d µs off is %s', async (offset, kind) => {
  const r = await checkClockSkew(clock, async () => T.plusMicros(offset), CLOCK_SKEW_LIMIT_MICROS);
  expect(r.kind).toBe(kind);
});

test('the setting may narrow the limit, never widen it', async () => {
  expect((await checkClockSkew(clock, async () => T.plusMicros(600_000n), 500_000n)).kind).toBe('SKEWED');
  expect((await checkClockSkew(clock, async () => T.plusMicros(1_500_000n), 5_000_000n)).kind).toBe('SKEWED');
});

test('a reference that fails is UNREACHABLE and never throws', async () => {
  expect(await checkClockSkew(clock, async () => Promise.reject(new Error('no answer')), 1_000_000n)).toEqual({ kind: 'UNREACHABLE', detail: 'no answer' });
});

test('SNTP timestamps and offset (RFC 4330)', () => {
  const p = new Uint8Array(48);
  const v = new DataView(p.buffer);
  // 2026-12-22T15:00:00Z is 1797951600 s after 1970; plus the 1900 offset. Half a second of fraction.
  v.setUint32(40, 1797951600 + 2208988800);
  v.setUint32(44, 2 ** 31);
  expect(ntpTimestampMicros(p, 40)).toBe(1_797_951_600_500_000n);
  expect(sntpOffsetMicros(0n, 2_000_100n, 2_000_100n, 200n)).toBe(2_000_000n);
});
