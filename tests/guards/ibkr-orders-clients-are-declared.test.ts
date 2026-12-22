// Step 1b2 item 2 (§3.5, OD-97): ibkr-orders has exactly one MCP client, the Executor,
// which sends, cancels, replaces and looks up its orders and prices from this session's
// venue quotes (Step 1e builds the call). No other process may name the order service: a
// model tool, validator-review, the Validator, the worker and the desk never reach it (G4,
// G20, G45: the owner's orders go through the same Executor).
//
// The population is every source, configuration and data file git lists outside docs/. A
// file that names the service (`ibkr-orders` or `ibkr_orders`) is a declared client file
// or a declared non-client with its reason; any other file is an undeclared client and
// fails. A declared client must be the Executor and its files must sit in services/executor/.
import { repoFiles, readRepoFile } from '../helpers/repo-files.ts';

export interface OrderServiceClient {
  readonly name: string;
  readonly process: string;
  readonly tools: readonly string[];
  readonly step: string;
  readonly files: readonly string[];
}

export const IBKR_ORDERS_TOOLS = [
  'place_order',
  'cancel_order',
  'replace_order',
  'get_order',
  'preview_order',
  'get_open_orders',
  'get_completed_orders',
  'get_executions',
  'get_positions',
  'get_quotes',
  'get_account',
];

/** ibkr-orders' MCP clients. A new client is a reviewed change to this list. */
export const IBKR_ORDERS_CLIENTS: readonly OrderServiceClient[] = [
  { name: 'executor-orders-and-venue-quotes', process: 'executor', tools: IBKR_ORDERS_TOOLS, step: '1e', files: ['services/executor/src/order-service.ts'] },
];

/** Files (or directories, ending in /) that name ibkr-orders without being a client of it. */
export const NOT_CLIENTS: Readonly<Record<string, string>> = {
  'py/broker_ibkr/': 'the service itself, its tests, cassettes and probes',
  'py/core/src/granivan_core/broker_services.py': 'its start registry (name, binding, secrets)',
  'py/core/tests/test_broker_services.py': 'the start registry tests',
  'packages/core/src/errors.ts': 'names it in the comment on the gateway health codes',
  'packages/core/src/process-registry.ts': "declares the Executor's copy of its client token",
  'deploy/compose.paper.yml': 'defines the service, its client network and its secrets',
  'deploy/egress/vault.yaml': 'its empty egress block',
  'deploy/README.md': 'says how the paper stack runs it',
  Makefile: 'brings it up on the paper stack (paper-orders)',
  'tests/guards/ibkr-orders-clients-are-declared.test.ts': 'this guard',
  'tests/guards/order-service-client-token-is-held-by-its-executor-only.test.ts': 'the guard over its client token',
  'tests/guards/the-executor-needs-only-tools-the-order-service-serves.test.ts': "the guard that its tool table holds every tool the Executor needs",
  'tests/guards/every-live-process-refuses.test.ts': 'starts the live entry and expects LIVE_NOT_ENABLED',
  'tests/guards/paper-egress-allowlists-hold-no-live-host.test.ts': 'the guard over its egress block',
  'tests/guards/ibkr-read-clients-are-declared.test.ts': "names its client-token guard among ibkr-read's non-clients",
  'tests/guards/alpaca-read-clients-are-declared.test.ts': "names its client-token guard among alpaca-read's non-clients",
  'services/executor/src/restart-window.ts': "the Executor's twin of its restart window (it connects through order-service.ts)",
  'services/executor/src/restart-window.test.ts': 'the twin agrees with its restart-window vectors',
  'services/executor/src/venue-quote.ts': 'prices from the get_quotes answer read through order-service.ts',
  'packages/runtime/src/config/schemas/executor.ts': "the Executor's configuration section for its endpoint",
  'packages/runtime/src/config/check.ts': "reads the Executor's endpoint keys into its configuration",
  'deploy/config/executor-paper.yaml': "the paper Executor's endpoint (host, port, timeouts)",
  'deploy/config/executor-live.yaml': "the live Executor's endpoint (host, port, timeouts)",
  'deploy/config/dev/executor-paper.yaml': "the dev Executor's endpoint (the fake broker stands in)",
  'tests/helpers/runtime-config.ts': "the Executor's configuration fixture",
};

const CLIENT_PROCESS = 'executor';
const CLIENT_LOCATION = 'services/executor/';
const NAMES_THE_SERVICE = /ibkr[-_]orders/i;
const SCANNED = /(\.(ts|tsx|mts|cts|js|mjs|cjs|py|ya?ml|json|toml|sh)|Dockerfile|Makefile)$/;

