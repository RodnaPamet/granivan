// Holds docs/roadmap/02-architecture.md §6.3.1 and the error union of
// packages/core/src/errors.ts together: every code the table lists is in the union, and
// every code the union marks as on the order path has a row. Run by the roadmap job (npm
// run roadmap:check). errors.ts imports nothing, so this runs without node_modules.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERROR_CODE_INFO, ERROR_CODES } from '../../packages/core/src/errors.ts';

/** The codes in the first column of §6.3.1's table. */
export function tableCodes(arch: string): string[] {
  const start = arch.indexOf('#### 6.3.1 Refusal codes');
  if (start < 0) return [];
  const rest = arch.slice(start);
  const end = rest.search(/\n#{2,4} (?!6\.3\.1)/);
  const section = end < 0 ? rest : rest.slice(0, end);
  return [...section.matchAll(/^\| `([A-Z][A-Z0-9_]+)` \|/gm)].map((m) => m[1] as string);
}

export function refusalCodeProblems(arch: string, codes: readonly string[], orderPath: (code: string) => boolean): string[] {
  const rows = tableCodes(arch);
  const out: string[] = [];
  if (rows.length === 0) out.push('§6.3.1 has no table rows');
  const union = new Set(codes);
  const seen = new Set<string>();
  for (const c of rows) {
    if (seen.has(c)) out.push(`§6.3.1 lists ${c} twice`);
    seen.add(c);
    if (!union.has(c)) out.push(`§6.3.1 lists ${c}, which is not in the union (packages/core/src/errors.ts)`);
  }
  for (const c of codes) if (orderPath(c) && !seen.has(c)) out.push(`${c} is an order-path code with no §6.3.1 row`);
  return out;
}

if (import.meta.main) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const arch = readFileSync(path.join(root, 'docs/roadmap/02-architecture.md'), 'utf8');
  const problems = refusalCodeProblems(arch, ERROR_CODES, (c) => ERROR_CODE_INFO[c as keyof typeof ERROR_CODE_INFO].orderPath);
  for (const p of problems) process.stderr.write(`${p}\n`);
  if (problems.length > 0) process.exit(1);
  process.stdout.write(`§6.3.1: ${tableCodes(arch).length} rows, all in the union; every order-path code has a row\n`);
}
