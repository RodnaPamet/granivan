/**
 * Canonical JSON (RFC 8785) for every hashed object (architecture §4.1, G1).
 *
 * The bytes this module writes are the bytes the ticket, the journal and the ledger
 * hash, so it accepts only values that have one unambiguous spelling, and refuses
 * everything else with a typed error. It never turns a value it cannot write into
 * `null` or drops it.
 *
 * Rules on top of RFC 8785, kept identical in py/core (granivan_core.canonical_json):
 *
 * - Values: null, boolean, string, integer number with |n| < 2^53, array, plain
 *   object with string keys. Refused (CANONICAL_VALUE_REFUSED): NaN, Infinity, -0,
 *   a non-integer number, an integer at or beyond 2^53, undefined, a function, a
 *   symbol, a BigInt, a Date, a Map, a Set, a sparse array, any object whose
 *   prototype is not Object.prototype or null, and an object with symbol keys.
 * - A string holding a lone surrogate is refused: UTF-8 would write it as U+FFFD,
 *   so two different strings would hash alike.
 * - Containers nest at most MAX_DEPTH deep. This also refuses a cycle.
 * - Keys are sorted by UTF-16 code units, which is RFC 8785's order.
 * - Money, prices, quantities, rates and IV are decimal strings (decimal-string.ts);
 *   this module writes them as ordinary strings.
 */

export const CANONICAL_VALUE_REFUSED = 'CANONICAL_VALUE_REFUSED';
export const CANONICAL_TEXT_INVALID = 'CANONICAL_TEXT_INVALID';

export type CanonicalErrorCode = typeof CANONICAL_VALUE_REFUSED | typeof CANONICAL_TEXT_INVALID;

/** The deepest nesting of arrays and objects a canonical value may have. */
export const MAX_DEPTH = 128;

/** The largest integer a canonical value may hold: 2^53 - 1. */
export const MAX_CANONICAL_INTEGER = 2 ** 53 - 1;

export class CanonicalJsonError extends Error {
  readonly code: CanonicalErrorCode;
  /** Where in the value the refusal happened, as a JSON-pointer-like path. */
  readonly path: string;

  constructor(code: CanonicalErrorCode, path: string, reason: string) {
    super(`${code} at ${path === '' ? '(root)' : path}: ${reason}`);
    this.name = 'CanonicalJsonError';
    this.code = code;
    this.path = path;
  }
}

/** RFC 8785 key order: compare by UTF-16 code units. JavaScript's `<` on strings does exactly that. */
export function compareUtf16(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function refuse(path: string, reason: string): never {
  throw new CanonicalJsonError(CANONICAL_VALUE_REFUSED, path, reason);
}

function hex4(code: number): string {
  return code.toString(16).padStart(4, '0');
}

/** A JSON string literal as ECMAScript's JSON.stringify writes it, refusing lone surrogates. */
function quote(s: string, path: string): string {
  if (!s.isWellFormed()) refuse(path, 'string holds a lone surrogate');
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    switch (c) {
      case 0x22:
        out += '\\"';
        break;
      case 0x5c:
        out += '\\\\';
        break;
      case 0x08:
        out += '\\b';
        break;
      case 0x0c:
        out += '\\f';
        break;
      case 0x0a:
        out += '\\n';
        break;
      case 0x0d:
        out += '\\r';
        break;
      case 0x09:
        out += '\\t';
        break;
      default:
        out += c < 0x20 ? `\\u${hex4(c)}` : s[i];
    }
  }
  return out + '"';
}

function writeNumber(n: number, path: string): string {
  if (Number.isNaN(n)) refuse(path, 'NaN');
  if (!Number.isFinite(n)) refuse(path, 'Infinity');
  if (Object.is(n, -0)) refuse(path, '-0');
  if (!Number.isInteger(n)) refuse(path, 'a JSON number must be an integer; write a decimal string');
  if (Math.abs(n) > MAX_CANONICAL_INTEGER) refuse(path, 'integer magnitude must be below 2^53');
  return String(n);
}

function write(value: unknown, path: string, depth: number): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return quote(value, path);
    case 'number':
      return writeNumber(value, path);
    case 'undefined':
      return refuse(path, 'undefined');
    case 'bigint':
      return refuse(path, 'BigInt');
    case 'function':
      return refuse(path, 'function');
    case 'symbol':
      return refuse(path, 'symbol');
    case 'object':
      break;
  }

  if (depth >= MAX_DEPTH) refuse(path, `nesting deeper than ${MAX_DEPTH} (or a cycle)`);

  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length || Object.getOwnPropertySymbols(value).length > 0) {
      refuse(path, 'array carries properties beyond its elements, or holes');
    }
    const parts: string[] = [];
    for (let i = 0; i < value.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(value, i)) refuse(`${path}/${i}`, 'sparse array hole');
      parts.push(write(value[i], `${path}/${i}`, depth + 1));
    }
    return `[${parts.join(',')}]`;
  }

  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    const name = (value as object).constructor?.name ?? 'object';
    refuse(path, `${name} is not a plain object`);
  }
  if (Object.getOwnPropertySymbols(value).length > 0) refuse(path, 'object has symbol keys');

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort(compareUtf16);
  const parts = keys.map((key) => {
    const child = `${path}/${key}`;
    return `${quote(key, child)}:${write(record[key], child, depth + 1)}`;
  });
  return `{${parts.join(',')}}`;
}

/** The canonical JSON text of a value. Throws CanonicalJsonError for anything refused. */
export function canonicalJsonText(value: unknown): string {
  return write(value, '', 0);
}

/** The canonical JSON bytes (UTF-8) of a value. Throws CanonicalJsonError for anything refused. */
export function canonicalJson(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalJsonText(value));
}
