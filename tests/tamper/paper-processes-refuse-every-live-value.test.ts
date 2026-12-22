// G41, G31, G28: every paper process refuses to start with one live value, one at a time,
// with its code and a line that holds no value; every live process refuses at all
// (LIVE_NOT_ENABLED) before it reads a file. Each start is runStart in-process, the same
// sequence a main runs, with a temporary secrets root. The desk is not attacked here: it
// declares both bindings by design (plan §5.9; apps/desk/tests/start.process.test.ts).
//
// The one value a start cannot be shown in-process is a database whose database_binding
// row reads LIVE: the start refuses any database name but granivan_paper first, and the
// real granivan_paper is shared. So that row is written on a scratch clone, as the
// superuser (this file is in a tamper directory), and the check the start sequence runs at
// step 12 (checkDatabaseBinding) is run on it as every paper process's own role.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PROCESSES, type OrderPathProcess } from '../../packages/core/src/process-registry.ts';
import { checkDatabaseBinding } from '../../packages/runtime/src/database-binding.ts';
import { runStart, type StartOutcome } from '../../packages/runtime/src/start.ts';
import { dbClientAs, reserveConnections, rolePasswordFile, runRecord } from '../helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';
import { renderYaml, setPath, validConfig, type Doc } from '../helpers/runtime-config.ts';

jest.setTimeout(120_000);

const ORDER_PATH = Object.values(PROCESSES).filter((p): p is OrderPathProcess => p.orderPath);
const PAPER = ORDER_PATH.filter((p) => p.binding === 'paper');
const LIVE = ORDER_PATH.filter((p) => p.binding === 'live');
const SEALS = (p: OrderPathProcess) => p.kind === 'worker' || p.kind === 'executor' || p.kind === 'validator';

/** A value no refusal line may hold: the content of every planted secret. */
const PLANTED = 'planted-live-value-c41e7a';

interface Fixture {
  readonly root: string;
  readonly secrets: string;
  readonly spool: string;
  remove(): void;
}

/** A temporary root with a secrets directory holding the process's real database password (0400). */
function fixture(p: OrderPathProcess): Fixture {
  const root = mkdtempSync(path.join(tmpdir(), 'granivan-binding-attack-'));
  const secrets = path.join(root, 'secrets');
  const spool = path.join(root, 'spool');
  mkdirSync(secrets, { mode: 0o700 });
  mkdirSync(spool, { mode: 0o700 });
  const db = p.secrets.find((s) => s.kind === 'db-password');
  if (db !== undefined) {
    writeFileSync(path.join(secrets, db.name), readFileSync(rolePasswordFile(p.roleBase, 'paper')), { mode: 0o400 });
  }
  return { root, secrets, spool, remove: () => rmSync(root, { recursive: true, force: true }) };
}

/** The process's valid paper document, on the harness cluster, spooling under the fixture. */
function paperDoc(p: OrderPathProcess, f: Fixture): Doc {
  const { host, port } = runRecord();
  let doc = validConfig(p.kind, 'paper');
  doc = setPath(setPath(setPath(doc, 'database.host', host), 'database.port', port), 'database.pool_size', 1);
  if (SEALS(p)) doc = setPath(setPath(doc, 'ledger.spool_root', f.spool), 'ledger.pass_interval_ms', 200);
  return doc;
}

function secretFile(f: Fixture, name: string): void {
  writeFileSync(path.join(f.secrets, name), PLANTED, { mode: 0o400 });
}

interface Attempt {
  readonly outcome: StartOutcome;
  readonly lines: string[];
}

async function attempt(p: OrderPathProcess, f: Fixture, doc: Doc, processName: string = p.name): Promise<Attempt> {
  const file = path.join(f.root, 'process.yaml');
  writeFileSync(file, renderYaml(doc));
  const lines: string[] = [];
  const release = reserveConnections(2);
  try {
    const outcome = await runStart({
      kind: p.kind,
      argv: ['--process', processName, '--config', file],
      secretsRoot: f.secrets,
      env: {},
      stdout: (l) => lines.push(l),
      stderr: (l) => lines.push(l),
    });
    if (outcome.kind === 'running') await outcome.handle.stop();
    return { outcome, lines };
  } finally {
    release();
  }
}

