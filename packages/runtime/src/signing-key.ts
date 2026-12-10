// The validator's signing_key readiness check (Step 0e, spec 2.1.1 and 2.5.1; G28). The
// key file has the `readiness-checked` policy: start never opens it, and readiness only
// stats it. Absent is SIGNING_KEY_ABSENT (until Step 1d writes it); present but not a
// regular file, empty or over 4096 bytes is SECRET_FILE_INVALID; a mode other than exactly
// 0400 is SECRET_FILE_MODE. The key is not parsed or read here: that is Step 1d's.
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import type { OrderPathProcess } from '@granivan/core';
import { SECRET_MAX_BYTES } from './config/check.ts';
import type { ReadyCheck } from './readiness.ts';

export function signingKeyCheck(secretsRoot: string, entry: OrderPathProcess): ReadyCheck {
  const decl = entry.secrets.find((s) => s.kind === 'signing-key');
  return {
    name: 'signing_key',
    failCode: 'SECRET_FILE_INVALID',
    run: async () => {
      if (decl === undefined) return { status: 'error', code: 'SIGNING_KEY_ABSENT' };
      let st;
      try {
        st = await lstat(path.join(secretsRoot, decl.name));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'error', code: 'SIGNING_KEY_ABSENT' };
        return { status: 'error', code: 'SECRET_FILE_INVALID' };
      }
      if (!st.isFile() || st.isSymbolicLink() || st.size < 1 || st.size > SECRET_MAX_BYTES) return { status: 'error', code: 'SECRET_FILE_INVALID' };
      if ((st.mode & 0o777) !== 0o400) return { status: 'error', code: 'SECRET_FILE_MODE' };
      return { status: 'ok' };
    },
  };
}
