// The cross-language attack on canonical JSON (Step 0H-review, item 2). JSON *text* is generated
// from a grammar that reaches floats, exponents, -0, big and huge integers, duplicate keys (also
// spelled once raw and once escaped), lone surrogates raw and escaped, surrogate pairs, every
// escape, raw control characters, nesting around the 128 limit, long strings, broken literals and
// truncated or padded text. Each case also carries a content-id domain and a candidate decimal
// string at the edge of their grammars. Both languages must give byte-equal canonical bytes and
// equal content ids, or the same refusal code (CANONICAL_TEXT_INVALID, CANONICAL_VALUE_REFUSED,
// DECIMAL_STRING_INVALID, CONTENT_ID_DOMAIN_*). An untyped exception on either side is a
// disagreement too.
//
// Python runs once per batch, through tests/helpers/python-child.ts (network guard first), as
// granivan_core.testing.canonical_driver. A second corpus is written by hypothesis on the Python
// side and evaluated here.
//
// GRANIVAN_CANONICAL_ATTACK_RUNS sets the count (default 1,000, which keeps test-ts fast, G50; the
// drills workflow runs 10,000) and GRANIVAN_CANONICAL_ATTACK_SEED the seed (default fixed).
import * as fc from 'fast-check';
import { runPythonChild } from '../../../../tests/helpers/python-child.ts';
import { CanonicalJsonError, canonicalJson } from '../../src/canonical-json.ts';
import { ContentIdError, assertContentIdDomain, contentId } from '../../src/content-id.ts';
import { DecimalStringError, assertDecimalString } from '../../src/decimal-string.ts';
import { parseJson } from '../../src/json-parse.ts';

function envInt(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  if (!/^[1-9][0-9]*$/.test(raw)) throw new Error(`${name} must be a positive integer, got ${JSON.stringify(raw)}`);
  return Number(raw);
}

const RUNS = envInt('GRANIVAN_CANONICAL_ATTACK_RUNS', process.env['GRANIVAN_CANONICAL_ATTACK_RUNS'], 1000);
const SEED = envInt('GRANIVAN_CANONICAL_ATTACK_SEED', process.env['GRANIVAN_CANONICAL_ATTACK_SEED'], 20261211);
const HYPOTHESIS_RUNS = Math.max(200, Math.floor(RUNS / 5));
const TIMEOUT_MS = 60_000 + RUNS * 30;

interface Case {
  readonly text: string;
  readonly domain: string;
  readonly decimal: string;
}

interface Result {
  readonly parse: string;
  readonly domain: string;
  readonly id: string | null;
  readonly decimal: string;
}

function code(run: () => unknown): string {
  try {
    run();
  } catch (e) {
    if (e instanceof CanonicalJsonError || e instanceof ContentIdError || e instanceof DecimalStringError) return e.code;
    return `UNEXPECTED:${e instanceof Error ? e.name : typeof e}`;
  }
  return 'OK';
}

function evaluate(c: Case): Result {
  let value: unknown = null;
  let parse: string;
  let parsed = false;
  try {
    value = parseJson(c.text);
    parse = Buffer.from(canonicalJson(value)).toString('hex');
    parsed = true;
  } catch (e) {
    parse = e instanceof CanonicalJsonError ? e.code : `UNEXPECTED:${e instanceof Error ? e.name : typeof e}`;
  }
  const domain = code(() => assertContentIdDomain(c.domain));
  const id = parsed && domain === 'OK' ? contentId(c.domain, value) : null;
  return { parse, domain, id, decimal: code(() => assertDecimalString(c.decimal)) };
}

// ---- the grammar -------------------------------------------------------------------------------

const hexDigit = fc.constantFrom(...'0123456789abcdefABCDEF'.split(''));
const hex4 = fc.tuple(hexDigit, hexDigit, hexDigit, hexDigit).map((h) => h.join(''));
const codeUnit = (lo: number, hi: number) => fc.integer({ min: lo, max: hi }).map((n) => String.fromCharCode(n));