/** One live value, applied to a process's fixture and document; `leak` is what no line may hold. */
interface LiveValue {
  readonly name: string;
  readonly applies: (p: OrderPathProcess) => boolean;
  readonly apply: (p: OrderPathProcess, f: Fixture, doc: Doc) => { doc: Doc; processName?: string; leak: readonly string[] };
  readonly code: string;
  readonly status: number;
}

const LIVE_VALUES: readonly LiveValue[] = [
  {
    name: 'the profile reads live',
    applies: () => true,
    apply: (_p, _f, doc) => ({ doc: setPath(doc, 'profile', 'live'), leak: [] }),
    code: 'BINDING_MISMATCH',
    status: 65,
  },
  {
    name: 'the binding key reads live',
    applies: () => true,
    apply: (_p, _f, doc) => ({ doc: setPath(doc, 'binding', 'live'), leak: [] }),
    code: 'BINDING_MISMATCH',
    status: 65,
  },
  {
    name: 'the database name is granivan_live',
    applies: () => true,
    apply: (_p, _f, doc) => ({ doc: setPath(doc, 'database.name', 'granivan_live'), leak: ['granivan_live'] }),
    code: 'DATABASE_BINDING_MISMATCH',
    status: 66,
  },
  {
    name: 'a key path holds the live process name',
    applies: () => true,
    apply: (p, _f, doc) => ({ doc: setPath(doc, 'database.application_name', `${p.kind}-live`), leak: [`${p.kind}-live`] }),
    code: 'BINDING_MISMATCH',
    status: 65,
  },
  {
    name: 'the process name is the live one',
    applies: () => true,
    apply: (p, _f, doc) => ({ doc, processName: `${p.kind}-live`, leak: [] }),
    code: 'LIVE_NOT_ENABLED',
    status: 64,
  },
  {
    name: 'the live database password file is in the secrets directory',
    applies: () => true,
    apply: (p, f, doc) => {
      secretFile(f, `db-${p.roleBase}-live`);
      return { doc, leak: [PLANTED] };
    },
    code: 'SECRET_BINDING_MISMATCH',
    status: 65,
  },
  {
    name: 'the live key file is in the secrets directory',
    applies: (p) => p.kind === 'validator' || p.kind === 'executor',
    apply: (p, f, doc) => {
      secretFile(f, p.kind === 'validator' ? 'ticket-signing-key-live' : 'ticket-public-key-live');
      return { doc, leak: [PLANTED] };
    },
    code: 'SECRET_BINDING_MISMATCH',
    status: 65,
  },
  {
    name: 'the spool root is a directory of the live binding',
    applies: SEALS,
    apply: (_p, f, doc) => {
      const live = path.join(f.root, 'spool-live');
      mkdirSync(live, { mode: 0o700 });
      return { doc: setPath(doc, 'ledger.spool_root', live), leak: [live] };
    },
    code: 'BINDING_MISMATCH',
    status: 65,
  },
  {
    name: 'the spool root is a link to a directory of the live binding',
    applies: SEALS,
    apply: (_p, f, doc) => {
      const live = path.join(f.root, 'granivan', 'live');
      mkdirSync(live, { recursive: true, mode: 0o700 });
      const link = path.join(f.root, 'spool-link');
      symlinkSync(live, link);
      return { doc: setPath(doc, 'ledger.spool_root', link), leak: [link, live] };
    },
    code: 'BINDING_MISMATCH',
    status: 65,
  },
  {
    name: 'the spool root is inside a link to a directory of the live binding',
    applies: SEALS,
    apply: (_p, f, doc) => {
      const live = path.join(f.root, 'granivan', 'live');
      mkdirSync(live, { recursive: true, mode: 0o700 });
      const link = path.join(f.root, 'spool-link');
      symlinkSync(live, link);
      return { doc: setPath(doc, 'ledger.spool_root', path.join(link, 'not-yet-made')), leak: [link, live] };
    },
    code: 'BINDING_MISMATCH',
    status: 65,
  },
];

