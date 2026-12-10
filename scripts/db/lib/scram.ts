// SCRAM-SHA-256 verifiers computed client-side (OD-91), so a plaintext password never
// reaches the server or its log: CREATE ROLE ... PASSWORD '<verifier>' stores the
// verifier as it is (PostgreSQL docs, CREATE ROLE). RFC 5802 / RFC 7677.
import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';

export const SCRAM_ITERATIONS = 4096;

/** 32 random bytes as base64url: 43 characters of [A-Za-z0-9_-], so SASLprep is the identity. */
export function generatePassword(): string {
  return randomBytes(32).toString('base64url');
}

function keys(password: string, salt: Uint8Array, iterations: number): { storedKey: Buffer; serverKey: Buffer } {
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  return {
    storedKey: createHash('sha256').update(clientKey).digest(),
    serverKey: createHmac('sha256', salted).update('Server Key').digest(),
  };
}

export function scramVerifier(password: string, salt: Uint8Array = randomBytes(16), iterations = SCRAM_ITERATIONS): string {
  const { storedKey, serverKey } = keys(password, salt, iterations);
  const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');
  return `SCRAM-SHA-256$${iterations}:${b64(salt)}$${b64(storedKey)}:${b64(serverKey)}`;
}

const VERIFIER_RE = /^SCRAM-SHA-256\$([1-9][0-9]*):([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+):([A-Za-z0-9+/=]+)$/;

export function parseScramVerifier(
  v: string,
): { iterations: number; salt: Buffer; storedKey: Buffer; serverKey: Buffer } | null {
  const m = VERIFIER_RE.exec(v);
  if (m === null) return null;
  const storedKey = Buffer.from(m[3] as string, 'base64');
  const serverKey = Buffer.from(m[4] as string, 'base64');
  if (storedKey.length !== 32 || serverKey.length !== 32) return null;
  return { iterations: Number(m[1]), salt: Buffer.from(m[2] as string, 'base64'), storedKey, serverKey };
}

/** True when `password` produces `verifier`'s StoredKey and ServerKey. */
export function scramVerifies(password: string, verifier: string): boolean {
  const p = parseScramVerifier(verifier);
  if (p === null) return false;
  const k = keys(password, p.salt, p.iterations);
  return timingSafeEqual(k.storedKey, p.storedKey) && timingSafeEqual(k.serverKey, p.serverKey);
}
