// Step 0c, G33: the Prisma schema engine is a download like Node and uv: fetched from a
// commit the lockfile names, checked against hashes recorded in .github/toolchain/, and
// handed to Prisma before npm ci, so neither its install script nor its CLI downloads
// one checked only against the same host.
import { readRepoFile } from '../helpers/repo-files.ts';
import { parseWorkflow } from './lib/workflows.ts';
import { engineFetchProblems, lockedEnginesCommit } from './lib/prisma-tooling.ts';

const action = () => parseWorkflow(readRepoFile('.github/actions/setup/action.yml'));

test('the recorded commit is the lockfile\'s @prisma/engines-version, and both CI hashes are recorded', () => {
  const lock = JSON.parse(readRepoFile('package-lock.json')) as Record<string, unknown>;
  expect(readRepoFile('.github/toolchain/prisma-engines.commit').trim()).toBe(lockedEnginesCommit(lock));
  const sums = readRepoFile('.github/toolchain/prisma-schema-engine.sha256');
  for (const name of ['debian-openssl-3.0.x/schema-engine.gz', 'debian-openssl-3.0.x/schema-engine']) {
    expect(sums).toMatch(new RegExp(`^[0-9a-f]{64}  ${name.replace('.', '\\.')}$`, 'm'));
  }
});

test('the setup action fetches and checks the engine before npm ci', () => {
  expect(engineFetchProblems(action())).toEqual([]);
});

test('a lockfile with another engines version does not match', () => {
  const other = { packages: { 'node_modules/@prisma/engines-version': { version: `8.2.0-1.${'0'.repeat(40)}` } } };
  expect(lockedEnginesCommit(other)).toBe('0'.repeat(40));
  expect(readRepoFile('.github/toolchain/prisma-engines.commit').trim()).not.toBe(lockedEnginesCommit(other));
});

test('a planted action that runs npm ci before the fetch, or checks one hash, fails', () => {
  const doc = action() as { runs: { steps: Record<string, unknown>[] } };
  const steps = doc.runs.steps;
  const fetch = steps.findIndex((s) => String(s['run'] ?? '').includes('binaries.prisma.sh'));
  const ci = steps.findIndex((s) => /\bnpm ci\b/.test(String(s['run'] ?? '')));
  const swapped = [...steps];
  [swapped[fetch], swapped[ci]] = [swapped[ci] as Record<string, unknown>, swapped[fetch] as Record<string, unknown>];
  expect(engineFetchProblems({ runs: { steps: swapped } })).toEqual([expect.stringMatching(/fetched after npm ci/)]);
  const oneHash = steps.map((s, i) => (i === fetch ? { ...s, run: String(s['run']).replace(/sha256sum -c -\n(?![\s\S]*sha256sum)/, 'true\n') } : s));
  expect(engineFetchProblems({ runs: { steps: oneHash } })).toEqual([expect.stringMatching(/does not check both/)]);
  const noRefusal = steps.map((s, i) => (i === fetch ? { ...s, run: String(s['run']).replace(' BINARY_DOWNLOAD_VERSION', '') } : s));
  expect(engineFetchProblems({ runs: { steps: noRefusal } })).toEqual(['setup action: BINARY_DOWNLOAD_VERSION is not refused']);
});
