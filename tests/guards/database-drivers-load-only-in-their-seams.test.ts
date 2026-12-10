// Step 0c: Prisma is called only from packages/db's repositories, built only by its
// client factory; pg is loaded only by the database tools and the test harness; the
// migration runner only by the migrate command, the harness and tamper tests.
// Pattern from inflect-compliance tests/unit/no-direct-prisma.test.ts, read from git.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { driverSeamProblems, prismaOutsideRepositoryProblems } from './lib/prisma-tooling.ts';

const SOURCE = /\.(?:[cm]?[jt]s|tsx)$/;

test('the repository', () => {
  const files = repoFiles().filter((f) => SOURCE.test(f) && !f.startsWith('packages/db/src/generated/'));
  expect(files.flatMap((f) => driverSeamProblems(f, readRepoFile(f)))).toEqual([]);
  expect(files.flatMap((f) => prismaOutsideRepositoryProblems(f, readRepoFile(f)))).toEqual([]);
});

test.each([
  ['services/executor/src/x.ts', "import { PrismaClient } from '@prisma/client';", /loads @prisma\/client/],
  ['packages/db/src/repositories/x.ts', "import { PrismaPg } from '@prisma/adapter-pg';", /loads @prisma\/adapter-pg/],
  ['apps/worker/src/x.ts', "import { PrismaClient } from '../../../packages/db/src/generated/prisma/client.ts';", /loads the generated Prisma client/],
  ['services/validator/src/x.ts', "import pg from 'pg';", /loads pg/],
  ['tests/db/x.test.ts', "const pg = require('pg');", /loads pg/],
])('a planted import in %s fails', (file, text, message) => {
  const problems = driverSeamProblems(file, text);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toMatch(message);
});

test('a planted Prisma call outside a repository fails; a test file and the factory are not read', () => {
  expect(prismaOutsideRepositoryProblems('services/executor/src/x.ts', 'await tx.ownerCommand.findMany({})')).toHaveLength(1);
  expect(prismaOutsideRepositoryProblems('apps/worker/src/x.ts', 'await tx.$queryRaw`SELECT 1`')).toHaveLength(1);
  expect(prismaOutsideRepositoryProblems('packages/db/src/client.ts', 'prisma.$transaction(fn)')).toEqual([]);
  expect(prismaOutsideRepositoryProblems('tests/db/x.test.ts', 'tx.account.findMany()')).toEqual([]);
});

test('the ledger seam may call the tagged $queryRaw and $executeRaw, and nothing else of Prisma', () => {
  expect(prismaOutsideRepositoryProblems('packages/ledger/src/x.ts', 'await tx.$queryRaw`SELECT 1`; await tx.$executeRaw`SELECT 1`')).toEqual([]);
  expect(prismaOutsideRepositoryProblems('packages/ledger/src/x.ts', "await tx.$queryRawUnsafe('SELECT 1')")).toHaveLength(1);
  expect(prismaOutsideRepositoryProblems('packages/ledger/src/x.ts', 'await tx.account.findMany({ take: 1 })')).toHaveLength(1);
  expect(prismaOutsideRepositoryProblems('packages/ledger/src/x.ts', 'await prisma.$transaction(fn)')).toHaveLength(1);
  expect(prismaOutsideRepositoryProblems('packages/ledgerx/src/x.ts', 'await tx.$queryRaw`SELECT 1`')).toHaveLength(1);
});
