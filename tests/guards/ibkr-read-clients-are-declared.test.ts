// Step 1b0 item 8 (§3.5, OD-97): ibkr-read has exactly the MCP clients declared here, and
// no model tool is one of them. Its one client is the Validator signer, reading the paper
// account, its positions, its open orders, each leg's IBKR conId and each leg's venue quote
// (Step 1d built the call, in services/validator/src/broker-reread.ts). The Executor prices from its own order session (Step 1b2), and nothing in a
// model slot or in validator-review may read it (G4, G20).
//
// The population is every source, configuration and data file git lists outside docs/. A
// file that names the service (`ibkr-read`, `ibkr_read` or its package
// `granivan_broker_ibkr`) is either a declared client file or a declared non-client with
// its reason; any other file is an undeclared client and fails. A declared client must be
// the Validator calling only ibkr-read's read tools, and none of its files may sit in a
// model-tool location or in the Executor.
import { repoFiles, readRepoFile } from '../helpers/repo-files.ts';
import { VALIDATOR_IBKR_READ_TOOLS } from '../../services/validator/src/broker-reread.ts';

export interface ReadServiceClient {
  readonly name: string;
  readonly process: string;
  readonly tools: readonly string[];
  readonly step: string;
  readonly files: readonly string[];
}

/** ibkr-read's MCP clients. A new client is a reviewed change to this list. */
export const IBKR_READ_CLIENTS: readonly ReadServiceClient[] = [
  {
    name: 'validator-signer-account-and-venue-quotes',
    process: 'validator',
    tools: ['get_account', 'get_positions', 'get_open_orders', 'get_quotes', 'resolve_contracts'],
    step: '1d',
    files: ['services/validator/src/broker-reread.ts'],
  },
];

/** Files (or directories, ending in /) that name ibkr-read without being a client of it. */
export const NOT_CLIENTS: Readonly<Record<string, string>> = {
  'py/broker_ibkr/': 'the service itself, its tests, cassettes and probes',
  'py/core/src/granivan_core/broker_services.py': 'its start registry (name, binding, secrets)',
  'py/core/tests/test_broker_services.py': 'the start registry tests',
  'py/broker_alpaca/tests/test_main.py': "names ibkr-read-paper as a process the Alpaca read service's start refuses",
  'packages/core/src/errors.ts': 'names it in the comment on the gateway health codes',
  'packages/core/schemas/broker-contract.ts': 'names it in the comment on the IBKR feeds',
  'packages/core/schemas/validator.ts': 'the VenueQuote schema, whose comments say ibkr-read answered the quote',
  'services/validator/src/evaluate.ts': "the pure evaluator over the client's answer, which it is handed",
  'services/validator/src/venue-quote.ts': "builds the VenueQuote from the client's get_quotes answer, which it is handed",
  'services/validator/tests/scenario.ts': "the Validator's test scenario, which sets the ibkr_read endpoint of its configuration",
  'packages/runtime/src/config/schemas/validator.ts': "the Validator's configuration schema: the client's endpoint",
  'packages/runtime/src/config/check.ts': "maps the Validator's ibkr_read endpoint into its configuration",
  'tests/helpers/runtime-config.ts': "the test configuration's Validator endpoint",
  'deploy/config/validator-paper.yaml': "the paper Validator's endpoint (host ibkr-read-paper)",
  'deploy/config/validator-live.yaml': "the live Validator's endpoint (host ibkr-read-live)",
  'deploy/config/dev/validator-paper.yaml': "the dev Validator's endpoint key (the fake broker stands in)",
  'evals/egress-scan/vectors.json': "names its cassettes' fake ids in the MK-29 vectors",
  'deploy/compose.paper.yml': 'defines the service and its private network',
  'deploy/egress/vault.yaml': "names it beside the gateway's egress block",
  'deploy/ibgw/': "the gateway's image pin and start scripts",
  Makefile: 'brings the paper stack up (paper-up, paper-check, paper-read)',
  'scripts/deploy/': "the gateway's deploy checks",
  'scripts/db/lib/paper-account.ts': 'reads the same account id secret to insert the paper account row',
  'tests/py/test_ibkr_cassettes_hold_only_synthetic_values_and_fake_accounts.py': 'the guard over its cassettes',
  'tests/py/test_no_float_money.py': 'scans py/broker_* for float money',
  'tests/py/test_python_broker_path_never_retries.py': 'scans py/broker_* for retries (G7)',
  'tests/guards/ibkr-orders-clients-are-declared.test.ts': "names this guard among ibkr-orders' non-clients",
  'tests/guards/order-service-client-token-is-held-by-its-executor-only.test.ts': "plants ibkr-orders' client token into ibkr-read's declarations",
  'tests/guards/ibkr-read-clients-are-declared.test.ts': 'this guard',
  'tests/guards/the-executor-needs-only-tools-the-order-service-serves.test.ts': "reads ibkr-orders' tool table from the broker package's source",
  'services/validator/tests/broker-reread.test.ts': "tests the Validator's declared client against a scripted ibkr-read",
  'tests/guards/every-live-process-refuses.test.ts': 'starts the live entry and expects LIVE_NOT_ENABLED',
  'tests/guards/no-console.test.ts': 'names the Python broker packages it scans',
  'tests/guards/paper-gateway-keeps-order-precautions-and-publishes-no-port.test.ts': 'the guard over its compose file',
  'tests/guards/paper-egress-allowlists-hold-no-live-host.test.ts': "the guard over the gateway's allowlist block",
};

