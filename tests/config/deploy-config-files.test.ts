// T-CFG-5 (Step 0e, spec 2.4.1): every committed deploy/config file passes the checker,
// with a prepared temporary secrets root, and there is one per registry process. None is a
// dev profile and none binds the probe to port 0. The live files are checked here, not
// started: the loader does not read the brake. The dev stack's files, deploy/config/dev/
// (Step 1a2), are checked with --dev by packages/runtime/src/config/dev-files.test.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PROCESSES, type ProcessEntry } from '../../packages/core/src/index.ts';
import { checkProcessConfig } from '../../packages/runtime/src/config/check.ts';
import { readSecretsSnapshot } from '../../packages/runtime/src/config/read.ts';
import { repoFiles, REPO_ROOT } from '../helpers/repo-files.ts';
import { secretsDir } from '../helpers/runtime-config.ts';

const files = repoFiles().filter((f) => /^deploy\/config\/[^/]+\.yaml$/.test(f));

test('one file per registry process, and no other', () => {
  expect(files.map((f) => path.basename(f, '.yaml')).sort()).toEqual(Object.keys(PROCESSES).sort());
});

test.each(files)('%s passes the checker', (file) => {
  const entry = PROCESSES[path.basename(file, '.yaml')] as ProcessEntry;
  const required = (entry.orderPath ? entry.secrets : [entry.connections.paper]).filter((d) => d.policy === 'start-required');
  const s = secretsDir(required.map((d) => ({ name: d.name, mode: '0400', content: `planted-0e-pw-${d.name}` })));
  try {
    const config = checkProcessConfig({ entry, file: path.basename(file), text: readFileSync(path.join(REPO_ROOT, file), 'latin1'), dev: false, secretsRoot: s.dir, secrets: readSecretsSnapshot(s.dir, entry) });
    expect(config.profile).not.toBe('dev');
    expect(config.probe.port).not.toBe(0);
    if (entry.orderPath) {
      expect(config.kind === 'order-path' && config.binding).toBe(entry.binding);
      expect(config.profile).toBe(entry.binding);
    }
  } finally {
    s.remove();
  }
});
