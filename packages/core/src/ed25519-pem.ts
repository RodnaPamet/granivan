/**
 * The ticket keys' file form (Step 1d items 6 and 11): PEM, PKCS#8 for the private key and
 * SPKI for the public key (RFC 8410), as `openssl genpkey -algorithm ed25519` writes them,
 * so the owner can inspect a key with standard tools. The suite (src/ed25519.ts) takes raw
 * 32-byte keys; these convert both ways. A file that is not exactly one key of its kind is
 * TICKET_KEY_INVALID; the error names the kind, never a byte of the file.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { ED25519_PRIVATE_KEY_BYTES, ED25519_PUBLIC_KEY_BYTES, publicKeyOf } from './ed25519.ts';
import { GranivanError } from './errors.ts';

const invalid = (what: string): GranivanError => new GranivanError('TICKET_KEY_INVALID', `the ${what} file is not one Ed25519 key in PEM`);

function rawOf(key: KeyObject, part: 'd' | 'x', bytes: number, what: string): Uint8Array {
  if (key.asymmetricKeyType !== 'ed25519') throw invalid(what);
  const jwk = key.export({ format: 'jwk' });
  const b64 = part === 'd' ? jwk.d : jwk.x;
  if (typeof b64 !== 'string') throw invalid(what);
  const raw = Uint8Array.from(Buffer.from(b64, 'base64url'));
  if (raw.length !== bytes) throw invalid(what);
  return raw;
}

const BEGIN = /-----BEGIN ([A-Z ]+)-----/g;

function onePem(text: string, label: string, what: string): string {
  const labels = [...text.matchAll(BEGIN)].map((m) => m[1]);
  if (labels.length !== 1 || labels[0] !== label) throw invalid(what);
  return text;
}

/** The raw 32-byte private key of a PKCS#8 PEM text. */
export function privateKeyFromPem(text: string): Uint8Array {
  let key: KeyObject;
  try {
    key = createPrivateKey({ key: onePem(text, 'PRIVATE KEY', 'signing key'), format: 'pem' });
  } catch (err) {
    if (err instanceof GranivanError) throw err;
    throw invalid('signing key');
  }
  return rawOf(key, 'd', ED25519_PRIVATE_KEY_BYTES, 'signing key');
}

/** The raw 32-byte public key of an SPKI PEM text. */
export function publicKeyFromPem(text: string): Uint8Array {
  let key: KeyObject;
  try {
    key = createPublicKey({ key: onePem(text, 'PUBLIC KEY', 'public key'), format: 'pem' });
  } catch (err) {
    if (err instanceof GranivanError) throw err;
    throw invalid('public key');
  }
  return rawOf(key, 'x', ED25519_PUBLIC_KEY_BYTES, 'public key');
}

/** A fresh key pair as PEM texts (the one-off generator of deploy/keys, and tests' throwaway keys). */
export function generateKeyPairPem(): { readonly privatePem: string; readonly publicPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privatePem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    publicPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  };
}

/** True when the public key is the private key's own half. */
export function keysMatch(privateKey: Uint8Array, publicKey: Uint8Array): boolean {
  const derived = publicKeyOf(privateKey);
  return derived.length === publicKey.length && derived.every((b, i) => b === publicKey[i]);
}
