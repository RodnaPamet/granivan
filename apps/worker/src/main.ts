// worker-<binding> (Step 0e). Run: node apps/worker/src/main.ts --process worker-paper --config <file>
import { startProcess } from '@granivan/runtime';

await startProcess({ kind: 'worker', argv: process.argv.slice(2) });