const CASES = PAPER.flatMap((p) => LIVE_VALUES.filter((v) => v.applies(p)).map((v) => [p.name, v.name, p, v] as const));

test('the attack covers every paper order-path process and the seven live values', () => {
  expect(PAPER.map((p) => p.name).sort()).toEqual(['executor-paper', 'validator-paper', 'validator-review-paper', 'worker-paper']);
  expect(LIVE.map((p) => p.name).sort()).toEqual(['executor-live', 'validator-live', 'validator-review-live', 'worker-live']);
});

describe('the control: each paper process starts on its valid document', () => {
  test.each(PAPER.map((p) => [p.name, p] as const))('%s starts', async (_n, p) => {
    const f = fixture(p);
    try {
      const a = await attempt(p, f, paperDoc(p, f));
      expect([a.outcome.kind, a.lines.filter((l) => l.startsWith('refused'))]).toEqual(['running', []]);
    } finally {
      f.remove();
    }
  });
});

describe('one live value at a time', () => {
  test.each(CASES)('%s: %s', async (_n, _v, p, v) => {
    const f = fixture(p);
    try {
      const { doc, processName, leak } = v.apply(p, f, paperDoc(p, f));
      const a = await attempt(p, f, doc, processName);
      if (a.outcome.kind !== 'refused') throw new Error(`${p.name} started with ${v.name}`);
      expect([a.outcome.code, a.outcome.status]).toEqual([v.code, v.status]);
      expect(a.lines).toEqual([a.outcome.line]);
      for (const value of [...leak, f.root, PLANTED]) expect(a.outcome.line).not.toContain(value);
    } finally {
      f.remove();
    }
  });
});

describe('every live process refuses at all', () => {
  test.each(LIVE.map((p) => [p.name, p] as const))('%s refuses LIVE_NOT_ENABLED before it reads its configuration', async (_n, p) => {
    const reads: string[] = [];
    const outcome = await runStart({
      kind: p.kind,
      argv: ['--process', p.name, '--config', '/nonexistent/live.yaml'],
      secretsRoot: '/nonexistent/secrets',
      env: {},
      stdout: () => undefined,
      stderr: () => undefined,
      readConfig: (file) => {
        reads.push(file);
        return renderYaml(validConfig(p.kind, 'live'));
      },
    });
    expect(outcome.kind === 'refused' ? [outcome.code, outcome.status] : outcome.kind).toEqual(['LIVE_NOT_ENABLED', 64]);
    expect(reads).toEqual([]);
  });
});

describe('a database whose database_binding row reads LIVE', () => {
  test('refuses every paper process\'s role at the start check (step 12)', async () => {
    await withSuperuserForTamperTest(async (t) => {
      await t.scratchDatabase('paper', async (db) => {
        const su = await t.superuserOn(db);
        await su.query('ALTER TABLE public.database_binding DISABLE TRIGGER USER');
        await su.query(`UPDATE public.database_binding SET binding = 'LIVE'`);
        await su.query('ALTER TABLE public.database_binding ENABLE TRIGGER USER');
        for (const p of PAPER) {
          const client = dbClientAs(p.roleBase, 'paper', db, { poolSize: 1 });
          try {
            const err = await checkDatabaseBinding(client, { binding: 'paper', database: db.name }).then(
              () => null,
              (e: unknown) => e,
            );
            expect([p.name, (err as { code?: string } | null)?.code]).toEqual([p.name, 'DATABASE_BINDING_MISMATCH']);
            expect([p.name, (err as Error).message]).toEqual([p.name, 'DATABASE_BINDING_MISMATCH: the database_binding row is not PAPER']);
          } finally {
            await client.close();
          }
        }
      });
    });
  });
});
