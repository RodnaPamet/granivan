// The worker reads no account, position or order from a broker service (Step 1c item 1;
// §3.5): its account, positions and working orders come from the reconciled records
// (licence OWN), and from a broker service it reads only market data. The population is
// every file git lists under apps/worker/ outside its tests: none may name a broker tool
// other than a market-data tool, and only the Observer's market-data client may import the
// broker MCP client. That client's declared tools are exactly the chain and the quotes, and
// a session over it calls nothing else.
import { BROKER_TOOL_TABLE } from '../../packages/core/schemas/broker-tools.ts';
import type { BrokerClient } from '../../packages/core/src/mcp/broker-client.ts';
import { OBSERVER_MARKET_DATA_TOOLS, marketDataSession } from '../../apps/worker/src/observer/market-data.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { devChain, devUnderlying } from '../helpers/cycle.ts';

export const MARKET_DATA_TOOLS = ['get_option_chain', 'get_quotes', 'get_market_hours'];
export const MARKET_DATA_CLIENT = 'apps/worker/src/observer/market-data.ts';
const FORBIDDEN = BROKER_TOOL_TABLE.map((t) => t.name as string).filter((n) => !MARKET_DATA_TOOLS.includes(n));
const IMPORTS_BROKER_CLIENT = /mcp\/broker-client(\.ts)?['"]|mcp\/json-rpc(\.ts)?['"]|mcp\/tcp(\.ts)?['"]/;

export function workerProblems(files: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const [file, text] of files) {
    for (const tool of FORBIDDEN) if (new RegExp(`\\b${tool}\\b`).test(text)) out.push(`${file}: names the broker tool ${tool}`);
    if (IMPORTS_BROKER_CLIENT.test(text) && file !== MARKET_DATA_CLIENT) out.push(`${file}: imports the broker MCP client`);
  }
  return out;
}

function population(): Map<string, string> {
  const files = repoFiles().filter((f) => f.startsWith('apps/worker/') && /\.(ts|js|mjs|json|ya?ml)$/.test(f) && !f.endsWith('.test.ts') && !f.startsWith('apps/worker/tests/'));
  return new Map(files.map((f) => [f, readRepoFile(f)]));
}

test('the repository: no worker file names an account, position or order tool, and one file holds the client', () => {
  const files = population();
  expect(files.has(MARKET_DATA_CLIENT)).toBe(true);
  expect(files.size).toBeGreaterThan(15);
  expect(FORBIDDEN).toEqual(expect.arrayContaining(['get_account', 'get_positions', 'get_open_orders', 'place_order']));
  expect(workerProblems(files)).toEqual([]);
});

test("the client declares the chain and the quotes only, and a session over it calls nothing else", async () => {
  expect([...OBSERVER_MARKET_DATA_TOOLS]).toEqual(['get_option_chain', 'get_quotes']);
  const called: string[] = [];
  const client = {
    call: (name: string) => {
      called.push(name);
      const value = name === 'get_option_chain' ? devChain('2026-12-18') : { broker: 'alpaca', as_of: '2026-12-14T15:00:00.000000Z', option_quotes: [], underlying_quotes: [devUnderlying()] };
      return Promise.resolve({ ok: true, value });
    },
    close: () => Promise.resolve(),
  } as unknown as BrokerClient;
  const s = marketDataSession(client);
  await s.chain('SPY', '2026-12-18');
  await s.underlying('SPY');
  await s.close();
  expect(called).toEqual(['get_option_chain', 'get_quotes']);
});

describe('planted failures', () => {
  test('a worker file that reads positions, or another file that imports the client, is reported', () => {
    const planted = new Map([
      ['apps/worker/src/observer/positions.ts', "await client.call('get_positions', {});"],
      ['apps/worker/src/analyzer/orders.ts', "import { BrokerClient } from '@granivan/core/src/mcp/broker-client.ts';"],
      [MARKET_DATA_CLIENT, "import { BrokerClient } from '@granivan/core/src/mcp/broker-client.ts'; client.call('get_quotes', {});"],
    ]);
    expect(workerProblems(planted)).toEqual([
      'apps/worker/src/observer/positions.ts: names the broker tool get_positions',
      'apps/worker/src/analyzer/orders.ts: imports the broker MCP client',
    ]);
  });
});
