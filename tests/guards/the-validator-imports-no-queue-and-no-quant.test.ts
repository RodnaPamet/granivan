// G14 and G48 for the Validator (Step 1d Hardening): it recomputes maximum loss, quantity and
// price in its own TypeScript and never calls py/quant, and it takes no work from a queue.
// From every production source git lists under services/validator/src, the transitive import
// closure reaches no queue client (pg-boss, the worker) and no part of py/quant or of the
// worker's quant client; and no such source names quant's call (its function name, its
// request or response bodies, its package). The queue half for every order-path service is
// order-path-takes-no-queue.test.ts; this guard holds the Validator's own reading of both.
import path from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { forbiddenReaches } from './lib/zone-imports.ts';

const FORBIDDEN = ['pg-boss', '@granivan/worker', 'apps/worker/', 'py/quant/', 'granivan_quant'];
const NAMES_QUANT = /QUANT_SKELETON_FUNCTION|QuantSkeletonRe(quest|sponse)|skeleton\.analyze|granivan_quant|py\/quant|quant-client|httpQuant/;

const sources = repoFiles().filter((f) => f.startsWith('services/validator/src/') && /\.[cm]?[jt]s$/.test(f) && !/\.test\.[cm]?[jt]s$/.test(f));

export function quantNamers(files: ReadonlyMap<string, string>): string[] {
  return [...files].filter(([, text]) => NAMES_QUANT.test(text)).map(([f]) => f);
}

const readWith = (planted: string, text: string) => (abs: string) => {
  if (abs === path.join(REPO_ROOT, planted)) return text;
  try {
    return readRepoFile(path.relative(REPO_ROOT, abs));
  } catch {
    return undefined;
  }
};

test('the repository: the Validator reaches no queue and no quant, and names no quant call', () => {
  expect(sources).toEqual(expect.arrayContaining(['services/validator/src/main.ts', 'services/validator/src/evaluate.ts', 'services/validator/src/arithmetic.ts']));
  expect(forbiddenReaches(REPO_ROOT, sources, FORBIDDEN)).toEqual([]);
  expect(quantNamers(new Map(sources.map((f) => [f, readRepoFile(f)])))).toEqual([]);
  expect(readRepoFile('services/validator/package.json')).not.toMatch(/pg-boss|@granivan\/worker|quant/);
});

test.each([
  ['the worker quant client', "export { httpQuant } from '../../../apps/worker/src/analyzer/quant-client.ts';\n", '../../../apps/worker/src/analyzer/quant-client.ts'],
  ['a queue client', "export const q = () => import('pg-boss');\n", 'pg-boss'],
  ['the worker package', "export * from '@granivan/worker';\n", '@granivan/worker'],
])('a planted import of %s under services/validator/src fails', (_n, text, reached) => {
  const planted = 'services/validator/src/planted.ts';
  const hits = forbiddenReaches(REPO_ROOT, [planted], FORBIDDEN, readWith(planted, text));
  expect(hits.map((h) => h.reached)).toEqual([reached]);
});

test('a planted source that names quant fails', () => {
  const planted = new Map([['services/validator/src/planted.ts', "const body = { function: 'skeleton.analyze' };\n"]]);
  expect(quantNamers(planted)).toEqual(['services/validator/src/planted.ts']);
});
