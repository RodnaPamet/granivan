// G48: the Executor and the Validator take no work from a queue. From every production source
// git lists under services/executor/src, services/validator/src and services/validator-review/src,
// the transitive import closure reaches neither pg-boss nor apps/worker, and none of their
// package manifests lists either. The database half (no privilege on the queue tables) is
// tests/db/queue-privileges.test.ts. The images built in Step 7b may still hoist pg-boss into
// node_modules: DEFERRED-UNTIL: 2027-06-30 Step 7b proves the executor and validator images
// carry no pg-boss, and removes this marker.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { forbiddenReaches, manifestHits, ZONE_RULES } from './lib/zone-imports.ts';

const rule = ZONE_RULES[0] as (typeof ZONE_RULES)[number];
const sources = repoFiles().filter((f) => rule.roots.some((r) => f.startsWith(`${r}/`)) && /\.[cm]?[jt]s$/.test(f) && !/\.test\.[cm]?[jt]s$/.test(f));

test('the real order-path sources reach no queue', () => {
  expect(sources).toEqual(expect.arrayContaining(['services/executor/src/main.ts', 'services/validator/src/main.ts']));
  expect(forbiddenReaches(REPO_ROOT, sources, rule.forbidden)).toEqual([]);
});

test('the closure is followed through the workspace packages (runtime, core, db, ledger)', () => {
  // The validator's main imports @granivan/runtime; a planted queue import inside runtime is reached.
  const planted = path.join(REPO_ROOT, 'packages/runtime/src/index.ts');
  const read = (abs: string) => {
    if (abs === planted) return `${readRepoFile('packages/runtime/src/index.ts')}\nimport 'pg-boss';\n`;
    try {
      return readRepoFile(path.relative(REPO_ROOT, abs));
    } catch {
      return undefined;
    }
  };
  const hits = forbiddenReaches(REPO_ROOT, ['services/validator/src/main.ts'], rule.forbidden, read);
  expect(hits.map((h) => h.reached)).toContain('pg-boss');
});

test('no order-path manifest lists the queue', () => {
  const manifests = Object.fromEntries(['services/executor', 'services/validator', 'services/validator-review'].map((d) => [`${d}/package.json`, readRepoFile(`${d}/package.json`)]));
  expect(manifestHits(manifests, ['pg-boss', '@granivan/worker'])).toEqual([]);
  expect(manifestHits({ 'x/package.json': '{"dependencies":{"pg-boss":"12.41.0"}}' }, ['pg-boss'])).toEqual(['x/package.json: dependencies lists pg-boss']);
});

describe('planted imports under services/executor fail', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-g48-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const plantedFile = path.join(REPO_ROOT, 'services/executor/src/planted.ts');
  const readWith = (text: string) => (abs: string) => {
    if (abs === plantedFile) return text;
    try {
      return readRepoFile(path.relative(REPO_ROOT, abs));
    } catch {
      return undefined;
    }
  };
  test.each([
    ['a static import of pg-boss', "import { PgBoss } from 'pg-boss';\nexport const x = PgBoss;\n", 'pg-boss'],
    ['a dynamic import of pg-boss', "export const x = () => import('pg-boss');\n", 'pg-boss'],
    ['a require of pg-boss', "export const x = require('pg-boss');\n", 'pg-boss'],
    ['a relative import of the worker queue', "export * from '../../../apps/worker/src/queue/enqueue.ts';\n", '../../../apps/worker/src/queue/enqueue.ts'],
  ])('%s', (_n, text, reached) => {
    const hits = forbiddenReaches(REPO_ROOT, ['services/executor/src/planted.ts'], rule.forbidden, readWith(text));
    expect(hits.map((h) => h.reached)).toEqual([reached]);
  });
});
