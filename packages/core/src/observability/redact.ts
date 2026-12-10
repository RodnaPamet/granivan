/**
 * Log redaction (Step 0f, spec 2.5.3): what the logger does to `fields`, `job` and
 * `job_id` before a line is written. The logger then scans the whole line
 * (egress-scan.ts) and drops it if anything still fires, so redaction is the first of
 * two defences, not the only one. Python's twin is granivan_core/log.py.
 *
 * Per value, the first rule that applies replaces the whole value, never a substring, so
 * no part of a secret survives:
 *
 * 1. Key name: a key whose words name a secret (password, secret, token, credential,
 *    cookie, authorization, seed, api key, private key, signing key, access key, acct,
 *    an account number or code, a broker-prefixed account, or a key that is exactly
 *    `account`) → "[REDACTED]". A key that goes on to say what the value is when it is
 *    not the secret (…_id, …_count, …_hash, …_file, …_name and the like, as OD-87 reads
 *    names) is left to rules 2 and 3; an acct or account-number key never is.
 * 2. Value pattern: the rules of .secret-patterns over the value alone and over
 *    `"<key>": "<value>"` → "[REDACTED:<rule ids>]".
 * 3. Known values: a value that contains one of the process's known secret values (the
 *    exact account ids it holds), after the scanner's normalisation →
 *    "[REDACTED:known-value]". A known value shorter than five characters is refused
 *    (CONFIG_REFUSED): it would blank ordinary text.
 *
 * What is not covered: an account number under an unrelated key or inside free text is
 * redacted only when it was passed as a known value. No rule matches an account-number
 * shape without a name beside it (fact MK-29).
 */
import { GranivanError } from '../errors.ts';
import { normaliseForScan, scan } from '../egress-scan.ts';
import type { LogFieldValue, LogLine } from './log.ts';

export const MIN_KNOWN_SECRET_LENGTH = 5;
export const REDACTED = '[REDACTED]';
export const REDACTED_KNOWN_VALUE = '[REDACTED:known-value]';

export type Redactor = (line: LogLine) => LogLine;

const SECRET_WORDS = new Set(['password', 'passwd', 'pwd', 'passphrase', 'secret', 'token', 'credential', 'credentials', 'cookie', 'authorization', 'seed', 'apikey', 'privatekey']);
const SECRET_PAIRS = new Set(['api key', 'private key', 'signing key', 'secret key', 'access key', 'auth key', 'session key']);
const ACCOUNT_NUMBER_WORDS = new Set(['number', 'no', 'num', 'code']);
const BROKER_WORDS = new Set(['ibkr', 'ib', 'ibc', 'tws', 'alpaca', 'apca', 'broker']);
/** A last word that says what the value is when it is not the secret itself. */
const DESCRIBING_WORDS = new Set(['id', 'ids', 'kid', 'count', 'hash', 'digest', 'sha256', 'fingerprint', 'fpr', 'len', 'length', 'file', 'path', 'name', 'type', 'kind', 'version', 'expiry', 'expires', 'ttl', 'pub', 'public', 'commitment', 'present', 'configured']);

/** The words of a key: snake_case, kebab-case, dotted and camelCase all split, lower-cased. */
export function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0);
}

/** Rule 1: the key's name says its value is a secret or an account number. */
export function isSensitiveKey(key: string): boolean {
  const words = keyWords(normaliseForScan(key));
  if (words.length === 0) return false;
  const account = words.includes('acct') || (words.length === 1 && words[0] === 'account') || words.some((w, i) => w === 'account' && (ACCOUNT_NUMBER_WORDS.has(words[i + 1] ?? '') || words.slice(0, i).some((b) => BROKER_WORDS.has(b))));
  if (account) return true;
  const secret = words.some((w) => SECRET_WORDS.has(w)) || words.some((w, i) => i + 1 < words.length && SECRET_PAIRS.has(`${w} ${words[i + 1]}`));
  if (!secret) return false;
  const first = words[0] as string;
  const last = words[words.length - 1] as string;
  return !(DESCRIBING_WORDS.has(last) || first === 'public' || first === 'pub');
}

function checkedKnownValues(values: readonly string[]): string[] {
  return values.map((v) => {
    const n = typeof v === 'string' ? normaliseForScan(v) : '';
    if (n.length < MIN_KNOWN_SECRET_LENGTH) {
      throw new GranivanError('CONFIG_REFUSED', `a known secret value must be at least ${MIN_KNOWN_SECRET_LENGTH} characters`);
    }
    return n;
  });
}

/** One value, under its key: the first of rules 1, 2 and 3 that applies, or the value unchanged. */
export function redactValue(key: string, value: LogFieldValue, known: readonly string[]): LogFieldValue {
  if (value === null) return null;
  if (isSensitiveKey(key)) return REDACTED;
  const ids = scan({ [key]: value });
  if (ids.length > 0) return `[REDACTED:${ids.join(',')}]`;
  if (known.length > 0) {
    const text = normaliseForScan(String(value));
    if (known.some((k) => text.includes(k))) return REDACTED_KNOWN_VALUE;
  }
  return value;
}

/** The redactor of one logger. Throws CONFIG_REFUSED when a known value is too short; the redactor itself never throws. */
export function createRedactor(o: { readonly knownSecretValues?: readonly string[] } = {}): Redactor {
  const known = checkedKnownValues(o.knownSecretValues ?? []);
  return (line) => {
    const fields: Record<string, LogFieldValue> = {};
    for (const [k, v] of Object.entries(line.fields)) fields[k] = redactValue(k, v, known);
    const job = redactValue('job', line.job, known);
    const jobId = redactValue('job_id', line.job_id, known);
    return { ...line, job: job === null ? null : String(job), job_id: jobId === null ? null : String(jobId), fields };
  };
}
