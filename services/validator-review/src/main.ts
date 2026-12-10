// validator-review-<binding> (Step 0e). Run: node services/validator-review/src/main.ts --process validator-review-paper --config <file>
import { startProcess } from '@granivan/runtime';

await startProcess({ kind: 'validator-review', argv: process.argv.slice(2) });
