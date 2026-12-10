// The database's enums against the schema's, by name and member order (Prisma's diff
// ignores member order, so check-schema-drift.ts compares it itself).
import { enumOrderProblems, schemaEnums } from './prisma-enums.ts';

const SCHEMA = `
model X { id Int @id }

enum LegSide {
  BUY
  SELL  @map("sell")
  // a comment
  CLOSE
  @@map("leg_side")
}
`;

test('names and members are read with their database names, in order', () => {
  expect(schemaEnums(SCHEMA)).toEqual([{ name: 'leg_side', members: ['BUY', 'sell', 'CLOSE'] }]);
});

test('a reordered, missing or extra enum is a difference', () => {
  const schema = schemaEnums(SCHEMA);
  expect(enumOrderProblems([{ name: 'leg_side', members: ['BUY', 'sell', 'CLOSE'] }], schema)).toEqual([]);
  expect(enumOrderProblems([{ name: 'leg_side', members: ['sell', 'BUY', 'CLOSE'] }], schema)).toEqual([
    'leg_side: database [sell,BUY,CLOSE] schema [BUY,sell,CLOSE]',
  ]);
  expect(enumOrderProblems([], schema)).toEqual(['leg_side: in the schema only']);
  expect(enumOrderProblems([{ name: 'other', members: ['A'] }], [])).toEqual(['other: in the database only']);
});
