// Every code granivan raises is a member of the closed union in packages/core/src/errors.ts
// (02-architecture §6.3.1). Each code list a package exports is a subset of ERROR_CODES;
// as a backstop, every code literal a source file under packages/*/src, services/*/src or
// apps/*/src constructs an error with (read with the compiler API) is in the union.
import { DB_RAISED_CODES, DB_TOOL_CODES } from '../../packages/db/src/errors.ts';
import { ERROR_CODES } from '../../packages/core/src/errors.ts';
import { LEDGER_CODES } from '../../packages/ledger/src/codes.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { NOT_A_CODE_ARGUMENT, raisedCodes } from './lib/raised-codes.ts';

const union = new Set<string>(ERROR_CODES);
const outside = (codes: readonly string[]) => codes.filter((c) => !union.has(c));

test.each([
  ['packages/db DB_RAISED_CODES', DB_RAISED_CODES],
  ['packages/db DB_TOOL_CODES', DB_TOOL_CODES],
  ['packages/ledger LEDGER_CODES', LEDGER_CODES],
] as const)('%s is a subset of the union', (_n, codes) => {
  expect(codes.length).toBeGreaterThan(0);
  expect(outside(codes)).toEqual([]);
});

const sources = repoFiles().filter((f) => /^(packages|services|apps)\/[^/]+\/src\/.*\.ts$/.test(f) && !f.endsWith('.test.ts') && !f.includes('/generated/'));

test('every code a source file raises', () => {
  const found = sources.flatMap((f) => raisedCodes(f, readRepoFile(f)));
  expect(found.length).toBeGreaterThan(50);
  expect(found.filter((c) => !union.has(c.code)).map((c) => `${c.file}:${c.line} ${c.code}`)).toEqual([]);
});

test.each(Object.entries(NOT_A_CODE_ARGUMENT))('the exemption for %s still holds', (cls, { file, reason }) => {
  expect(reason.length).toBeGreaterThan(25);
  expect(readRepoFile(file)).toMatch(new RegExp(`class ${cls} extends Error \\{[\\s\\S]*?constructor\\(reason: string\\)`));
});

test('a planted list with an extra code is reported', () => {
  expect(outside([...DB_TOOL_CODES, 'NOT_A_REAL_CODE'])).toEqual(['NOT_A_REAL_CODE']);
});

test.each([
  ["throw new GranivanError('NOT_A_REAL_CODE', 'x');"],
  ["throw new ConfigRefusal('NOT_A_REAL_CODE', 'x', {});"],
  ["return { status: 'error', code: 'NOT_A_REAL_CODE' };"],
  ["const c: ReadyCheck = { name: 'database', failCode: 'NOT_A_REAL_CODE', run };"],
  ["refuse('NOT_A_REAL_CODE', 'x');"],
])('a planted source %s is reported', (text) => {
  expect(raisedCodes('services/x/src/y.ts', text).map((c) => c.code)).toEqual(['NOT_A_REAL_CODE']);
});
