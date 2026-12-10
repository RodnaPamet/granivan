// G1 in the database (Step 0c, item 7): money, price and quantity are bigint minor units;
// numeric only for rates and IV; no float type anywhere. Its own word set: the 0b
// schema rule's includes `rate` and `iv`, which are numeric here on purpose.
import type { SchemaModel } from '../../helpers/prisma-schema-models.ts';

export const DB_MONEY_NAME_WORDS: readonly string[] = [
  'amount', 'price', 'qty', 'quantity', 'notional', 'premium', 'cost', 'fee', 'pnl', 'balance',
  'value', 'cash', 'strike', 'margin', 'commission', 'size',
];

/** snake_case and camelCase words, lower case. */
export function nameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export const isMoneyName = (name: string): boolean => nameWords(name).some((w) => DB_MONEY_NAME_WORDS.includes(w));

const FLOAT_NATIVE = new Set(['Real', 'DoublePrecision', 'Money']);
const DECIMAL_NATIVE = new Set(['Decimal', 'Numeric']);
const NARROW_INT_NATIVE = new Set(['Integer', 'SmallInt']);

export function dbMoneyColumnProblems(models: readonly SchemaModel[]): string[] {
  const problems: string[] = [];
  for (const m of models) {
    for (const f of m.fields) {
      if (f.isRelation) continue;
      const where = `${m.file} ${m.name}.${f.name} (${f.dbColumn})`;
      if (f.type === 'Float' || (f.nativeType !== null && FLOAT_NATIVE.has(f.nativeType))) {
        problems.push(`${where}: a float or money column; money is bigint minor units, rates are numeric (G1)`);
        continue;
      }
      if (!isMoneyName(f.dbColumn)) continue;
      if (f.type === 'Decimal' || (f.nativeType !== null && DECIMAL_NATIVE.has(f.nativeType))) {
        problems.push(`${where}: a numeric money, price or quantity column; use BigInt minor units (G1)`);
      } else if (f.type === 'Int' || (f.nativeType !== null && NARROW_INT_NATIVE.has(f.nativeType))) {
        problems.push(`${where}: an integer narrower than bigint for money, price or quantity (G1)`);
      }
    }
  }
  return problems;
}
