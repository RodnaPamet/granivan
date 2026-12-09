/**
 * The Ed25519 signature suite (RFC 8032), on Node's own crypto. No key is generated or
 * stored here: the paper key arrives in Step 1d, the live key in Step 7c.
 *
 * Keys are raw bytes: a 32-byte private key (RFC 8032's "secret key", the seed) and a
 * 32-byte public key. A signature is 64 bytes.
 *
 * verify never throws. A key of the wrong length, a signature of the wrong length, an
 * input that is not bytes, or any error from the library is `false`: a verifier that
 * can throw is a verifier a caller can mistake for a pass by catching too broadly.
 * sign throws, because a missing or malformed key there is a programming error.
 */
import { createPrivateKey, createPublicKey, sign as nodeSign, verify as nodeVerify } from 'node:crypto';

export const ED25519_PRIVATE_KEY_BYTES = 32;
export const ED25519_PUBLIC_KEY_BYTES = 32;
export const ED25519_SIGNATURE_BYTES = 64;

// DER prefixes that wrap a raw Ed25519 key: PKCS#8 for the private key, SPKI for the
// public key (RFC 8410). OID 1.3.101.112.
const PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
]);
const SPKI_PREFIX = Uint8Array.from([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]);

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function isBytes(value: unknown, length?: number): value is Uint8Array {
  return value instanceof Uint8Array && (length === undefined || value.length === length);
}

/** Sign `message` with a 32-byte Ed25519 private key. Throws on a malformed key or message. */
export function sign(privateKey: Uint8Array, message: Uint8Array): Uint8Array {
  if (!isBytes(privateKey, ED25519_PRIVATE_KEY_BYTES)) {
    throw new TypeError(`An Ed25519 private key is ${ED25519_PRIVATE_KEY_BYTES} bytes`);
  }
  if (!isBytes(message)) throw new TypeError('An Ed25519 message is bytes');
  const key = createPrivateKey({ key: Buffer.from(concat(PKCS8_PREFIX, privateKey)), format: 'der', type: 'pkcs8' });
  return new Uint8Array(nodeSign(null, message, key));
}

/** True only when `signature` is a valid Ed25519 signature of `message` under `publicKey`. Never throws. */
export function verify(publicKey: unknown, message: unknown, signature: unknown): boolean {
  if (!isBytes(publicKey, ED25519_PUBLIC_KEY_BYTES)) return false;
  if (!isBytes(signature, ED25519_SIGNATURE_BYTES)) return false;
  if (!isBytes(message)) return false;
  try {
    const key = createPublicKey({ key: Buffer.from(concat(SPKI_PREFIX, publicKey)), format: 'der', type: 'spki' });
    return nodeVerify(null, message, key, signature) === true;
  } catch {
    return false;
  }
}

/** The public key of a 32-byte Ed25519 private key. Throws on a malformed key. */
export function publicKeyOf(privateKey: Uint8Array): Uint8Array {
  if (!isBytes(privateKey, ED25519_PRIVATE_KEY_BYTES)) {
    throw new TypeError(`An Ed25519 private key is ${ED25519_PRIVATE_KEY_BYTES} bytes`);
  }
  const key = createPrivateKey({ key: Buffer.from(concat(PKCS8_PREFIX, privateKey)), format: 'der', type: 'pkcs8' });
  const spki = createPublicKey(key).export({ format: 'der', type: 'spki' });
  return new Uint8Array(spki.subarray(SPKI_PREFIX.length));
}
