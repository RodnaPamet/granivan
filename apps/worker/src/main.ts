// worker-<binding> (Steps 0e and 0f). Run: node apps/worker/src/main.ts --process worker-paper --config <file>
import { startProcess } from '@granivan/runtime';
import { startWorkerQueue } from './queue/worker-extension.ts';

await startProcess({ kind: 'worker', argv: process.argv.slice(2), extend: startWorkerQueue });
