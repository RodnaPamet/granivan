// Content ids: the domain tag separates kinds; the ledger record tag is reserved.
import { createHash } from 'node:crypto';
import * as fc from 'fast-check';
import { canonicalJson } from './canonical-json.ts';
import { CONTENT_ID_DOMAIN_INVALID, CONTENT_ID_DOMAIN_RESERVED, ContentIdError, contentId } from './content-id.ts';

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (e) {
    if (e instanceof ContentIdError) return e.code;
    throw e;
  }
  return 'ACCEPTED';
}

test('the id is SHA-256 over the tag, one zero byte and the canonical bytes, in lowercase hex', () => {
  const value = { b: '1.50', a: [1, true] };
  const expected = createHash('sha256').update('granivan.proposal/1').update(Buffer.from([0])).update(canonicalJson(value)).digest('hex');
  expect(contentId('granivan.proposal/1', value)).toBe(expected);
  expect(expected).toMatch(/^[0-9a-f]{64}$/);
});

test('two kinds never share an id for the same value', async () => {
  await fc.assert(
    fc.property(fc.dictionary(fc.string(), fc.integer({ min: -1000, max: 1000 }), { maxKeys: 3 }), (value) => {
      expect(contentId('granivan.proposal/1', value)).not.toBe(contentId('granivan.verdict/1', value));
      expect(contentId('granivan.proposal/1', value)).not.toBe(contentId('granivan.proposal/2', value));
    }),
  );
});

test('every version of the ledger record kind is reserved', () => {
  for (const d of ['granivan.ledger-record/1', 'granivan.ledger-record/2', 'granivan.ledger-record/10']) {
    expect(codeOf(() => contentId(d, {}))).toBe(CONTENT_ID_DOMAIN_RESERVED);
  }
  expect(codeOf(() => contentId('granivan.ledger-records/1', {}))).toBe('ACCEPTED');
  expect(codeOf(() => contentId('granivan.ledger-record.x/1', {}))).toBe('ACCEPTED');
});

test('a tag that is not a string is refused', () => {
  expect(codeOf(() => contentId(1 as unknown as string, {}))).toBe(CONTENT_ID_DOMAIN_INVALID);
});
