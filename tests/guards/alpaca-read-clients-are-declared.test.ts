// Step 1b item 5 (§3.5, OD-97, OD-98): alpaca-read has exactly the MCP clients declared
// here, and no model tool is one of them. Its clients are the worker's Observer, reading the
// chain and quotes (it stands in for the collector until Step 2a; Step 1c builds it), and
// the worker's market-hours read (Step 1g0). Neither the Validator nor the Executor reads
// it (OD-97), and nothing in a model slot or in validator-review may (G4, G20).
//
// The population is every source, configuration and data file git lists outside docs/. A
// file that names the service (`alpaca-read`, `alpaca_read` or its package
// `granivan_broker_alpaca`) is either a declared client file or a declared non-client with
// its reason; any other file is an undeclared client and fails. A declared client must be
// a worker client that calls only the market-data tools, and none of its files may sit in a
// model-tool location.
import { repoFiles, readRepoFile } from '../helpers/repo-files.ts';

export interface ReadServiceClient {
  readonly name: string;
  readonly process: string;
  readonly tools: readonly string[];
  readonly step: string;
  readonly files: readonly string[];
}

/** alpaca-read's MCP clients. A new client is a reviewed change to this list. */
export const ALPACA_READ_CLIENTS: readonly ReadServiceClient[] = [
  {
    name: 'observer-chain-and-quotes',
    process: 'worker',
    tools: ['get_option_chain', 'get_quotes'],
    step: '1c',
    // market-data.ts is the client; the snapshot and the cycle read its answers.
    files: ['apps/worker/src/observer/market-data.ts', 'apps/worker/src/observer/snapshot.ts', 'apps/worker/src/queue/jobs/skeleton-cycle.ts'],
  },
  {
    name: 'worker-market-hours',
    process: 'worker',
    tools: ['get_market_hours'],
    step: '1g0',
    // market-data.ts holds the read (tcpMarketHours, its own connection); the daily calendar check uses it.
    files: ['apps/worker/src/observer/market-data.ts', 'apps/worker/src/queue/jobs/calendar-check.ts'],
  },
];

/** Files (or directories, ending in /) that name alpaca-read without being a client of it. */
export const NOT_CLIENTS: Readonly<Record<string, string>> = {
  'py/broker_alpaca/': 'the service itself, its tests and its cassettes',
  'py/core/src/granivan_core/broker_services.py': 'its start registry (name, binding, secrets)',
  'py/core/tests/test_broker_services.py': 'the start registry tests',
  'py/core/src/granivan_core/mcp/broker.py': 'names it in the comment on MARKET_DATA_TOOLS',
  'py/core/src/granivan_core/testing/broker_contract.py': 'the contract suite, which its own tests run in process',
  'py/broker_fake/': 'the fake broker, which stands in for it and names it in comments',
  'py/broker_ibkr/tests/test_orders_main.py': "proves alpaca-read's zone cannot read ibkr-orders' client token",
  'tests/guards/ibkr-orders-clients-are-declared.test.ts': "names this guard among ibkr-orders' non-clients",
  'tests/py/no_retry.py': "the G7 rule over py/broker_*, which names alpaca-read's rest.py",
  'tests/py/test_python_broker_path_never_retries.py': "the G7 rule's tests, which name alpaca-read's rest.py",
  'tests/guards/order-service-client-token-is-held-by-its-executor-only.test.ts': "names alpaca-read as a zone that cannot read ibkr-orders' client token",
  'deploy/egress/venue.yaml': 'its egress allowlist block',
  'packages/core/schemas/snapshot.ts': "the Snapshot schema, whose market fields are alpaca-read's records as delivered",
  'py/quant/src/granivan_quant/testing.py': "py/quant's test snapshots, built in alpaca-read's record shape",
  'tests/helpers/cycle.ts': "the cycle's test inputs, built in alpaca-read's answer shape",
  'tests/py/test_alpaca_read_reaches_only_market_data_and_the_account.py': 'the guard over its reach',
  'tests/guards/alpaca-read-clients-are-declared.test.ts': 'this guard',
  'tests/guards/every-live-process-refuses.test.ts': 'starts the live entry and expects LIVE_NOT_ENABLED',
  'tests/guards/paper-egress-allowlists-hold-no-live-host.test.ts': 'the guard over its allowlist block',
};

export const MARKET_DATA_TOOLS = ['get_option_chain', 'get_quotes', 'get_market_hours'];
const CLIENT_PROCESSES = new Set(['worker']);
// Where a model's tools live (G46's model slots) and the processes that may not read it.
const MODEL_TOOL_LOCATIONS = ['apps/worker/src/model-slots/', 'services/validator-review/', 'services/validator/', 'services/executor/'];
const NAMES_THE_SERVICE = /alpaca[-_]read|granivan_broker_alpaca/i;
const SCANNED = /(\.(ts|tsx|mts|cts|js|mjs|cjs|py|ya?ml|json|toml|sh)|Dockerfile|Makefile)$/;

