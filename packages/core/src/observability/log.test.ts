// T20 (Step 0f, spec 2.5.2-2.5.3): the logger redacts what the rules and key names mark,
// redacts known values, writes lines the log-line schema accepts, and drops (and counts)
// a line the scan still fires on. Every planted secret is built from parts, so this file
// does not match .secret-patterns itself.
import { LogLine as LogLineSchema } from '../../schemas/log-line.ts';
import { FixedClock } from '../clock.ts';
import { GranivanError } from '../errors.ts';
import { Instant } from '../instant.ts';
import { createLogger, errorFields, type LineSink, type LoggerOptions } from './log.ts';
import { InMemoryMetrics } from './metrics.ts';
import { isSensitiveKey } from './redact.ts';

const AT = Instant.parse('2026-12-10T16:00:00.000000Z');
const alpacaLine = ['APCA_API_K', 'EY_ID=PKFAKE0KEYID0EXAMPLE'].join('');
const alpacaKeyValue = ['PKFAKE0', 'KEYID0EXAMPLE'].join('');
const ibkrAccount = ['DU000', '0001'].join('');
const pem = ['-----BEGIN PRIV', 'ATE KEY-----'].join('');
const hexKey = ['0123456789abcdef0123456789abcdef', '0123456789abcdef0123456789abcdef'].join('');

function setup(extra: Partial<LoggerOptions> = {}) {
  const lines: string[] = [];
  const sink: LineSink = { write: (l) => lines.push(l) };
  const metrics = new InMemoryMetrics();
  const log = createLogger({ clock: new FixedClock(AT), sink, process: 'worker-paper', binding: 'paper', level: 'debug', metrics, ...extra });
  const parsed = () => lines.map((l) => JSON.parse(l) as Record<string, unknown> & { fields: Record<string, unknown> });
  return { lines, metrics, log, parsed };
}

describe('redaction', () => {
  test('a planted Alpaca key, IBKR account ids, a PEM key and name-anchored hex are redacted, and absent from the sink', () => {
    const { log, lines, parsed } = setup();
    log.info('test.redaction', {
      note: alpacaLine,
      IBKR_ACCOUNT_ID: ibkrAccount,
      accountId: ibkrAccount,
      blob: pem,
      material: `signing_key = "${hexKey}"`,
      private_key: hexKey,
    });
    expect(parsed()[0]?.fields).toEqual({
      note: '[REDACTED:alpaca-key-id]',
      IBKR_ACCOUNT_ID: '[REDACTED]',
      accountId: '[REDACTED:ibkr-account-number]',
      blob: '[REDACTED:pem-private-key]',
      material: '[REDACTED:ed25519-private-key-hex]',
      private_key: '[REDACTED]',
    });
    const all = lines.join('\n');
    for (const secret of [alpacaKeyValue, ibkrAccount, hexKey, 'BEGIN PRIV']) expect(all).not.toContain(secret);
  });

  test('a key that names a secret is redacted whatever its value; one that describes it is not', () => {
    const { log, parsed } = setup();
    log.info('test.keys', { password: 'x', apiKey: 'short', acctCode: 'abc', account: 'y', signing_key_id: 'k1', token_count: 12, account_id: 'a1b2', max_tokens: 4096 });
    expect(parsed()[0]?.fields).toEqual({ password: '[REDACTED]', apiKey: '[REDACTED]', acctCode: '[REDACTED]', account: '[REDACTED]', signing_key_id: 'k1', token_count: 12, account_id: 'a1b2', max_tokens: 4096 });
  });

  test.each([
    ['password', true], ['dbPassword', true], ['client_secret', true], ['refresh_token', true], ['Authorization', true],
    ['cookie', true], ['seed', true], ['ApiKey', true], ['private_key', true], ['broker_account_number', true], ['acct', true],
    ['ALPACA_ACCOUNT_NUMBER', true], ['IBKR_ACCOUNT_ID', true], ['accountCode', true],
    ['password_file', false], ['public_key', false], ['secret_sha256', false], ['account_id', false], ['accountName', false],
    ['tokens', false], ['note', false], ['isin', false],
  ])('isSensitiveKey(%s) is %s', (key, expected) => {
    expect(isSensitiveKey(key)).toBe(expected);
  });

  test('job and job_id are redacted like fields', () => {
    const { log, parsed } = setup({ knownSecretValues: ['U7654321'] });
    log.child({ job: 'sample-daily-seal', job_id: 'run-U7654321' }).info('test.job');
    expect(parsed()[0]).toMatchObject({ job: 'sample-daily-seal', job_id: '[REDACTED:known-value]' });
  });

  test('an ISIN under isin and under note is not redacted', () => {
    const { log, parsed } = setup();
    log.info('test.isin', { isin: 'US0378331005', note: 'bought US0378331005' });
    expect(parsed()[0]?.fields).toEqual({ isin: 'US0378331005', note: 'bought US0378331005' });
  });
});

