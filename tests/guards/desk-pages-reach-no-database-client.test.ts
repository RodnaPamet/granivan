// G44 (Step 1h item 5): no apps/desk page, server component or layout imports the database
// client or a repository, directly or through anything it imports. From every production
// source git lists under apps/desk/src/pages, the transitive import closure (resolved with the
// TypeScript compiler API, tests/guards/lib/zone-imports.ts) reaches no database package, no
// Prisma, no pg, and none of the desk's own API, connections or server. The lint rule
// local/desk-pages-import-no-database holds the direct imports; this holds the closure.
import path from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { forbiddenReaches } from './lib/zone-imports.ts';

const FORBIDDEN = [
  '@granivan/db',
  '@granivan/runtime',
  '@granivan/ledger',
  '@prisma/client',
  '.prisma',
  'pg',
  'packages/db/',
  'packages/runtime/',
  'packages/ledger/',
  'apps/desk/src/api/',
  'apps/desk/src/connections.ts',
  'apps/desk/src/server.ts',
];

const pages = repoFiles().filter((f) => f.startsWith('apps/desk/src/pages/') && /\.[cm]?[jt]s$/.test(f) && !/\.test\.[cm]?[jt]s$/.test(f));

const readWith = (planted: string, text: string) => (abs: string) => {
  if (abs === path.join(REPO_ROOT, planted)) return text;
  try {
    return readRepoFile(path.relative(REPO_ROOT, abs));
  } catch {
    return undefined;
  }
};

test('the repository: every desk page reaches no database client, repository or API module', () => {
  expect(pages).toEqual(expect.arrayContaining(['apps/desk/src/pages/pages.ts', 'apps/desk/src/pages/layout.ts', 'apps/desk/src/pages/figure.ts']));
  expect(forbiddenReaches(REPO_ROOT, pages, FORBIDDEN)).toEqual([]);
});

test.each([
  ['the database package', "export { DeskViewRepository } from '@granivan/db';\n", '@granivan/db'],
  ['a repository by path', "export * from '../../../../packages/db/src/repositories/desk-view.ts';\n", '../../../../packages/db/src/repositories/desk-view.ts'],
  ['the runtime', "export const r = () => import('@granivan/runtime');\n", '@granivan/runtime'],
  ['the desk API', "export { createDeskApi } from '../api/router.ts';\n", '../api/router.ts'],
  ['the desk connections', "export { readFrom } from '../connections.ts';\n", '../connections.ts'],
])('a planted page that imports %s fails', (_n, text, reached) => {
  const planted = 'apps/desk/src/pages/planted.ts';
  const hits = forbiddenReaches(REPO_ROOT, [planted], FORBIDDEN, readWith(planted, text));
  expect(hits.map((h) => h.reached)).toContain(reached);
});

test('a planted page that reaches the database through a helper it imports fails', () => {
  const helper = 'apps/desk/src/pages/helper-planted.ts';
  const page = 'apps/desk/src/pages/planted.ts';
  const read = (abs: string) => {
    if (abs === path.join(REPO_ROOT, page)) return "export { h } from './helper-planted.ts';\n";
    if (abs === path.join(REPO_ROOT, helper)) return "import { DeskViewRepository } from '@granivan/db';\nexport const h = DeskViewRepository;\n";
    try {
      return readRepoFile(path.relative(REPO_ROOT, abs));
    } catch {
      return undefined;
    }
  };
  const hits = forbiddenReaches(REPO_ROOT, [page], FORBIDDEN, read);
  expect(hits.map((h) => [h.via, h.reached])).toEqual([[helper, '@granivan/db']]);
});
