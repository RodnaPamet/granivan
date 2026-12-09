// Ed25519 (RFC 8032): the section 7.1 vectors, and a verifier that never throws.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { publicKeyOf, sign, verify } from './ed25519.ts';

interface Rfc8032Vector {
  name: string;
  secret_key: string;
  public_key: string;
  message: string;
  signature: string;
}

// The vectors hold private keys in the clear, so the file lives under
// tests/fixtures/secrets/, the one directory the secret scan never reads (OD-87).
const FIXTURE = resolve(__dirname, '../../../tests/fixtures/secrets/rfc8032-ed25519.json');
const { vectors } = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { vectors: Rfc8032Vector[] };
const bytes = (hex: string): Uint8Array => new Uint8Array(Buffer.from(hex, 'hex'));
const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

test('the fixture holds the five RFC 8032 section 7.1 vectors', () => {
  expect(vectors.map((v) => v.name)).toEqual(['TEST 1', 'TEST 2', 'TEST 3', 'TEST 1024', 'TEST SHA(abc)']);
});

describe.each(vectors)('RFC 8032 $name', (v) => {
  test('the public key, the signature and the verification match the RFC', () => {
    expect(hex(publicKeyOf(bytes(v.secret_key)))).toBe(v.public_key);
    expect(hex(sign(bytes(v.secret_key), bytes(v.message)))).toBe(v.signature);
    expect(verify(bytes(v.public_key), bytes(v.message), bytes(v.signature))).toBe(true);
  });

  test('a flipped bit in the signature, the message or the key fails', () => {
    const flip = (b: Uint8Array, i: number): Uint8Array => {
      const c = new Uint8Array(b);
      c[i % c.length] = (c[i % c.length] ?? 0) ^ 0x01;
      return c;
    };
    expect(verify(bytes(v.public_key), bytes(v.message), flip(bytes(v.signature), 0))).toBe(false);
    expect(verify(bytes(v.public_key), bytes(v.message), flip(bytes(v.signature), 63))).toBe(false);
    if (v.message.length > 0) expect(verify(bytes(v.public_key), flip(bytes(v.message), 0), bytes(v.signature))).toBe(false);
    expect(verify(flip(bytes(v.public_key), 0), bytes(v.message), bytes(v.signature))).toBe(false);
  });
});

describe('verify returns false and never throws on malformed input', () => {
  const v = vectors[1] as Rfc8032Vector;
  const pk = bytes(v.public_key);
  const msg = bytes(v.message);
  const sig = bytes(v.signature);

  test.each<[string, unknown, unknown, unknown]>([
    ['a 31-byte key', pk.subarray(0, 31), msg, sig],
    ['a 33-byte key', new Uint8Array([...pk, 0]), msg, sig],
    ['a 63-byte signature', pk, msg, sig.subarray(0, 63)],
    ['a 65-byte signature', pk, msg, new Uint8Array([...sig, 0])],
    ['an empty signature', pk, msg, new Uint8Array(0)],
    ['a key that is not bytes', v.public_key, msg, sig],
    ['a signature that is not bytes', pk, msg, v.signature],
    ['a message that is not bytes', pk, 'r', sig],
    ['a message that is undefined', pk, undefined, sig],
    ['null everywhere', null, null, null],
    ['a key that is not a curve point', new Uint8Array(32).fill(0xff), msg, sig],
    ['a signature with S above the group order', pk, msg, new Uint8Array([...sig.subarray(0, 32), ...new Uint8Array(32).fill(0xff)])],
  ])('%s', (_name, key, message, signature) => {
    expect(() => verify(key, message, signature)).not.toThrow();
    expect(verify(key, message, signature)).toBe(false);
  });
});

test('sign refuses a key of the wrong length', () => {
  expect(() => sign(new Uint8Array(31), new Uint8Array(0))).toThrow(TypeError);
  expect(() => sign(new Uint8Array(64), new Uint8Array(0))).toThrow(TypeError);
});
