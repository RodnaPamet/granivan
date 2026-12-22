// G37, D1, §3.4 alias rule: the BRAIN roles (worker, model_read), validator_review and
// desk see the opaque account_id and the alias, never the broker account number, also
// not through SELECT *; validator and executor read it. No view and no SECURITY DEFINER
// function returns it to another role.
import { BINDINGS, type Binding } from '../../packages/db/src/roles.ts';
import { AccountRepository } from '../../packages/db/src/repositories/account.ts';
import { ACCOUNT_ID_RE } from '../../packages/db/src/account-id.ts';
import { SECURITY_DEFINER_FUNCTIONS } from '../../packages/db/src/grants.ts';
import { sqlstateOf } from '../../packages/db/src/errors.ts';
import { connectAs, dbClientAs } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';

jest.setTimeout(30_000);

/** The Executor's test accounts (Step 1e, seed-paper.sql), one per test file, and the Reconciler's (Step 1e2), one per test. */
const RECONCILER_FIXTURES = Array.from({ length: 14 }, (_, i) => `recon-${String(i + 1).padStart(2, '0')}`);
/** The Recorder's (Step 1f), one per test: a replay reads a whole account chain. */
const RECORDER_FIXTURES = Array.from({ length: 12 }, (_, i) => `record-${String(i + 1).padStart(2, '0')}`);
/** The worker's calendar-hold tests (Step 1g0), one per test: a hold sets the account REDUCING. */
const HOLD_FIXTURES = Array.from({ length: 7 }, (_, i) => `hold-${String(i + 1)}`);
/** The trading-state tests (Step 1g), one per test: each holds, lifts or moves its own ladder. */
const STATE_FIXTURES = Array.from({ length: 12 }, (_, i) => `state-${String(i + 1).padStart(2, '0')}`);
/** The code exits (Step 1g2): the Executor's tests and the worker's exit rules, one each. */
const EXIT_FIXTURES = [...Array.from({ length: 10 }, (_, i) => `toexit-${String(i + 1).padStart(2, '0')}`), 'toexit-w1', 'toexit-w2', 'toexit-w3'];
/** The desk's tests (Step 1h), one per test file: a HALT from the desk halts its account. */
const VIEW_FIXTURES = Array.from({ length: 5 }, (_, i) => `view-${String(i + 1)}`);
const EXECUTOR_FIXTURES = [...HOLD_FIXTURES, ...RECONCILER_FIXTURES, ...RECORDER_FIXTURES, 'sender-1', 'sender-2', 'sender-3', 'sender-4', 'sender-5', 'sender-6', 'stale-1', 'stale-2', ...STATE_FIXTURES, ...EXIT_FIXTURES, ...VIEW_FIXTURES];

const ALIAS_ONLY = ['worker', 'desk', 'validator_review', 'model_read'] as const;

describe.each(ALIAS_ONLY)('%s on paper', (base) => {
  test('SELECT * and SELECT broker_account_number are refused (42501); the three columns are readable', async () => {
    const c = await connectAs(base, 'paper');
    try {
      expect((await refusalOf(c.query('SELECT * FROM public.account'))).sqlstate).toBe('42501');
      expect((await refusalOf(c.query('SELECT broker_account_number FROM public.account'))).sqlstate).toBe('42501');
      const rows = await c.query<{ account_id: string; alias: string; binding: string }>(
        'SELECT account_id, alias, binding FROM public.account ORDER BY alias',
      );
      expect(rows.map((r) => r.alias)).toEqual(['fixture-1', 'fixture-2', 'fixture-3', 'fixture-4', 'fixture-5', 'fixture-6', 'fixture-7', 'fixture-8', ...EXECUTOR_FIXTURES]);
      for (const r of rows) expect([r.account_id, r.binding]).toEqual([expect.stringMatching(ACCOUNT_ID_RE), 'PAPER']);
    } finally {
      await c.close();
    }
  });

  test('AccountRepository.listVisible works; a Prisma findMany without a select is refused (42501)', async () => {
    const db = dbClientAs(base, 'paper');
    try {
      const visible = await db.transaction((tx) => AccountRepository.listVisible(tx));
      expect(visible).toHaveLength(8 + EXECUTOR_FIXTURES.length);
      expect(Object.keys(visible[0] ?? {}).sort()).toEqual(['accountId', 'alias', 'binding']);
      let state: string | null = 'not refused';
      try {
        await db.transaction((tx) => tx.account.findMany());
      } catch (err) {
        state = sqlstateOf(err);
      }
      expect(state).toBe('42501');
    } finally {
      await db.close();
    }
  });
});

test.each(['validator', 'executor'] as const)('%s reads broker_account_number', async (base) => {
  const c = await connectAs(base, 'paper');
  try {
    const rows = await c.query<{ broker_account_number: string }>('SELECT broker_account_number FROM public.account ORDER BY alias');
    expect(rows[0]?.broker_account_number).toBe('TESTPAPER01');
  } finally {
    await c.close();
  }
});

describe.each(BINDINGS)('catalog of %s', (binding: Binding) => {
  test('no view depends on account.broker_account_number; SECURITY DEFINER functions equal the manifest (none in 0c)', async () => {
    const c = await connectAs('desk', binding);
    try {
      const views = await c.query(
        `SELECT DISTINCT r.ev_class::regclass::text AS view
           FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
           JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
          WHERE d.refobjid = 'public.account'::regclass AND a.attname = 'broker_account_number'`,
      );
      expect(views).toEqual([]);
      const secdef = await c.query<{ schema: string; name: string; args: string; source: string }>(
        `SELECT n.nspname AS schema, p.proname AS name, pg_get_function_identity_arguments(p.oid) AS args, p.prosrc AS source
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')`,
      );
      expect(secdef.map((s) => `${s.schema}.${s.name}(${s.args})`).sort()).toEqual(
        SECURITY_DEFINER_FUNCTIONS.map((f) => `${f.schema}.${f.name}(${f.identityArgs})`).sort(),
      );
      // A tripwire: pg_depend records nothing for a PL/pgSQL body.
      for (const s of secdef) expect([s.name, /\bbroker_account_number\b/i.test(s.source)]).toEqual([s.name, false]);
    } finally {
      await c.close();
    }
  });

  test('every application role\'s INSERT into account is refused (42501): no LIVE row can be written in Phase 0', async () => {
    for (const base of ['desk', 'worker', 'validator', 'executor', 'updater'] as const) {
      const c = await connectAs(base, binding);
      try {
        const r = await refusalOf(c.query(`INSERT INTO public.account (alias, binding) VALUES ('x', 'LIVE')`));
        expect([base, r.sqlstate]).toEqual([base, '42501']);
      } finally {
        await c.close();
      }
    }
  });
});
