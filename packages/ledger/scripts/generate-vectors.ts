// Writes evals/ledger/record-hash-v1.json and evals/ledger/spool-line-v1.json from the
// TypeScript implementation (Step 0d, spec 2.11); Step 0d2's Python and the SQL function
// check the same files. `--check` exits 1 when a committed file differs (run by
// src/hash.test.ts). The root comes from git, not import.meta (the repository keeps
// import.meta out of modules Jest loads).
//
//   node packages/ledger/scripts/generate-vectors.ts [--check]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildVectorFiles } from '../src/testing/vectors.ts';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const check = process.argv.includes('--check');
let stale = 0;
for (const [rel, text] of Object.entries(buildVectorFiles())) {
  const path = join(root, rel);
  if (check) {
    let current: string | null;
    try {
      current = readFileSync(path, 'utf8');
    } catch {
      current = null;
    }
    if (current !== text) {
      process.stderr.write(`${rel} is not current: run npm run ledger:vectors\n`);
      stale++;
    }
  } else {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, text);
  }
}
process.exitCode = stale === 0 ? 0 : 1;
