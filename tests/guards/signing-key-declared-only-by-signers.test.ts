// G28: the ticket signing key lives only in its validator signer. Over the process
// registry, the one place a process declares a secret (configuration holds no secret
// path): only validator-paper and validator-live declare a signing key; desk declares
// no key and no broker credential; every order-path secret name ends in its binding.
import { PROCESSES, type OrderPathProcess, type ProcessEntry } from '../../packages/core/src/process-registry.ts';
import { signingKeyProblems } from './lib/process-secret-declarations.ts';

test('the registry', () => {
  expect(Object.keys(PROCESSES)).toHaveLength(9);
  expect(signingKeyProblems(PROCESSES)).toEqual([]);
});

const executor = PROCESSES['executor-paper'] as OrderPathProcess;
const desk = PROCESSES['desk'] as Extract<ProcessEntry, { orderPath: false }>;

test.each([
  [
    'the executor declaring the signing key',
    { ...PROCESSES, 'executor-paper': { ...executor, secrets: [...executor.secrets, { name: 'ticket-signing-key-paper', kind: 'signing-key', policy: 'readiness-checked', binding: 'paper' }] } },
    'executor-paper declares the signing key ticket-signing-key-paper',
  ],
  [
    'desk declaring a key',
    { ...PROCESSES, desk: { ...desk, connections: { ...desk.connections, live: { name: 'ticket-signing-key-live', kind: 'signing-key', policy: 'live-connection', binding: 'live' } } } },
    'desk declares ticket-signing-key-live, which is not a database password',
  ],
  [
    'a validator without its key',
    { ...PROCESSES, 'validator-live': { ...(PROCESSES['validator-live'] as OrderPathProcess), secrets: [] } },
    'validator-live declares no signing key',
  ],
  [
    'a secret name that does not end in its binding',
    { ...PROCESSES, 'executor-paper': { ...executor, secrets: [...executor.secrets, { name: 'broker-key', kind: 'db-password', policy: 'start-required', binding: 'paper' }] } },
    'executor-paper declares broker-key, which does not end in its binding',
  ],
] as const)('a planted registry with %s is reported', (_n, registry, problem) => {
  expect(signingKeyProblems(registry as unknown as Record<string, ProcessEntry>)).toContain(problem);
});