const covered = (file: string, prefix: string) => (prefix.endsWith('/') ? file.startsWith(prefix) : file === prefix);

export function clientProblems(files: ReadonlyMap<string, string>, clients: readonly OrderServiceClient[], notClients: Readonly<Record<string, string>>): string[] {
  const out: string[] = [];
  const clientFiles = new Set(clients.flatMap((c) => c.files));
  for (const c of clients) {
    if (c.process !== CLIENT_PROCESS) out.push(`${c.name}: ${c.process} may not reach ibkr-orders`);
    for (const t of c.tools) if (!IBKR_ORDERS_TOOLS.includes(t)) out.push(`${c.name}: ${t} is not an ibkr-orders tool`);
    for (const f of c.files) {
      if (!f.startsWith(CLIENT_LOCATION)) out.push(`${c.name}: ${f} is outside the Executor`);
      if (!files.has(f)) out.push(`${c.name}: ${f} is not in the repository`);
    }
  }
  for (const [file, text] of files) {
    if (!NAMES_THE_SERVICE.test(text)) continue;
    if (clientFiles.has(file)) continue; // a declared client file outside the Executor is reported above
    if (Object.keys(notClients).some((p) => covered(file, p))) continue;
    out.push(`${file}: names ibkr-orders but is not a declared client`);
  }
  return out;
}

function population(): Map<string, string> {
  const files = repoFiles().filter((f) => !f.startsWith('docs/') && SCANNED.test(f));
  return new Map(files.map((f) => [f, readRepoFile(f)]));
}

test('the repository: every file that names ibkr-orders is declared', () => {
  const files = population();
  expect(files.size).toBeGreaterThan(500);
  expect([...files.keys()].filter((f) => NAMES_THE_SERVICE.test(files.get(f) ?? '')).length).toBeGreaterThan(10);
  expect(clientProblems(files, IBKR_ORDERS_CLIENTS, NOT_CLIENTS)).toEqual([]);
});

test('the one declared client is the Executor', () => {
  expect(IBKR_ORDERS_CLIENTS.map((c) => [c.name, c.process, c.step])).toEqual([['executor-orders-and-venue-quotes', 'executor', '1e']]);
});

test('every declared non-client exists', () => {
  const all = repoFiles();
  for (const p of Object.keys(NOT_CLIENTS)) expect(all.some((f) => covered(f, p))).toBe(true);
});

describe('planted failures', () => {
  const files = (extra: Record<string, string>) => new Map(Object.entries(extra));

  test('an undeclared client is reported, the worker or the Validator included', () => {
    const planted = files({
      'services/executor/src/order-service.ts': '// ibkr-orders',
      'apps/worker/src/jobs/close.ts': "connect('ibkr-orders-paper', 7431)",
      'services/validator/src/venue.ts': "const host = 'ibkr_orders';",
    });
    expect(clientProblems(planted, IBKR_ORDERS_CLIENTS, NOT_CLIENTS)).toEqual([
      'apps/worker/src/jobs/close.ts: names ibkr-orders but is not a declared client',
      'services/validator/src/venue.ts: names ibkr-orders but is not a declared client',
    ]);
  });

  test('a client of another process, outside the Executor or of an unknown tool is reported', () => {
    const planted = files({ 'apps/worker/src/model-slots/s1/tools.py': 'ibkr-orders' });
    const declared = [{ name: 'slot', process: 'worker', tools: ['send_anything'], step: '10b', files: ['apps/worker/src/model-slots/s1/tools.py'] }];
    expect(clientProblems(planted, declared, {})).toEqual([
      'slot: worker may not reach ibkr-orders',
      'slot: send_anything is not an ibkr-orders tool',
      'slot: apps/worker/src/model-slots/s1/tools.py is outside the Executor',
    ]);
  });

  test('a declared Executor file that is not in the repository is reported', () => {
    const declared = [{ name: 'gone', process: 'executor', tools: ['place_order'], step: '1e', files: ['services/executor/src/gone.ts'] }];
    expect(clientProblems(new Map(), declared, {})).toEqual(['gone: services/executor/src/gone.ts is not in the repository']);
  });

  test('a declared Executor file naming it is accepted', () => {
    const declared = [{ name: 'ok', process: 'executor', tools: ['place_order'], step: '1e', files: ['services/executor/src/send.ts'] }];
    expect(clientProblems(files({ 'services/executor/src/send.ts': "'ibkr-orders-paper'" }), declared, {})).toEqual([]);
  });
});
