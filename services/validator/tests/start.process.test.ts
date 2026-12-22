// T-RUN-3 (Steps 0e and 1d, spec 3.3): validator-paper starts on the real granivan_paper
// with its spool and sealer (Step 1d gives it the ledger keys). With no signing key /readyz
// is 503 with exactly ["SIGNING_KEY_ABSENT"]; with a throwaway Ed25519 key the test
// generates (never a committed one, G28) it is 200 with the key parsed; with a key that
// is not one it is 503 TICKET_KEY_INVALID. SIGTERM exits 0.
import { generateKeyPairPem } from '../../../packages/core/src/ed25519-pem.ts';
import { reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { processConfig, readyz, spawnMain, terminate, withRunSecrets } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(180_000);

const KEY = 'ticket-signing-key-paper';
const base = [
  { name: 'database', status: 'ok' },
  { name: 'database_binding', status: 'ok' },
  { name: 'ledger', status: 'ok' },
];

test.each([
  ['no key', 503, () => ({}), { name: 'signing_key', status: 'error', code: 'SIGNING_KEY_ABSENT' }],
  ['a generated key', 200, () => ({ [KEY]: generateKeyPairPem().privatePem }), { name: 'signing_key', status: 'ok' }],
  ['a public key in its place', 503, () => ({ [KEY]: generateKeyPairPem().publicPem }), { name: 'signing_key', status: 'error', code: 'TICKET_KEY_INVALID' }],
] as const)('validator-paper with %s: readyz %s, SIGTERM 0', async (_label, status, makeFiles, keyCheck) => {
  // The key is drawn here, never in the row, so no key text reaches a test title or a log.
  const files = makeFiles();
  const release = reserveConnections(2);
  const config = processConfig('validator', 'paper');
  try {
    await withRunSecrets(
      'validator-paper',
      async () => {
        const s = spawnMain('validator', 'validator-paper', config.file);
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
