// The generated client is compared byte for byte with what the schema generates.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { treeDifferences, treeHashes } from './client-fresh.ts';

test('missing, extra and different files are each named', () => {
  const dir = (files: Record<string, string>) => {
    const d = mkdtempSync(join(tmpdir(), 'granivan-tree-'));
    for (const [p, t] of Object.entries(files)) {
      mkdirSync(join(d, p, '..'), { recursive: true });
      writeFileSync(join(d, p), t);
    }
    return treeHashes(d);
  };
  const expected = dir({ 'client.ts': 'a', 'models/Account.ts': 'b', 'enums.ts': 'c' });
  expect(treeDifferences(expected, dir({ 'client.ts': 'a', 'models/Account.ts': 'b', 'enums.ts': 'c' }))).toEqual([]);
  expect(treeDifferences(expected, dir({ 'client.ts': 'a', 'models/Account.ts': 'B', 'extra.ts': 'x' }))).toEqual([
    'missing enums.ts',
    'differs models/Account.ts',
    'extra extra.ts',
  ]);
  expect(treeHashes(join(tmpdir(), 'granivan-no-such-dir')).size).toBe(0);
});
