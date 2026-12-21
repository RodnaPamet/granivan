// Step 1b0 item 1 (Step 5a items 2 and 3; G28, G41): every IB Gateway service in a compose
// file under deploy/ runs one binding's username with IBKR's order precautions on, and is
// reachable only on its private network:
// - TRADING_MODE is the binding of the service's name, never "both";
// - BYPASS_WARNING is not set, and no key or value names bypassOrderPrecautions;
// - no port is published (no `ports`, no host network);
// - the password is a _FILE secret, never a variable;
// - the image is pinned by the digest deploy/ibgw/image.yaml records.
// No other service may publish a port in the paper compose file either. The population is
// every deploy/compose*.y(a)ml git lists; comments are not read (YAML values only).
import { parse } from 'yaml';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const GATEWAY = /^ibgw-(paper|live)$/;

type Doc = { services?: Record<string, Record<string, unknown>> };

function environment(service: Record<string, unknown>): Map<string, string> {
  const env = service.environment;
  const out = new Map<string, string>();
  if (Array.isArray(env)) {
    for (const item of env as unknown[]) {
      const [k, ...v] = String(item).split('=');
      out.set(k ?? '', v.join('='));
    }
  } else if (env !== null && typeof env === 'object') {
    for (const [k, v] of Object.entries(env as Record<string, unknown>)) out.set(k, v === null ? '' : String(v));
  }
  return out;
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => [k, ...strings(v)]);
  return value === undefined || value === null ? [] : [String(value)];
}

export function gatewayProblems(file: string, text: string, digest: string): string[] {
  const out: string[] = [];
  const doc = parse(text) as Doc | null;
  for (const [name, service] of Object.entries(doc?.services ?? {})) {
    if (service.ports !== undefined) out.push(`${file}: ${name} publishes a port`);
    if (service.network_mode === 'host') out.push(`${file}: ${name} runs on the host network`);
    const binding = GATEWAY.exec(name)?.[1];
    if (binding === undefined) continue;
    const env = environment(service);
    if (env.get('TRADING_MODE') !== binding) out.push(`${file}: ${name} has TRADING_MODE ${JSON.stringify(env.get('TRADING_MODE') ?? null)}, not ${binding}`);
    if (env.has('BYPASS_WARNING')) out.push(`${file}: ${name} sets BYPASS_WARNING`);
    if (strings(service).some((s) => /bypassorderprecautions/i.test(s))) out.push(`${file}: ${name} names bypassOrderPrecautions`);
    for (const k of env.keys()) if (/PASSWORD$/.test(k)) out.push(`${file}: ${name} sets ${k} as a variable, not a _FILE secret`);
    if (env.get('TWS_PASSWORD_FILE')?.startsWith('/run/secrets/') !== true) out.push(`${file}: ${name} reads its password from no secret file`);
    if (service.image !== `ghcr.io/gnzsnz/ib-gateway@${digest}`) out.push(`${file}: ${name} is not the image deploy/ibgw/image.yaml pins by digest`);
  }
  return out;
}

const DIGEST = (parse(readRepoFile('deploy/ibgw/image.yaml')) as { digest: string }).digest;
const population = repoFiles().filter((f) => /^deploy\/compose[^/]*\.ya?ml$/.test(f));

test('the repository: every gateway keeps precautions on, runs its own binding and publishes no port', () => {
  expect(population).toContain('deploy/compose.paper.yml');
  expect(DIGEST).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(population.flatMap((f) => gatewayProblems(f, readRepoFile(f), DIGEST))).toEqual([]);
});

test('the paper compose file holds ibgw-paper and no live gateway', () => {
  const doc = parse(readRepoFile('deploy/compose.paper.yml')) as Doc;
  const names = Object.keys(doc.services ?? {});
  expect(names).toContain('ibgw-paper');
  expect(names.filter((n) => /live|ibgw-read/.test(n))).toEqual([]);
});

describe('planted failures', () => {
  const base = readRepoFile('deploy/compose.paper.yml');
  const plant = (from: string, to: string) => {
    expect(base).toContain(from);
    return gatewayProblems('deploy/compose.planted.yml', base.replace(from, to), DIGEST);
  };

  test.each([
    ['TRADING_MODE=both', '      TRADING_MODE: paper\n', '      TRADING_MODE: both\n', 'has TRADING_MODE "both", not paper'],
    ['BYPASS_WARNING', '      TRADING_MODE: paper\n', '      TRADING_MODE: paper\n      BYPASS_WARNING: "yes"\n', 'sets BYPASS_WARNING'],
    ['bypassOrderPrecautions', '      TRADING_MODE: paper\n', '      TRADING_MODE: paper\n      IBC_EXTRA: "BypassOrderPrecautions=yes"\n', 'names bypassOrderPrecautions'],
    ['a published port', '    init: true\n', '    init: true\n    ports: ["4004:4004"]\n', 'ibgw-paper publishes a port'],
    ['the host network', '    init: true\n', '    init: true\n    network_mode: host\n', 'runs on the host network'],
    ['a password variable', '      TRADING_MODE: paper\n', '      TRADING_MODE: paper\n      TWS_PASSWORD: x\n', 'sets TWS_PASSWORD as a variable'],
    ['an image by tag', 'ghcr.io/gnzsnz/ib-gateway@sha256:', 'ghcr.io/gnzsnz/ib-gateway:latest#', 'is not the image deploy/ibgw/image.yaml pins by digest'],
  ])('%s is reported', (_n, from, to, problem) => {
    const problems = plant(from, to);
    expect(problems.some((p) => p.includes(problem))).toBe(true);
  });

  test('a port published by the read service is reported too', () => {
    const problems = plant('    read_only: true\n', '    read_only: true\n    ports: ["7421:7421"]\n');
    expect(problems).toEqual(['deploy/compose.planted.yml: ibkr-read-paper publishes a port']);
  });
});
