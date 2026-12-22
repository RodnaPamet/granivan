// executor-<binding> (Steps 0e, 1d and 1e). Run: node services/executor/src/main.ts --process executor-paper --config <file>
// Its readiness adds the ticket_public_key check (Step 1d), which reads
// TICKET_PUBLIC_KEY_ABSENT until deploy/keys writes the key. Its work is the sender's poll
// (extension.ts): it takes no work from a queue (G48).
import { startProcess } from '@granivan/runtime';
import { executorChecks } from './checks.ts';
import { startExecutor } from './extension.ts';

await startProcess({ kind: 'executor', argv: process.argv.slice(2), extend: startExecutor, extraChecks: executorChecks });
