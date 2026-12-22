// The client order id (Step 1e item 3; §6.4.2): `<binding>-<restore_epoch>-<uuidv7>`, its time
// from the injected clock (G3), its shape the database's (CLIENT_ORDER_ID_RE).
import { Instant, codeOf } from '@granivan/core';
import { CLIENT_ORDER_ID_RE, mintClientOrderId, uuidv7 } from './client-order-id.ts';

const AT = Instant.parse('2026-12-14T14:30:01.000000Z');

test('a UUIDv7 carries the clock millisecond, version 7 and the RFC variant', () => {
  const u = uuidv7(AT, new Uint8Array(10).fill(0xff));
  const ms = BigInt(`0x${u.replace(/-/g, '').slice(0, 12)}`);
  expect(ms).toBe(AT.epochMicros / 1000n);
  expect(u[14]).toBe('7');
  expect(['8', '9', 'a', 'b']).toContain(u[19]);
});

test('ids are binding, restore epoch and a UUIDv7, and never repeat', () => {
  const ids = new Set(Array.from({ length: 200 }, () => mintClientOrderId('paper', 3, AT)));
  expect(ids.size).toBe(200);
  for (const id of ids) {
    expect(id).toMatch(CLIENT_ORDER_ID_RE);
    expect(id.startsWith('paper-3-')).toBe(true);
  }
  expect(mintClientOrderId('live', 0, AT)).toMatch(/^live-0-/);
});

test('ids sort by minting time', () => {
  const a = mintClientOrderId('paper', 0, AT);
  const b = mintClientOrderId('paper', 0, AT.plusMicros(1000n));
  expect(a < b).toBe(true);
});

test.each([[-1], [1.5], [1_000_000_000]])('restore epoch %p is refused', (epoch) => {
  let err: unknown;
  try {
    mintClientOrderId('paper', epoch, AT);
  } catch (e) {
    err = e;
  }
  expect(codeOf(err)).toBe('JOURNAL_NOT_WRITTEN');
});
