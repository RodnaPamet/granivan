/**
 * Owner commands the Executor obeys (Step 1g items 4, 7 and 8; architecture §9.3, §15; G39,
 * G40). One schema, one signing form, one verifier, in packages/core so every verifier uses
 * one library (§15.9).
 *
 * Commands are classed by effect (G40):
 *
 * - **Narrowing** acts at once and needs no signature: HALT. A HALT reaches the Executor as
 *   the sentinel file (`granivan halt`) or as an `owner_command` row whose body names HALT
 *   (Step 1h's desk button); either holds the `HALT` trigger (§5.3: only the owner sets it).
 * - **Widening** needs a fresh owner signature over the canonical command (§15.5): LIFT (a
 *   held trigger code), UNFREEZE (a structure), LADDER_MOVE (the execution ladder of §5.1; a
 *   narrowing move is signed too, since only HALT acts unsigned in this step) and
 *   ADOPT_POSITION (G10). Each carries a reason, a nonce, the binding it targets, the time it
 *   was issued and an expiry at most five minutes later (§15.5). The Executor verifies each
 *   itself (G39); DESK only carries bytes.
 *
 * Until Step 4h enrols the owner's devices, the signature is the host-console stub's:
 * Ed25519 (the Step 0b suite) over the command's content id (`granivan.owner-command/1`),
 * with the same operator-held key as the Step 1e hard-caps signer
 * (`granivan command sign`, apps/console). The Executor holds only its public half
 * (`hard-caps-public-key-<binding>`).
 *
 * verifyOwnerCommand never throws (as ed25519.verify and verifyHardCaps).
 */
import { z } from 'zod';
import { contentId } from './content-id.ts';
import { sign, verify } from './ed25519.ts';

export const OWNER_COMMAND_DOMAIN = 'granivan.owner-command/1';

/** §15.5: every signed command other than an ApprovalRequest expires 5 minutes after it is issued. */
export const OWNER_COMMAND_MAX_LIFE_MICROS = 300_000_000n;

export const LADDER_AUTHORITIES = ['DISABLED', 'DRY_RUN', 'APPROVE_EACH', 'AUTOMATIC'] as const;
export type LadderAuthority = (typeof LADDER_AUTHORITIES)[number];
export const LADDER_BINDINGS = ['PAPER', 'LIVE'] as const;
export type LadderBinding = (typeof LADDER_BINDINGS)[number];

const INSTANT = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const NONCE = z.string().regex(/^[0-9a-f]{64}$/);
const REASON = z.string().min(3).max(500);
const ALIAS = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const CODE = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);
const STRUCTURE_ID = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);
const NAME = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

const signedHeader = {
  schema_version: z.literal(1),
  binding: z.enum(['paper', 'live']),
  account_alias: ALIAS,
  reason: REASON,
  nonce: NONCE,
  issued_at: INSTANT,
  expires_at: INSTANT,
};

export const LiftCommand = z.strictObject({ kind: z.literal('LIFT'), ...signedHeader, code: CODE });
export const UnfreezeCommand = z.strictObject({ kind: z.literal('UNFREEZE'), ...signedHeader, structure_id: STRUCTURE_ID });
/**
 * A ladder move (§5.1) for one (venue, strategy) of the account. `authority` and `binding`
 * are written as text and read by `ladderRungOf`, which reads a value it does not recognise
 * as the lowest rung: a move is never refused into a wider reading.
 */
export const LadderMoveCommand = z.strictObject({
  kind: z.literal('LADDER_MOVE'),
  ...signedHeader,
  venue: NAME,
  strategy: NAME,
  ladder_binding: z.string().min(1).max(32),
  authority: z.string().min(1).max(32),
});
export const AdoptPositionCommand = z.strictObject({
  kind: z.literal('ADOPT_POSITION'),
  ...signedHeader,
  /** The broker position adopted: its contract key as the Reconciler writes it, and a signed quantity. */
  contract_key: z.string().min(1).max(512),
  quantity: z.string().regex(/^-?(0|[1-9][0-9]{0,8})$/),
});

export const SignedCommandBody = z.discriminatedUnion('kind', [LiftCommand, UnfreezeCommand, LadderMoveCommand, AdoptPositionCommand]);
export type SignedCommandBody = z.infer<typeof SignedCommandBody>;
export type OwnerCommandKind = SignedCommandBody['kind'] | 'HALT';

/** The file `granivan command sign` writes: the body and the stub signature over its content id. */
export const SignedOwnerCommand = z.strictObject({ schema_version: z.literal(1), body: SignedCommandBody, signature: z.string().regex(/^[0-9a-f]{128}$/) });
export type SignedOwnerCommand = z.infer<typeof SignedOwnerCommand>;

/** An `owner_command` row's `assertion` in the stub's form: the signature over the body's content id. */
export const StubAssertion = z.strictObject({ suite: z.literal('granivan.stub-ed25519/1'), signature: z.string().regex(/^[0-9a-f]{128}$/) });

export function ownerCommandId(body: SignedCommandBody): string {
  return contentId(OWNER_COMMAND_DOMAIN, body);
}

const hexBytes = (hex: string): Uint8Array => Uint8Array.from(Buffer.from(hex, 'hex'));

/** Signs a body that passes its schema; throws on a body outside it or a malformed key. */
export function signOwnerCommand(privateKey: Uint8Array, body: SignedCommandBody): SignedOwnerCommand {
  const parsed = SignedCommandBody.parse(body);
  return { schema_version: 1, body: parsed, signature: Buffer.from(sign(privateKey, hexBytes(ownerCommandId(parsed)))).toString('hex') };
}

export type OwnerCommandVerification =
  | { readonly ok: true; readonly command: SignedCommandBody; readonly id: string; readonly signature: string }
  | { readonly ok: false; readonly reason: 'SCHEMA' | 'SIGNATURE' };

/** Schema, then the signature over the body's content id. Never throws. */
export function verifyOwnerCommand(publicKey: Uint8Array | null, signed: unknown): OwnerCommandVerification {
  try {
    const parsed = SignedOwnerCommand.safeParse(signed);
    if (!parsed.success) return { ok: false, reason: 'SCHEMA' };
    const id = ownerCommandId(parsed.data.body);
    if (publicKey === null || !verify(publicKey, hexBytes(id), hexBytes(parsed.data.signature))) return { ok: false, reason: 'SIGNATURE' };
    return { ok: true, command: parsed.data.body, id, signature: parsed.data.signature };
  } catch {
    return { ok: false, reason: 'SCHEMA' };
  }
}

/** Whether an unsigned `owner_command` body names HALT (the one command that acts without a signature, G40). */
export function namesHalt(body: unknown): boolean {
  return typeof body === 'object' && body !== null && !Array.isArray(body) && (body as Record<string, unknown>)['kind'] === 'HALT';
}
