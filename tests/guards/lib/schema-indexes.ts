// Index coverage of the Prisma schema (Step 0c2, item 3; G37, D1). Adapted from
// inflect-compliance tests/guardrails/schema-index-coverage.test.ts, with tenantId
// becoming account_id.
//
// - Every table that carries account_id (or is tagged as belonging to an account) has an
//   index, unique or key whose first column is account_id: every query filters by it.
// - Every foreign key's columns lead an index, or follow account_id in one.
import type { SchemaModel } from '../../helpers/prisma-schema-models.ts';

const ACCOUNT_SCOPES = ['@scope account', '@scope account-or-binding', '@scope account-root'];

/** The column lists of every index, unique and key of a model, field-level ones included. */
export function indexColumnLists(m: SchemaModel): string[][] {
  const col = (name: string): string => m.fields.find((f) => f.name === name)?.dbColumn ?? name;
  return [
    ...m.indexes.map((i) => i.fields.map(col)),
    ...m.fields.filter((f) => f.isId || f.isUnique).map((f) => [f.dbColumn]),
  ];
}

/** Models that carry account_id, or are tagged as an account's, keyed by model name. */
export function accountModels(models: readonly SchemaModel[]): SchemaModel[] {
  return models.filter(
    (m) => m.fields.some((f) => !f.isRelation && f.dbColumn === 'account_id') || m.docTags.some((t) => ACCOUNT_SCOPES.includes(t)),
  );
}

/** Account models without an index led by account_id (a tagged model with no column is 0c's guard's). */
export function accountIndexOffenders(models: readonly SchemaModel[]): string[] {
  return accountModels(models)
    .filter((m) => m.fields.some((f) => !f.isRelation && f.dbColumn === 'account_id'))
    .filter((m) => !indexColumnLists(m).some((cols) => cols[0] === 'account_id'))
    .map((m) => m.name);
}

/** The foreign keys of the schema, keyed Model.relationField. */
export function foreignKeys(models: readonly SchemaModel[]): { key: string; model: SchemaModel; columns: string[] }[] {
  return models.flatMap((m) =>
    m.fields
      .filter((f) => f.isRelation && f.relationFields.length > 0)
      .map((f) => ({
        key: `${m.name}.${f.name}`,
        model: m,
        columns: f.relationFields.map((name) => m.fields.find((x) => x.name === name)?.dbColumn ?? name),
      })),
  );
}

const startsWith = (list: readonly string[], prefix: readonly string[]): boolean => prefix.every((c, i) => list[i] === c);

export function foreignKeyIndexOffenders(models: readonly SchemaModel[]): string[] {
  return foreignKeys(models)
    .filter(({ model, columns }) => {
      const lists = indexColumnLists(model);
      return !lists.some((cols) => startsWith(cols, columns) || (cols[0] === 'account_id' && startsWith(cols.slice(1), columns)));
    })
    .map((fk) => fk.key);
}
