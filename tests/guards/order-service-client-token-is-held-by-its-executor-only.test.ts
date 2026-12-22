// Step 1b2 item 2 (§3.2, §3.5; G28): the token ibkr-orders accepts from its one client,
// `ibkr-orders-client-token-<binding>`, is declared by two processes of a binding and no
// others: ibkr-orders-<binding> (py/core broker_services.py) and executor-<binding>
// (packages/core/src/process-registry.ts). In every compose file under deploy/ it is
// mounted only into those two services. The start sequence of every other process refuses
// to read an undeclared secret (SECRET_NOT_IN_ZONE), so a process in another zone cannot
// read the token; py/broker_ibkr/tests/test_orders_main.py proves that for ibkr-read and
// alpaca-read.
import { parse } from 'yaml';
import { PROCESSES, declaredSecrets } from '../../packages/core/src/process-registry.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { pythonBrokerServices } from './lib/live-start-refusal.ts';

const TOKEN = /^ibkr-orders-client-token-(paper|live)$/;
const NAMES_TOKEN = /ibkr-orders-client-token/;

export interface Holder {
  readonly process: string;
  readonly secrets: readonly string[];
}

/** The processes allowed a binding's token: the order service and the Executor. */
function allowed(process: string, binding: string): boolean {
  return process === `ibkr-orders-${binding}` || process === `executor-${binding}`;
}

/** Every declaration of a token-like name by a process that may not hold it, and every
 *  binding whose token is not declared by both of its holders. */
export function declarationProblems(holders: readonly Holder[]): string[] {
  const out: string[] = [];
  for (const h of holders) {
    for (const s of h.secrets) {
      if (!NAMES_TOKEN.test(s)) continue;
      const binding = TOKEN.exec(s)?.[1];
      if (binding === undefined) out.push(`${h.process}: ${s} is not a binding's client token`);
      else if (!allowed(h.process, binding)) out.push(`${h.process}: declares ${s}, which only ibkr-orders-${binding} and executor-${binding} may hold`);
    }
  }
  for (const binding of ['paper', 'live']) {
    for (const p of [`ibkr-orders-${binding}`, `executor-${binding}`]) {
      const h = holders.find((x) => x.process === p);
      if (h === undefined || !h.secrets.includes(`ibkr-orders-client-token-${binding}`)) out.push(`${p}: does not declare ibkr-orders-client-token-${binding}`);
    }
  }
  return out;
}

type Compose = { services?: Record<string, { secrets?: unknown[] }>; secrets?: Record<string, unknown> };

function secretNames(list: unknown[] | undefined): string[] {
  return (list ?? []).map((s) => (typeof s === 'string' ? s : String((s as { source?: unknown }).source ?? '')));
}

/** Every service of a compose file that mounts a client token it may not hold. */
export function composeProblems(file: string, text: string): string[] {
  const doc = parse(text) as Compose | null;
  const out: string[] = [];
  for (const [name, service] of Object.entries(doc?.services ?? {})) {
    for (const s of secretNames(service.secrets)) {
      if (!NAMES_TOKEN.test(s)) continue;
      const binding = TOKEN.exec(s)?.[1];
      if (binding === undefined || !allowed(name, binding)) out.push(`${file}: ${name} mounts ${s}`);
    }
  }
  return out;
}

function tsHolders(): Holder[] {
  return Object.values(PROCESSES).map((p) => ({ process: p.name, secrets: declaredSecrets(p).map((d) => d.name) }));
}

const COMPOSE = repoFiles().filter((f) => /^deploy\/.*compose[^/]*\.ya?ml$/.test(f));

test('the repository: the token is declared by ibkr-orders and the Executor of its binding only', async () => {
  const py = (await pythonBrokerServices()).map((s) => ({ process: s.name, secrets: s.secrets }));
  expect(py.map((s) => s.process)).toContain('ibkr-orders-paper');
  expect(declarationProblems([...tsHolders(), ...py])).toEqual([]);
}, 120_000);

test('the repository: every compose file mounts the token into the order service or the Executor only', () => {
  expect(COMPOSE).toContain('deploy/compose.paper.yml');
  expect(COMPOSE.flatMap((f) => composeProblems(f, readRepoFile(f)))).toEqual([]);
  const paper = parse(readRepoFile('deploy/compose.paper.yml')) as Compose;
  expect(secretNames(paper.services?.['ibkr-orders-paper']?.secrets)).toContain('ibkr-orders-client-token-paper');
});

describe('planted failures', () => {
  const holders = (): Holder[] => [
    ...tsHolders(),
    { process: 'ibkr-orders-paper', secrets: ['ibkr-account-id-paper', 'ibkr-orders-client-token-paper'] },
    { process: 'ibkr-orders-live', secrets: ['ibkr-account-id-live', 'ibkr-orders-client-token-live'] },
  ];

  test('the declarations as built are clean', () => {
    expect(declarationProblems(holders())).toEqual([]);
  });

  test('another process declaring the token is reported', () => {
    const planted = holders().map((h) => (h.process === 'worker-paper' ? { ...h, secrets: [...h.secrets, 'ibkr-orders-client-token-paper'] } : h));
    expect(declarationProblems(planted)).toEqual(['worker-paper: declares ibkr-orders-client-token-paper, which only ibkr-orders-paper and executor-paper may hold']);
  });

  test("ibkr-read declaring it, or the Executor declaring the other binding's, is reported", () => {
    const planted = [
      ...holders().map((h) => (h.process === 'executor-paper' ? { ...h, secrets: [...h.secrets, 'ibkr-orders-client-token-live'] } : h)),
      { process: 'ibkr-read-paper', secrets: ['ibkr-orders-client-token-paper'] },
    ];
    expect(declarationProblems(planted)).toEqual([
      'executor-paper: declares ibkr-orders-client-token-live, which only ibkr-orders-live and executor-live may hold',
      'ibkr-read-paper: declares ibkr-orders-client-token-paper, which only ibkr-orders-paper and executor-paper may hold',
    ]);
  });

  test('a holder that stops declaring it is reported', () => {
    const planted = holders().filter((h) => h.process !== 'ibkr-orders-paper');
    expect(declarationProblems(planted)).toEqual(['ibkr-orders-paper: does not declare ibkr-orders-client-token-paper']);
  });

  test('the token mounted into the gateway or the read service is reported', () => {
    const base = readRepoFile('deploy/compose.paper.yml');
    const from = '    secrets: [ibkr-password-paper]\n';
    expect(base).toContain(from);
    const planted = base.replace(from, '    secrets: [ibkr-password-paper, ibkr-orders-client-token-paper]\n').replace('    secrets: [ibkr-account-id-paper]\n', '    secrets:\n      - source: ibkr-account-id-paper\n      - source: ibkr-orders-client-token-paper\n');
    expect(composeProblems('deploy/compose.planted.yml', planted)).toEqual([
      'deploy/compose.planted.yml: ibgw-paper mounts ibkr-orders-client-token-paper',
      'deploy/compose.planted.yml: ibkr-read-paper mounts ibkr-orders-client-token-paper',
    ]);
  });
});
