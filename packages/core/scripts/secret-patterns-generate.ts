// npm run secret-patterns:generate — write the secret-rule tables from .secret-patterns.
// npm run secret-patterns:check    — regenerate into a temporary directory; exit 1 on any difference.
//   --ts-file <file> --py-file <file> compare against other files (used by the tests).
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { PATTERNS_FILE, PY_TABLE, TS_TABLE, check, generate } from './secret-patterns.ts';

const { values } = parseArgs({
  options: {
    check: { type: 'boolean', default: false },
    'ts-file': { type: 'string', default: TS_TABLE },
    'py-file': { type: 'string', default: PY_TABLE },
  },
});

const patternsText = readFileSync(PATTERNS_FILE, 'utf8');
if (values.check) {
  const differences = check(patternsText, values['ts-file'], values['py-file']);
  if (differences.length > 0) {
    for (const d of differences) console.error(`${d.kind}: ${d.file}`);
    console.error('The secret-rule tables differ from .secret-patterns. Run `npm run secret-patterns:generate` and commit.');
    process.exit(1);
  }
  console.log('The secret-rule tables match .secret-patterns.');
} else {
  generate(patternsText, values['ts-file'], values['py-file']);
  console.log('The secret-rule tables were written.');
}
