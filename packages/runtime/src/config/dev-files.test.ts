// Step 1a2: the dev stack's configuration files. Every paper-binding process of the registry
// and desk has one, deploy/config/dev/<process>.yaml; each passes the checker with profile dev
// and --dev, names the replay clock, and is refused without --dev (G12). No other file is in
// that directory.
import { lookupProcess, PROCESSES, type ProcessEntry } from '@granivan/core';
import { readRepoFile, repoFiles } from '../../../../tests/helpers/repo-files.ts';
import { checkProcessConfig } from './check.ts';

const devNames = Object.values(PROCESSES)
  .filter((e) => !e.orderPath || e.binding === 'paper')
  .map((e) => e.name)
  .sort();
const noSecrets = { names: [], stats: new Map(), contents: new Map() };

const check = (name: string, dev: boolean) =>
  checkProcessConfig(
    { entry: lookupProcess(name) as ProcessEntry, file: `${name}.yaml`, text: readRepoFile(`deploy/config/dev/${name}.yaml`), dev, secretsRoot: '/run/secrets', secrets: noSecrets },
    { skipSecrets: true },
  );

test('one dev file per paper process and desk, and nothing else', () => {
  const files = repoFiles()
    .filter((f) => f.startsWith('deploy/config/dev/'))
    .sort();
  expect(files).toEqual(devNames.map((n) => `deploy/config/dev/${n}.yaml`));
});

test.each(devNames)('%s: profile dev with --dev passes and names the replay clock', (name) => {
  const config = check(name, true);
  expect(config.profile).toBe('dev');
  expect(config.devReplayClock).toEqual({ host: 'replay-clock', port: 7300, pollIntervalMs: 1000, timeoutMs: 2000 });
});

test.each(devNames)('%s: without --dev it is refused', (name) => {
  expect(() => check(name, false)).toThrow(expect.objectContaining({ code: 'CONFIG_REFUSED' }) as Error);
});
