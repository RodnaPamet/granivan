// The configuration checker (Step 0e, spec 2.4 and 2.5): the shared loader vectors, and
// T-CFG-1 (every key of every profile schema), T-CFG-2 (connection strings), T-CFG-3
// (repeated secret values), T-BIND-1 and T-DBB-1. Every case runs the pure checker over a
// real temporary secrets directory; no socket is opened (the network guard would throw).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { lookupProcess, PROCESSES, type GranivanError, type OrderPathProcess, type ProcessEntry, type ProcessKind } from '@granivan/core';
import { z } from 'zod';
import {
  clone,
  configVectors,
  leafPaths,
  processNameOf,
  renderYaml,
  secretsDir,
  setPath,
  validConfig,
  type Doc,
  type Profile,
  type SecretFile,
} from '../../../../tests/helpers/runtime-config.ts';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { checkProcessConfig, isConnectionString, type ProcessConfig } from './check.ts';
import { readSecretsSnapshot } from './read.ts';
import { ConfigRefusal } from './refusal.ts';
import { SCHEMAS_BY_KIND } from './schemas/index.ts';

const KINDS: readonly ProcessKind[] = ['desk', 'worker', 'validator', 'validator-review', 'executor'];
const PROFILES: readonly Profile[] = ['dev', 'paper', 'live'];

const entryOf = (name: string): ProcessEntry => {
  const e = lookupProcess(name);
  if (e === null) throw new Error(`no process ${name}`);
  return e;
};

/** The start-required files of a process, each with its own planted value. */
function requiredFiles(entry: ProcessEntry): SecretFile[] {
  const decls = entry.orderPath ? entry.secrets : [entry.connections.paper];
  return decls.filter((d) => d.policy === 'start-required').map((d) => ({ name: d.name, mode: '0400', content: `planted-0e-pw-${d.name}` }));
}

function run(entry: ProcessEntry, text: string, files: readonly SecretFile[], dev = false): ProcessConfig {
  const s = secretsDir(files);
  try {
    return checkProcessConfig({ entry, file: 'c.yaml', text, dev, secretsRoot: s.dir, secrets: readSecretsSnapshot(s.dir, entry) });
  } finally {
    s.remove();
  }
}

