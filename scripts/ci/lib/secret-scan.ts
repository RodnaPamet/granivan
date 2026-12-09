// The secret matcher shared by the pre-commit hook (scripts/ci/detect-secrets.ts) and
// the CI guard (tests/guards/no-secret-in-repository.test.ts). Pure: no file system,
// no git. The patterns live in .secret-patterns, one per line as `id | regex | flags`.
//
// Step 0f's logger and egress scanner read the same file by rule id, in TypeScript
// and in Python, so every regex is held to the part of the syntax both engines read
// the same way (subsetProblems below). Python compiles each one with re.ASCII added
// to its flags; JavaScript compiles it with no flag beyond i, m and s.
//
// Two carve-outs and no others: a line that ends with a "pragma: allowlist secret"
// comment, and any file under tests/fixtures/secrets/.
//
// Lines split on \r\n, \r and \n. A line that ends in "=", ":", "=>" or "(" is also read
// joined with the next one, so a value a formatter moved to its own line is still
// matched next to its name.
//
// A file's bytes decide how it is read, never its path: UTF-8 (a BOM is dropped),
// UTF-16 (a BOM, or the NUL bytes every other byte that UTF-16 gives ASCII text), and
// otherwise binary when a NUL byte sits in the first 8000 bytes, as git decides it. A
// binary file is scanned as its hex, so a private key saved in DER is found by the
// rules that read DER as hex.

export interface SecretPattern {
  id: string;
  source: string;
  flags: string;
  regex: RegExp;
}

export interface SecretFinding {
  file: string;
  line: number;
  rule: string;
}

