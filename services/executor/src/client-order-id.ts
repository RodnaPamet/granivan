// The client order id (Step 1e item 3; §6.4.2): `<binding>-<restore_epoch>-<uuidv7>`.
//
// The UUIDv7's 48-bit millisecond time comes from the injected clock (G3) and its 74 other
// bits from the system's random source, so two Executors never mint one id and an id sorts
// by its minting time. The restore epoch is the stored value (ExecutorRepository.restoreEpoch),
// read in the reservation's transaction; nothing here raises it. The database checks the
// shape and that the id begins with its own binding (order_journal_client_order_id_shape).
import { randomBytes } from 'node:crypto';
import { GranivanError, type Instant } from '@granivan/core';

export const CLIENT_ORDER_ID_RE = /^(paper|live)-(0|[1-9][0-9]{0,8})-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A UUIDv7 (RFC 9562 §5.7) at `at`, with `random` (10 bytes) for its other bits. */
export function uuidv7(at: Instant, random: Uint8Array = randomBytes(10)): string {
  if (random.length !== 10) throw new GranivanError('JOURNAL_NOT_WRITTEN', 'a UUIDv7 takes 10 random bytes');
  const ms = at.epochMicros / 1000n;
  if (ms < 0n || ms >= 1n << 48n) throw new GranivanError('JOURNAL_NOT_WRITTEN', 'the instant is outside a UUIDv7');
  const b = new Uint8Array(16);
  for (let i = 0; i < 6; i++) b[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  b.set(random, 6);
  b[6] = 0x70 | ((b[6] ?? 0) & 0x0f);
  b[8] = 0x80 | ((b[8] ?? 0) & 0x3f);
  const hex = Buffer.from(b).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function mintClientOrderId(binding: 'paper' | 'live', restoreEpoch: number, at: Instant, random?: Uint8Array): string {
  if (!Number.isInteger(restoreEpoch) || restoreEpoch < 0 || restoreEpoch > 999_999_999) throw new GranivanError('JOURNAL_NOT_WRITTEN', 'a restore epoch is 0..999999999');
  return `${binding}-${String(restoreEpoch)}-${uuidv7(at, random)}`;
}
