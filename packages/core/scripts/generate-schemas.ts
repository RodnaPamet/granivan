// npm run schemas:generate — write the generated JSON Schema and pydantic files.
// npm run schemas:check    — regenerate into a temporary directory; exit 1 on any difference.
//   --json-dir <dir> --py-dir <dir> compare against other directories (used by the tests).
import { parseArgs } from 'node:util';
import { JSON_SCHEMA_DIR, PYDANTIC_DIR, check, generate } from './schema-pipeline.ts';

const { values } = parseArgs({
  options: {
    check: { type: 'boolean', default: false },
    'json-dir': { type: 'string', default: JSON_SCHEMA_DIR },
    'py-dir': { type: 'string', default: PYDANTIC_DIR },
  },
});

if (values.check) {
  const differences = check(values['json-dir'], values['py-dir']);
  if (differences.length > 0) {
    for (const d of differences) console.error(`${d.kind}: ${d.file}`);
    console.error('Generated schema files differ from packages/core/schemas. Run `npm run schemas:generate` and commit.');
    process.exit(1);
  }
  console.log('Generated schema files match packages/core/schemas.');
} else {
  generate(values['json-dir'], values['py-dir']);
  console.log('Generated schema files written.');
}
