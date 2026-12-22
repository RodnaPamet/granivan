// npm run openapi:generate — write apps/desk/openapi.json from the Zod schemas (Step 1h; OD-36).
// npm run openapi:check    — exit 1 when the committed file differs (CI: job schema-drift;
//   apps/desk/src/openapi.test.ts checks the same in test-ts).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openApiText } from '../src/openapi.ts';

export const OPENAPI_FILE = fileURLToPath(new URL('../openapi.json', import.meta.url));

const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
const text = openApiText();
if (values.check) {
  let committed: string | null;
  try {
    committed = readFileSync(OPENAPI_FILE, 'utf8');
  } catch {
    committed = null;
  }
  if (committed !== text) {
    console.error('apps/desk/openapi.json differs from the Zod schemas. Run `npm run openapi:generate` and commit.');
    process.exit(1);
  }
  console.log('apps/desk/openapi.json matches the Zod schemas.');
} else {
  writeFileSync(OPENAPI_FILE, text);
  console.log('apps/desk/openapi.json written.');
}
