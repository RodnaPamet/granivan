// OD-91: the migrator's credential is mounted into no service. No registry entry declares
// a db-migrator-* secret, and no value of any deploy/config file (read through the strict
// parser) names it or a migrator role. Compose files arrive in Step 7b, which extends this.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PROCESSES, type OrderPathProcess, type ProcessEntry } from '../../packages/core/src/process-registry.ts';
import { parseStrictYaml, type YamlMap } from '../../packages/runtime/src/config/strict-yaml.ts';
import { REPO_ROOT, repoFiles } from '../helpers/repo-files.ts';
import { migratorProblems } from './lib/process-secret-declarations.ts';

const configFiles = repoFiles().filter((f) => f.startsWith('deploy/config/') && f.endsWith('.yaml'));
const configs: Record<string, YamlMap> = Object.fromEntries(configFiles.map((f) => [f, parseStrictYaml(readFileSync(path.join(REPO_ROOT, f), 'latin1'), path.basename(f))]));

test('the registry and every deploy/config file', () => {
  // One file per registry process, and one per dev-stack process (Step 1a2: desk and the paper ones).
  const devStack = Object.values(PROCESSES).filter((e) => !e.orderPath || e.binding === 'paper').length;
  expect(configFiles).toHaveLength(Object.keys(PROCESSES).length + devStack);
  expect(migratorProblems(PROCESSES, configs)).toEqual([]);
});

test('a planted registry entry declaring the migrator secret is reported', () => {
  const w = PROCESSES['worker-paper'] as OrderPathProcess;
  const planted = { ...PROCESSES, 'worker-paper': { ...w, secrets: [...w.secrets, { name: 'db-migrator-paper', kind: 'db-password', policy: 'start-required', binding: 'paper' }] } } as Record<string, ProcessEntry>;
  expect(migratorProblems(planted, {})).toEqual(['worker-paper declares the migrator secret db-migrator-paper']);
});

test.each([
  ['a secret path', 'ledger:\n  spool_root: "/run/secrets/db-migrator-live"\n', 'deploy/config/x.yaml: ledger.spool_root names the migrator'],
  ['a role name', 'database:\n  application_name: "migrator_paper"\n', 'deploy/config/x.yaml: database.application_name names the migrator'],
])('a planted configuration value naming %s is reported', (_n, text, problem) => {
  expect(migratorProblems({}, { 'deploy/config/x.yaml': parseStrictYaml(text, 'x.yaml') })).toEqual([problem]);
});
