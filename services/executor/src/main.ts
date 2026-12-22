// executor-<binding> (Step 0e). Run: node services/executor/src/main.ts --process executor-paper --config <file>
// Its readiness adds the ticket_public_key check (Step 1d), which reads
// TICKET_PUBLIC_KEY_ABSENT until deploy/keys writes the key.
import { startProcess } from '@granivan/runtime';
import { executorChecks } from './checks.ts';

await startProcess({ kind: 'executor', argv: process.argv.slice(2), extraChecks: executorChecks });