export const ALLOWLIST_MARKER = 'pragma: allowlist secret';
/** The marker counts only as a comment that ends its line: after #, //, /*, --, <!-- or ;. */
const ALLOWLIST_COMMENT = /(?:#|\/\/|\/\*|--|<!--|;)[ \t]*pragma: allowlist secret[ \t]*(?:\*\/|-->)?[ \t]*$/;
/** A line that ends here leaves its value for the next line. */
const CONTINUES = /(?:[=:(]|=>)[ \t]*$/;
export const FIXTURE_DIR = 'tests/fixtures/secrets/';
const BINARY_SNIFF_BYTES = 8000;

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const FLAG_CHARS = 'ims';

/**
 * Parses the pattern file. A line is `id | regex | flags`: the id runs to the first
 * `|` and the flags follow the last one, so a regex may contain `|`. The flags field
 * is always present, even when empty. Throws on any malformed line, a repeated id,
 * or a regex outside the shared subset.
 */
export function loadSecretPatterns(text: string): SecretPattern[] {
  const patterns: SecretPattern[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  text.split('\n').forEach((raw, index) => {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return;
    const where = `.secret-patterns:${index + 1}`;
    const first = line.indexOf('|');
    const last = line.lastIndexOf('|');
    if (first < 0 || last === first) {
      problems.push(`${where}: expected "id | regex | flags"`);
      return;
    }
    const id = line.slice(0, first).trim();
    const source = line.slice(first + 1, last).trim();
    const flags = line.slice(last + 1).trim();
    const lineProblems: string[] = [];
    if (!ID.test(id)) lineProblems.push(`the id "${id}" is not lower-case words joined by "-"`);
    else if (seen.has(id)) lineProblems.push(`the id "${id}" is used twice`);
    if (source === '') lineProblems.push('the regex is empty');
    lineProblems.push(...flagProblems(flags), ...subsetProblems(source, flags));
    let regex: RegExp | undefined;
    if (lineProblems.length === 0) {
      try {
        regex = new RegExp(source, flags);
      } catch (err) {
        lineProblems.push(`JavaScript refuses the regex: ${(err as Error).message}`);
      }
    }
    seen.add(id);
    if (lineProblems.length > 0 || regex === undefined) {
      problems.push(...lineProblems.map((p) => `${where} (${id}): ${p}`));
      return;
    }
    patterns.push({ id, source, flags, regex });
  });
  if (problems.length > 0) throw new Error(`.secret-patterns is not valid:\n${problems.join('\n')}`);
  if (patterns.length === 0) throw new Error('.secret-patterns holds no pattern');
  return patterns;
}

function flagProblems(flags: string): string[] {
  const problems: string[] = [];
  for (const [i, c] of [...flags].entries()) {
    if (!FLAG_CHARS.includes(c)) problems.push(`the flag "${c}" is not one of i, m, s`);
    else if (flags.indexOf(c) !== i) problems.push(`the flag "${c}" is repeated`);
  }
  return problems;
}

const isAsciiPunctuation = (c: string): boolean => /^[!-/:-@[-`{-~]$/.test(c);
const isHex = (c: string | undefined): boolean => c !== undefined && /^[0-9A-Fa-f]$/.test(c);

/**
 * Where the regex leaves the syntax that JavaScript (without the u flag) and Python's
 * re (with re.ASCII) both accept and read the same way. Refused, with the reason:
 * - a character outside printable ASCII (write \t or \xHH);
 * - an escape other than \n, \r, \t, \xHH or an escaped punctuation mark. \d, \w,
 *   \s and \b differ (Python's \s is not JavaScript's), \A and \Z are anchors in
 *   Python and letters in JavaScript, and \1 is a back reference or an octal escape;
 * - a group other than (...), (?:...), (?=...), (?!...), (?<=...), (?<!...), (?i:...);
 *   named groups are spelled differently and inline flags differ;
 * - `$` (Python also matches it before a final newline), `^` under the m flag and `.`
 *   without the s flag (JavaScript also ends a line at \r, U+2028 and U+2029);
 * - a `{` that is not a quantifier ({n}, {n,} or {n,m}): Python reads {,n} as a
 *   quantifier and JavaScript reads it as text; and an unescaped `}` or `]`;
 * - a quantifier with nothing to repeat, after another quantifier (a possessive
 *   quantifier in Python), or after a lookaround;
 * - an empty class, an unescaped `[` inside a class, and `--`, `&&`, `~~` or `||`
 *   inside a class (Python warns that these may become set operations).
 * Anything the subset admits but one engine still refuses (a lookbehind of variable
 * width, which Python refuses) is caught by compiling it in both engines.
 */
export function subsetProblems(source: string, flags: string): string[] {
  const problems: string[] = [];
  const refuse = (at: number, why: string): void => {
    problems.push(`at ${at}: ${why}`);
  };
  const groups: { lookaround: boolean }[] = [];
  // What a quantifier would repeat here: an atom, a closed group, or nothing.
  let repeatable: 'atom' | 'lookaround' | 'none' = 'none';
  let i = 0;
  const escape = (at: number, inClass: boolean): number => {
    const c = source[at + 1];
    if (c === undefined) {
      refuse(at, 'a trailing backslash');
      return at + 1;
    }
    if (c === 'x') {
      if (isHex(source[at + 2]) && isHex(source[at + 3])) return at + 4;
      refuse(at, '\\x needs two hex digits');
      return at + 2;
    }
    if (c === 'n' || c === 'r' || c === 't' || isAsciiPunctuation(c)) return at + 2;
    refuse(at, `the escape \\${c} is not read the same way by both engines${inClass ? ' (inside a class)' : ''}`);
    return at + 2;
  };
  const quantifier = (at: number, length: number): number => {
    if (repeatable === 'none') refuse(at, 'a quantifier with nothing to repeat, or after another quantifier');
    else if (repeatable === 'lookaround') refuse(at, 'a quantified lookaround');
    let next = at + length;
    if (source[next] === '?') next += 1; // lazy
    repeatable = 'none';
    return next;
  };
  while (i < source.length) {
    const c = source[i] as string;
    const code = c.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) {
      refuse(i, 'a character outside printable ASCII');
      i += 1;
      repeatable = 'atom';
      continue;
    }
    if (c === '\\') {
      i = escape(i, false);
      repeatable = 'atom';
    } else if (c === '[') {
      i = classEnd(source, i, refuse, escape);
      repeatable = 'atom';
    } else if (c === '(') {
      const rest = source.slice(i + 1);
      const opener = ['?:', '?=', '?!', '?<=', '?<!', '?i:'].find((o) => rest.startsWith(o));
      if (rest.startsWith('?') && opener === undefined) refuse(i, `the group "(${rest.slice(0, 3)}" is not in the shared subset`);
      groups.push({ lookaround: opener !== undefined && opener !== '?:' && opener !== '?i:' });
      i += 1 + (opener?.length ?? (rest.startsWith('?') ? 1 : 0));
      repeatable = 'none';
    } else if (c === ')') {
      const group = groups.pop();
      if (group === undefined) refuse(i, 'an unmatched ")"');
      repeatable = group?.lookaround === true ? 'lookaround' : 'atom';
      i += 1;
    } else if (c === '|') {
      repeatable = 'none';
      i += 1;
    } else if (c === '*' || c === '+' || c === '?') {
      i = quantifier(i, 1);
    } else if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(i));
      if (m === null) {
        refuse(i, 'a "{" that is not a quantifier {n}, {n,} or {n,m}: write \\{');
        i += 1;
        repeatable = 'atom';
      } else {
        const low = Number(m[1]);
        const high = m[3] === undefined || m[3] === '' ? undefined : Number(m[3]);
        if (high !== undefined && high < low) refuse(i, `the quantifier ${m[0]} has its bounds the wrong way round`);
        i = quantifier(i, m[0].length);
      }
    } else if (c === '}' || c === ']') {
      refuse(i, `an unescaped "${c}": write \\${c}`);
      i += 1;
      repeatable = 'atom';
    } else if (c === '$') {
      refuse(i, '"$" (Python also matches it before a final newline): use a lookahead such as (?![^\\n])');
      i += 1;
      repeatable = 'none';
    } else if (c === '^') {
      if (flags.includes('m')) refuse(i, '"^" under the m flag (JavaScript also starts a line after \\r)');
      i += 1;
      repeatable = 'none';
    } else if (c === '.') {
      if (!flags.includes('s')) refuse(i, '"." without the s flag (JavaScript also stops at \\r): write [^\\n]');
      i += 1;
      repeatable = 'atom';
    } else {
      i += 1;
      repeatable = 'atom';
    }
  }
  if (groups.length > 0) refuse(source.length, 'an unclosed "("');
  return problems;
}

/** Reads a character class that opens at `start`, refusing what the engines read differently, and returns the index after it. */
function classEnd(source: string, start: number, refuse: (at: number, why: string) => void, escape: (at: number, inClass: boolean) => number): number {
  let i = start + 1;
  if (source[i] === '^') i += 1;
  if (source[i] === ']') {
    refuse(start, 'an empty class');
    return i + 1;
  }
  while (i < source.length) {
    const c = source[i] as string;
    const code = c.charCodeAt(0);
    if (c === ']') return i + 1;
    if (code < 0x20 || code > 0x7e) {
      refuse(i, 'a character outside printable ASCII (inside a class)');
      i += 1;
    } else if (c === '\\') {
      i = escape(i, true);
    } else if (c === '[') {
      refuse(i, 'an unescaped "[" inside a class: write \\[');
      i += 1;
    } else if ('-&~|'.includes(c) && source[i + 1] === c) {
      refuse(i, `"${c}${c}" inside a class (Python warns it may become a set operation)`);
      i += 2;
    } else {
      i += 1;
    }
  }
  refuse(start, 'an unclosed "["');
  return i;
}

/** A file under tests/fixtures/secrets/ is a fixture by definition and is never scanned. */
export function isCarvedOut(file: string): boolean {
  return file.startsWith(FIXTURE_DIR);
}

/** Binary by content: a NUL byte in the first 8000 bytes, as git decides it. */
export function isBinary(content: Uint8Array): boolean {
  return content.subarray(0, BINARY_SNIFF_BYTES).includes(0);
}

/** True when the line ends with an allowlist comment. A marker anywhere else does not count. */
export function isAllowlisted(line: string): boolean {
  return ALLOWLIST_COMMENT.test(line);
}

/** The lines of `text`, split on \r\n, \r and \n. */
export function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/**
 * Every (line, rule) hit in `text`. A line is read alone, and, when it ends in "=", ":",
 * "=>" or "(", joined with the next line; a rule that fires only on the joined text is
 * reported on the next line. A line that ends with an allowlist comment is skipped,
 * alone and joined. A finding names the file, the line and the rule id; it never
 * carries the matched text, so a failure message cannot leak the secret it reports.
 */
export function scanText(file: string, text: string, patterns: readonly SecretPattern[]): SecretFinding[] {
  if (isCarvedOut(file)) return [];
  const lines = splitLines(text);
  const fired = (line: string): Set<string> => new Set(patterns.filter((p) => p.regex.test(line)).map((p) => p.id));
  const alone = lines.map((line) => (isAllowlisted(line) ? new Set<string>() : fired(line)));
  const findings: SecretFinding[] = [];
  lines.forEach((line, index) => {
    const own = alone[index] as Set<string>;
    for (const p of patterns) if (own.has(p.id)) findings.push({ file, line: index + 1, rule: p.id });
    const next = lines[index + 1];
    if (next === undefined || !CONTINUES.test(line) || isAllowlisted(line) || isAllowlisted(next)) return;
    const joined = fired(`${line.trimEnd()} ${next.trimStart()}`);
    const nextOwn = alone[index + 1] as Set<string>;
    for (const p of patterns) {
      if (joined.has(p.id) && !own.has(p.id) && !nextOwn.has(p.id)) findings.push({ file, line: index + 2, rule: p.id });
    }
  });
  return findings.sort((a, b) => a.line - b.line);
}

/**
 * How the bytes are read as text, or undefined for a binary file. A UTF-16 file is
 * recognised by its BOM, or, without one, by a NUL in every other byte of its start:
 * ASCII text written as UTF-16, as Windows PowerShell's ">" writes it.
 */
export function decodeText(content: Uint8Array): string | undefined {
  const b = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return utf16(b.subarray(2), 'le');
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return utf16(b.subarray(2), 'be');
  if (!isBinary(b)) return new TextDecoder('utf-8').decode(b);
  const sample = b.subarray(0, BINARY_SNIFF_BYTES - (BINARY_SNIFF_BYTES % 2));
  const pairs = Math.floor(sample.length / 2);
  let evenNul = 0;
  let oddNul = 0;
  for (let i = 0; i + 1 < sample.length; i += 2) {
    if (sample[i] === 0) evenNul += 1;
    if (sample[i + 1] === 0) oddNul += 1;
  }
  if (pairs > 0 && oddNul >= pairs * 0.9 && evenNul === 0) return utf16(b, 'le');
  if (pairs > 0 && evenNul >= pairs * 0.9 && oddNul === 0) return utf16(b, 'be');
  return undefined;
}

function utf16(bytes: Buffer, order: 'le' | 'be'): string {
  const even = Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2)));
  if (order === 'be') even.swap16();
  return even.toString('utf16le');
}

/**
 * scanText over a file's bytes. A carved-out file yields nothing. Text (UTF-8 or
 * UTF-16) is scanned line by line; a binary file is scanned as one line of lower-case
 * hex, where only the rules that read DER as hex can match.
 */
export function scanBytes(file: string, content: Uint8Array, patterns: readonly SecretPattern[]): SecretFinding[] {
  if (isCarvedOut(file)) return [];
  const text = decodeText(content);
  if (text !== undefined) return scanText(file, text, patterns);
  const hex = Buffer.from(content.buffer, content.byteOffset, content.byteLength).toString('hex');
  return patterns.filter((p) => p.regex.test(hex)).map((p) => ({ file, line: 1, rule: p.id }));
}

/** One line per finding, `file:line  rule`, for a failure message. */
export function formatFindings(findings: readonly SecretFinding[]): string {
  return findings.map((f) => `  ${f.file}:${f.line}  ${f.rule}`).join('\n');
}
