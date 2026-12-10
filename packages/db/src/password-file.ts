// Reads a database password from its secret file (OD-91): never from a URL, an argv or
// an environment value. Read at each connection, never cached.
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { DbError } from './errors.ts';

export const PASSWORD_FILE_MAX_BYTES = 256;

export function readPasswordFile(path: string): string {
  const refuse = (why: string): never => {
    throw new DbError('DB_PASSWORD_FILE_INVALID', `${path} ${why}`);
  };
  if (!isAbsolute(path)) refuse('is not an absolute path');
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return refuse('does not exist');
  }
  if (!st.isFile()) refuse('is not a regular file');
  if ((st.mode & 0o077) !== 0) refuse(`is readable by group or others (mode ${(st.mode & 0o777).toString(8)})`);
  const bytes = readFileSync(path);
  if (bytes.length === 0) refuse('is empty');
  if (bytes.length > PASSWORD_FILE_MAX_BYTES) refuse(`is longer than ${PASSWORD_FILE_MAX_BYTES} bytes`);
  if (bytes.includes(0x0a) || bytes.includes(0x0d) || bytes.includes(0x00)) refuse('contains a newline or NUL');
  return bytes.toString('utf8');
}
