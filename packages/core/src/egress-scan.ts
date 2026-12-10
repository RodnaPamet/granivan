/**
 * The egress scanner (Step 0f, spec 2.8.2; G28): does a value about to leave a process
 * (a log line, a ledger payload) hold a secret? `scan` returns the ids of the rules of
 * .secret-patterns that fire on it, sorted and each once; `[]` means clean. It never
 * returns or logs the matched text. Python's twin is granivan_core/egress_scan.py; both
 * pass evals/egress-scan/vectors.json.
 *
 * 1. Walk the value. A plain object, a plain array, a string, a number, a bigint, a
 *    boolean and null are scannable; undefined is skipped (it carries nothing). Nesting
 *    deeper than EGRESS_SCAN_MAX_DEPTH containers returns [EGRESS_DEPTH_RULE]; a cycle,
 *    a class instance, a function or a symbol returns [EGRESS_UNSCANNABLE_RULE]. Each is
 *    a hit, never a pass.
 * 2. Every key and string leaf is normalised: the invisible and bidirectional controls
 *    below are removed, the text is NFKC-folded (so full-width letters become ASCII), and
 *    the controls are removed again (NFKC can leave one where a removal joined two).
 * 3. The texts tested: every key alone; every leaf alone; and every leaf with the
 *    nearest key above it, as `"<key>": "<leaf>"`, so a rule anchored on a name fires on
 *    `{ private_key: "<64 hex>" }`. A number or boolean leaf is written as its JSON text.
 *    Each text is split into lines on \r\n, \r and \n, and a line that ends in "=", ":",
 *    "=>" or "(" is also read joined with the next one, as .secret-patterns says.
 * 4. Every rule runs over every line. Leaves are never joined into one string, so a rule
 *    cannot match across two unrelated fields. Nothing is base64-decoded (spec T7).
 *
 * The `pragma: allowlist secret` carve-out of .secret-patterns is a source-file rule; it
 * means nothing here.
 */
import { SECRET_RULES, type SecretRuleId } from './generated/secret-patterns.ts';

export const EGRESS_SCAN_MAX_DEPTH = 32;
export const EGRESS_DEPTH_RULE = 'egress-depth-exceeded';
export const EGRESS_UNSCANNABLE_RULE = 'egress-unscannable';

export type EgressRuleId = SecretRuleId | typeof EGRESS_DEPTH_RULE | typeof EGRESS_UNSCANNABLE_RULE;

/** Every id `scan` can return. */
export const EGRESS_RULE_IDS: readonly EgressRuleId[] = [...SECRET_RULES.map((r) => r.id), EGRESS_DEPTH_RULE, EGRESS_UNSCANNABLE_RULE];

const COMPILED: readonly { readonly id: SecretRuleId; readonly regex: RegExp }[] = SECRET_RULES.map((r) => ({ id: r.id, regex: new RegExp(r.source, r.flags) }));

/**
 * U+00AD, U+200B-U+200F, U+202A-U+202E, U+2060-U+2064, U+2066-U+2069, U+FEFF and U+180E:
 * characters that render as nothing or reorder text, so a planted secret could hide behind them.
 */
const INVISIBLE = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
const LINE_BREAK = /\r\n|\r|\n/;
const CONTINUES = /(?:[=:(]|=>)[ \t]*$/;

/** The text a rule is run on: controls removed, NFKC-folded, controls removed again. */
export function normaliseForScan(text: string): string {
  return text.replace(INVISIBLE, '').normalize('NFKC').replace(INVISIBLE, '');
}

class Unscannable {
  readonly rule: typeof EGRESS_DEPTH_RULE | typeof EGRESS_UNSCANNABLE_RULE;
  constructor(rule: typeof EGRESS_DEPTH_RULE | typeof EGRESS_UNSCANNABLE_RULE) {
    this.rule = rule;
  }
}

const isPlainObject = (v: object): boolean => {
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** Every line of `text`, and each line that ends in a continuation joined with the next. */
function linesOf(text: string, out: string[]): void {
  const lines = text.split(LINE_BREAK);
  lines.forEach((line, i) => {
    out.push(line);
    const next = lines[i + 1];
    if (next !== undefined && CONTINUES.test(line)) out.push(`${line.replace(/[ \t]+$/, '')} ${next.replace(/^[ \t]+/, '')}`);
  });
}

function collect(value: unknown, key: string | null, depth: number, ancestors: Set<object>, texts: string[]): void {
  if (value === undefined) return;
  if (value === null) return;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    const leaf = typeof value === 'string' ? normaliseForScan(value) : String(value);
    texts.push(leaf);
    if (key !== null) texts.push(`${JSON.stringify(key)}: ${JSON.stringify(leaf)}`);
    return;
  }
  if (typeof value !== 'object') throw new Unscannable(EGRESS_UNSCANNABLE_RULE);
  if (ancestors.has(value)) throw new Unscannable(EGRESS_UNSCANNABLE_RULE);
  if (depth + 1 > EGRESS_SCAN_MAX_DEPTH) throw new Unscannable(EGRESS_DEPTH_RULE);
  ancestors.add(value);
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) throw new Unscannable(EGRESS_UNSCANNABLE_RULE);
    for (const item of value as unknown[]) collect(item, key, depth + 1, ancestors, texts);
  } else if (isPlainObject(value)) {
    if (Object.getOwnPropertySymbols(value).length > 0) throw new Unscannable(EGRESS_UNSCANNABLE_RULE);
    for (const [k, v] of Object.entries(value)) {
      const nk = normaliseForScan(k);
      texts.push(nk);
      collect(v, nk, depth + 1, ancestors, texts);
    }
  } else {
    throw new Unscannable(EGRESS_UNSCANNABLE_RULE);
  }
  ancestors.delete(value);
}

/** The ids of the rules that fire on `value`, sorted, each once; [] when it is clean. Never the matched text. */
export function scan(value: unknown): readonly EgressRuleId[] {
  const texts: string[] = [];
  try {
    collect(value, null, 0, new Set(), texts);
  } catch (err) {
    if (err instanceof Unscannable) return [err.rule];
    // A getter or proxy that throws: the value cannot be read, so it is not clean.
    return [EGRESS_UNSCANNABLE_RULE];
  }
  const lines: string[] = [];
  for (const t of texts) linesOf(t, lines);
  const found = new Set<EgressRuleId>();
  for (const { id, regex } of COMPILED) {
    if (lines.some((line) => regex.test(line))) found.add(id);
  }
  return [...found].sort();
}
