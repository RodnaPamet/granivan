// Step 0c2, item 2: a migration only ever appends an enum member. Reordering (ADD VALUE
// … BEFORE/AFTER), renaming a member, renaming or dropping the type, or building enum DDL
// at run time fails; and the members the migrations build equal the Prisma schema's, in
// order. PostgreSQL cannot reorder or remove an enum value without dropping the type,
// and Prisma's diff ignores member order, so this is checked here and again against the
// database (scripts/db/check-schema-drift.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { schemaEnums } from '../../scripts/db/lib/prisma-enums.ts';
import { enumSchemaProblems, replayEnums, type MigrationText } from './lib/migration-statements.ts';

const fixture = (name: string): MigrationText => ({ name, sql: readFileSync(join(REPO_ROOT, 'tests/fixtures/migration-statements', name), 'utf8') });

test('the repository: the migrations append only, and match the schema', () => {
  const files = repoFiles()
    .filter((f) => /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(f))
    .map((f) => ({ name: f, sql: readRepoFile(f) }));
  expect(files.length).toBeGreaterThan(0);
  const replay = replayEnums(files);
  expect(replay.statements).toBeGreaterThan(files.length);
  expect(replay.problems).toEqual([]);
  const schema = repoFiles()
    .filter((f) => /^prisma\/schema\/[^/]+\.prisma$/.test(f))
    .flatMap((f) => schemaEnums(readRepoFile(f)));
  expect(enumSchemaProblems(replay.enums, schema)).toEqual([]);
});

test('appending, IF NOT EXISTS and another schema\'s enum are read correctly', () => {
  const r = replayEnums([fixture('enum-base.sql')]);
  expect(r.problems).toEqual([]);
  expect(r.enums).toEqual([{ name: 'leg_side', members: ['BUY', 'SELL', 'CLOSE'] }]);
});

test.each([
  ['enum-reordered.sql', /ENUM_INSERTED_OUT_OF_ORDER leg_side 'OPEN'/],
  ['enum-renamed-value.sql', /ENUM_VALUE_RENAMED leg_side/],
  ['enum-dropped.sql', /ENUM_TYPE_DROPPED leg_side/],
  ['enum-dynamic.sql', /ENUM_DDL_UNREADABLE/],
])('a planted %s fails', (name, message) => {
  const r = replayEnums([fixture('enum-base.sql'), fixture(name)]);
  expect(r.problems).toEqual([expect.stringMatching(message)]);
});

test('members that differ from the schema, in order or in set, fail', () => {
  const replayed = [{ name: 'leg_side', members: ['BUY', 'SELL', 'CLOSE'] }];
  expect(enumSchemaProblems(replayed, schemaEnums('enum LegSide {\n  BUY\n  SELL\n  CLOSE\n  @@map("leg_side")\n}\n'))).toEqual([]);
  expect(enumSchemaProblems(replayed, schemaEnums('enum LegSide {\n  SELL\n  BUY\n  CLOSE\n  @@map("leg_side")\n}\n'))).toHaveLength(1);
  expect(enumSchemaProblems(replayed, [])).toEqual(['enum leg_side: in the migrations, not in the schema']);
});
