// The start sequence in-process (Step 0e, spec 2.1; Q15): T-ARGV-1, T-ARGV-2, T-ENV-1,
// T-CFG-7, T-ORDER-1 and T-EXIT-1. Each case runs runStart with a temporary secrets root;
// none reaches a database except the closed-port case, which connects to a loopback port
// where nothing listens.
import { symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { ERROR_CODES, type ErrorCode, type ProcessKind } from '@granivan/core';
import { renderYaml, secretsDir, setPath, tempDir, validConfig, type Doc, type SecretFile, type TempDir } from '../../../tests/helpers/runtime-config.ts';
import { runStart, statusOf, type StartOutcome } from './start.ts';

const PW = (name: string): SecretFile => ({ name, mode: '0400', content: `planted-0e-pw-${name}` });

interface Started {
  readonly outcome: StartOutcome;
  readonly stdout: string[];
  readonly stderr: string[];
}

const dirs: TempDir[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) d.remove();
});

function configFile(doc: Doc | string, name = 'c.yaml'): string {
  const t = tempDir('granivan-config-');
  dirs.push(t);
  const file = path.join(t.dir, name);
  writeFileSync(file, typeof doc === 'string' ? doc : renderYaml(doc));
  return file;
}

async function start(
  kind: ProcessKind,
  argv: readonly string[],
  o: { files?: readonly SecretFile[]; env?: Record<string, string>; brake?: boolean } = {},
): Promise<Started> {
  const s = secretsDir(o.files ?? []);
  dirs.push(s);
  const stdout: string[] = [];
  const stderr: string[] = [];
  const outcome = await runStart({
    kind,
    argv,
    secretsRoot: s.dir,
    env: o.env ?? {},
    stdout: (l) => stdout.push(l),
    stderr: (l) => stderr.push(l),
    ...(o.brake === undefined ? {} : { brake: o.brake }),
  });
  if (outcome.kind === 'running') await outcome.handle.stop();
  return { outcome, stdout, stderr };
}

function refused(s: Started): { code: ErrorCode | null; status: number; line: string } {
  if (s.outcome.kind !== 'refused') throw new Error('expected a refusal');
  expect(s.stderr).toEqual([s.outcome.line]);
  expect(s.stdout).toEqual([]);
  return s.outcome;
}

const paperArgs = (file: string, name = 'validator-review-paper') => ['--process', name, '--config', file];

describe('T-ARGV-1 and T-ARGV-2', () => {
  test.each([
    ['an unknown flag', ['--process', 'worker-paper', '--config', '/x.yaml', '--verbose'], 'CONFIG_REFUSED: unknown flag --verbose'],
    ['an unknown flag with a value', ['--process', 'worker-paper', '--config', '/x.yaml', '--token=planted-0e-a7f3c9e1d5b2'], 'CONFIG_REFUSED: unknown flag --token'],
    ['a repeated flag', ['--process', 'worker-paper', '--process', 'worker-paper', '--config', '/x.yaml'], 'CONFIG_REFUSED: --process given more than once'],
    ['a positional argument', ['worker-paper', '--config', '/x.yaml'], 'CONFIG_REFUSED: unexpected argument at position 1'],
    ['a missing --config', ['--process', 'worker-paper'], 'CONFIG_REFUSED: --config is required'],
    ['a missing value', ['--process', 'worker-paper', '--config'], 'CONFIG_REFUSED: --config needs a value'],
    ['a value after --dev', ['--process', 'worker-paper', '--config', '/x.yaml', '--dev', 'yes'], 'CONFIG_REFUSED: unexpected argument at position 6'],
    ['a repeated --dev', ['--process', 'worker-paper', '--config', '/x.yaml', '--dev', '--dev'], 'CONFIG_REFUSED: --dev given more than once'],
    ['a secrets root', ['--process', 'worker-paper', '--config', '/x.yaml', '--secrets-root', '/tmp/x'], 'CONFIG_REFUSED: unknown flag --secrets-root'],
    ['an unknown process', ['--process', 'worker-sandbox', '--config', '/x.yaml'], 'CONFIG_REFUSED: --process names no registered process'],
  ])('%s', async (_n, argv, message) => {
    const r = refused(await start('worker', argv));
    expect([r.code, r.status, r.line]).toEqual(['CONFIG_REFUSED', 65, `refused ${message}`]);
    expect(r.line).not.toContain('planted');
  });

  test('an executor main given --process worker-paper refuses BINDING_MISMATCH', async () => {
    const r = refused(await start('executor', ['--process', 'worker-paper', '--config', '/x.yaml']));
    expect([r.code, r.status]).toEqual(['BINDING_MISMATCH', 65]);
  });
});