export const IBKR_READ_TOOLS = ['get_account', 'get_positions', 'get_open_orders', 'get_completed_orders', 'get_executions', 'get_quotes', 'resolve_contracts'];
const CLIENT_PROCESSES = new Set(['validator']);
// Where a model's tools live (G46's model slots), and the processes that may not read it:
// validator-review holds a model, and the Executor prices from its own order session.
const MODEL_TOOL_LOCATIONS = ['apps/worker/src/model-slots/', 'services/validator-review/', 'services/executor/', 'apps/desk/'];
const NAMES_THE_SERVICE = /ibkr[-_]read|granivan_broker_ibkr/i;
const SCANNED = /(\.(ts|tsx|mts|cts|js|mjs|cjs|py|ya?ml|json|toml|sh)|Dockerfile|Makefile)$/;

const covered = (file: string, prefix: string) => (prefix.endsWith('/') ? file.startsWith(prefix) : file === prefix);

export function clientProblems(files: ReadonlyMap<string, string>, clients: readonly ReadServiceClient[], notClients: Readonly<Record<string, string>>): string[] {
  const out: string[] = [];
  const clientFiles = new Set(clients.flatMap((c) => c.files));
  for (const c of clients) {
    if (!CLIENT_PROCESSES.has(c.process)) out.push(`${c.name}: ${c.process} may not read ibkr-read`);
    for (const t of c.tools) if (!IBKR_READ_TOOLS.includes(t)) out.push(`${c.name}: ${t} is not an ibkr-read tool`);
    for (const f of c.files) {
      if (MODEL_TOOL_LOCATIONS.some((m) => f.startsWith(m))) out.push(`${c.name}: ${f} is a model tool or a process that may not read it`);
      if (!files.has(f)) out.push(`${c.name}: ${f} is not in the repository`);
    }
  }
  for (const [file, text] of files) {
    if (!NAMES_THE_SERVICE.test(text)) continue;
    if (MODEL_TOOL_LOCATIONS.some((m) => file.startsWith(m))) {
      out.push(`${file}: a model tool or a process that may not read it names ibkr-read`);
      continue;
    }
    if (clientFiles.has(file) || Object.keys(notClients).some((p) => covered(file, p))) continue;
    out.push(`${file}: names ibkr-read but is not a declared client`);
  }
  return out;
}

function population(): Map<string, string> {
  const files = repoFiles().filter((f) => !f.startsWith('docs/') && SCANNED.test(f));
  return new Map(files.map((f) => [f, readRepoFile(f)]));
}

test('the repository: every file that names ibkr-read is declared, and no model tool does', () => {
  const files = population();
  expect(files.size).toBeGreaterThan(500);
  expect([...files.keys()].filter((f) => NAMES_THE_SERVICE.test(files.get(f) ?? '')).length).toBeGreaterThan(10);
  expect(clientProblems(files, IBKR_READ_CLIENTS, NOT_CLIENTS)).toEqual([]);
});

test('the declared client is the Validator signer, calling only read tools', () => {
  expect(IBKR_READ_CLIENTS.map((c) => [c.name, c.process, c.step])).toEqual([['validator-signer-account-and-venue-quotes', 'validator', '1d']]);
});

test("the declared tools are exactly the ones the client file calls", () => {
  expect([...VALIDATOR_IBKR_READ_TOOLS].sort()).toEqual([...(IBKR_READ_CLIENTS[0]?.tools ?? [])].sort());
});

test('every declared non-client exists', () => {
  const all = repoFiles();
  for (const p of Object.keys(NOT_CLIENTS)) expect(all.some((f) => covered(f, p))).toBe(true);
});

describe('planted failures', () => {
  const files = (extra: Record<string, string>) => new Map(Object.entries(extra));

  test('an undeclared client is reported', () => {
    const planted = files({ 'apps/worker/src/observer/account.ts': "connect('ibkr-read-paper', 7421)", 'services/validator/src/broker-reread.ts': "// ibkr-read's client" });
    expect(clientProblems(planted, IBKR_READ_CLIENTS, NOT_CLIENTS)).toEqual(['apps/worker/src/observer/account.ts: names ibkr-read but is not a declared client']);
  });

  test('a model tool or the Executor naming it is reported, declared or not', () => {
    const planted = files({ 'apps/worker/src/model-slots/s1/tools.py': 'from granivan_broker_ibkr import x', 'services/executor/src/price.ts': "const host = 'ibkr_read';" });
    const declared = [{ name: 'slot', process: 'validator', tools: ['get_quotes'], step: '10b', files: ['apps/worker/src/model-slots/s1/tools.py'] }];
    expect(clientProblems(planted, declared, {})).toEqual([
      'slot: apps/worker/src/model-slots/s1/tools.py is a model tool or a process that may not read it',
      'apps/worker/src/model-slots/s1/tools.py: a model tool or a process that may not read it names ibkr-read',
      'services/executor/src/price.ts: a model tool or a process that may not read it names ibkr-read',
    ]);
  });

  test('a client of another process or of a write tool is reported', () => {
    const declared = [{ name: 'worker-orders', process: 'worker', tools: ['place_order'], step: '1c', files: [] }];
    expect(clientProblems(new Map(), declared, {})).toEqual(['worker-orders: worker may not read ibkr-read', 'worker-orders: place_order is not an ibkr-read tool']);
  });

  test('a declared client file that is not in the repository is reported', () => {
    const declared = [{ name: 'gone', process: 'validator', tools: ['get_quotes'], step: '1d', files: ['services/validator/src/gone.ts'] }];
    expect(clientProblems(new Map(), declared, {})).toEqual(['gone: services/validator/src/gone.ts is not in the repository']);
  });
});
