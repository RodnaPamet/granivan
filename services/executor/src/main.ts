// executor-<binding> (Step 0e). Run: node services/executor/src/main.ts --process executor-paper --config <file>
import { startProcess } from '@granivan/runtime';

await startProcess({ kind: 'executor', argv: process.argv.slice(2) });