/** One piece of a string literal's body: raw characters, escapes, and the broken forms of both. */
const stringPiece = fc.oneof(
  { arbitrary: codeUnit(0x20, 0x7e).filter((c) => c !== '"' && c !== '\\'), weight: 20 },
  { arbitrary: codeUnit(0x80, 0xd7ff), weight: 4 },
  { arbitrary: codeUnit(0xe000, 0xffff), weight: 3 },
  { arbitrary: fc.integer({ min: 0x10000, max: 0x10ffff }).map((n) => String.fromCodePoint(n)), weight: 3 },
  { arbitrary: codeUnit(0xd800, 0xdfff), weight: 1 }, // a raw lone surrogate
  { arbitrary: codeUnit(0x00, 0x1f), weight: 1 }, // a raw control character: not JSON
  { arbitrary: fc.constantFrom('\\"', '\\\\', '\\/', '\\b', '\\f', '\\n', '\\r', '\\t'), weight: 6 },
  { arbitrary: hex4.map((h) => `\\u${h}`), weight: 4 },
  { arbitrary: fc.integer({ min: 0xd800, max: 0xdfff }).map((n) => `\\u${n.toString(16)}`), weight: 2 },
  {
    arbitrary: fc
      .tuple(fc.integer({ min: 0xd800, max: 0xdbff }), fc.integer({ min: 0xdc00, max: 0xdfff }), fc.boolean())
      .map(([h, l, up]) => {
        const s = `\\u${h.toString(16)}\\u${l.toString(16)}`;
        return up ? s.toUpperCase().replaceAll('\\U', '\\u') : s;
      }),
    weight: 3,
  },
  // a raw high surrogate followed by an escaped low one, and the reverse
  { arbitrary: fc.constantFrom('\ud83d\\ude00', '\\ud83d\ude00', '\\u0000', '\\u001f', '\\u007f', '\\u2028'), weight: 2 },
  { arbitrary: fc.constantFrom('\\x', '\\u12', '\\U0041', '\\u{41}', '\\'), weight: 1 },
);

const shortString = fc.array(stringPiece, { maxLength: 10 }).map((p) => `"${p.join('')}"`);
const longString = fc
  .tuple(fc.integer({ min: 1000, max: 20000 }), stringPiece)
  .map(([n, p]) => `"${p.repeat(Math.ceil(n / Math.max(1, p.length)))}"`);
const decimalLike = fc
  .tuple(
    fc.constantFrom('', '-', '+', '--', '\u2212'),
    fc.constantFrom('', '0', '00', '01', '1', '10', '9007199254740993', '9'.repeat(40), '\u0661'),
    fc.constantFrom('', '.', '.0', '.00', '.5', '.050', '.0001', '.10'),
    fc.constantFrom('', '', '', 'e3', 'E-1', 'e'),
    fc.constantFrom('', '', '', '', ' ', '\n', '\u0000', ','),
  )
  .map((p) => p.join(''));
const jsonString = fc.oneof(
  { arbitrary: shortString, weight: 10 },
  { arbitrary: longString, weight: 1 },
  { arbitrary: decimalLike.map((d) => JSON.stringify(d)), weight: 3 },
);

const MAX = 2n ** 53n - 1n;
const number = fc.oneof(
  { arbitrary: fc.integer({ min: -1000, max: 1000 }).map(String), weight: 6 },
  { arbitrary: fc.bigInt({ min: -(MAX + 3n), max: MAX + 3n }).map(String), weight: 2 },
  { arbitrary: fc.bigInt({ min: -3n, max: 3n }).map((d) => String((d < 0n ? -MAX : MAX) + d)), weight: 3 },
  { arbitrary: fc.integer({ min: 15, max: 25 }).map((n) => '1' + '0'.repeat(n)), weight: 1 },
  // huge integers, past Python's default 4,300-digit int() limit
  { arbitrary: fc.tuple(fc.constantFrom('', '-'), fc.integer({ min: 4250, max: 4400 })).map(([s, n]) => s + '9'.repeat(n)), weight: 1 },
  { arbitrary: fc.double({ noDefaultInfinity: true, noNaN: true }).map(String), weight: 3 },
  {
    arbitrary: fc
      .tuple(
        fc.constantFrom('', '-', '+'),
        fc.constantFrom('0', '00', '01', '1', '12', '9007199254740991'),
        fc.constantFrom('', '.', '.0', '.5', '.00'),
        fc.constantFrom('', 'e', 'e0', 'E+2', 'e-7', 'e400', 'e+'),
      )
      .map((p) => p.join('')),
    weight: 4,
  },
  { arbitrary: fc.constantFrom('-0', '-', '0x10', 'NaN', 'Infinity', '-Infinity', '.5'), weight: 1 },
);
const literal = fc.oneof(
  { arbitrary: fc.constantFrom('true', 'false', 'null'), weight: 8 },
  { arbitrary: fc.constantFrom('tru', 'nul', 'True', 'NULL', 'falsey', 'undefined'), weight: 1 },
);
const ws = fc.oneof(
  { arbitrary: fc.constant(''), weight: 12 },
  { arbitrary: fc.constantFrom(' ', '\n', '\t', '\r', ' \r\n\t '), weight: 3 },
  { arbitrary: fc.constantFrom('\u00a0', '\ufeff', '\u2028', '\v', '\f'), weight: 1 },
);
const sep = (c: string) => fc.tuple(ws, ws).map(([a, b]) => `${a}${c}${b}`);

