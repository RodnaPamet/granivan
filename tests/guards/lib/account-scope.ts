// Every Prisma model carries exactly one scope tag (Step 0c, item 4; G37): a table that
// belongs to an account carries account_id, with a relation to Account. A ledger table
// (Step 0d) belongs to one chain, an account's or the binding's 'system' chain, and
// carries chain_id with no relation to Account ('system' is not an account).
import type { SchemaModel } from '../../helpers/prisma-schema-models.ts';

export const SCOPES = ['account', 'account-or-binding', 'account-root', 'binding', 'chain', 'infrastructure'] as const;

export function accountScopeProblems(models: readonly SchemaModel[]): string[] {
  const problems: string[] = [];
  for (const m of models) {
    const where = `${m.file} model ${m.name}`;
    const tags = m.docTags.filter((t) => t.startsWith('@scope'));
    if (tags.length !== 1) {
      problems.push(`${where}: ${tags.length === 0 ? 'has no @scope tag' : 'has more than one @scope tag'}`);
      continue;
    }
    const scope = (tags[0] as string).slice('@scope'.length).trim();
    if (!(SCOPES as readonly string[]).includes(scope)) {
      problems.push(`${where}: unknown scope "${scope}"`);
      continue;
    }
    const accountId = m.fields.find((f) => f.dbColumn === 'account_id' && !f.isRelation);
    const relation = m.fields.find((f) => f.type === 'Account' && f.isRelation);
    const linked = accountId !== undefined && relation !== undefined && relation.relationFields.includes(accountId.name);
    switch (scope) {
      case 'account':
        if (accountId === undefined || accountId.optional || accountId.type !== 'String' || !linked) {
          problems.push(`${where}: @scope account needs a required String account_id with a relation to Account`);
        }
        break;
      case 'account-or-binding':
        if (accountId === undefined || !accountId.optional || accountId.type !== 'String' || !linked) {
          problems.push(`${where}: @scope account-or-binding needs an optional String account_id with a relation to Account`);
        }
        break;
      case 'account-root':
        if (m.name !== 'Account' || accountId === undefined || !accountId.isId) {
          problems.push(`${where}: @scope account-root is the Account model, keyed by account_id`);
        }
        break;
      case 'binding':
        if (accountId !== undefined) problems.push(`${where}: @scope binding has no account_id column`);
        break;
      case 'chain': {
        const chainId = m.fields.find((f) => f.dbColumn === 'chain_id' && !f.isRelation);
        if (chainId === undefined || chainId.optional || chainId.type !== 'String' || relation !== undefined || accountId !== undefined) {
          problems.push(`${where}: @scope chain needs a required String chain_id and no relation to Account`);
        }
        break;
      }
      case 'infrastructure':
        if (relation !== undefined || accountId !== undefined) problems.push(`${where}: @scope infrastructure has no account`);
        break;
    }
  }
  return problems;
}
