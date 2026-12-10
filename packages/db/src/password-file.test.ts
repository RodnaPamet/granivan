// OD-91: a password comes from a secret file that only its owner can read.
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPasswordFile } from './password-file.ts';

const dir = mkdtempSync(join(tmpdir(), 'granivan-pw-'));
function file(name: string, content: string | Buffer, mode = 0o400): string {
  const p = join(dir, name);
  writeFileSync(p, content);
  chmodSync(p, mode);
  return p;
}

test('a 0400 file with one line and no newline is read as is', () => {
  expect(readPasswordFile(file('ok', 'abc_DEF-123'))).toBe('abc_DEF-123');
});

test.each([
  ['relative', () => 'relative/path', /is not an absolute path/],
  ['missing', () => join(dir, 'nope'), /does not exist/],
  ['a directory', () => (mkdirSync(join(dir, 'd'), { recursive: true }), join(dir, 'd')), /is not a regular file/],
  ['group-readable', () => file('g', 'x', 0o640), /readable by group or others/],
  ['empty', () => file('e', ''), /is empty/],
  ['too long', () => file('l', 'x'.repeat(257)), /longer than 256 bytes/],
  ['a trailing newline', () => file('n', 'x\n'), /newline or NUL/],
  ['a NUL', () => file('z', Buffer.from([0x61, 0x00])), /newline or NUL/],
])('%s is refused with DB_PASSWORD_FILE_INVALID', (_label, make, message) => {
  // Built once: a second write to a 0400 file fails for any user but root.
  const path = make();
  expect(() => readPasswordFile(path)).toThrow(/^DB_PASSWORD_FILE_INVALID/);
  expect(() => readPasswordFile(path)).toThrow(message);
});