describe('T-ENV-1', () => {
  test.each(['PGPASSWORD', 'PGHOST', 'NODE_PG_FORCE_NATIVE'])('%s set refuses, naming it and never its value', async (name) => {
    const r = refused(await start('worker', paperArgs('/x.yaml', 'worker-paper'), { env: { [name]: 'planted-0e-a7f3c9e1d5b2', HOME: '/root' } }));
    expect([r.code, r.line]).toEqual(['CONFIG_REFUSED', `refused CONFIG_REFUSED: environment variable ${name} is set`]);
  });

  test('an unrelated variable is ignored', async () => {
    const r = refused(await start('worker', ['--process', 'worker-paper', '--config', '/nonexistent/c.yaml'], { env: { HOME: '/root', PATH: '/bin' } }));
    expect(r.line).toBe('refused CONFIG_REFUSED: c.yaml: the configuration file cannot be read');
  });
});

describe('T-CFG-7 and T-ORDER-1', () => {
  test('a dev profile without --dev refuses naming profile', async () => {
    const file = configFile(setPath(validConfig('validator-review', 'paper'), 'profile', 'dev'));
    const r = refused(await start('validator-review', paperArgs(file), { files: [PW('db-validator_review-paper')] }));
    expect(r.line).toBe('refused CONFIG_REFUSED: profile dev needs --dev on the command line');
  });

  test('--dev with a paper profile refuses naming --dev', async () => {
    const file = configFile(validConfig('validator-review', 'paper'));
    const r = refused(await start('validator-review', [...paperArgs(file), '--dev'], { files: [PW('db-validator_review-paper')] }));
    expect(r.line).toBe('refused CONFIG_REFUSED: --dev needs profile dev');
  });

  test('a live process with --dev refuses LIVE_NOT_ENABLED first', async () => {
    const r = refused(await start('worker', ['--process', 'worker-live', '--config', '/nonexistent.yaml', '--dev']));
    expect([r.code, r.status]).toEqual(['LIVE_NOT_ENABLED', 64]);
  });

  test('config before connect: an unreachable host and a missing key refuse CONFIG_REFUSED', async () => {
    // A connection to this host would throw in the network guard: no socket is made.
    const doc = setPath(setPath(validConfig('validator-review', 'paper'), 'database.host', 'unreachable.invalid'), 'database.pool_size', undefined);
    const r = refused(await start('validator-review', paperArgs(configFile(doc)), { files: [PW('db-validator_review-paper')] }));
    expect([r.code, r.line]).toEqual(['CONFIG_REFUSED', 'refused CONFIG_REFUSED: missing required key database.pool_size']);
  });

  test('the brake before any read: a live name with no configuration file', async () => {
    const r = refused(await start('validator', ['--process', 'validator-live', '--config', '/nonexistent.yaml']));
    expect(r.line).toBe('refused LIVE_NOT_ENABLED: validator-live cannot start until Step 7d');
  });

  test('a paper profile in a live process refuses BINDING_MISMATCH (with the brake lifted in-process)', async () => {
    const file = configFile(setPath(validConfig('validator-review', 'live'), 'profile', 'paper'));
    const r = refused(await start('validator-review', paperArgs(file, 'validator-review-live'), { files: [PW('db-validator_review-live')], brake: true }));
    expect([r.code, r.status]).toEqual(['BINDING_MISMATCH', 65]);
  });
});

async function closedPort(): Promise<number> {
  const srv = createServer();
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  await new Promise<void>((r) => srv.close(() => r()));
  return port;
}

