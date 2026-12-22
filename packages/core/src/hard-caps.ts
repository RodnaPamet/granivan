/**
 * The v0 entry hard caps and the ExitIntent's id (Step 1e; architecture §4.7, §6.4.4).
 *
 * The hard caps are signed at the host console (`granivan hard-caps sign`, apps/console) with
 * the stub signer's own Ed25519 key, over the body's content id (`granivan.hard-caps/1`): the
 * message is the id's 32 bytes, as for the ticket (src/ticket.ts). The Executor verifies the
 * file with the public key only; the private key never reaches a process, a compose file or
 * the repository. Step 4c replaces the file with the Mandate.
 *
 * verifyHardCaps never throws: a verifier that can throw is one a caller can mistake for a
 * pass by catching too broadly (src/ed25519.ts).
 */
import { contentId } from './content-id.ts';
import { sign, verify } from './ed25519.ts';
import { ExitIntent, HardCapsBody, SignedHardCaps } from '../schemas/executor.ts';

export const HARD_CAPS_DOMAIN = 'granivan.hard-caps/1';
export const EXIT_INTENT_DOMAIN = 'granivan.exit-intent/1';

export function hardCapsId(body: HardCapsBody): string {
  return contentId(HARD_CAPS_DOMAIN, body);
}

/** An ExitIntent's hash (§4.7): its content id. */
export function exitIntentHash(intent: ExitIntent): string {
  return contentId(EXIT_INTENT_DOMAIN, ExitIntent.parse(intent));
}

const hexBytes = (hex: string): Uint8Array => Uint8Array.from(Buffer.from(hex, 'hex'));

/** Signs a body that passes its schema; throws on a body outside it or a malformed key. */
export function signHardCaps(privateKey: Uint8Array, body: HardCapsBody): SignedHardCaps {
  const parsed = HardCapsBody.parse(body);
  const signature = Buffer.from(sign(privateKey, hexBytes(hardCapsId(parsed)))).toString('hex');
  return { schema_version: 1, body: parsed, signature };
}

export type HardCapsVerification =
  | { readonly ok: true; readonly caps: SignedHardCaps }
  | { readonly ok: false; readonly reason: 'SCHEMA' | 'SIGNATURE' };

/** Schema, then the signature over the body's id. Never throws. */
export function verifyHardCaps(publicKey: Uint8Array, signed: unknown): HardCapsVerification {
  try {
    const parsed = SignedHardCaps.safeParse(signed);
    if (!parsed.success) return { ok: false, reason: 'SCHEMA' };
    const caps = parsed.data;
    if (!verify(publicKey, hexBytes(hardCapsId(caps.body)), hexBytes(caps.signature))) return { ok: false, reason: 'SIGNATURE' };
    return { ok: true, caps };
  } catch {
    return { ok: false, reason: 'SCHEMA' };
  }
}
