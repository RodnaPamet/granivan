// Cross-language golden vectors (evals/canonical/vectors.json). py/core reads the same
// file in tests/test_canonical_vectors.py; both must agree byte for byte.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalJson, CanonicalJsonError } from './canonical-json.ts';
import { ContentIdError, contentId } from './content-id.ts';
import { DecimalStringError, assertDecimalString, isDecimalString } from './decimal-string.ts';
import { parseJson } from './json-parse.ts';

interface Vectors {
  domains: string[];
  canonical: {
    accepted: { name: string; input: string; canonical: string; canonical_hex: string; ids: Record<string, string> }[];
    refused: { name: string; input: string; code: string }[];
  };
  decimal_string: { accepted: string[]; refused: { value: string; code: string }[] };
  content_id_domain: { refused: { domain: string; code: string }[] };
}

const vectors = JSON.parse(readFileSync(resolve(__dirname, '../../../evals/canonical/vectors.json'), 'utf8')) as Vectors;
const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

function refusalCode(run: () => unknown): string {
  try {
    run();
  } catch (e) {
    if (e instanceof CanonicalJsonError || e instanceof ContentIdError || e instanceof DecimalStringError) return e.code;
    throw e;
  }
  return 'ACCEPTED';
}

test('the file holds at least 40 canonical vectors and no duplicate name', () => {
  const names = [...vectors.canonical.accepted, ...vectors.canonical.refused].map((v) => v.name);
  expect(names.length).toBeGreaterThanOrEqual(40);
  expect(new Set(names).size).toBe(names.length);
});

test('the derived fields of each vector match its hand-written canonical text', () => {
  for (const v of vectors.canonical.accepted) {
    const bytes = Buffer.from(v.canonical, 'utf8');
    expect([v.name, bytes.toString('hex')]).toEqual([v.name, v.canonical_hex]);
    for (const d of vectors.domains) {
      const id = createHash('sha256').update(d).update(Buffer.from([0])).update(bytes).digest('hex');
      expect([v.name, d, id]).toEqual([v.name, d, v.ids[d]]);
    }
  }
});

describe.each(vectors.canonical.accepted)('accepted: $name', (v) => {
  test('canonical bytes and content ids match', () => {
    const value = parseJson(v.input);
    expect(hex(canonicalJson(value))).toBe(v.canonical_hex);
    for (const d of vectors.domains) expect(contentId(d, value)).toBe(v.ids[d]);
  });

  test('two object kinds with the same bytes get different ids', () => {
    const ids = vectors.domains.map((d) => v.ids[d]);
    expect(new Set(ids).size).toBe(vectors.domains.length);
  });
});

describe.each(vectors.canonical.refused)('refused: $name', (v) => {
  test(`is refused with ${v.code}`, () => {
    expect(refusalCode(() => canonicalJson(parseJson(v.input)))).toBe(v.code);
  });
});

test('decimal strings: the grammar accepts and refuses exactly the listed values', () => {
  for (const s of vectors.decimal_string.accepted) expect([s, isDecimalString(s), assertDecimalString(s)]).toEqual([s, true, s]);
  for (const r of vectors.decimal_string.refused) {
    expect([r.value, isDecimalString(r.value), refusalCode(() => assertDecimalString(r.value))]).toEqual([r.value, false, r.code]);
  }
});

test('content-id domains: reserved and malformed tags are refused with their code', () => {
  for (const r of vectors.content_id_domain.refused) {
    expect([r.domain, refusalCode(() => contentId(r.domain, null))]).toEqual([r.domain, r.code]);
  }
});
