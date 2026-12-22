// G28 (Step 1d item 6): the ticket signing key is readable only inside its validator signer.
// The process registry already lets only validator-<binding> declare it
// (tests/guards/signing-key-declared-only-by-signers.test.ts); this guard holds the places a
// declared file is handed to a container:
// - every compose file under deploy/ (git lists the population): a service mounts the dev
//   secrets volume only at its own directory, proc/<its name>, or at a subpath declared
//   below; only the two one-shot setup tools mount the whole volume, and they start no
//   other service's code. A compose `secrets:` entry that names a ticket signing key is
//   given only to the validator of that key's binding;
// - the dev stack's setup (scripts/dev/setup-stack.ts) copies the signing key into
//   validator-paper's directory and no other.
import { parse } from 'yaml';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { DEV_PROCESSES, devKeyFiles } from '../../scripts/dev/setup-stack.ts';
import type { ProcessEntry } from '../../packages/core/src/process-registry.ts';

const SECRETS_VOLUME = 'secrets';
/** The one-shot tools that write the volume: secrets-init draws the passwords, db-setup the rest. */
const WHOLE_VOLUME_TOOLS = new Set(['secrets-init', 'db-setup']);
/**
 * Subpaths other than proc/<service>, by service: the cycle check runs as the worker; the
 * replay console (Step 1f) reads only the copy of validator_paper's database password the
 * setup puts in console/, never validator-paper's own directory (which holds the signing key).
 */
const OTHER_SUBPATHS: Readonly<Record<string, string>> = { postgres: 'postgres', cycle: 'proc/worker-paper', replay: 'console' };
const SIGNING_KEY = /^ticket-signing-key-(paper|live)$/;

type Service = Record<string, unknown>;
type Doc = { services?: Record<string, Service>; secrets?: Record<string, { file?: string }> };

interface Mount {
  readonly source: string;
  readonly subpath: string | null;
}

function mounts(service: Service): Mount[] {
  const vols = Array.isArray(service['volumes']) ? (service['volumes'] as unknown[]) : [];
  return vols.flatMap((v): Mount[] => {
    if (typeof v === 'string') return [{ source: v.split(':')[0] ?? '', subpath: null }];
    if (v !== null && typeof v === 'object') {
      const o = v as { source?: unknown; volume?: { subpath?: unknown } };
      return [{ source: String(o.source ?? ''), subpath: typeof o.volume?.subpath === 'string' ? o.volume.subpath : null }];
    }
    return [];
  });
}

function secretNames(service: Service): string[] {
  const s = service['secrets'];
  if (!Array.isArray(s)) return [];
  return (s as unknown[]).map((x) => (typeof x === 'string' ? x : String((x as { source?: unknown }).source ?? '')));
}

/** Every way a compose file hands a ticket signing key to the wrong container. */
export function composeProblems(file: string, text: string): string[] {
  const out: string[] = [];
  const doc = (parse(text, { merge: true }) ?? {}) as Doc;
  const topSecrets = doc.secrets ?? {};
  const signingSecrets = new Map<string, string>();
  for (const [name, def] of Object.entries(topSecrets)) {
    const m = SIGNING_KEY.exec(name) ?? SIGNING_KEY.exec(String(def?.file ?? '').split('/').pop() ?? '');
    if (m !== null) signingSecrets.set(name, `validator-${m[1] ?? ''}`);
  }
  for (const [name, service] of Object.entries(doc.services ?? {})) {
    for (const m of mounts(service)) {
      if (m.source !== SECRETS_VOLUME) continue;
      if (m.subpath === null) {
        if (!WHOLE_VOLUME_TOOLS.has(name)) out.push(`${file}: ${name} mounts the whole secrets volume`);
      } else if (m.subpath !== `proc/${name}` && OTHER_SUBPATHS[name] !== m.subpath) {
        out.push(`${file}: ${name} mounts ${m.subpath} of the secrets volume, not its own`);
      }
    }
    for (const s of secretNames(service)) {
      const owner = signingSecrets.get(s);
      if (owner !== undefined && owner !== name) out.push(`${file}: ${name} is given the signing key secret ${s}`);
    }
  }
  return out;
}

