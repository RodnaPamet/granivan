// OD-91: the migrator's credential is mounted into no service. Until the processes (0e)
// and the Compose files (7b) exist, what can be checked is that no file outside the
// database tools names the migrator or its secret file: a Compose file, a process
// configuration or a workflow that mounted it would. Step 7c changes this guard for
// deploy/secrets.yaml (packages/db/CLAUDE.md).
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const NAMES = /db-migrator-|\bmigrator_(paper|live)\b/;
const ALLOWED = [/^scripts\/db\//, /^packages\/db\//, /^prisma\/migrations\//, /^tests\//, /^docs\//, /(^|\/)CLAUDE\.md$/];

function problems(file: string, text: string): string[] {
  if (ALLOWED.some((a) => a.test(file))) return [];
  return NAMES.test(text) ? [`${file}: names the migrator or its secret file outside the database tools`] : [];
}

test('the repository', () => {
  const files = repoFiles();
  expect(files.flatMap((f) => problems(f, readRepoFile(f)))).toEqual([]);
});

test.each([
  ['deploy/compose.yaml', 'services:\n  worker:\n    secrets: [db-migrator-live]\n'],
  ['deploy/config/worker-paper.yaml', 'database:\n  role: migrator_paper\n'],
  ['.github/workflows/deploy.yml', 'run: cat "$SECRETS/db-migrator-paper"\n'],
])('a planted %s fails', (file, text) => {
  expect(problems(file, text)).toHaveLength(1);
});
