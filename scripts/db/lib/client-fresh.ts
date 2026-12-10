// Whether the generated Prisma client is what the schema generates (Step 0c2). Ported
// from inflect-compliance scripts/check-prisma-client-fresh.mjs, which compared names;
// this compares bytes, after checking that two generate runs agree (a byte comparison
// is only meaningful when generation is deterministic). inflect's CI skip is dropped.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Every file under `dir`, as relative path to sha256. */
export function treeHashes(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.set(relative(dir, p).split('\\').join('/'), createHash('sha256').update(readFileSync(p)).digest('hex'));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** The files that are missing, extra or different in `actual` (pure). */
export function treeDifferences(expected: ReadonlyMap<string, string>, actual: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const [f, h] of expected) {
    const a = actual.get(f);
    if (a === undefined) out.push(`missing ${f}`);
    else if (a !== h) out.push(`differs ${f}`);
  }
  for (const f of actual.keys()) if (!expected.has(f)) out.push(`extra ${f}`);
  return out;
}