/** The dev setup's copy: the signing key lands only in validator-paper's directory. */
export function setupProblems(processes: readonly ProcessEntry[], keyFiles: (e: ProcessEntry) => string[]): string[] {
  const out: string[] = [];
  const holders = processes.filter((e) => keyFiles(e).some((n) => SIGNING_KEY.test(n))).map((e) => e.name);
  for (const h of holders) if (h !== 'validator-paper') out.push(`the dev setup copies the signing key to ${h}`);
  if (!holders.includes('validator-paper')) out.push('the dev setup copies the signing key to no validator');
  return out;
}

const COMPOSE = /^deploy\/compose[^/]*\.ya?ml$/;

test('the repository: every compose file and the dev setup', () => {
  const files = repoFiles().filter((f) => COMPOSE.test(f));
  expect(files).toEqual(expect.arrayContaining(['deploy/compose.dev.yml', 'deploy/compose.paper.yml']));
  expect(files.flatMap((f) => composeProblems(f, readRepoFile(f)))).toEqual([]);
  expect(setupProblems(DEV_PROCESSES, devKeyFiles)).toEqual([]);
});

test("the dev compose file mounts validator-paper's own directory into validator-paper only", () => {
  const doc = parse(readRepoFile('deploy/compose.dev.yml'), { merge: true }) as Doc;
  const into = Object.entries(doc.services ?? {})
    .filter(([, s]) => mounts(s).some((m) => m.source === SECRETS_VOLUME && m.subpath === 'proc/validator-paper'))
    .map(([n]) => n);
  expect(into).toEqual(['validator-paper']);
});

describe('planted failures', () => {
  const dev = `
volumes:
  secrets: {}
services:
  db-setup:
    volumes: [secrets:/secrets]
  validator-paper:
    volumes:
      - { type: volume, source: secrets, target: /run/secrets, read_only: true, volume: { subpath: proc/validator-paper } }
`;

  test('the planted base is clean', () => {
    expect(composeProblems('planted.yml', dev)).toEqual([]);
  });

  test("another service mounting validator-paper's directory is reported", () => {
    const planted = `${dev}  executor-paper:
    volumes:
      - { type: volume, source: secrets, target: /run/secrets, read_only: true, volume: { subpath: proc/validator-paper } }
`;
    expect(composeProblems('planted.yml', planted)).toEqual(['planted.yml: executor-paper mounts proc/validator-paper of the secrets volume, not its own']);
  });

  test('a long-running service mounting the whole volume is reported', () => {
    expect(composeProblems('planted.yml', `${dev}  desk:\n    volumes: [secrets:/run/secrets]\n`)).toEqual(['planted.yml: desk mounts the whole secrets volume']);
  });

  test('a compose secret holding the signing key given to another service is reported', () => {
    const planted = `secrets:
  key:
    file: /run/secrets/ticket-signing-key-paper
services:
  validator-paper:
    secrets: [key]
  executor-paper:
    secrets: [key]
`;
    expect(composeProblems('planted.yml', planted)).toEqual(['planted.yml: executor-paper is given the signing key secret key']);
  });

  test('a dev setup that copies the signing key to the executor is reported', () => {
    const leaky = (e: ProcessEntry) => (e.name === 'executor-paper' ? ['ticket-signing-key-paper'] : devKeyFiles(e));
    expect(setupProblems(DEV_PROCESSES, leaky)).toEqual(['the dev setup copies the signing key to executor-paper']);
    expect(setupProblems(DEV_PROCESSES, () => [])).toEqual(['the dev setup copies the signing key to no validator']);
  });
});
