// T-LIVE-1 (Step 0e, spec 3.3; G31, OD-90): the validator-live main refuses LIVE_NOT_ENABLED
// with status 64, before it reads any file: with a configuration file that does not
// exist, and with the committed deploy/config/validator-live.yaml. No secret and no
// database is needed.
import path from 'node:path';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { spawnMain } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(30_000);

test.each(['/nonexistent/c.yaml', path.join(REPO_ROOT, 'deploy/config/validator-live.yaml')])('validator-live with --config %s exits 64', async (config) => {
  const s = spawnMain('validator', 'validator-live', config);
  const exit = await s.exited;
  expect(exit).toEqual({ code: 64, signal: null });
  expect(s.stderr()).toBe('refused LIVE_NOT_ENABLED: validator-live cannot start until Step 7d\n');
  expect(s.stdout()).toBe('');
});
