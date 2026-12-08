import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

/** Write a tree of files ({ 'a/b.md': 'text' }) into a fresh temporary directory. */
export function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'roadmap-test-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}
