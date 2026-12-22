// The cycle record is a pipeline step of the cycle, never a tool (Step 1f item 2; §6.5, G25,
// G26, G35, G36): one module writes the `recorder.cycle` record (apps/worker's
// recorder/cycle-record.ts), one caller calls it (the skeleton cycle, in its claim
// transaction, right after the Proposal), and every other file that names the record type is
// declared here with what it does with it. A new writer, a new caller, or a file that names
// the type without being declared fails.
//
// The population is every file git lists outside docs/ and outside tests (a test may name the
// type freely: it reads records, it seals none in production). The record type and the
// function name are assembled at run time, so this file names neither.
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const TYPE = ['recorder', 'cycle'].join('.');
const SEAL_FN = ['seal', 'Cycle', 'Record'].join('');
const WRITER = 'apps/worker/src/recorder/cycle-record.ts';
const CALLER = 'apps/worker/src/queue/jobs/skeleton-cycle.ts';

/** Files that name the record type, and why. A new one is a reviewed change to this list. */
export const NAMES_THE_TYPE: Readonly<Record<string, string>> = {
  [WRITER]: 'the one writer',
  [CALLER]: 'the one caller, which names the type in its comment',
  'apps/worker/src/queue/job-classes.ts': 'the refused-recorded outcome, which names the record it commits',
  'packages/core/schemas/recorder.ts': 'the payload schema',
  'packages/core/schemas/ledger-record-types.ts': 'the record-type registry',
  'py/core/src/granivan_core/generated/ledger_record_types.py': "the registry's generated Python twin",
  'apps/console/src/replay/replay.ts': 'the replay, which reads the records',
  'apps/console/src/replay/command.ts': 'the replay command, which names the record it looks for',
  'scripts/dev/cycle-check.ts': "the dev stack's cycle check, which reads the record after the Proposal",
  'prisma/migrations/20261222200000_desk_views/migration.sql': "the desk's cycle view (Step 1h), which reads the records' outcome fields",
};

const isTest = (f: string) => f.startsWith('tests/') || /\.test\.ts$/.test(f) || /(^|\/)tests\//.test(f) || /(^|\/)test_[^/]*\.py$/.test(f);
const isText = (f: string) => /\.(ts|tsx|mts|js|mjs|py|sql|ya?ml|json)$/.test(f);

export interface Problem {
  readonly file: string;
  readonly why: string;
}

/** Every file that names the type undeclared, every call of the seal outside its one caller, every writer beside the one. */
export function cycleRecordProblems(files: ReadonlyMap<string, string>): Problem[] {
  const out: Problem[] = [];
  for (const [file, text] of files) {
    if (file.startsWith('docs/') || isTest(file) || !isText(file)) continue;
    if (text.includes(TYPE) && NAMES_THE_TYPE[file] === undefined) out.push({ file, why: `names ${TYPE} and is not declared` });
    if (file !== WRITER && file !== CALLER && new RegExp(`\\b${SEAL_FN}\\b`).test(text)) out.push({ file, why: `reaches ${SEAL_FN} outside the cycle` });
    if (file !== WRITER && new RegExp(`export\\s+(async\\s+)?function\\s+${SEAL_FN}\\b`).test(text)) out.push({ file, why: `defines a second ${SEAL_FN}` });
  }
  const writer = files.get(WRITER) ?? '';
  if (!new RegExp(`export\\s+async\\s+function\\s+${SEAL_FN}\\b`).test(writer)) out.push({ file: WRITER, why: `does not define ${SEAL_FN}` });
  const caller = files.get(CALLER) ?? '';
  if ((caller.match(new RegExp(`await ${SEAL_FN}\\(`, 'g')) ?? []).length !== 2) out.push({ file: CALLER, why: `does not seal the cycle record on both of its ends (a refusal and a Proposal)` });
  return out;
}

const population = repoFiles().filter((f) => !f.startsWith('docs/') && isText(f) && !isTest(f));
const real = new Map(population.map((f) => [f, readRepoFile(f, REPO_ROOT)]));

test('the population is read from git and holds the writer and its caller', () => {
  expect(population.length).toBeGreaterThan(100);
  expect(population).toContain(WRITER);
  expect(population).toContain(CALLER);
});

test('the real repository: one writer, one caller, every other file that names the type declared', () => {
  expect(cycleRecordProblems(real)).toEqual([]);
  // Every declared file exists and still names the type (a stale entry is removed, not kept).
  for (const f of Object.keys(NAMES_THE_TYPE)) expect([f, (real.get(f) ?? '').includes(TYPE)]).toEqual([f, true]);
});

const withPlant = (file: string, text: string) => cycleRecordProblems(new Map([...real, [file, text]]));

test.each([
  ['an Executor file that seals a cycle record by its type', 'services/executor/src/x.ts', `export const T = '${TYPE}';`, 'names'],
  ['a second job that calls the seal', 'apps/worker/src/queue/jobs/other.ts', `import { ${SEAL_FN} } from '../../recorder/cycle-record.ts';\nawait ${SEAL_FN}(tx, id, d, e, 1);`, 'reaches'],
  ['a tool that writes its own', 'scripts/dev/x.ts', `export async function ${SEAL_FN}() {}`, 'defines'],
  ['a Python writer', 'py/collector/x.py', `TYPE = "${TYPE}"\n`, 'names'],
])('a planted %s fails', (_name, file, text, word) => {
  const p = withPlant(file, text).filter((x) => x.file === file);
  expect(p.length).toBeGreaterThan(0);
  expect(p.map((x) => x.why).join(' ')).toContain(word);
});

test('a cycle that seals its record on one end only fails', () => {
  const caller = real.get(CALLER) ?? '';
  const once = caller.replace(new RegExp(`await ${SEAL_FN}\\(`), `await Promise.resolve(`);
  expect(cycleRecordProblems(new Map([...real, [CALLER, once]])).map((p) => p.file)).toContain(CALLER);
});

test('a test may name the type: it seals nothing in production', () => {
  expect(withPlant('apps/worker/src/x.test.ts', `const t = '${TYPE}';`)).toEqual([]);
});
