// T-LEAK-1 (Step 0e, spec 2.5.6; hardening H8): a planted value, put in a secret file, a
// configuration value or an environment variable, never appears in what a refused start
// writes. Each case runs runStart in-process and searches stdout and stderr.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderYaml, secretsDir, setPath, tempDir, validConfig, type SecretFile } from '../../../tests/helpers/runtime-config.ts';
import { runStart } from './start.ts';

const PLANTED = 'planted-0e-a7f3c9e1d5b2';
const args = (file: string) => ['--process', 'validator-review-paper', '--config', file];
const secret = (content: string, mode = '0400'): SecretFile => ({ name: 'db-validator_review-paper', mode, content });

async function output(text: string, files: readonly SecretFile[], env: Record<string, string> = {}): Promise<string> {
  const conf = tempDir('granivan-config-');
  const s = secretsDir(files);
  try {
    const file = path.join(conf.dir, 'c.yaml');
    writeFileSync(file, text);
    const lines: string[] = [];
    const outcome = await runStart({ kind: 'validator-review', argv: args(file), secretsRoot: s.dir, env, stdout: (l) => lines.push(l), stderr: (l) => lines.push(l) });
    expect(outcome.kind).toBe('refused');
    return lines.join('\n');
  } finally {
    conf.remove();
    s.remove();
  }
}

const base = () => validConfig('validator-review', 'paper');

test.each([
  ['a configuration value equal to a secret', () => output(renderYaml(setPath(base(), 'database.host', PLANTED)), [secret(PLANTED)])],
  ['a connection string', () => output(renderYaml(setPath(base(), 'database.host', `postgres://u:${PLANTED}@h/granivan_paper`)), [secret('planted-0e-other')])],
  ['bad YAML on the planted line', () => output(`${renderYaml(base())}extra: '${PLANTED}'\n`, [secret('planted-0e-other')])],
  ['a duplicate key holding it', () => output(`${renderYaml(base())}profile: "${PLANTED}"\n`, [secret('planted-0e-other')])],
  ['a secret with the wrong mode', () => output(renderYaml(base()), [secret(PLANTED, '0644')])],
  ['a secret with a trailing newline', () => output(renderYaml(base()), [secret(`${PLANTED}\n`)])],
  ['an unknown key holding it', () => output(renderYaml(setPath(base(), 'zz_extra', PLANTED)), [secret('planted-0e-other')])],
  ['an out-of-range value next to it', () => output(renderYaml(setPath(setPath(base(), 'database.application_name', PLANTED), 'database.pool_size', 99)), [secret('planted-0e-other')])],
  ['a PG* variable holding it', () => output(renderYaml(base()), [secret('planted-0e-other')], { PGPASSWORD: PLANTED })],
])('%s', async (_n, run) => {
  const out = await run();
  expect(out).toMatch(/^refused [A-Z_]+/);
  expect(out).not.toContain(PLANTED);
});
