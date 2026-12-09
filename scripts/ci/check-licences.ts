// Usage: node scripts/ci/check-licences.ts [--root <dir>] [--python <interpreter>] [--path <dir>]...
// G33: fails, one line per problem, when an installed npm or Python dependency carries a
// licence that is not on deploy/licence-allowlist.yaml, an unknown licence or none, and
// no exception names its exact version. It also fails on an exception nothing needs.
// Runs in the audit job of .github/workflows/ci.yml, after npm ci and uv sync.
import { resolve } from 'node:path';
import { ALLOWLIST_FILE, checkLicences } from './lib/licence-inputs.ts';

const args = process.argv.slice(2);
const values = (flag: string): string[] => args.flatMap((a, i) => (a === flag && args[i + 1] !== undefined ? [args[i + 1] as string] : []));
const known = new Set(['--root', '--python', '--path']);
for (let i = 0; i < args.length; i += 2) {
  if (!known.has(args[i] ?? '') || args[i + 1] === undefined) {
    console.error('usage: check-licences.ts [--root <dir>] [--python <interpreter>] [--path <dir>]...');
    process.exit(2);
  }
}
const root = resolve(values('--root')[0] ?? resolve(import.meta.dirname, '..', '..'));
const python = values('--python')[0];
const sitePaths = values('--path');

const { packages, problems } = checkLicences({
  root,
  helper: resolve(import.meta.dirname, 'python-licence-metadata.py'),
  ...(python === undefined ? {} : { python: resolve(python) }),
  ...(sitePaths.length === 0 ? {} : { sitePaths: sitePaths.map((p) => resolve(p)) }),
});
for (const p of problems) console.error(p);
if (problems.length > 0) {
  console.error(
    `\n${problems.length} licence problem(s). Drop the dependency, or add an exception to ${ALLOWLIST_FILE} ` +
      'naming the package, its exact version, its licence and the reason. Never widen the allowlist.',
  );
  process.exit(1);
}
const count = (ecosystem: string): number => packages.filter((p) => p.ecosystem === ecosystem).length;
console.log(`licences: ${count('npm')} npm and ${count('python')} Python packages, each allowed or excepted at its exact version`);
