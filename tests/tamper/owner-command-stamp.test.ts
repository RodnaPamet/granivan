// Step 0c, item 5: received_at comes from the database clock and body_hash is the
// content id of the canonical body (§4.1, domain granivan.owner-command/1), the value
// packages/core contentId computes. No role reads owner_command in 0c, so the row is
// read back as its owner.
import { randomUUID } from 'node:crypto';
import { canonicalJsonText, contentId, parseJson } from '@granivan/core';
import { OwnerCommandRepository } from '../../packages/db/src/repositories/owner-command.ts';
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { dbClientAs } from '../helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(30_000);

test.each(BINDINGS)('%s: desk appends; the stored body is canonical, stamped by the database clock, hashed as its content id', async (binding) => {
  const commandId = randomUUID();
  const value = { z: [1, 'two'], a: { y: true, b: null }, kind: 'HALT' };
  const db = dbClientAs('desk', binding);
  try {
    await db.transaction((tx) => OwnerCommandRepository.append(tx, { commandId, accountId: null, body: value, assertion: '{"a":1}' }));
  } finally {
    await db.close();
  }
  await withSuperuserForTamperTest(async (t) => {
    const m = await t.migrator(binding);
    const rows = await m.query<{ body: string; body_hash: string; recent: boolean; assertion: string }>(
      `SELECT body, body_hash, assertion, received_at BETWEEN clock_timestamp() - interval '1 minute' AND clock_timestamp() AS recent
         FROM owner_command WHERE command_id = $1`,
      [commandId],
    );
    expect(rows).toHaveLength(1);
    const row = rows[0] as { body: string; body_hash: string; recent: boolean; assertion: string };
    expect(row.body).toBe(canonicalJsonText(value));
    expect(row.recent).toBe(true);
    expect(row.body_hash).toBe(contentId('granivan.owner-command/1', parseJson(row.body)));
    expect(row.assertion).toBe('{"a":1}');
  });
});