/**
 * Keys whose UTF-16 order differs from their code-point order (an astral key sorts before
 * U+E000..U+FFFF in UTF-16 and after it by code point), raw and escaped, distinct, in one object.
 */
const SORT_KEYS = ['"\\ue000"', '"\\uffff"', '"\uff71"', '"\\ud800\\udc00"', '"\ud83d\ude00"', '"\\u0100"', '"a"', '"\\u00e9"', '"\\udbff\\udfff"', '"\uffee"'];
const sortSensitiveObject = fc
  .uniqueArray(fc.constantFrom(...SORT_KEYS), { minLength: 2, maxLength: SORT_KEYS.length })
  .map((keys) => `{${keys.map((k, i) => `${k}:${String(i)}`).join(',')}}`);

const { value } = fc.letrec<{ value: string; array: string; object: string }>((tie) => ({
  value: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    { arbitrary: jsonString, weight: 4 },
    { arbitrary: number, weight: 4 },
    { arbitrary: literal, weight: 2 },
    { arbitrary: tie('array'), weight: 2 },
    { arbitrary: tie('object'), weight: 2 },
    { arbitrary: sortSensitiveObject, weight: 1 },
  ),
  array: fc
    .tuple(fc.array(tie('value'), { maxLength: 5 }), sep(','), fc.boolean())
    .map(([xs, s, trailing]) => `[${xs.join(s)}${trailing && xs.length > 0 && xs.length % 4 === 0 ? ',' : ''}]`),
  object: fc
    .tuple(
      fc.array(
        fc.tuple(
          // a small key pool, so duplicate keys, also one raw and one escaped, are common
          fc.oneof(
            { arbitrary: fc.constantFrom('"a"', '"\\u0061"', '"b"', '"__proto__"', '""', '"\\ud800"', '"\\ud83d\\ude00"', '"\\uff71"'), weight: 2 },
            { arbitrary: shortString, weight: 3 },
          ),
          sep(':'),
          tie('value'),
        ),
        { maxLength: 5 },
      ),
      sep(','),
    )
    .map(([members, s]) => `{${members.map(([k, c, v]) => `${k}${c}${v}`).join(s)}}`),
}));

/** Nesting around MAX_DEPTH (128), arrays or objects, with a value or a broken tail inside. */
const deep = fc
  .tuple(fc.integer({ min: 124, max: 132 }), fc.boolean(), fc.oneof(value, fc.constantFrom('', '1.5', 'x', '"\\ud800"')))
  .map(([n, arrays, inner]) => (arrays ? `${'['.repeat(n)}${inner}${']'.repeat(n)}` : `${'{"k":'.repeat(n)}${inner}${'}'.repeat(n)}`));

/** A text, sometimes damaged: cut short, padded with junk, or one code unit dropped or inserted. */
const text = fc
  .tuple(
    ws,
    fc.oneof({ arbitrary: value, weight: 12 }, { arbitrary: deep, weight: 1 }),
    ws,
    fc.oneof(
      { arbitrary: fc.constant<[string, number]>(['none', 0]), weight: 12 },
      { arbitrary: fc.tuple(fc.constantFrom('cut', 'drop', 'insert'), fc.nat()), weight: 3 },
      { arbitrary: fc.tuple(fc.constantFrom(',', ']', '}', ' x', '\u0000', ' 1', '"'), fc.constant(0)), weight: 1 },
    ),
    stringPiece,
  )
  .map(([a, v, b, [op, at], piece]) => {
    const t = `${a}${v}${b}`;
    const i = t.length === 0 ? 0 : at % t.length;
    switch (op) {
      case 'none':
        return t;
      case 'cut':
        return t.slice(0, i);
      case 'drop':
        return t.slice(0, i) + t.slice(i + 1);
      case 'insert':
        return t.slice(0, i) + piece + t.slice(i);
      default:
        return t + op;
    }
  });

const domain = fc.oneof(
  { arbitrary: fc.constantFrom('granivan.vector-a/1', 'granivan.proposal.leg/12'), weight: 6 },
  {
    arbitrary: fc
      .tuple(
        fc.stringMatching(/^[a-z0-9.A_-]{0,8}$/),
        fc.constantFrom('1', '0', '01', '2', '', '1\n', '9'.repeat(20), '1\u0000', '\u0661'),
      )
      .map(([kind, ver]) => `granivan.${kind}/${ver}`),
    weight: 3,
  },
  { arbitrary: fc.constantFrom('granivan.ledger-record/1', 'granivan.ledger-record/9', 'granivan.ledger-record.x/1', '', 'GRANIVAN.x/1', 'granivan.\u0131/1'), weight: 1 },
);

