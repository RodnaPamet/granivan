// Step 0c, item 6: every model tagged /// @append-only has both triggers, enabled,
// calling granivan_append_only_refuse, and every table with such triggers is tagged.
// The refusals themselves are tested for the owner and the superuser in
// tests/tamper/append-only-owner.test.ts and for every LOGIN role in forbidden-writes.
import { createHash } from 'node:crypto';
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { appendOnlySql } from '../../packages/db/src/migrate/append-only.ts';
import { repoSchemaModels } from '../helpers/prisma-schema-models.ts';
import { connectAs } from '../helpers/db/harness.ts';

jest.setTimeout(30_000);

// A changed function body is a reviewed change: update this hash in the same pull request.
const REFUSE_BODY_SHA256 = '4dd8ebca295aa455f517ab7883ef1dca37887708b6c9159b6894603c3a1fd96e';

const tagged = repoSchemaModels()
  .filter((m) => m.docTags.includes('@append-only'))
  .map((m) => m.tableName)
  .sort();

test('the append-only tables of Steps 0c, 0d, 1c, 1d, 1e, 1e2, 1f, 1g and 1g2 are tagged', () => {
  expect(tagged).toEqual([
    'database_binding',
    'executor_owner_command',
    'executor_ticket_refusal',
    'exit_intent',
    'exit_intent_event',
    'ladder_state',
    'ledger_record',
    'order_execution',
    'order_fill',
    'order_journal_event',
    'owner_command',
    'reconciled_state',
    'reconciler_finding',
    'reconciliation',
    'recorder_seal',
    'ticket',
    'ticket_nonce',
    'verdict',
  ]);
  expect(appendOnlySql('owner_command')).toBe("SELECT granivan_make_append_only('owner_command');");
  expect(() => appendOnlySql("x'); DROP TABLE y; --")).toThrow();
});

describe.each(BINDINGS)('%s', (binding) => {
  test('tagged tables, and only they, carry both enabled triggers', async () => {
    const c = await connectAs('desk', binding);
    try {
      const rows = await c.query<{ table: string; trigger: string; enabled: string; fn: string; type: number }>(
        `SELECT c.relname AS table, t.tgname AS trigger, t.tgenabled AS enabled, p.proname AS fn, t.tgtype::int AS type
           FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE p.proname = 'granivan_append_only_refuse' ORDER BY 1, 2`,
      );
      expect([...new Set(rows.map((r) => r.table))].sort()).toEqual(tagged);
      for (const t of tagged) {
        expect(rows.filter((r) => r.table === t).map((r) => [r.trigger, r.enabled])).toEqual([
          [`${t}_append_only_row`, 'O'],
          [`${t}_append_only_truncate`, 'O'],
        ]);
      }
    } finally {
      await c.close();
    }
  });

  test('the refusing function is the reviewed body, and PUBLIC cannot execute the helpers', async () => {
    const c = await connectAs('desk', binding);
    try {
      const f = await c.query<{ src: string; pub1: boolean; pub2: boolean }>(
        `SELECT p.prosrc AS src,
                has_function_privilege('public', 'public.granivan_append_only_refuse()', 'EXECUTE') AS pub1,
                has_function_privilege('public', 'public.granivan_make_append_only(regclass)', 'EXECUTE') AS pub2
           FROM pg_proc p WHERE p.proname = 'granivan_append_only_refuse'`,
      );
      expect(createHash('sha256').update(f[0]?.src ?? '').digest('hex')).toBe(REFUSE_BODY_SHA256);
      expect([f[0]?.pub1, f[0]?.pub2]).toEqual([false, false]);
    } finally {
      await c.close();
    }
  });
});
