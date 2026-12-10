// The account repository. Every read names its columns: Prisma's default select names
// every column, and the alias-only roles hold SELECT on three (G37).
import type { Tx } from '../client.ts';
import { parseAccountId, type AccountId } from '../account-id.ts';
import type { Binding } from '../roles.ts';

export interface VisibleAccount {
  readonly accountId: AccountId;
  readonly alias: string;
  readonly binding: 'PAPER' | 'LIVE';
}

export const ACCOUNT_LIST_LIMIT = 1000;

export const AccountRepository = {
  /**
   * The accounts this role may see, by id, alias and binding, never the broker number.
   * The one read without an account_id filter: `account` is the table that defines
   * the scope (tests/guards/repositories-filter-by-account-and-never-delete.test.ts).
   */
  async listVisible(tx: Tx): Promise<VisibleAccount[]> {
    const rows = await tx.account.findMany({
      select: { accountId: true, alias: true, binding: true },
      orderBy: { alias: 'asc' },
      take: ACCOUNT_LIST_LIMIT,
    });
    return rows.map((r) => ({
      accountId: parseAccountId(r.accountId),
      alias: r.alias,
      binding: r.binding === 'LIVE' ? 'LIVE' : 'PAPER',
    }));
  },
};

export const bindingLabel = (b: Binding): 'PAPER' | 'LIVE' => (b === 'live' ? 'LIVE' : 'PAPER');