const covered = (file: string, prefix: string) => (prefix.endsWith('/') ? file.startsWith(prefix) : file === prefix);

export function clientProblems(files: ReadonlyMap<string, string>, clients: readonly ReadServiceClient[], notClients: Readonly<Record<string, string>>): string[] {
  const out: string[] = [];
  const clientFiles = new Set(clients.flatMap((c) => c.files));
  for (const c of clients) {
    if (!CLIENT_PROCESSES.has(c.process)) out.push(`${c.name}: ${c.process} may not read alpaca-read`);
    for (const t of c.tools) if (!MARKET_DATA_TOOLS.includes(t)) out.push(`${c.name}: ${t} is not a market-data tool`);
    for (const f of c.files) {
      if (MODEL_TOOL_LOCATIONS.some((m) => f.startsWith(m))) out.push(`${c.name}: ${f} is a model tool or an order-path process`);
      if (!files.has(f)) out.push(`${c.name}: ${f} is not in the repository`);
    }
  }
  for (const [file, text] of files) {
    if (!NAMES_THE_SERVICE.test(text)) continue;
    if (MODEL_TOOL_LOCATIONS.some((m) => file.startsWith(m))) {
      out.push(`${file}: a model tool or an order-path process names alpaca-read`);
      continue;
    }
    if (clientFiles.has(file) || Object.keys(notClients).some((p) => covered(file, p))) continue;
    out.push(`${file}: names alpaca-read but is not a declared client`);
  }
  return out;
}

function population(): Map<string, string> {
  const files = repoFiles().filter((f) => !f.startsWith('docs/') && SCANNED.test(f));
  return new Map(files.map((f) => [f, readRepoFile(f)]));
}

test('the repository: every file that names alpaca-read is declared, and no model tool does', () => {
  const files = population();
  expect(files.size).toBeGreaterThan(500);
  expect([...files.keys()].filter((f) => NAMES_THE_SERVICE.test(files.get(f) ?? '')).length).toBeGreaterThan(5);
  expect(clientProblems(files, ALPACA_READ_CLIENTS, NOT_CLIENTS)).toEqual([]);
});

test('the declared clients are the Observer and the market-hours read of the worker', () => {
  expect(ALPACA_READ_CLIENTS.map((c) => [c.name, c.process, c.step])).toEqual([
    ['observer-chain-and-quotes', 'worker', '1c'],
    ['worker-market-hours', 'worker', '1g0'],
  ]);
});

test('every declared non-client exists', () => {
  const all = repoFiles();
  for (const p of Object.keys(NOT_CLIENTS)) expect(all.some((f) => covered(f, p))).toBe(true);
});

describe('planted failures', () => {
  const files = (extra: Record<string, string>) => new Map(Object.entries(extra));

  test('an undeclared client is reported', () => {
    const planted = files({ 'apps/worker/src/observer/read.ts': "connect('alpaca-read-paper', 7411)" });
    // The declared clients without their files, which the planted population does not hold.
    const clients = ALPACA_READ_CLIENTS.map((c) => ({ ...c, files: [] }));
    expect(clientProblems(planted, clients, NOT_CLIENTS)).toEqual(['apps/worker/src/observer/read.ts: names alpaca-read but is not a declared client']);
  });

  test('a model tool or the Validator naming it is reported, declared or not', () => {
    const planted = files({ 'apps/worker/src/model-slots/s1/tools.py': 'from granivan_broker_alpaca import x', 'services/validator/src/quote.ts': "const host = 'alpaca_read';" });
    const declared = [{ name: 'slot', process: 'worker', tools: ['get_quotes'], step: '10b', files: ['apps/worker/src/model-slots/s1/tools.py'] }];
    expect(clientProblems(planted, declared, {})).toEqual([
      'slot: apps/worker/src/model-slots/s1/tools.py is a model tool or an order-path process',
      'apps/worker/src/model-slots/s1/tools.py: a model tool or an order-path process names alpaca-read',
      'services/validator/src/quote.ts: a model tool or an order-path process names alpaca-read',
    ]);
  });

  test('a client of another process or of a non-market-data tool is reported', () => {
    const declared = [{ name: 'executor-quotes', process: 'executor', tools: ['place_order'], step: '1e', files: [] }];
    expect(clientProblems(new Map(), declared, {})).toEqual(['executor-quotes: executor may not read alpaca-read', 'executor-quotes: place_order is not a market-data tool']);
  });

  test('a declared client file that is not in the repository is reported', () => {
    const declared = [{ name: 'gone', process: 'worker', tools: ['get_quotes'], step: '1c', files: ['apps/worker/src/gone.ts'] }];
    expect(clientProblems(new Map(), declared, {})).toEqual(['gone: apps/worker/src/gone.ts is not in the repository']);
  });
});
