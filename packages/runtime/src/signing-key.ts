// The ticket keys' readiness checks (Steps 0e and 1d, spec 2.1.1 and 2.5.1; G28, G41).
//
// - signing_key (validator): the private key file has the `readiness-checked` policy: start
//   never opens it, and readiness reads it. Absent is SIGNING_KEY_ABSENT; present but not a
//   regular file, empty or over 4096 bytes is SECRET_FILE_INVALID; a mode other than exactly
//   0400 is SECRET_FILE_MODE; not exactly one PKCS#8 Ed25519 PEM block is TICKET_KEY_INVALID
//   (Step 1d parses it).
// - ticket_public_key (executor): the public key file has the `checked-if-present` policy
//   (start checks its mode when it is there). Readiness requires it: absent is
//   TICKET_PUBLIC_KEY_ABSENT, not one SPKI Ed25519 PEM block TICKET_KEY_INVALID, and the
//   same file and mode rules as above.
//
// Neither check writes the key or anything derived from it anywhere: a failure carries its
// code only.
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { privateKeyFromPem, publicKeyFromPem, type ErrorCode, type OrderPathProcess, type SecretKind } from '@granivan/core';
import { SECRET_MAX_BYTES } from './config/check.ts';
import type { ReadyCheck } from './readiness.ts';

type Outcome = { status: 'ok' } | { status: 'error'; code: ErrorCode };

async function keyFileCheck(file: string, absent: ErrorCode, parse: (pem: string) => Uint8Array): Promise<Outcome> {
  let st;
  try {
    st = await lstat(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'error', code: absent };
    return { status: 'error', code: 'SECRET_FILE_INVALID' };
  }
  if (!st.isFile() || st.isSymbolicLink() || st.size < 1 || st.size > SECRET_MAX_BYTES) return { status: 'error', code: 'SECRET_FILE_INVALID' };
  if ((st.mode & 0o777) !== 0o400) return { status: 'error', code: 'SECRET_FILE_MODE' };
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return { status: 'error', code: 'SECRET_FILE_INVALID' };
  }
  try {
    parse(text);
  } catch {
    return { status: 'error', code: 'TICKET_KEY_INVALID' };
  }
  return { status: 'ok' };
}

function declOf(entry: OrderPathProcess, kind: SecretKind) {
  return entry.secrets.find((s) => s.kind === kind);
}

export function signingKeyCheck(secretsRoot: string, entry: OrderPathProcess): ReadyCheck {
  const decl = declOf(entry, 'signing-key');
  return {
    name: 'signing_key',
    failCode: 'SECRET_FILE_INVALID',
    run: async () => (decl === undefined ? { status: 'error', code: 'SIGNING_KEY_ABSENT' } : keyFileCheck(path.join(secretsRoot, decl.name), 'SIGNING_KEY_ABSENT', privateKeyFromPem)),
  };
}

export function ticketPublicKeyCheck(secretsRoot: string, entry: OrderPathProcess): ReadyCheck {
  const decl = declOf(entry, 'ticket-public-key');
  return {
    name: 'ticket_public_key',
    failCode: 'SECRET_FILE_INVALID',
    run: async () =>
      decl === undefined ? { status: 'error', code: 'TICKET_PUBLIC_KEY_ABSENT' } : keyFileCheck(path.join(secretsRoot, decl.name), 'TICKET_PUBLIC_KEY_ABSENT', publicKeyFromPem),
  };
}
