// The owner-command schema, its stub signature and its verifier (Step 1g; §9.3, §15; G39, G40).
import { generateKeyPairPem, privateKeyFromPem, publicKeyFromPem } from './ed25519-pem.ts';
import { namesHalt, ownerCommandId, signOwnerCommand, verifyOwnerCommand, type SignedCommandBody } from './owner-command.ts';

const key = () => {
  const k = generateKeyPairPem();
  return { priv: privateKeyFromPem(k.privatePem), pub: publicKeyFromPem(k.publicPem) };
};
const LIFT: SignedCommandBody = {
  kind: 'LIFT',
  schema_version: 1,
  binding: 'paper',
  account_alias: 'paper-main',
  reason: 'reconciled by hand',
  nonce: 'a'.repeat(64),
  issued_at: '2026-12-22T15:00:00.000000Z',
  expires_at: '2026-12-22T15:04:00.000000Z',
  code: 'RECONCILIATION_BREAK',
};

test('a signed command verifies under its key and no other', () => {
  const a = key();
  const signed = signOwnerCommand(a.priv, LIFT);
  expect(verifyOwnerCommand(a.pub, signed)).toEqual({ ok: true, command: LIFT, id: ownerCommandId(LIFT), signature: signed.signature });
  expect(verifyOwnerCommand(key().pub, signed)).toEqual({ ok: false, reason: 'SIGNATURE' });
  expect(verifyOwnerCommand(null, signed)).toEqual({ ok: false, reason: 'SIGNATURE' });
});

test('any change to the body breaks the signature', () => {
  const a = key();
  const signed = signOwnerCommand(a.priv, LIFT);
  for (const body of [{ ...LIFT, code: 'HALT' }, { ...LIFT, binding: 'live' }, { ...LIFT, nonce: 'b'.repeat(64) }, { ...LIFT, reason: 'other words' }]) {
    expect(verifyOwnerCommand(a.pub, { ...signed, body })).toEqual({ ok: false, reason: 'SIGNATURE' });
  }
});

test('a body outside the schema is SCHEMA and never throws', () => {
  const a = key();
  const signed = signOwnerCommand(a.priv, LIFT);
  for (const bad of [null, 'text', {}, { ...signed, body: { ...LIFT, kind: 'WIDEN_EVERYTHING' } }, { ...signed, body: { ...LIFT, extra: 1 } }, { ...signed, signature: 'zz' }]) {
    expect(verifyOwnerCommand(a.pub, bad)).toEqual({ ok: false, reason: 'SCHEMA' });
  }
  expect(() => signOwnerCommand(a.priv, { ...LIFT, reason: '' })).toThrow();
});

test('only a body that names HALT is a HALT', () => {
  expect(namesHalt({ kind: 'HALT' })).toBe(true);
  for (const x of [null, [], { kind: 'LIFT' }, { kind: 'halt' }, 'HALT']) expect(namesHalt(x)).toBe(false);
});
