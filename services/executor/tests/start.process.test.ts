// T-RUN-2 (Steps 0e and 1d, spec 3.3): executor-paper starts on the real granivan_paper;
// /readyz has database, database_binding and ledger, and Step 1d's ticket_public_key: 503
// TICKET_PUBLIC_KEY_ABSENT with no key, 200 with a throwaway public key the test generates,
// 503 TICKET_KEY_INVALID with a private key in its place. SIGTERM exits 0.
import { generateKeyPairPem } from '../../../packages/core/src/ed25519-pem.ts';
import { reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { processConfig, readyz, spawnMain, terminate, withRunSecrets } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(180_000);

const KEY = 'ticket-public-key-paper';
const base = [
  { name: 'database', status: 'ok' },
  { name: 'database_binding', status: 'ok' },
  { name: 'ledger', status: 'ok' },
];

test.each([
  ['no key', 503, () => ({}), { name: 'ticket_public_key', status: 'error', code: 'TICKET_PUBLIC_KEY_ABSENT' }],
  ['a generated public key', 200, () => ({ [KEY]: generateKeyPairPem().publicPem }), { name: 'ticket_public_key', status: 'ok' }],
  ['a private key in its place', 503, () => ({ [KEY]: generateKeyPairPem().privatePem }), { name: 'ticket_public_key', status: 'error', code: 'TICKET_KEY_INVALID' }],
] as const)('executor-paper with %s: readyz %s, SIGTERM 0', async (_label, status, makeFiles, keyCheck) => {
  // The key is drawn here, never in the row, so no key text reaches a test title or a log.
  const files = makeFiles();
  const release = reserveConnections(2);
  const config = processConfig('executor', 'paper');
  try {
    await withRunSecrets(
      'executor-paper',
      async () => {
        const s = spawnMain('executor', 'executor-paper', config.file);
        try {
          const { port } = await s.started;
          const r = await readyz(port, (x) => x.status === status);
          const failed = 'code' in keyCheck ? [keyCheck.code] : [];
          expect([r.status, JSON.parse(r.body)]).toEqual([
            status,
            { status: status === 200 ? 'ready' : 'not_ready', binding: 'paper', checks: [...base, keyCheck], failed },
          ]);
          expect(await terminate(s)).toEqual({ code: 0, signal: null });
        } finally {
          if (s.child.exitCode === null) s.child.kill('SIGKILL');
        }
      },
      [],
      files,
    );
  } finally {
    config.remove();
    release();
  }
});
