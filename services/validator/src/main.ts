// validator-<binding> (Step 0e). Run: node services/validator/src/main.ts --process validator-paper --config <file>
// Its readiness adds the signing_key check, which reads SIGNING_KEY_ABSENT until Step 1d.
import { startProcess } from '@granivan/runtime';
import { validatorChecks } from './checks.ts';

await startProcess({ kind: 'validator', argv: process.argv.slice(2), extraChecks: validatorChecks });
