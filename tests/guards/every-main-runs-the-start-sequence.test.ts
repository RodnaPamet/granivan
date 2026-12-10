// G31: every order-path main runs the start sequence. Each main git lists
// (apps/*/src/main.ts and services/*/src/main.ts, desk's excepted: it has no live name)
// is spawned with its live process name and a configuration file that does not exist; it
// must exit 64 with the LIVE_NOT_ENABLED refusal and print no started line. Desk's main is
// proved by its start test. A behavioural check, not a text match on the source (G36).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { repoFiles, REPO_ROOT } from '../helpers/repo-files.ts';
import { mainRefusalProblem } from './lib/live-start-refusal.ts';

jest.setTimeout(60_000);

const mains = repoFiles().filter((f) => /^(apps|services)\/[^/]+\/src\/main\.ts$/.test(f) && !f.startsWith('apps/desk/'));
const liveName = (f: string) => `${(f.split('/')[1] as string)}-live`;

test('the population: the four order-path mains', () => {
  expect(mains.sort()).toEqual(['apps/worker/src/main.ts', 'services/executor/src/main.ts', 'services/validator-review/src/main.ts', 'services/validator/src/main.ts']);
});

test.each(mains)('%s refuses LIVE_NOT_ENABLED with 64', async (main) => {
  expect(await mainRefusalProblem(path.join(REPO_ROOT, main), liveName(main), 10_000)).toBeNull();
});

test('a planted main that serves without the start sequence is reported', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-planted-main-'));
  try {
    const main = path.join(dir, 'main.mjs');
    writeFileSync(main, "import { createServer } from 'node:http';\ncreateServer(() => {}).listen(0, '127.0.0.1');\n");
    expect(await mainRefusalProblem(main, 'worker-live', 1500)).toBe(`${path.relative(REPO_ROOT, main)}: did not exit within 1500 ms`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
