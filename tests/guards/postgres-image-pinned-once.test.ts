// Step 0c, item 1: Postgres is pinned exactly, by digest, in one file, and every
// workflow's Postgres service names that reference.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { parseWorkflow } from './lib/workflows.ts';
import { pinnedReference, postgresServiceProblems } from './lib/postgres-image.ts';

const REF = pinnedReference(readRepoFile('deploy/postgres/Dockerfile'));
const DIGEST = '@sha256:' + 'a'.repeat(64);
const wf = (services: string) => parseWorkflow(`jobs:\n  test-ts:\n    runs-on: ubuntu-24.04\n    services:\n${services}`);

test('the pinned reference is PostgreSQL 18.7 by digest', () => {
  expect(REF).toBe('postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328');
});

test('the repository: every Postgres service names it, and test-ts and test-py have one', () => {
  const files = repoFiles().filter((f) => /^\.github\/workflows\/.*\.ya?ml$/.test(f));
  expect(files.flatMap((f) => postgresServiceProblems(f, parseWorkflow(readRepoFile(f)), REF))).toEqual([]);
  const ci = parseWorkflow(readRepoFile('.github/workflows/ci.yml')) as { jobs: Record<string, { services?: { postgres?: { image?: string } } }> };
  expect([ci.jobs['test-ts']?.services?.postgres?.image, ci.jobs['test-py']?.services?.postgres?.image]).toEqual([REF, REF]);
});

test.each([
  ['a tag without a digest', '      postgres:\n        image: postgres:18.7\n'],
  ['another digest', `      db:\n        image: postgres:18.7${DIGEST}\n`],
  ['a registry path', `      pg:\n        image: docker.io/library/postgres:18.6${DIGEST}\n`],
])('a planted service with %s fails', (_label, services) => {
  expect(postgresServiceProblems('ci.yml', wf(services), REF)).toHaveLength(1);
});

test('another kind of service is not read', () => {
  expect(postgresServiceProblems('ci.yml', wf(`      redis:\n        image: redis:7${DIGEST}\n      postgres:\n        image: ${REF}\n`), REF)).toEqual([]);
});

test('a Dockerfile without a digest is refused', () => {
  expect(postgresServiceProblems('ci.yml', wf(''), pinnedReference('FROM postgres:18.7\n'))).toEqual([
    'deploy/postgres/Dockerfile: no single FROM pinned by digest',
  ]);
});
