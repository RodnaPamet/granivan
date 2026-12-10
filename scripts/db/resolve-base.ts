// node scripts/db/resolve-base.ts
//
// Prints `base=<sha>` for the migration-safety job from GITHUB_EVENT_NAME, GITHUB_REF and
// GRANIVAN_EVENT_BEFORE (github.event.before, passed through env), and HEAD's parents in
// this checkout (scripts/db/lib/base-ref.ts). Exit 2 with MIGRATION_BASE_MISSING or
// MIGRATION_DISPATCH_NOT_MAIN when there is no base: never a vacuous pass.
import { execFileSync } from 'node:child_process';
import { resolveBase } from './lib/base-ref.ts';
import { REPO_ROOT } from './lib/paths.ts';

try {
  const parents = execFileSync('git', ['rev-list', '--parents', '-n', '1', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' })
    .trim()
    .split(/\s+/)
    .slice(1);
  const base = resolveBase({
    event: process.env['GITHUB_EVENT_NAME'] ?? '',
    ref: process.env['GITHUB_REF'] ?? '',
    headParents: parents,
    before: process.env['GRANIVAN_EVENT_BEFORE'] ?? '',
  });
  execFileSync('git', ['cat-file', '-e', `${base}^{commit}`], { cwd: REPO_ROOT });
  process.stdout.write(`base=${base}\n`);
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  process.stdout.write(`${/^MIGRATION_/.test(msg) ? msg : `MIGRATION_BASE_MISSING: ${msg}`}\n`);
  process.exitCode = 2;
}
