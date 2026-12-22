// The clock-skew check (Step 1g item 5; architecture §5.5, §17; G3, G49). Each paper process
// compares its Clock with an NTP reference at start and every interval; a skew above the
// limit (1 s) holds a REDUCING trigger row of its own (CLOCK_SKEW). The reference is a
// required setting; the query is one SNTP (RFC 4330) request over UDP, never repeated within a
// check (G7). Tests inject the reference's answer, so CI opens no socket (G49).
import { createSocket } from 'node:dgram';
import { GranivanError, Instant, type Clock } from '@granivan/core';

/** §5.5: a skew above this holds CLOCK_SKEW. The setting may only narrow it. */
export const CLOCK_SKEW_LIMIT_MICROS = 1_000_000n;

/** Seconds from the NTP epoch (1900-01-01) to the Unix epoch. */
const NTP_UNIX_OFFSET_S = 2_208_988_800n;

/** An NTP timestamp (64 bits: seconds and a 2^-32 fraction since 1900) as Unix microseconds. */
export function ntpTimestampMicros(packet: Uint8Array, at: number): bigint {
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const seconds = BigInt(view.getUint32(at));
  const fraction = BigInt(view.getUint32(at + 4));
  return (seconds - NTP_UNIX_OFFSET_S) * 1_000_000n + (fraction * 1_000_000n) / 4_294_967_296n;
}

/** The SNTP clock offset (RFC 4330 §5): ((t1 - t0) + (t2 - t3)) / 2, in microseconds. */
export function sntpOffsetMicros(t0: bigint, t1: bigint, t2: bigint, t3: bigint): bigint {
  return (t1 - t0 + (t2 - t3)) / 2n;
}

export type SkewCheck =
  | { readonly kind: 'OK'; readonly skewMicros: bigint }
  | { readonly kind: 'SKEWED'; readonly skewMicros: bigint }
  | { readonly kind: 'UNREACHABLE'; readonly detail: string };

/** Compares the clock with the reference's answer; never throws. */
export async function checkClockSkew(clock: Clock, reference: () => Promise<Instant>, maxSkewMicros: bigint): Promise<SkewCheck> {
  let ref: Instant;
  try {
    ref = await reference();
  } catch (err) {
    return { kind: 'UNREACHABLE', detail: err instanceof Error ? err.message.slice(0, 200) : 'the reference failed' };
  }
  const now = clock.now();
  const d = ref.microsSince(now);
  const skew = d < 0n ? -d : d;
  const limit = maxSkewMicros < CLOCK_SKEW_LIMIT_MICROS ? maxSkewMicros : CLOCK_SKEW_LIMIT_MICROS;
  return skew > limit ? { kind: 'SKEWED', skewMicros: skew } : { kind: 'OK', skewMicros: skew };
}

/**
 * The production reference: one SNTP request to `host:port`, answered within `timeoutMs`. Returns
 * the reference's time as of the answer (the process clock plus the measured offset).
 */
export function sntpReference(clock: Clock, host: string, port: number, timeoutMs: number): () => Promise<Instant> {
  return () =>
    new Promise<Instant>((resolve, reject) => {
      const socket = createSocket('udp4');
      const request = new Uint8Array(48);
      request[0] = 0x23; // LI 0, version 4, mode 3 (client)
      let t0 = 0n;
      const timer = setTimeout(() => {
        socket.close();
        reject(new GranivanError('CLOCK_REFERENCE_UNREACHABLE', 'the NTP reference did not answer in time'));
      }, timeoutMs);
      socket.once('error', (err) => {
        clearTimeout(timer);
        socket.close();
        reject(err);
      });
      socket.once('message', (msg) => {
        const t3 = clock.now().microsSince(Instant.fromEpochMicros(0n));
        clearTimeout(timer);
        socket.close();
        if (msg.length < 48 || ((msg[0] ?? 0) & 0x07) !== 4) {
          reject(new GranivanError('CLOCK_REFERENCE_UNREACHABLE', 'the NTP answer is not a server reply'));
          return;
        }
        const offset = sntpOffsetMicros(t0, ntpTimestampMicros(msg, 32), ntpTimestampMicros(msg, 40), t3);
        resolve(Instant.fromEpochMicros(t3 + offset));
      });
      t0 = clock.now().microsSince(Instant.fromEpochMicros(0n));
      socket.send(request, port, host);
    });
}
