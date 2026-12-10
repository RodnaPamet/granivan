// SCRAM-SHA-256 verifiers computed client-side (OD-91). Cross-checked against a verifier
// PostgreSQL computed in tests/tamper/scram-crosscheck.test.ts.
import { generatePassword, parseScramVerifier, scramVerifier, scramVerifies } from './scram.ts';

test('a verifier has PostgreSQL\'s grammar and verifies its own password only', () => {
  const pw = generatePassword();
  expect(pw).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const v = scramVerifier(pw);
  expect(v).toMatch(/^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
  expect(scramVerifies(pw, v)).toBe(true);
  expect(scramVerifies(`${pw}x`, v)).toBe(false);
  expect(scramVerifier(pw)).not.toBe(v); // a fresh salt each time
});

test('a fixed salt gives the same verifier, and the salt and iterations are read back', () => {
  const salt = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64');
  const v = scramVerifier('pencil', salt, 4096);
  expect(scramVerifier('pencil', salt, 4096)).toBe(v);
  expect(parseScramVerifier(v)?.iterations).toBe(4096);
  expect(parseScramVerifier(v)?.salt.equals(salt)).toBe(true);
  expect(scramVerifies('pencil', v)).toBe(true);
});

test('MD5 and garbage are not verifiers', () => {
  expect(parseScramVerifier('md5' + 'a'.repeat(32))).toBeNull();
  expect(parseScramVerifier('SCRAM-SHA-256$4096:abc$def')).toBeNull();
  expect(scramVerifies('x', 'md5abc')).toBe(false);
});
