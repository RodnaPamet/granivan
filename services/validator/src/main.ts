// validator-<binding> (Steps 0e and 1d). Run: node services/validator/src/main.ts --process validator-paper --config <file>
// Its readiness adds the signing_key check (the key file present, 0400 and a parseable
// Ed25519 key) to the runtime's own, the ledger's included; its work is the signer's poll
// (extension.ts): it takes no work from a queue (G48).
import { startProcess } from '@granivan/runtime';
import { validatorChecks } from './checks.ts';
import { startSigner } from './extension.ts';

await startProcess({ kind: 'validator', argv: process.argv.slice(2), extend: startSigner, extraChecks: validatorChecks });
