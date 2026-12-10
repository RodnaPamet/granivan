// §3.4: every write the 0c tables refuse, for every LOGIN role of both bindings, with
// SQLSTATE 42501. desk's INSERT into owner_command is the one permitted write
// (role-grants.test.ts). No role reads database_binding or owner_command in 0c (0d and
// 0e grant the first, 1g the second). The four roles without schema USAGE (Q12) cannot
// even read the account alias columns.
import { BINDINGS, PROMPT_ROLE_BASES, ROLE_BASES } from '../../packages/db/src/roles.ts';
import { connectAs } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';

jest.setTimeout(60_000);

const STATEMENTS = (base: string): string[] => [
  `INSERT INTO public.account (alias, binding) VALUES ('forbidden', 'PAPER')`,
  `UPDATE public.account SET alias = alias`,
  `DELETE FROM public.account`,
  `TRUNCATE public.account`,
  `INSERT INTO public.database_binding (binding) VALUES ('PAPER')`,
  `UPDATE public.database_binding SET binding = binding`,
  `DELETE FROM public.database_binding`,
  `TRUNCATE public.database_binding`,
  `SELECT binding FROM public.database_binding`,
  ...(base === 'desk' ? [] : [`INSERT INTO public.owner_command (command_id, body) VALUES (gen_random_uuid(), '{}')`]),
  `UPDATE public.owner_command SET body = body`,
  `DELETE FROM public.owner_command`,
  `TRUNCATE public.owner_command`,
  `SELECT command_id FROM public.owner_command`,
  `INSERT INTO public.granivan_migration (name, sha256) VALUES ('x', 'y')`,
  `SELECT name FROM public.granivan_migration`,
  ...(PROMPT_ROLE_BASES.includes(base as never) ? [] : [`SELECT account_id FROM public.account`]),
];

describe.each(BINDINGS)('%s', (binding) => {
  test.each(ROLE_BASES)('%s: every forbidden statement on the 0c tables is refused with 42501', async (base) => {
    const c = await connectAs(base, binding);
    try {
      for (const sql of STATEMENTS(base)) {
        expect([sql, (await refusalOf(c.query(sql))).sqlstate]).toEqual([sql, '42501']);
      }
    } finally {
      await c.close();
    }
  });
});
