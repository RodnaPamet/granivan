// Step 0c, item 5: owner_command is an append-only inbox. desk may INSERT the four
// columns it supplies and nothing else; no role may read it back in Step 0c (Step 1g
// grants executor SELECT), so the database-set columns are checked in
// tests/tamper/owner-command-stamp.test.ts.
import { randomUUID } from 'node:crypto';
import { BINDINGS, ROLE_BASES } from '../../packages/db/src/roles.ts';
import { OwnerCommandRepository } from '../../packages/db/src/repositories/owner-command.ts';
import { sqlstateOf } from '../../packages/db/src/errors.ts';
import { connectAs, dbClientAs } from '../helpers/db/harness.ts';

jest.setTimeout(30_000);

async function refusal(p: Promise<unknown>): Promise<{ sqlstate: string | null; message: string }> {
  try {
    await p;
  } catch (err) {
    return { sqlstate: sqlstateOf(err), message: err instanceof Error ? err.message : String(err) };
  }
  throw new Error('the statement was not refused');
}

describe.each(BINDINGS)('owner_command in the %s clone', (binding) => {
  test('desk appends through the repository, with a binding-wide (null) account', async () => {
    const db = dbClientAs('desk', binding);
    try {
      await db.transaction((tx) =>
        OwnerCommandRepository.append(tx, { commandId: randomUUID(), accountId: null, body: { kind: 'HALT', b: 1, a: [2] }, assertion: null }),
      );
    } finally {
      await db.close();
    }
  });

  test('desk cannot read it, name a database-set column, or ask for RETURNING (42501)', async () => {
    const c = await connectAs('desk', binding);
    try {
      expect((await refusal(c.query('SELECT command_id FROM owner_command'))).sqlstate).toBe('42501');
      expect(
        (await refusal(c.query(`INSERT INTO owner_command (command_id, body, received_at) VALUES ($1, '{}', now())`, [randomUUID()])))
          .sqlstate,
      ).toBe('42501');
      expect(
        (await refusal(c.query(`INSERT INTO owner_command (command_id, body, body_hash) VALUES ($1, '{}', repeat('0', 64))`, [randomUUID()])))
          .sqlstate,
      ).toBe('42501');
      expect(
        (await refusal(c.query(`INSERT INTO owner_command (command_id, body) VALUES ($1, '{}') RETURNING command_id`, [randomUUID()])))
          .sqlstate,
      ).toBe('42501');
    } finally {
      await c.close();
    }
  });

  test('a body that is not a JSON object fails its CHECK (23514)', async () => {
    const c = await connectAs('desk', binding);
    try {
      const r = await refusal(c.query(`INSERT INTO owner_command (command_id, body) VALUES ($1, '[1]')`, [randomUUID()]));
      expect(r.sqlstate).toBe('23514');
    } finally {
      await c.close();
    }
  });

  test('an assertion that is not canonical is refused before any statement is sent', async () => {
    const db = dbClientAs('desk', binding);
    try {
      let sent = 0;
      const err = await refusal(
        db.transaction(async (tx) => {
          const spy = jest.spyOn(tx, '$executeRaw').mockImplementation(() => {
            sent++;
            return Promise.resolve(1) as never;
          });
          try {
            await OwnerCommandRepository.append(tx, { commandId: randomUUID(), accountId: null, body: { a: 1 }, assertion: '{"b":1,"a":2}' });
          } finally {
            spy.mockRestore();
          }
        }),
      );
      expect(err.message).toMatch(/^OWNER_COMMAND_TEXT_NOT_CANONICAL/);
      expect(sent).toBe(0);
    } finally {
      await db.close();
    }
  });

  test.each(ROLE_BASES)('%s cannot UPDATE, DELETE or TRUNCATE it (42501)', async (base) => {
    const c = await connectAs(base, binding);
    try {
      for (const sql of ["UPDATE public.owner_command SET body = '{}'", 'DELETE FROM public.owner_command', 'TRUNCATE public.owner_command']) {
        expect([sql, (await refusal(c.query(sql))).sqlstate]).toEqual([sql, '42501']);
      }
    } finally {
      await c.close();
    }
  });
});
