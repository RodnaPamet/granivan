// G1, Step 0c item 7: no float column anywhere, and no numeric or narrow integer column
// whose name marks it as money, price or quantity. tests/db/schema-hygiene.test.ts
// checks the database catalog too, so raw SQL in a migration cannot slip one past.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { parseSchemaModels, repoSchemaModels } from '../helpers/prisma-schema-models.ts';
import { dbMoneyColumnProblems, isMoneyName } from './lib/db-money-columns.ts';

const planted = (name: string) =>
  parseSchemaModels(readFileSync(join(REPO_ROOT, 'tests/fixtures/prisma-schema', name), 'utf8'), name);

test('the repository schema passes', () => {
  expect(dbMoneyColumnProblems(repoSchemaModels())).toEqual([]);
});

test.each([
  ['float-column.prisma', /a float or money column/],
  ['numeric-price.prisma', /a numeric money, price or quantity column/],
  ['integer-quantity.prisma', /narrower than bigint/],
])('a planted %s fails', (file, message) => {
  const problems = dbMoneyColumnProblems(planted(file));
  expect(problems).toHaveLength(1);
  expect(problems[0]).toMatch(message);
});

test('a numeric rate and a bigint money column pass', () => {
  expect(dbMoneyColumnProblems(planted('numeric-rate.prisma'))).toEqual([]);
});

test('names are split on underscores and camel case', () => {
  expect(isMoneyName('limit_price')).toBe(true);
  expect(isMoneyName('limitPrice')).toBe(true);
  expect(isMoneyName('iv_rate')).toBe(false);
  expect(isMoneyName('pricing_note')).toBe(false);
});
