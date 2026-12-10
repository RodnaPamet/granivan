// Step 0c: the Prisma CLI's three outbound channels stay shut. CHECKPOINT_DISABLE stops
// the checkpoint and the init activation; only --no-hints stops the generate-time skills
// offer and survey, so every `prisma generate` carries it.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { parseWorkflow } from './lib/workflows.ts';
import { generateWithoutNoHints, telemetryEnvProblems } from './lib/prisma-tooling.ts';

test('every prisma generate in a package script, workflow or action carries --no-hints', () => {
  const files = repoFiles().filter((f) => /(^|\/)package\.json$|^\.github\/.*\.ya?ml$|(^|\/)CLAUDE\.md$/.test(f));
  expect(files.flatMap((f) => generateWithoutNoHints(f, readRepoFile(f)))).toEqual([]);
  expect(readRepoFile('package.json')).toMatch(/"db:generate": "CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1 prisma generate --no-hints"/);
});

test('the setup action sets the switches before any Prisma command', () => {
  expect(telemetryEnvProblems(parseWorkflow(readRepoFile('.github/actions/setup/action.yml')))).toEqual([]);
});

test('a planted prisma generate without --no-hints, and an action without the switches, fail', () => {
  expect(generateWithoutNoHints('package.json', '"gen": "prisma generate"')).toEqual(['package.json: "prisma generate" without --no-hints']);
  expect(generateWithoutNoHints('package.json', '"gen": "prisma generate --no-hints && x"')).toEqual([]);
  expect(telemetryEnvProblems({ runs: { steps: [{ run: 'npm ci' }, { run: 'npx prisma generate --no-hints' }] } })).toEqual([
    'setup action: CHECKPOINT_DISABLE and PRISMA_HIDE_UPDATE_MESSAGE are not set',
  ]);
});