const caseArbitrary: fc.Arbitrary<Case> = fc.record({ text, domain, decimal: decimalLike });

// ---- the bridge --------------------------------------------------------------------------------

async function python(command: Record<string, unknown>): Promise<Record<string, unknown>> {
  const out = await runPythonChild({
    module: 'granivan_core.testing.canonical_driver',
    args: [],
    stdin: JSON.stringify(command),
    timeoutMs: TIMEOUT_MS - 10_000,
  });
  if (out.code !== 0) throw new Error(`canonical driver exited ${String(out.code)}: ${out.stderr.slice(-4000)}`);
  return JSON.parse(out.stdout) as Record<string, unknown>;
}

interface Disagreement {
  readonly case: Case;
  readonly ts: Result;
  readonly py: Result;
}

function disagreements(cases: readonly Case[], py: readonly Result[]): Disagreement[] {
  expect(py).toHaveLength(cases.length);
  const out: Disagreement[] = [];
  cases.forEach((c, i) => {
    const ts = evaluate(c);
    const p = py[i] as Result;
    if (JSON.stringify(ts) !== JSON.stringify({ parse: p.parse, domain: p.domain, id: p.id, decimal: p.decimal })) out.push({ case: c, ts, py: p });
  });
  return out;
}

/** A readable form of a disagreement: long texts shortened, every code unit escaped. */
function show(d: Disagreement): string {
  const t = d.case.text.length > 300 ? `${d.case.text.slice(0, 200)}…(${String(d.case.text.length)} units)…${d.case.text.slice(-50)}` : d.case.text;
  return JSON.stringify({ ...d, case: { ...d.case, text: t } }).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function summary(cases: readonly Case[], results: readonly Result[]): Record<string, number> {
  const tally: Record<string, number> = {};
  const bump = (k: string) => (tally[k] = (tally[k] ?? 0) + 1);
  results.forEach((r) => bump(`parse:${r.parse.length === 0 || /^[0-9a-f]+$/.test(r.parse) ? 'ACCEPTED' : r.parse}`));
  results.forEach((r) => bump(`domain:${r.domain}`));
  results.forEach((r) => bump(`decimal:${r.decimal}`));
  bump(`cases:${String(cases.length)}`);
  return tally;
}

describe(`canonical JSON agrees across languages (${String(RUNS)} fast-check cases, seed ${String(SEED)})`, () => {
  test(
    'every fast-check case gives equal bytes and ids, or the same refusal code, in both languages',
    async () => {
      const cases = await fc.sample(caseArbitrary, { numRuns: RUNS, seed: SEED });
      const reply = await python({ op: 'evaluate', cases });
      const py = reply.results as Result[];
      const found = disagreements(cases, py);
      const tally = summary(cases, py);
      // The corpus must reach every outcome, or it is not attacking what it claims to.
      for (const k of ['parse:ACCEPTED', 'parse:CANONICAL_TEXT_INVALID', 'parse:CANONICAL_VALUE_REFUSED', 'domain:OK', 'domain:CONTENT_ID_DOMAIN_INVALID', 'domain:CONTENT_ID_DOMAIN_RESERVED', 'decimal:OK', 'decimal:DECIMAL_STRING_INVALID']) {
        expect([k, (tally[k] ?? 0) > 0]).toEqual([k, true]);
      }
      expect(found.slice(0, 5).map(show)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  test(
    `every hypothesis case (${String(HYPOTHESIS_RUNS)}, written on the Python side) agrees in TypeScript`,
    async () => {
      const reply = await python({ op: 'corpus', seed: SEED, count: HYPOTHESIS_RUNS });
      const cases = reply.cases as Case[];
      expect(cases.length).toBeGreaterThan(HYPOTHESIS_RUNS / 2);
      const found = disagreements(cases, reply.results as Result[]);
      expect(found.slice(0, 5).map(show)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  test('an untyped exception on either side is a disagreement, never a code', () => {
    // The bridge's own check: a Python result that crashed is unequal to every TS result.
    const c: Case = { text: '1', domain: 'granivan.vector-a/1', decimal: '1' };
    expect(disagreements([c], [{ ...evaluate(c), parse: 'UNEXPECTED:ValueError' }])).toHaveLength(1);
  });
});
