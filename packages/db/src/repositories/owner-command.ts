// The owner_command repository: append only, no read in Step 0c (Step 1g adds the
// executor's poll). desk holds INSERT on four columns and no SELECT, so the insert is a
// parameterised $executeRaw with no RETURNING (Prisma's create returns the row).
import { canonicalJsonText, parseJson } from '@granivan/core';
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';

export type JsonObject = { readonly [key: string]: unknown };

export interface OwnerCommandInput {
  /** A fresh randomUUID() from the caller. */
  readonly commandId: string;
  /** null: the command is binding-wide (a HALT). */
  readonly accountId: AccountId | null;
  /** A value: the repository stores canonicalJsonText(body), so body_hash is its content id. */
  readonly body: JsonObject;
  /** The owner's assertion as signed (§4.16): checked for canonical form, never rewritten. */
  readonly assertion: string | null;
}

export const OwnerCommandRepository = {
  async append(tx: Tx, input: OwnerCommandInput): Promise<void> {
    const body = canonicalJsonText(input.body);
    if (input.assertion !== null && canonicalJsonText(parseJson(input.assertion)) !== input.assertion) {
      throw new DbError('OWNER_COMMAND_TEXT_NOT_CANONICAL', 'the assertion is not canonical JSON text', { field: 'assertion' });
    }
    const written = await tx.$executeRaw`INSERT INTO owner_command (command_id, account_id, body, assertion)
      VALUES (${input.commandId}::uuid, ${input.accountId}, ${body}, ${input.assertion})`;
    if (written !== 1) throw new DbError('OWNER_COMMAND_NOT_WRITTEN', `the insert wrote ${written} rows`);
  },
};
