/**
 * A strict JSON reader for canonical input, identical in py/core (granivan_core.canonical_json.parse_json).
 *
 * JSON.parse is not enough: it reads "1.0" and "1e2" as integers, "-0" as -0, keeps the
 * last of two duplicate keys, and rounds 9007199254740993 to a different integer. Each
 * of those would let two texts, or one text in two languages, mean different values.
 * This reader refuses all of them, so a text either means one canonical value in both
 * languages or is refused in both with the same code:
 *
 * - CANONICAL_TEXT_INVALID: not JSON (RFC 8259), a duplicate key, NaN or Infinity
 *   literals, trailing data.
 * - CANONICAL_VALUE_REFUSED: a number with a fraction or exponent, "-0", an integer at
 *   or beyond 2^53, a lone surrogate, nesting deeper than MAX_DEPTH.
 *
 * The value it returns is one canonicalJson accepts.
 */
import {
  CANONICAL_TEXT_INVALID,
  CANONICAL_VALUE_REFUSED,
  CanonicalJsonError,
  MAX_CANONICAL_INTEGER,
  MAX_DEPTH,
  canonicalJsonText,
} from './canonical-json.ts';

/** The digits of 2^53 - 1 (16). */
const MAX_CANONICAL_INTEGER_DIGITS = String(MAX_CANONICAL_INTEGER).length;

const NUMBER = /-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/y;

class Reader {
  private i = 0;
  private readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  invalid(reason: string): never {
    throw new CanonicalJsonError(CANONICAL_TEXT_INVALID, `@${this.i}`, reason);
  }

  refused(reason: string): never {
    throw new CanonicalJsonError(CANONICAL_VALUE_REFUSED, `@${this.i}`, reason);
  }

  skipWhitespace(): void {
    while (this.i < this.text.length) {
      const c = this.text.charCodeAt(this.i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) this.i++;
      else break;
    }
  }

  document(): unknown {
    this.skipWhitespace();
    const value = this.value(0);
    this.skipWhitespace();
    if (this.i !== this.text.length) this.invalid('trailing data after the JSON value');
    return value;
  }

  value(depth: number): unknown {
    const c = this.text[this.i];
    switch (c) {
      case '{':
        return this.object(depth);
      case '[':
        return this.array(depth);
      case '"':
        return this.string();
      case 't':
        return this.literal('true', true);
      case 'f':
        return this.literal('false', false);
      case 'n':
        return this.literal('null', null);
      default:
        if (c === '-' || (c !== undefined && c >= '0' && c <= '9')) return this.number();
        return this.invalid(c === undefined ? 'unexpected end of text' : `unexpected character ${JSON.stringify(c)}`);
    }
  }

  literal<T>(word: string, value: T): T {
    if (!this.text.startsWith(word, this.i)) this.invalid(`expected ${word}`);
    this.i += word.length;
    return value;
  }

  number(): number {
    NUMBER.lastIndex = this.i;
    const m = NUMBER.exec(this.text);
    if (!m) return this.invalid('malformed number');
    const lexeme = m[0];
    if (m[1] !== undefined || m[2] !== undefined) {
      this.refused(`number ${lexeme} has a fraction or exponent; write a decimal string`);
    }
    if (lexeme === '-0') this.refused('-0');
    // Bound the digits before converting (Step 0H-review): an integer of more digits than
    // 2^53 - 1 has (no leading zero is possible here) is out of range, and Python's int()
    // refuses more than 4,300 digits with an untyped error, so both refuse it here first.
    if (lexeme.length - (lexeme.startsWith('-') ? 1 : 0) > MAX_CANONICAL_INTEGER_DIGITS) {
      this.refused('integer magnitude must be below 2^53');
    }
    // BigInt reads the decimal digits exactly; Number would round 2^53 + 1 to 2^53.
    const exact = BigInt(lexeme);
    const limit = BigInt(MAX_CANONICAL_INTEGER);
    if (exact > limit || exact < -limit) this.refused('integer magnitude must be below 2^53');
    this.i += lexeme.length;
    return Number(lexeme);
  }

  string(): string {
    this.i++; // opening quote
    let out = '';
    for (;;) {
      if (this.i >= this.text.length) this.invalid('unterminated string');
      const c = this.text.charCodeAt(this.i);
      if (c === 0x22) {
        this.i++;
        break;
      }
      if (c < 0x20) this.invalid('unescaped control character in string');
      if (c !== 0x5c) {
        out += this.text[this.i];
        this.i++;
        continue;
      }
      const e = this.text[this.i + 1];
      this.i += 2;
      switch (e) {
        case '"':
          out += '"';
          break;
        case '\\':
          out += '\\';
          break;
        case '/':
          out += '/';
          break;
        case 'b':
          out += '\b';
          break;
        case 'f':
          out += '\f';
          break;
        case 'n':
          out += '\n';
          break;
        case 'r':
          out += '\r';
          break;
        case 't':
          out += '\t';
          break;
        case 'u': {
          const hex = this.text.slice(this.i, this.i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) this.invalid('malformed \\u escape');
          out += String.fromCharCode(parseInt(hex, 16));
          this.i += 4;
          break;
        }
        default:
          this.invalid('invalid escape');
      }
    }
    if (!out.isWellFormed()) this.refused('string holds a lone surrogate');
    return out;
  }

  array(depth: number): unknown[] {
    if (depth >= MAX_DEPTH) this.refused(`nesting deeper than ${MAX_DEPTH}`);
    this.i++;
    const out: unknown[] = [];
    this.skipWhitespace();
    if (this.text[this.i] === ']') {
      this.i++;
      return out;
    }
    for (;;) {
      this.skipWhitespace();
      out.push(this.value(depth + 1));
      this.skipWhitespace();
      const c = this.text[this.i];
      this.i++;
      if (c === ']') return out;
      if (c !== ',') this.invalid('expected , or ]');
    }
  }

  object(depth: number): Record<string, unknown> {
    if (depth >= MAX_DEPTH) this.refused(`nesting deeper than ${MAX_DEPTH}`);
    this.i++;
    const out: Record<string, unknown> = {};
    const seen = new Set<string>();
    this.skipWhitespace();
    if (this.text[this.i] === '}') {
      this.i++;
      return out;
    }
    for (;;) {
      this.skipWhitespace();
      if (this.text[this.i] !== '"') this.invalid('expected a string key');
      const key = this.string();
      if (seen.has(key)) this.invalid(`duplicate key ${JSON.stringify(key)}`);
      seen.add(key);
      this.skipWhitespace();
      if (this.text[this.i] !== ':') this.invalid('expected :');
      this.i++;
      this.skipWhitespace();
      // defineProperty, so a key named "__proto__" is an own property, not a prototype change.
      Object.defineProperty(out, key, { value: this.value(depth + 1), enumerable: true, writable: true, configurable: true });
      this.skipWhitespace();
      const c = this.text[this.i];
      this.i++;
      if (c === '}') return out;
      if (c !== ',') this.invalid('expected , or }');
    }
  }
}

/** Read JSON text into a canonical value. Throws CanonicalJsonError with the refusal code. */
export function parseJson(text: string): unknown {
  const value = new Reader(text).document();
  canonicalJsonText(value); // the same refusals as the writer, so the two cannot disagree
  return value;
}
