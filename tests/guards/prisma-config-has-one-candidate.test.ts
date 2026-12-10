// Step 0c: prisma.config.ts is the only Prisma config candidate. Prisma 7.10 reads a
// prisma7.config.* (and .config/prisma*, and their index forms) first, so a second
// candidate would silently replace the one reviewed here.
import { repoFiles } from '../helpers/repo-files.ts';
import { configCandidateProblems } from './lib/prisma-tooling.ts';

test('the repository has prisma.config.ts and no other candidate', () => {
  const files = repoFiles();
  expect(files).toContain('prisma.config.ts');
  expect(configCandidateProblems(files)).toEqual([]);
});

test.each(['prisma7.config.ts', '.config/prisma/index.ts', '.config/prisma.ts', 'prisma.config/index.ts', 'prisma7.config.mjs'])(
  'a planted %s fails',
  (f) => {
    expect(configCandidateProblems(['prisma.config.ts', f])).toEqual([`${f}: a Prisma config candidate besides prisma.config.ts`]);
  },
);