describe('T-EXIT-1: one case per row of the exit table', () => {
  const base = () => validConfig('validator-review', 'paper');
  const files = [PW('db-validator_review-paper')];

  test('64 LIVE_NOT_ENABLED', async () => {
    const r = refused(await start('worker', ['--process', 'worker-live', '--config', '/x.yaml']));
    expect([r.code, r.status]).toEqual(['LIVE_NOT_ENABLED', 64]);
  });

  test.each([
    ['CONFIG_REFUSED', setPath(base(), 'probe.host', undefined), files],
    ['BINDING_MISMATCH', setPath(base(), 'binding', 'live'), files],
    ['SECRET_NOT_IN_ZONE', base(), [...files, PW('db-worker-paper')]],
    ['SECRET_BINDING_MISMATCH', base(), [...files, PW('db-validator_review-live')]],
    ['SECRET_FILE_MODE', base(), [{ ...files[0], mode: '0640' } as SecretFile]],
    ['SECRET_FILE_INVALID', base(), [{ ...files[0], content: '' } as SecretFile]],
  ] as const)('65 %s', async (code, doc, secretFiles) => {
    const r = refused(await start('validator-review', paperArgs(configFile(doc)), { files: secretFiles }));
    expect([r.code, r.status]).toEqual([code, 65]);
  });

  test('66 DATABASE_BINDING_MISMATCH from the configured database name', async () => {
    const r = refused(await start('validator-review', paperArgs(configFile(setPath(base(), 'database.name', 'granivan_live'))), { files }));
    expect([r.code, r.status]).toEqual(['DATABASE_BINDING_MISMATCH', 66]);
  });

  test('69 DATABASE_UNREACHABLE: a closed loopback port', async () => {
    const doc = setPath(setPath(base(), 'database.port', await closedPort()), 'database.connect_timeout_ms', 1000);
    const r = refused(await start('validator-review', paperArgs(configFile(doc)), { files }));
    expect([r.code, r.status, r.line]).toEqual(['DATABASE_UNREACHABLE', 69, 'refused DATABASE_UNREACHABLE: the database_binding read failed']);
  });

  test('70 LEDGER_SPOOL_DIR_UNSAFE: a symlinked <root>/paper at start step 11', async () => {
    const spool = tempDir('granivan-spool-');
    const elsewhere = tempDir('granivan-elsewhere-');
    dirs.push(spool, elsewhere);
    symlinkSync(elsewhere.dir, path.join(spool.dir, 'paper'));
    const doc = setPath(validConfig('worker', 'paper'), 'ledger.spool_root', spool.dir);
    const r = refused(await start('worker', paperArgs(configFile(doc), 'worker-paper'), { files: [PW('db-worker-paper')] }));
    expect([r.code, r.status]).toEqual(['LEDGER_SPOOL_DIR_UNSAFE', 70]);
  });

  test('70 REPLAY_CLOCK_UNREACHABLE: a dev file names a replay clock nothing answers for (Step 1a2)', async () => {
    const doc = setPath(validConfig('validator-review', 'dev'), 'dev_replay_clock.port', await closedPort());
    const r = refused(await start('validator-review', [...paperArgs(configFile(doc)), '--dev'], { files }));
    expect([r.code, r.status]).toEqual(['REPLAY_CLOCK_UNREACHABLE', 70]);
  });

  test('statusOf is total over the union, and only the table rows leave 70', () => {
    const not70 = ERROR_CODES.filter((c) => statusOf(c) !== 70);
    expect([...not70].sort()).toEqual(
      ['BINDING_MISMATCH', 'CONFIG_REFUSED', 'DATABASE_BINDING_MISMATCH', 'DATABASE_UNREACHABLE', 'LIVE_NOT_ENABLED', 'SECRET_BINDING_MISMATCH', 'SECRET_FILE_INVALID', 'SECRET_FILE_MODE', 'SECRET_NOT_IN_ZONE'].sort(),
    );
    for (const c of ERROR_CODES) expect([0, 64, 65, 66, 69, 70]).toContain(statusOf(c));
  });
});