describe('known values', () => {
  test('a known value is redacted under an unrelated key and inside a longer string, after normalisation', () => {
    const { log, parsed } = setup({ knownSecretValues: ['U1234567'] });
    log.info('test.known', { note: 'U1234567', text: 'account U1234567 filled', hidden: 'U123\u200B4567', other: 'U7654321' });
    expect(parsed()[0]?.fields).toEqual({ note: '[REDACTED:known-value]', text: '[REDACTED:known-value]', hidden: '[REDACTED:known-value]', other: 'U7654321' });
  });

  test('without the option the same value is not redacted (the stated gap)', () => {
    const { log, parsed } = setup();
    log.info('test.known', { note: 'U1234567' });
    expect(parsed()[0]?.fields).toEqual({ note: 'U1234567' });
  });

  test('a known value shorter than 5 characters is CONFIG_REFUSED, and the refusal does not name it', () => {
    let err: unknown;
    try {
      setup({ knownSecretValues: ['U12'] });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(GranivanError);
    expect((err as GranivanError).code).toBe('CONFIG_REFUSED');
    expect((err as GranivanError).message).not.toContain('U12');
  });
});

describe('the drop path', () => {
  test('a redactor that passes everything through: the scan drops the line, counts it, and writes a fixed replacement', () => {
    const { log, lines, metrics, parsed } = setup({ redactor: (line) => line });
    log.warn('test.leak', { note: alpacaLine, private_key: hexKey });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(alpacaKeyValue);
    expect(lines[0]).not.toContain(hexKey);
    expect(parsed()[0]).toMatchObject({ event: 'log.line_dropped', level: 'warn', fields: { dropped_event: 'test.leak', rules: 'alpaca-key-id,ed25519-private-key-hex' } });
    expect(metrics.sum('log.lines_dropped', { rule: 'alpaca-key-id' })).toBe(1);
    expect(metrics.sum('log.lines_dropped', { rule: 'ed25519-private-key-hex' })).toBe(1);
    expect(metrics.sum('log.lines_dropped')).toBe(2);
  });

  test('a secret in a bound field the redactor does not touch (trace_id) is dropped too', () => {
    const { log, lines } = setup();
    log.child({ trace_id: alpacaLine }).info('test.bound');
    expect(lines[0]).not.toContain(alpacaKeyValue);
    expect(JSON.parse(lines[0] as string)).toMatchObject({ event: 'log.line_dropped', trace_id: null });
  });
});

describe('the line', () => {
  test('every line, the replacement and the failure lines included, is a LogLine the schema accepts', () => {
    const { log, lines } = setup({ redactor: (line) => line });
    log.debug('test.a');
    log.info('test.b', { n: 3, ok: true, none: null, s: 'x' });
    log.warn('test.c', { note: alpacaLine });
    log.error('test.d', 'CONFIG_REFUSED', errorFields(new TypeError('boom')));
    log.page('test.e', 'LEDGER_UNWRITABLE');
    log.child({ job: 'j', job_id: 'k', attempt: 2, trace_id: 't', span_id: 's', fields: { a: 1 } }).info('test.f');
    expect(lines).toHaveLength(6);
    for (const l of lines) expect(LogLineSchema.safeParse(JSON.parse(l)).success).toBe(true);
  });

  test('ts comes from the clock, and the fields are written in the schema order', () => {
    const { log, lines } = setup();
    log.error('test.order', 'CONFIG_REFUSED', { a: 1 });
    expect(lines[0]).toBe(
      '{"ts":"2026-12-10T16:00:00.000000Z","level":"error","event":"test.order","process":"worker-paper","binding":"paper","code":"CONFIG_REFUSED","job":null,"job_id":null,"attempt":null,"trace_id":null,"span_id":null,"fields":{"a":1}}',
    );
    expect(Object.keys(JSON.parse(lines[0] as string) as object)).toEqual(Object.keys(LogLineSchema.shape));
  });

  test('an event that is not a name is written as log.event_invalid', () => {
    const { log, parsed } = setup();
    log.info('Something happened to U1234567');
    log.info('x'.repeat(81));
    expect(parsed().map((l) => l['event'])).toEqual(['log.event_invalid', 'log.event_invalid']);
  });

  test('a value that is not a string, a safe integer, a boolean or null becomes a marker', () => {
    const { log, parsed } = setup();
    log.info('test.values', { f: 1.5, big: 2 ** 60, o: { a: 1 } as never, u: undefined as never });
    expect(parsed()[0]?.fields).toEqual({ f: '[INVALID_VALUE]', big: '[INVALID_VALUE]', o: '[INVALID_VALUE]', u: '[INVALID_VALUE]' });
  });

  test('lines below the level are not written', () => {
    const { log, lines } = setup({ level: 'warn' });
    log.debug('test.a');
    log.info('test.b');
    log.warn('test.c');
    log.page('test.d', 'CONFIG_REFUSED');
    expect(lines.map((l) => (JSON.parse(l) as { event: string }).event)).toEqual(['test.c', 'test.d']);
  });

  test('a child binds job fields and adds to the parent fields', () => {
    const { log, parsed } = setup();
    log.child({ job: 'a', fields: { x: 1 } }).child({ attempt: 3, fields: { y: 2 } }).info('test.child', { z: 3 });
    expect(parsed()[0]).toMatchObject({ job: 'a', attempt: 3, fields: { x: 1, y: 2, z: 3 } });
  });
});

describe('never throws', () => {
  test('a sink that throws, a metric sink that throws, a clock that throws', () => {
    const throwing = { write: () => { throw new Error('disk full'); } };
    const log1 = createLogger({ clock: new FixedClock(AT), sink: throwing, process: 'p', binding: null, level: 'debug', metrics: new InMemoryMetrics() });
    expect(() => log1.info('test.a')).not.toThrow();
    const lines: string[] = [];
    const badMetrics = { counter: () => { throw new Error('x'); }, histogram: () => undefined, gauge: () => undefined };
    const log2 = createLogger({ clock: new FixedClock(AT), sink: { write: (l) => lines.push(l) }, process: 'p', binding: null, level: 'debug', metrics: badMetrics, redactor: (l) => l });
    expect(() => log2.info('test.b', { note: alpacaLine })).not.toThrow();
    expect(lines[0]).toContain('log.line_dropped');
    const badClock = { now: () => { throw new Error('clock'); }, monotonicNs: () => 0n };
    const log3 = createLogger({ clock: badClock, sink: { write: (l) => lines.push(l) }, process: 'p', binding: null, level: 'debug', metrics: new InMemoryMetrics() });
    expect(() => log3.info('test.c', { a: 'secret-free' })).not.toThrow();
    expect(JSON.parse(lines[1] as string)).toMatchObject({ event: 'log.line_failed', fields: { dropped_event: 'test.c' } });
  });
});

describe('errorFields', () => {
  test('the class name and SQLSTATE, never the message', () => {
    const pg = Object.assign(new Error(`duplicate key value (${ibkrAccount})`), { code: '23505' });
    expect(errorFields(pg)).toEqual({ error_class: 'Error', sqlstate: '23505' });
    expect(errorFields(new GranivanError('CONFIG_REFUSED', 'x'))).toEqual({ error_class: 'GranivanError', sqlstate: null });
    expect(errorFields('a string')).toEqual({ error_class: 'string', sqlstate: null });
    expect(errorFields(null)).toEqual({ error_class: 'object', sqlstate: null });
    expect(JSON.stringify(errorFields(pg))).not.toContain(ibkrAccount);
  });
});
