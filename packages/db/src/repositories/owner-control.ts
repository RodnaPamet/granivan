// Step 1g: the Executor's owner-control tables (architecture §3.4, §5.1, §9.3; G39, G40;
// OD-07). executor alone holds these grants.
//
// - OwnerCommandRepository.untaken: the executor's poll of owner_command (its SELECT is
//   Step 1g's grant): the rows for its account, or binding-wide (account_id null), that it
//   has not taken yet, oldest first, bounded.
// - OwnerCommandTakenRepository: every command it took, once (`executor_owner_command`), with
//   what it did. A nonce is used once.
// - LadderRepository: the execution ladder, one owner-signed move per row; the newest row per
//   (account, venue, strategy) is the ladder.
// Every read filters by account (G37); nothing here deletes.
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';

export interface OwnerCommandRow {
  readonly commandId: string;
  readonly body: string;
  readonly assertion: string | null;
}

/** The most owner_command rows one poll takes. */
export const OWNER_COMMAND_POLL_LIMIT = 50;

export const OwnerCommandPollRepository = {
  async untaken(tx: Tx, accountId: AccountId): Promise<OwnerCommandRow[]> {
    return tx.$queryRaw<OwnerCommandRow[]>`SELECT c.command_id::text AS "commandId", c.body, c.assertion
      FROM public.owner_command c
      WHERE (c.account_id = ${accountId} OR c.account_id IS NULL)
        AND NOT EXISTS (SELECT 1 FROM public.executor_owner_command t
          WHERE t.account_id = ${accountId} AND t.source = 'OWNER_COMMAND' AND t.source_id = c.command_id::text)
      ORDER BY c.received_at, c.command_id LIMIT ${OWNER_COMMAND_POLL_LIMIT}`;
  },
};

export type CommandSource = 'OWNER_COMMAND' | 'COMMAND_FILE';
export type CommandOutcome = 'APPLIED' | 'IGNORED_UNSIGNED' | 'REFUSED';

export interface TakenCommand {
  readonly source: CommandSource;
  /** The owner_command row's id, or the sha256 of a command file's bytes. */
  readonly sourceId: string;
  readonly kind: string;
  readonly outcome: CommandOutcome;
  /** null exactly when APPLIED. */
  readonly code: string | null;
  /** A verified command's nonce; null for one that was not verified or whose nonce was used. */
  readonly nonce: string | null;
  readonly detail: string;
}

export const OwnerCommandTakenRepository = {
  async taken(tx: Tx, accountId: AccountId, source: CommandSource, sourceId: string): Promise<boolean> {
    const n = await tx.executorOwnerCommand.count({ where: { accountId, source, sourceId } });
    return n > 0;
  },
  async nonceUsed(tx: Tx, accountId: AccountId, nonce: string): Promise<boolean> {
    const n = await tx.executorOwnerCommand.count({ where: { accountId, nonce } });
    return n > 0;
  },
  async record(tx: Tx, accountId: AccountId, c: TakenCommand): Promise<void> {
    const n = await tx.$executeRaw`INSERT INTO public.executor_owner_command (account_id, source, source_id, kind, outcome, code, nonce, detail)
      VALUES (${accountId}, ${c.source}, ${c.sourceId}, ${c.kind}, ${c.outcome}, ${c.code}, ${c.nonce}, ${c.detail.slice(0, 1000)})`;
    if (n !== 1) throw new DbError('JOURNAL_NOT_WRITTEN', `the owner-command insert wrote ${n} rows`);
  },
  async list(tx: Tx, accountId: AccountId): Promise<TakenCommand[]> {
    const rows = await tx.executorOwnerCommand.findMany({ where: { accountId }, orderBy: [{ processedAt: 'asc' }, { sourceId: 'asc' }], take: 1000 });
    return rows.map((r) => ({
      source: r.source as CommandSource,
      sourceId: r.sourceId,
      kind: r.kind,
      outcome: r.outcome as CommandOutcome,
      code: r.code,
      nonce: r.nonce,
      detail: r.detail,
    }));
  },
};

export interface LadderRow {
  readonly commandId: string;
  readonly body: string;
  /** The database clock when it was stored. */
  readonly writtenAt: Date;
}

export const LadderRepository = {
  async latest(tx: Tx, accountId: AccountId, venue: string, strategy: string): Promise<LadderRow | null> {
    const r = await tx.ladderState.findFirst({
      where: { accountId, venue, strategy },
      orderBy: [{ writtenAt: 'desc' }, { ladderId: 'desc' }],
      select: { commandId: true, body: true, writtenAt: true },
    });
    return r === null ? null : { commandId: r.commandId, body: r.body, writtenAt: r.writtenAt };
  },
  async store(tx: Tx, accountId: AccountId, row: { readonly venue: string; readonly strategy: string; readonly commandId: string; readonly body: string }): Promise<void> {
    const n = await tx.$executeRaw`INSERT INTO public.ladder_state (account_id, venue, strategy, command_id, body)
      VALUES (${accountId}, ${row.venue}, ${row.strategy}, ${row.commandId}, ${row.body})`;
    if (n !== 1) throw new DbError('JOURNAL_NOT_WRITTEN', `the ladder insert wrote ${n} rows`);
  },
};
