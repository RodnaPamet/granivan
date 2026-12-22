/**
 * The ticket (Step 1d item 7; architecture §4.12, G28, G41). The Validator signer signs a
 * ticket body with its binding's Ed25519 key over the body's content id
 * (`granivan.ticket/1`, src/content-id.ts): the message is the id's 32 bytes. Every field of
 * the body is under the id, so changing any one of them breaks verification. The Executor
 * (Step 1e) verifies with its own binding's public key only.
 *
 * Pattern only from inflect-compliance's signed statement (src/lib/agentic/a2a/receipt.ts,
 * signer-key.ts, src/lib/security/signature-suite.ts) and clearfills' attestation (the hash
 * over canonical JSON; its 100x multiplier error is not copied: the multiplier is each leg's
 * ContractId's own). No code is copied.
 *
 * verifyTicket never throws: a verifier that can throw is one a caller can mistake for a
 * pass by catching too broadly (src/ed25519.ts).
 */
import { contentId } from './content-id.ts';
import { sign, verify } from './ed25519.ts';
import { SignedTicket, TicketBody } from '../schemas/validator.ts';

export const TICKET_DOMAIN = 'granivan.ticket/1';

/** The content id of a ticket body: what the signature covers. */
export function ticketId(body: TicketBody): string {
  return contentId(TICKET_DOMAIN, body);
}

const hexBytes = (hex: string): Uint8Array => Uint8Array.from(Buffer.from(hex, 'hex'));

/** Signs a body that passes its schema; throws on a body outside it or a malformed key. */
export function signTicket(privateKey: Uint8Array, body: TicketBody): SignedTicket {
  const parsed = TicketBody.parse(body);
  const id = ticketId(parsed);
  const signature = Buffer.from(sign(privateKey, hexBytes(id))).toString('hex');
  return { schema_version: 1, ticket_id: id, body: parsed, signature };
}

export type TicketVerification =
  | { readonly ok: true; readonly ticket: SignedTicket }
  | { readonly ok: false; readonly reason: 'SCHEMA' | 'ID_MISMATCH' | 'SIGNATURE' };

/** Schema, then the id recomputed from the body, then the signature over the id. Never throws. */
export function verifyTicket(publicKey: Uint8Array, signed: unknown): TicketVerification {
  try {
    const parsed = SignedTicket.safeParse(signed);
    if (!parsed.success) return { ok: false, reason: 'SCHEMA' };
    const t = parsed.data;
    if (ticketId(t.body) !== t.ticket_id) return { ok: false, reason: 'ID_MISMATCH' };
    if (!verify(publicKey, hexBytes(t.ticket_id), hexBytes(t.signature))) return { ok: false, reason: 'SIGNATURE' };
    return { ok: true, ticket: t };
  } catch {
    return { ok: false, reason: 'SCHEMA' };
  }
}
