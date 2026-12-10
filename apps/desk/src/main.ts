// desk: one process, both bindings, the live connection closed while the brake holds
// (Step 0e). Run: node apps/desk/src/main.ts --process desk --config <file>
import { startProcess } from '@granivan/runtime';
import { connectDesk } from './connections.ts';

await startProcess({ kind: 'desk', argv: process.argv.slice(2), connectDesk: (config, ctx, brake) => connectDesk(config, ctx, brake) });
