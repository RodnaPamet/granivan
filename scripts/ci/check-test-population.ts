// Usage: node scripts/ci/check-test-population.ts --runner jest|pytest --ran <report.json>
// Exits non-zero, one line per problem, when the job ran a different set of test
// files than git lists, or none at all.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isTestFile, populationProblems, ranFiles, type Runner } from './lib/population.ts';

const args = process.argv.slice(2);
const value = (flag: string): string | undefined => args[args.indexOf(flag) + 1];
const runner = value('--runner') as Runner | undefined;
const report = value('--ran');
if ((runner !== 'jest' && runner !== 'pytest') || report === undefined) {
  console.error('usage: check-test-population.ts --runner jest|pytest --ran <report.json>');
  process.exit(2);
}
const root = resolve(import.meta.dirname, '..', '..');
const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f.length > 0 && isTestFile(runner, f));
const ran = ranFiles(runner, JSON.parse(readFileSync(report, 'utf8')), root);
const problems = populationProblems(runner, listed, ran);
for (const p of problems) console.error(p);
if (problems.length > 0) process.exit(1);
console.log(`${runner}: ran all ${ran.length} test files git lists`);
