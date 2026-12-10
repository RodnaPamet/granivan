// Step 0e item 6: the union is sorted and unique, every code has its info, and codeOf
// reads a GranivanError and the older core error classes, never a bare Error.
import { CanonicalJsonError, CANONICAL_VALUE_REFUSED } from './canonical-json.ts';
import { ContentIdError, CONTENT_ID_DOMAIN_INVALID } from './content-id.ts';
import { codeOf, ERROR_CODE_INFO, ERROR_CODES, GranivanError, isErrorCode } from './errors.ts';

test('ERROR_CODES is sorted, unique and fully described', () => {
  expect([...ERROR_CODES].sort()).toEqual(ERROR_CODES);
  expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  expect(Object.keys(ERROR_CODE_INFO).sort()).toEqual([...ERROR_CODES]);
  for (const c of ERROR_CODES) expect(c).toMatch(/^[A-Z][A-Z0-9_]+$/);
});

test('the 0e codes are order-path codes; library codes are not', () => {
  for (const c of ['LIVE_NOT_ENABLED', 'CONFIG_REFUSED', 'SECRET_FILE_MODE', 'LEDGER_UNWRITABLE'] as const) expect(ERROR_CODE_INFO[c].orderPath).toBe(true);
  for (const c of ['CANONICAL_VALUE_REFUSED', 'LEDGER_CONFIG_INVALID', 'DB_CLIENT_CONFIG_INVALID'] as const) expect(ERROR_CODE_INFO[c].orderPath).toBe(false);
});

test('codeOf reads GranivanError and the existing core classes, and nothing else', () => {
  const g = new GranivanError('CONFIG_REFUSED', 'database.host is missing');
  expect([g.code, g.message, codeOf(g)]).toEqual(['CONFIG_REFUSED', 'CONFIG_REFUSED: database.host is missing', 'CONFIG_REFUSED']);
  expect(new GranivanError('LIVE_NOT_ENABLED').message).toBe('LIVE_NOT_ENABLED');
  expect(codeOf(new CanonicalJsonError(CANONICAL_VALUE_REFUSED, '$', 'x'))).toBe('CANONICAL_VALUE_REFUSED');
  expect(codeOf(new ContentIdError(CONTENT_ID_DOMAIN_INVALID, 'd', 'x'))).toBe('CONTENT_ID_DOMAIN_INVALID');
  expect(codeOf(new Error('CONFIG_REFUSED'))).toBeNull();
  expect(codeOf(Object.assign(new Error('x'), { code: 'ENOENT' }))).toBeNull();
  expect(codeOf('CONFIG_REFUSED')).toBeNull();
  expect([isErrorCode('LIVE_NOT_ENABLED'), isErrorCode('NOT_A_CODE'), isErrorCode(1)]).toEqual([true, false, false]);
});
