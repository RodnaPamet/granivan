// G28 (Step 1e item 7, §6.4.4): the hard-caps stub signer's private key stays with the
// operator. It is drawn and read only by the host-console CLI (apps/console), from a file the
// operator names, outside every repository; it reaches no container, no environment
// variable and no configuration file. Only its public half is declared and mounted.
//
// Three checks over the real repository, each with a planted failure:
// - the files that hand anything to a container or a process (every file git lists under
//   deploy/, the workflows and the Makefile) never name a hard-caps private, signing or
//   secret key, and a compose file names the hard caps only as the public half
//   (`hard-caps-public-key-<binding>`) or the signed file (`hard-caps-<binding>.json`);
// - the process registry declares no hard-caps secret but the public half, and only for an
//   Executor;
// - the console's source reads no environment variable (lint bans process.env in apps/*/src;
//   this check holds that the console stays inside that scope).
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { PROCESSES, type ProcessEntry } from '../../packages/core/src/process-registry.ts';

const PRIVATE = /hard[-_ ]?caps[-_ ]?(signing|private|secret)[-_ ]?key/i;
const HARD_CAPS = /hard[-_]caps[-_a-z0-9.]*/gi;
const ALLOWED_IN_COMPOSE = /^hard-caps-public-key-(paper|live)$|^hard-caps-(paper|live)\.json$|^hard-caps\/?$/i;
const HANDED_ON = /^(deploy\/|\.github\/workflows\/|Makefile$)/;
const COMPOSE = /^deploy\/compose[^/]*\.ya?ml$/;

export function fileProblems(files: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const [file, text] of files) {
    text.split('\n').forEach((line, i) => {
      if (PRIVATE.test(line)) out.push(`${file}:${String(i + 1)} names the hard-caps private key`);
      if (COMPOSE.test(file)) {
        for (const m of line.match(HARD_CAPS) ?? []) if (!ALLOWED_IN_COMPOSE.test(m)) out.push(`${file}:${String(i + 1)} hands ${m} to a container`);
      }
    });
  }
  return out;
}

export function registryProblems(processes: Readonly<Record<string, ProcessEntry>>): string[] {
  const out: string[] = [];
  for (const [name, entry] of Object.entries(processes)) {
    if (entry.orderPath !== true) continue;
    for (const s of entry.secrets) {
      const hardCaps = s.kind.startsWith('hard-caps') || /hard[-_]caps/i.test(s.name);
      if (!hardCaps) continue;
      if (s.kind !== 'hard-caps-public-key' || s.name !== `hard-caps-public-key-${s.binding}`) out.push(`${name} declares ${s.name} (${s.kind}): only the public half is declared`);
      else if (entry.kind !== 'executor') out.push(`${name} declares ${s.name}: only an Executor holds the public half`);
    }
  }
  return out;
}

const ENV_READ = /process\s*\.\s*env|process\s*\[\s*['"]env['"]\s*\]|Deno\.env|import\.meta\.env/;

export function consoleProblems(files: ReadonlyMap<string, string>): string[] {
  return [...files].filter(([f, t]) => f.startsWith('apps/console/src/') && !f.endsWith('.test.ts') && ENV_READ.test(t)).map(([f]) => `${f} reads the environment`);
}

const population = (keep: (f: string) => boolean) => new Map(repoFiles().filter(keep).map((f) => [f, readRepoFile(f)]));

describe('the repository', () => {
  test('no file handed to a container or a process names the private key', () => {
    const files = population((f) => HANDED_ON.test(f));
    expect([...files.keys()].filter((f) => COMPOSE.test(f)).length).toBeGreaterThanOrEqual(2);
    expect([...files.keys()].some((f) => f.startsWith('deploy/config/executor-'))).toBe(true);
    expect(fileProblems(files)).toEqual([]);
  });

  test('the registry declares the public half only, for the Executors only', () => {
    const declared = Object.values(PROCESSES).flatMap((e) => (e.orderPath === true ? e.secrets.filter((s) => s.kind === 'hard-caps-public-key').map((s) => s.name) : []));
    expect(declared.sort()).toEqual(['hard-caps-public-key-live', 'hard-caps-public-key-paper']);
    expect(registryProblems(PROCESSES)).toEqual([]);
  });

  test('the console reads no environment variable', () => {
    const files = population((f) => f.startsWith('apps/console/src/'));
    expect(files.size).toBeGreaterThanOrEqual(2);
    expect(consoleProblems(files)).toEqual([]);
  });
});

describe('planted failures', () => {
  test('a compose mount, a secret or an environment variable naming the private key', () => {
    const planted = new Map([
      ['deploy/compose.paper.yml', 'volumes:\n  - /home/op/hard-caps-signing-key-paper:/run/secrets/k:ro\n'],
      ['deploy/config/executor-paper.yaml', 'hard_caps_private_key: "/run/secrets/k"\n'],
      ['.github/workflows/ci.yml', 'env:\n  HARD_CAPS_SECRET_KEY: x\n'],
    ]);
    expect(fileProblems(planted)).toEqual([
      'deploy/compose.paper.yml:2 names the hard-caps private key',
      'deploy/compose.paper.yml:2 hands hard-caps-signing-key-paper to a container',
      'deploy/config/executor-paper.yaml:1 names the hard-caps private key',
      '.github/workflows/ci.yml:2 names the hard-caps private key',
    ]);
  });

  test('a compose file handing over any other hard-caps file', () => {
    expect(fileProblems(new Map([['deploy/compose.dev.yml', '  - ./hard-caps-operator.pem:/run/x\n']]))).toEqual(['deploy/compose.dev.yml:1 hands hard-caps-operator.pem to a container']);
    // The signed file and its directory are what the Executor reads: allowed.
    expect(fileProblems(new Map([['deploy/compose.dev.yml', '  - ./hard-caps-paper.json:/etc/granivan/hard-caps/hard-caps-paper.json:ro\n']]))).toEqual([]);
  });

  test('a registry entry declaring a private kind, or the public half on another process', () => {
    const executor = PROCESSES['executor-paper'] as ProcessEntry & { orderPath: true };
    const validator = PROCESSES['validator-paper'] as ProcessEntry & { orderPath: true };
    const planted = {
      'executor-paper': { ...executor, secrets: [...executor.secrets, { name: 'hard-caps-signing-key-paper', kind: 'signing-key' as const, policy: 'start-required' as const, binding: 'paper' as const }] },
      'validator-paper': { ...validator, secrets: [...validator.secrets, { name: 'hard-caps-public-key-paper', kind: 'hard-caps-public-key' as const, policy: 'checked-if-present' as const, binding: 'paper' as const }] },
    };
    expect(registryProblems(planted)).toEqual([
      'executor-paper declares hard-caps-signing-key-paper (signing-key): only the public half is declared',
      'validator-paper declares hard-caps-public-key-paper: only an Executor holds the public half',
    ]);
  });

  test('a console source that reads the environment', () => {
    expect(consoleProblems(new Map([['apps/console/src/key.ts', "const k = process.env['HARD_CAPS_KEY'];"]]))).toEqual(['apps/console/src/key.ts reads the environment']);
    expect(consoleProblems(new Map([['apps/console/src/key.ts', "const k = readFileSync(path);"]]))).toEqual([]);
  });
});
