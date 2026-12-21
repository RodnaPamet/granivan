// G29, G41 (Step 1b item 5): the per-zone egress allowlists under deploy/egress/ (the file
// format Step 7b's proxy reads: one block per service, each entry an exact host:443 pair)
// hold no live host in a paper service's block, and no entry is a wildcard, a suffix, a
// path or another port. The population is every deploy/egress/*.yaml git lists.
import { parse } from 'yaml';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

/** Hosts that only a live binding's process may reach. */
export const LIVE_HOSTS = ['api.alpaca.markets', 'stream.data.alpaca.markets', 'broker-api.alpaca.markets'];
const ENTRY = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+:443$/;
const SERVICE = /^[a-z][a-z0-9-]*-(paper|live)$/;

export function egressProblems(file: string, text: string): string[] {
  const out: string[] = [];
  const doc: unknown = parse(text);
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return [`${file}: not a mapping of service blocks`];
  for (const [service, block] of Object.entries(doc as Record<string, unknown>)) {
    if (!SERVICE.test(service)) out.push(`${file}: ${service} is not a <service>-<binding> name`);
    if (!Array.isArray(block)) {
      out.push(`${file}: ${service} is not a list of host:443 entries`);
      continue;
    }
    for (const entry of block as unknown[]) {
      if (typeof entry !== 'string' || !ENTRY.test(entry)) {
        out.push(`${file}: ${service} holds ${JSON.stringify(entry)}, not an exact host:443`);
        continue;
      }
      const host = entry.slice(0, -':443'.length);
      if (service.endsWith('-paper') && LIVE_HOSTS.includes(host)) out.push(`${file}: the paper service ${service} may reach the live host ${host}`);
    }
  }
  return out;
}

const population = repoFiles().filter((f) => /^deploy\/egress\/[^/]+\.ya?ml$/.test(f));

test('the repository', () => {
  expect(population).toContain('deploy/egress/venue.yaml');
  expect(population.flatMap((f) => egressProblems(f, readRepoFile(f)))).toEqual([]);
});

test('the venue zone gives alpaca-read-paper the data host and the paper trading host only', () => {
  const doc = parse(readRepoFile('deploy/egress/venue.yaml')) as Record<string, string[]>;
  expect(doc['alpaca-read-paper']).toEqual(['data.alpaca.markets:443', 'paper-api.alpaca.markets:443']);
  expect(doc['alpaca-read-live']).toEqual([]);
});

test.each([
  ['the live trading host in a paper block', 'alpaca-read-paper:\n  - "api.alpaca.markets:443"\n', 'the paper service alpaca-read-paper may reach the live host api.alpaca.markets'],
  ['a wildcard', 'alpaca-read-paper:\n  - "*.alpaca.markets:443"\n', 'not an exact host:443'],
  ['another port', 'alpaca-read-paper:\n  - "data.alpaca.markets:80"\n', 'not an exact host:443'],
  ['a URL', 'alpaca-read-paper:\n  - "https://data.alpaca.markets"\n', 'not an exact host:443'],
  ['a block that is not a list', 'alpaca-read-paper: "data.alpaca.markets:443"\n', 'not a list of host:443 entries'],
  ['a service without its binding', 'alpaca-read:\n  - "data.alpaca.markets:443"\n', 'not a <service>-<binding> name'],
])('a planted %s is reported', (_n, text, problem) => {
  const problems = egressProblems('deploy/egress/planted.yaml', text);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(problem);
});

test('a live block may name a live host', () => {
  expect(egressProblems('deploy/egress/planted.yaml', 'alpaca-read-live:\n  - "api.alpaca.markets:443"\n')).toEqual([]);
});