function refusal(f: () => unknown): ConfigRefusal {
  try {
    f();
  } catch (e) {
    if (e instanceof ConfigRefusal) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

describe('the shared loader vectors', () => {
  const vectors = configVectors().loader;
  test('the population is not empty', () => expect(vectors.length).toBeGreaterThan(30));
  test.each(vectors.map((v) => [v.name, v] as const))('%s', (_n, v) => {
    const entry = entryOf(v.process);
    if (v.expected.code === null) {
      expect(() => run(entry, v.config, v.secrets, v.dev)).not.toThrow();
      return;
    }
    const r = refusal(() => run(entry, v.config, v.secrets, v.dev));
    expect(r.code).toBe(v.expected.code);
    if (v.expected.key_path !== undefined) expect(r.fields.keyPath).toBe(v.expected.key_path);
    if (v.expected.secret !== undefined) expect(r.fields.secretName).toBe(v.expected.secret);
    for (const f of v.secrets) if (f.content.length > 0) expect(r.message).not.toContain(f.content);
  });
});

/** The leaf key paths of a schema, read from its JSON Schema (not from a list in the test). */
function schemaLeafPaths(schema: z.ZodType): string[] {
  const walk = (node: Record<string, unknown>, prefix: string): string[] => {
    const props = node['properties'] as Record<string, Record<string, unknown>> | undefined;
    if (props === undefined) return [prefix];
    return Object.entries(props).flatMap(([k, v]) => walk(v, prefix === '' ? k : `${prefix}.${k}`));
  };
  return walk(z.toJSONSchema(schema) as Record<string, unknown>, '');
}

function objectPaths(doc: Doc, prefix = ''): string[] {
  return [prefix, ...Object.entries(doc).flatMap(([k, v]) => (typeof v === 'object' ? objectPaths(v, prefix === '' ? k : `${prefix}.${k}`) : []))];
}

describe.each(KINDS)('T-CFG-1 %s', (kind) => {
  describe.each(PROFILES)('profile %s', (profile) => {
    const entry = entryOf(processNameOf(kind, profile));
    const files = requiredFiles(entry);
    const base = validConfig(kind, profile);
    const dev = profile === 'dev';
    const keys = schemaLeafPaths(SCHEMAS_BY_KIND[kind][profile]);

    test('the fixture is valid and covers every schema key', () => {
      expect(() => run(entry, renderYaml(base), files, dev)).not.toThrow();
      expect([...leafPaths(base)].sort()).toEqual([...keys].sort());
      expect(keys.length).toBeGreaterThan(5);
    });

    test.each(keys)('%s removed, or set to "", refuses naming it', (keyPath) => {
      // A section left with no key cannot be written in the subset: remove the section, and
      // the refusal names it.
      const removed = setPath(base, keyPath, undefined);
      const parent = keyPath.split('.').slice(0, -1).join('.');
      const emptied = parent !== '' && leafPaths(removed).every((p) => !p.startsWith(`${parent}.`));
      const cases: [Doc, string][] = [
        [emptied ? setPath(base, parent, undefined) : removed, emptied ? parent : keyPath],
        [setPath(base, keyPath, ''), keyPath],
      ];
      for (const [doc, named] of cases) {
        const r = refusal(() => run(entry, renderYaml(doc), files, dev));
        expect([r.code, r.message]).toEqual(['CONFIG_REFUSED', `CONFIG_REFUSED: missing required key ${named}`]);
      }
    });

    test.each(objectPaths(base))('an extra key at "%s" refuses naming it', (at) => {
      const keyPath = at === '' ? 'zz_extra' : `${at}.zz_extra`;
      const r = refusal(() => run(entry, renderYaml(setPath(base, keyPath, 'x')), files, dev));
      expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', keyPath]);
    });
  });
});

describe('T-CFG-2 connection strings', () => {
  const REFUSED = [
    'postgres://u:planted@h/granivan_paper',
    'POSTGRES://u:planted@h/granivan_paper',
    'postgresql://h/db?password=planted',
    'u:planted@h',
    '//u:planted@h/db',
    'host=h password=planted',
    'postgres:///db?host=/tmp&PASSWORD=planted',
    'postgresql://u@h/db',
    'u:@h',
  ];
  const ACCEPTED = ['postgres', '127.0.0.1', '0.0.0.0', 'db.internal', 'granivan_paper', '/var/lib/granivan/spool', '/app/x.ts', 'worker-paper', 'h:5432'];
  const entry = entryOf('worker-paper');
  const files = requiredFiles(entry);
  const base = validConfig('worker', 'paper');

  test.each(REFUSED)('%s refuses as a connection string, in a known key and in an unknown one', (value) => {
    expect(isConnectionString(value)).toBe(true);
    for (const keyPath of ['database.host', 'database_url']) {
      const r = refusal(() => run(entry, renderYaml(setPath(base, keyPath, value)), files));
      expect([r.code, r.message]).toEqual(['CONFIG_REFUSED', `CONFIG_REFUSED: ${keyPath}: a connection string`]);
      expect(r.message).not.toContain('planted');
    }
  });

  test.each(ACCEPTED)('%s is not a connection string', (value) => expect(isConnectionString(value)).toBe(false));
});

describe('T-CFG-3 repeated secret values', () => {
  const worker = entryOf('worker-paper') as OrderPathProcess;
  // A registry-shaped test entry with two start-required files.
  const two: OrderPathProcess = {
    ...worker,
    secrets: [...worker.secrets, { name: 'db-extra-paper', kind: 'db-password', policy: 'start-required', binding: 'paper' }],
  };
  const text = renderYaml(validConfig('worker', 'paper'));

  test('two files holding one value refuse, naming both', () => {
    const planted = 'planted-0e-a7f3c9e1d5b2';
    const r = refusal(() =>
      run(two, text, [
        { name: 'db-worker-paper', mode: '0400', content: planted },
        { name: 'db-extra-paper', mode: '0400', content: planted },
      ]),
    );
    expect([r.code, r.message]).toEqual(['CONFIG_REFUSED', 'CONFIG_REFUSED: secrets db-extra-paper and db-worker-paper hold the same value']);
    expect(JSON.stringify(r)).not.toContain(planted);
  });

  test('a configuration value equal to a secret refuses, naming the key and the secret', () => {
    const planted = 'planted-0e-b8e4d0f2a6c3';
    const doc = setPath(validConfig('worker', 'paper'), 'database.host', planted);
    const r = refusal(() => run(worker, renderYaml(doc), [{ name: 'db-worker-paper', mode: '0400', content: planted }]));
    expect([r.code, r.fields.keyPath, r.fields.secretName]).toEqual(['CONFIG_REFUSED', 'database.host', 'db-worker-paper']);
    expect(r.message).not.toContain(planted);
  });
});

describe('T-BIND-1 and T-DBB-1', () => {
  const paper = entryOf('worker-paper');
  const live = entryOf('worker-live');
  const base = validConfig('worker', 'paper');

  test.each([
    ['binding: "live" in a paper process', paper, setPath(base, 'binding', 'live'), 'BINDING_MISMATCH', 'binding'],
    ['profile: "live" in a paper process', paper, setPath(base, 'profile', 'live'), 'BINDING_MISMATCH', 'profile'],
    ['profile: "paper" in a live process', live, setPath(validConfig('worker', 'live'), 'profile', 'paper'), 'BINDING_MISMATCH', 'profile'],
    ['a value "/x/live" in a paper process', paper, setPath(base, 'ledger.spool_root', '/x/live'), 'BINDING_MISMATCH', 'ledger.spool_root'],
    ['database.name granivan_live', paper, setPath(base, 'database.name', 'granivan_live'), 'DATABASE_BINDING_MISMATCH', 'database.name'],
    ['database.name granivan_paper2', paper, setPath(base, 'database.name', 'granivan_paper2'), 'DATABASE_BINDING_MISMATCH', 'database.name'],
    ['a harness database name', paper, setPath(base, 'database.name', 'granivan_test_t_0123456789ab_paper'), 'DATABASE_BINDING_MISMATCH', 'database.name'],
  ] as const)('%s', (_n, entry, doc, code, keyPath) => {
    const r = refusal(() => run(entry, renderYaml(doc), requiredFiles(entry)));
    expect([r.code, r.fields.keyPath]).toEqual([code, keyPath]);
  });

  test('desk: a binding token outside connections refuses', () => {
    const desk = entryOf('desk');
    const doc = setPath(validConfig('desk', 'paper'), 'probe.host', 'live-probe');
    const r = refusal(() => run(desk, renderYaml(doc), requiredFiles(desk)));
    expect([r.code, r.fields.keyPath]).toEqual(['BINDING_MISMATCH', 'probe.host']);
  });

  test('desk: each connection section is checked against its own binding', () => {
    const desk = entryOf('desk');
    const crossed = setPath(validConfig('desk', 'paper'), 'connections.live.name', 'granivan_paper');
    const r = refusal(() => run(desk, renderYaml(crossed), requiredFiles(desk)));
    expect([r.code, r.fields.keyPath]).toEqual(['DATABASE_BINDING_MISMATCH', 'connections.live.name']);
    const missing = clone(validConfig('desk', 'live'));
    delete (missing['connections'] as Doc)['live'];
    expect(refusal(() => run(desk, renderYaml(missing), requiredFiles(desk))).message).toBe('CONFIG_REFUSED: missing required key connections.live');
  });

  // Step 1h (OD-99, G30): the desk listens on loopback only, where Tailscale Serve on the same
  // host is its one caller; any other host, a missing view section or a relative login file refuses.
  test.each([
    ['http.host', '0.0.0.0'],
    ['http.host', 'desk.example.ts.net'],
    ['http.host', '::'],
    ['http.port', 65536],
    ['session.allowed_login_file', 'allowed-login'],
    ['session.ttl_s', 59],
    ['stream.poll_ms', 50],
    ['display.stale_after_s', 0],
  ] as const)('desk: %s %j refuses', (keyPath, value) => {
    const desk = entryOf('desk');
    const r = refusal(() => run(desk, renderYaml(setPath(validConfig('desk', 'paper'), keyPath, value)), requiredFiles(desk)));
    expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', keyPath]);
  });

  test.each(['http', 'session', 'stream', 'display'])('desk: a missing %s section refuses', (section) => {
    const desk = entryOf('desk');
    const doc = Object.fromEntries(Object.entries(clone(validConfig('desk', 'paper'))).filter(([k]) => k !== section)) as Doc;
    expect(refusal(() => run(desk, renderYaml(doc), requiredFiles(desk))).message).toBe(`CONFIG_REFUSED: missing required key ${section}`);
  });

  test('desk: the committed files listen on loopback on a fixed port, and name each binding’s account by alias', () => {
    for (const f of ['deploy/config/desk.yaml', 'deploy/config/dev/desk.yaml']) {
      const text = readFileSync(path.join(REPO_ROOT, f), 'utf8');
      const c = run(entryOf('desk'), text, requiredFiles(entryOf('desk')), f.includes('/dev/'));
      if (c.kind !== 'desk') throw new TypeError('not a desk config');
      expect([f, c.view.http.host, c.view.http.port > 0, c.connections.paper.accountAlias]).toEqual([f, '127.0.0.1', true, 'paper-main']);
    }
  });

  test('every registry process has a valid fixture of each allowed profile', () => {
    for (const entry of Object.values(PROCESSES)) {
      const profiles: Profile[] = entry.orderPath ? (entry.binding === 'live' ? ['live'] : ['dev', 'paper']) : ['dev', 'paper', 'live'];
      for (const p of profiles) expect(run(entry, renderYaml(validConfig(entry.kind, p)), requiredFiles(entry), p === 'dev').profile).toBe(p);
    }
  });
});

test('a refusal is a GranivanError with a code of the union', () => {
  const r: GranivanError = refusal(() => run(entryOf('worker-paper'), 'profile: "paper"\n', []));
  expect(r.code).toBe('CONFIG_REFUSED');
});

// Step 1d (G12): the Validator's envelope and policy refuse a value that would close or open
// every entry silently: a zero limit, and a per-trade limit not below the one-lot floor.
describe('the Validator envelope and policy cross-key checks', () => {
  const entry = entryOf('validator-paper');
  const files = requiredFiles(entry);
  const base = validConfig('validator', 'paper');
  const zeroable = [
    'validator.envelope.per_trade_max_loss_fraction',
    'validator.envelope.one_lot_floor_fraction',
    'validator.envelope.daily_loss_fraction',
    'validator.envelope.open_risk_fraction',
    'validator.envelope.drawdown_fraction',
    'validator.policy.nlv_tolerance_fraction',
  ];

  test.each(zeroable)('%s at zero refuses naming it', (keyPath) => {
    const r = refusal(() => run(entry, renderYaml(setPath(base, keyPath, '0.000')), files));
    expect([r.code, r.fields.keyPath, r.message]).toEqual(['CONFIG_REFUSED', keyPath, `CONFIG_REFUSED: ${keyPath} must be above zero`]);
  });

  test.each(['validator.policy.spread_max', 'validator.policy.limit_tick'])('%s at zero refuses naming it', (keyPath) => {
    const r = refusal(() => run(entry, renderYaml(setPath(base, keyPath, '0.00')), files));
    expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', keyPath]);
  });

  test('a per-trade limit equal to or above the one-lot floor refuses; one just below passes', () => {
    for (const perTrade of ['0.02', '0.020', '0.03']) {
      const r = refusal(() => run(entry, renderYaml(setPath(base, 'validator.envelope.per_trade_max_loss_fraction', perTrade)), files));
      expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', 'validator.envelope.one_lot_floor_fraction']);
    }
    expect(() => run(entry, renderYaml(setPath(base, 'validator.envelope.per_trade_max_loss_fraction', '0.019999')), files)).not.toThrow();
  });
});

describe('the Executor cross-key checks (Step 1e)', () => {
  const entry = entryOf('executor-paper');
  const files = requiredFiles(entry);
  const base = validConfig('executor', 'paper');

  test('a limit tick of zero refuses naming it', () => {
    const r = refusal(() => run(entry, renderYaml(setPath(base, 'executor.limit_tick', '0.00')), files));
    expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', 'executor.limit_tick']);
  });

  test('a lease that does not outlive two polls refuses naming it; one millisecond more passes', () => {
    const poll = 1000; // EXECUTOR_FIXTURE's poll_interval_ms
    const r = refusal(() => run(entry, renderYaml(setPath(base, 'executor.lease_ttl_ms', 2 * poll)), files));
    expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', 'executor.lease_ttl_ms']);
    expect(() => run(entry, renderYaml(setPath(base, 'executor.lease_ttl_ms', 2 * poll + 1)), files)).not.toThrow();
  });
});

describe("the Reconciler's keys (Step 1e2)", () => {
  const entry = entryOf('executor-paper');
  const files = requiredFiles(entry);
  const base = validConfig('executor', 'paper');
  const executorOf = (c: ProcessConfig) => ('executor' in c ? c.executor : null);

  test('recon_interval_s and leg_skew_s are read in seconds; paper and live always reconcile', () => {
    const c = executorOf(run(entry, renderYaml(base), files));
    expect([c?.reconIntervalSeconds, c?.legSkewSeconds, c?.skeletonParametersFile, c?.reconcilerRuns]).toEqual([60, 10, '/app/py/quant/skeleton/spy_skeleton.json', true]);
  });

  test.each<[string, string | number]>([
    ['executor.recon_interval_s', 0],
    ['executor.recon_interval_s', 4],
    ['executor.recon_interval_s', 3601],
    ['executor.leg_skew_s', 0],
    ['executor.leg_skew_s', 301],
    ['executor.skeleton_parameters_file', 'relative/path.json'],
  ])('%s = %p refuses naming it', (keyPath, value) => {
    const r = refusal(() => run(entry, renderYaml(setPath(base, keyPath, value)), files));
    expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', keyPath]);
  });

  test('the dev stack may turn the Reconciler off; dev_reconciler is refused in paper', () => {
    const dev = validConfig('executor', 'dev');
    expect(executorOf(run(entry, renderYaml(dev), files, true))?.reconcilerRuns).toBe(false);
    expect(executorOf(run(entry, renderYaml(setPath(dev, 'dev_reconciler.run', true)), files, true))?.reconcilerRuns).toBe(true);
    const r = refusal(() => run(entry, renderYaml(setPath(base, 'dev_reconciler.run', false)), files));
    expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', 'dev_reconciler']);
  });
});

describe("the exit ladder's keys (Step 1g2; §6.4.5, G12)", () => {
  const executorOf = (c: ProcessConfig) => ('executor' in c ? c.executor : null);

  test('executor-paper reads exit_step_s and exit_max_min', () => {
    const entry = entryOf('executor-paper');
    const c = executorOf(run(entry, renderYaml(validConfig('executor', 'paper')), requiredFiles(entry)));
    expect([c?.exitStepSeconds, c?.exitMaxMinutes]).toEqual([30, 10]);
  });

  test.each<[string, string, string | number | undefined]>([
    ['executor-paper', 'executor.exit_step_s', undefined],
    ['executor-paper', 'executor.exit_max_min', undefined],
    ['executor-paper', 'executor.exit_step_s', 4],
    ['executor-paper', 'executor.exit_step_s', 601],
    ['executor-paper', 'executor.exit_max_min', 0],
    ['executor-paper', 'executor.exit_max_min', 61],
    ['worker-paper', 'exits.exit_step_s', undefined],
    ['worker-paper', 'exits.exit_max_min', undefined],
    ['worker-paper', 'exits.exit_max_min', 0],
  ])('%s: %s = %p refuses the start naming it', (process, keyPath, value) => {
    const entry = entryOf(process);
    const kind = process.startsWith('executor') ? 'executor' : 'worker';
    const r = refusal(() => run(entry, renderYaml(setPath(validConfig(kind, 'paper'), keyPath, value)), requiredFiles(entry)));
    expect([r.code, r.fields.keyPath]).toEqual(['CONFIG_REFUSED', keyPath]);
  });
});
