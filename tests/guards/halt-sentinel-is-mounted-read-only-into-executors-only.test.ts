// OD-07 and Step 1g item 8: the owner-control directory (the HALT sentinel and the signed
// command files) lives in a host directory mounted read-only into the executor only. No other
// service of any compose file mounts it, no mount of it is writable, and every executor service
// mounts it at the path its configuration names (`executor.owner_control_dir`). The files are
// read from git (G35); each planted breach turns the guard red.
import { parse } from 'yaml';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const TARGET = '/run/granivan/owner-control';

interface Mount {
  readonly target: string;
  readonly readOnly: boolean;
}

function mountsOf(volume: unknown): Mount | null {
  if (typeof volume === 'string') {
    const [, target, mode] = volume.split(':');
    return target === undefined ? null : { target, readOnly: mode === 'ro' };
  }
  if (typeof volume === 'object' && volume !== null) {
    const v = volume as { target?: unknown; read_only?: unknown };
    return typeof v.target === 'string' ? { target: v.target, readOnly: v.read_only === true } : null;
  }
  return null;
}

/** The problems of one compose file's text. */
export function sentinelProblems(file: string, text: string): string[] {
  const doc = parse(text) as { services?: Record<string, { volumes?: unknown[] }> } | null;
  const out: string[] = [];
  for (const [name, svc] of Object.entries(doc?.services ?? {})) {
    const mounts = (svc.volumes ?? []).map(mountsOf).filter((m): m is Mount => m !== null && m.target === TARGET);
    const executor = /^executor-(paper|live)$/.test(name);
    if (!executor && mounts.length > 0) out.push(`${file}: ${name} mounts the owner-control directory`);
    for (const m of mounts) if (!m.readOnly) out.push(`${file}: ${name} mounts the owner-control directory writable`);
    if (executor && mounts.length !== 1) out.push(`${file}: ${name} does not mount the owner-control directory once`);
  }
  return out;
}

const COMPOSE = repoFiles().filter((f) => /^deploy\/compose\.[a-z.-]+\.ya?ml$/.test(f));

test('the real compose files: read-only, executors only, and the configured path', () => {
  expect(COMPOSE).toEqual(expect.arrayContaining(['deploy/compose.dev.yml', 'deploy/compose.paper.yml']));
  expect(COMPOSE.flatMap((f) => sentinelProblems(f, readRepoFile(f)))).toEqual([]);
  expect(readRepoFile('deploy/compose.dev.yml')).toContain(`target: ${TARGET}, read_only: true`);
  for (const f of ['deploy/config/executor-paper.yaml', 'deploy/config/executor-live.yaml', 'deploy/config/dev/executor-paper.yaml']) {
    expect(readRepoFile(f)).toContain(`owner_control_dir: "${TARGET}"`);
  }
});

describe('each planted breach turns it red', () => {
  const dev = readRepoFile('deploy/compose.dev.yml');
  test.each([
    ['a writable mount', dev.replace(`target: ${TARGET}, read_only: true`, `target: ${TARGET}, read_only: false`), /writable/],
    ['a mount into another service', dev.replace('\nservices:\n', `\nservices:\n  worker-intruder:\n    volumes: ["./dev/owner-control:${TARGET}:ro"]\n`), /worker-intruder mounts the owner-control directory/],
    ['an executor without it', dev.replace(`      - { type: bind, source: ./dev/owner-control, target: ${TARGET}, read_only: true }\n`, ''), /does not mount/],
  ])('%s', (_name, text, want) => {
    expect(sentinelProblems('deploy/compose.dev.yml', dev)).toEqual([]);
    expect(text).not.toBe(dev);
    expect(sentinelProblems('deploy/compose.dev.yml', text).join('\n')).toMatch(want);
  });
});
