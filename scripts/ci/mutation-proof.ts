// Usage: node scripts/ci/mutation-proof.ts <spec.json>... [--json <out.json>]
//
// Breaks the code on purpose and refuses to report anything if the break did not land
// (Step 0H-review; adapted from inflect-compliance scripts/mutation-proof.ts, commit
// 29e834e48ea4). For each spec: run its suites on the unmutated tree (they must be green
// and must run something), then for each mutation apply the patch (the anchor must match
// exactly once), run the suites, restore the file and check the restore by hash. A mutant
// the suites do not turn red SURVIVED and fails the run, unless the spec writes it down as
// equivalent with its reason. The specs live in scripts/drills/phase-0/mutations/.
//
// pytest runs with PYTHONDONTWRITEBYTECODE=1 and every __pycache__ under the mutated
// file's package removed first: a cached .pyc whose recorded mtime and size match the
// mutated source would run the unmutated code.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { applyMutation, classify, parseSpec, readOutcome, runPasses, type MutantState, type Runner, type RunOutcome } from './lib/mutation-proof.ts';

const ROOT = resolve(import.meta.dirname, '..', '..');
const sha256 = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');

function clearPycache(file: string): void {
  // From the file's directory up to the first directory without an __init__.py.
  let dir = dirname(resolve(ROOT, file));
  while (dir.startsWith(ROOT) && dir !== ROOT) {
    const cache = join(dir, '__pycache__');
    if (existsSync(cache)) rmSync(cache, { recursive: true, force: true });
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && existsSync(join(dir, entry.name, '__pycache__'))) rmSync(join(dir, entry.name, '__pycache__'), { recursive: true, force: true });
    }
    if (!existsSync(join(dir, '__init__.py'))) break;
    dir = dirname(dir);
  }
}

function run(runner: Runner, suites: readonly string[], mutatedFile: string | null): RunOutcome {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1', PYTHONDONTWRITEBYTECODE: '1' };
  let r;
  if (runner === 'jest') {
    r = spawnSync(process.execPath, [join(ROOT, 'node_modules/jest/bin/jest.js'), '--ci', '--runTestsByPath', ...suites], {
      cwd: ROOT,
      encoding: 'utf8',
      env,
      maxBuffer: 64 * 1024 * 1024,
    });
  } else if (runner === 'pytest') {
    if (mutatedFile !== null) clearPycache(mutatedFile);
    r = spawnSync('uv', ['run', '--frozen', 'pytest', '-q', ...suites], { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  } else {
    r = spawnSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json', '--noEmit', '--pretty', 'false'], {
      cwd: ROOT,
      encoding: 'utf8',
      env,
      maxBuffer: 64 * 1024 * 1024,
    });
  }
  if (r.error) throw r.error;
  return readOutcome(runner, `${r.stdout ?? ''}${r.stderr ?? ''}`, r.status);
}

interface Row {
  readonly spec: string;
  readonly label: string;
  readonly file: string;
  readonly state: MutantState;
  readonly failed: number;
  readonly equivalent?: string;
}

function main(): void {
  const args = process.argv.slice(2);
  const jsonAt = args.indexOf('--json');
  const jsonOut = jsonAt === -1 ? undefined : args[jsonAt + 1];
  const specs = args.filter((a, i) => a !== '--json' && (jsonAt === -1 || i !== jsonAt + 1));
  if (specs.length === 0 || (jsonAt !== -1 && jsonOut === undefined)) {
    console.error('usage: node scripts/ci/mutation-proof.ts <spec.json>... [--json <out.json>]');
    process.exit(2);
  }
  const rows: Row[] = [];
  for (const specPath of specs) {
    const spec = parseSpec(JSON.parse(readFileSync(specPath, 'utf8')), specPath);
    console.log(`\n${spec.title} (${specPath})`);
    const baselines = new Map<string, RunOutcome>();
    const baseline = (runner: Runner, suites: readonly string[]): void => {
      const key = `${runner}\0${suites.join('\0')}`;
      if (baselines.has(key)) return;
      const b = run(runner, suites, null);
      if (!b.ran) throw new Error(`${specPath}: the baseline (${runner} ${suites.join(' ')}) executed no tests; nothing to prove against`);
      if (b.red) throw new Error(`${specPath}: the baseline (${runner} ${suites.join(' ')}) is RED; fix that before mutating`);
      baselines.set(key, b);
      console.log(`  baseline ${runner} ${suites.join(' ')}: GREEN`);
    };
    for (const m of spec.mutations) {
      const runner = m.runner ?? spec.runner;
      const suites = m.suites ?? spec.suites;
      baseline(runner, suites);
      const path = resolve(ROOT, m.file);
      const original = readFileSync(path, 'utf8');
      const before = sha256(path);
      const mutated = applyMutation(original, m);
      writeFileSync(path, mutated);
      if (sha256(path) === before) throw new Error(`${m.label}: PATCH FAILED: ${m.file} is unchanged on disk`);
      let outcome: RunOutcome | undefined;
      let restoreProblem: string | null = null;
      try {
        outcome = run(runner, suites, runner === 'pytest' ? m.file : null);
      } finally {
        // Restore only what this run wrote: if the file changed under the run (another
        // editor in the same tree), writing the original back would discard that edit, so
        // the run stops and names the file instead.
        if (readFileSync(path, 'utf8') !== mutated) {
          restoreProblem = `${m.label}: ${m.file} changed while the mutant ran; it is left as found. Restore it by hand and run alone.`;
        } else {
          writeFileSync(path, original);
          if (sha256(path) !== before) restoreProblem = `${m.label}: RESTORE FAILED for ${m.file}`;
          if (runner === 'pytest') clearPycache(m.file);
        }
      }
      if (restoreProblem !== null) throw new Error(restoreProblem);
      if (outcome === undefined) throw new Error(`${m.label}: no outcome`);
      const state = classify(m, outcome);
      rows.push({ spec: specPath, label: m.label, file: m.file, state, failed: outcome.failed, ...(m.equivalent === undefined ? {} : { equivalent: m.equivalent }) });
      console.log(`  ${state.padEnd(22)} ${String(outcome.failed).padStart(3)} failed  ${m.label}`);
    }
  }
  const states = rows.map((r) => r.state);
  const count = (s: MutantState) => states.filter((x) => x === s).length;
  console.log(
    `\n${rows.length} mutants: ${count('KILLED')} killed, ${count('EQUIVALENT')} equivalent, ${count('SURVIVED')} survived, ` +
      `${count('RAN NOTHING')} ran nothing, ${count('EQUIVALENT BUT KILLED')} written as equivalent but killed`,
  );
  if (jsonOut !== undefined) writeFileSync(jsonOut, `${JSON.stringify(rows, null, 2)}\n`);
  if (!runPasses(states)) process.exit(1);
}

main();
