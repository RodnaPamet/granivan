// The ticket keys' PEM form (Step 1d items 6 and 11): a generated pair parses back to its raw
// halves, which match; a file that is not exactly one Ed25519 key of its kind is
// TICKET_KEY_INVALID, and the error names the kind, never a byte of the file.
import { generateKeyPairSync } from 'node:crypto';
import { generateKeyPairPem, keysMatch, privateKeyFromPem, publicKeyFromPem } from './ed25519-pem.ts';
import { GranivanError } from './errors.ts';

const refusal = (f: () => unknown): [string, string] => {
  try {
    f();
  } catch (err) {
    if (err instanceof GranivanError) return [err.code, err.message];
    return ['THROWN', String(err)];
  }
  return ['NONE', ''];
};

test('a generated pair parses to 32-byte halves that match; two pairs do not', () => {
  const a = generateKeyPairPem();
  const b = generateKeyPairPem();
  const priv = privateKeyFromPem(a.privatePem);
  const pub = publicKeyFromPem(a.publicPem);
  expect([priv.length, pub.length]).toEqual([32, 32]);
  expect(keysMatch(priv, pub)).toBe(true);
  expect(keysMatch(priv, publicKeyFromPem(b.publicPem))).toBe(false);
});

test('each half in the other slot, two keys in one file, an EC key or text is TICKET_KEY_INVALID', () => {
  const a = generateKeyPairPem();
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const cases: [() => unknown, string][] = [
    [() => privateKeyFromPem(a.publicPem), 'signing key'],
    [() => publicKeyFromPem(a.privatePem), 'public key'],
    [() => privateKeyFromPem(a.privatePem + a.privatePem), 'signing key'],
    [() => privateKeyFromPem(ec.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()), 'signing key'],
    [() => publicKeyFromPem(ec.publicKey.export({ format: 'pem', type: 'spki' }).toString()), 'public key'],
    [() => privateKeyFromPem('not a key'), 'signing key'],
  ];
  for (const [f, what] of cases) {
    const [code, message] = refusal(f);
    expect(code).toBe('TICKET_KEY_INVALID');
    expect(message).toContain(what);
    expect(message).not.toMatch(/BEGIN|[A-Za-z0-9+/]{40}/);
  }
});
