// Usage: node scripts/ci/change-class.ts --event <name> [--pr <pull.json> --files <files.json>]
//
// The change-class check (.github/workflows/change-class.yml). --pr is the response of
// GET /repos/{owner}/{repo}/pulls/{n}; --files is GET .../pulls/{n}/files, fetched with
// `gh api --paginate --slurp` (an array of pages) or as one array. Both are read live by
// the workflow, so a re-run judges the body as it is now.
//
// Exit 0: an event that carries no pull request (push, workflow_dispatch, schedule), or
// the class is decided and its sections are there.
// Exit 1: a Significant or Live-affecting pull request without a real rollback plan or
// risk assessment, or a file list too short to decide the class.
// Exit 2: the inputs could not be read, or the event is one the check does not know
// (pull_request_target among them: it runs with the base's token on the author's text),
// so the check has not run and it fails.
//
// Nothing from the body is printed: it is the author's text, and a line of it could
// read as a workflow command. Paths are printed quoted, never at the start of a line.
import { readFileSync } from 'node:fs';
import { judge, type ChangedFile } from './lib/change-class.ts';

/** The one event the check judges. */
const PR_EVENT = 'pull_request';
/** Events that carry no pull request, so there is nothing to judge. */
const NO_PR_EVENTS = new Set(['push', 'workflow_dispatch', 'schedule']);

const args = process.argv.slice(2);
const value = (flag: string): string | undefined => {
  const at = args.indexOf(flag);
  return at >= 0 ? args[at + 1] : undefined;
};

function fail(message: string): never {
  console.error(`::error title=change-class could not run::${message}`);
  process.exit(2);
}

const event = value('--event') ?? process.env['GITHUB_EVENT_NAME'];
if (event === undefined || event === '') fail('no --event and no GITHUB_EVENT_NAME');
if (NO_PR_EVENTS.has(event)) {
  console.log(`change-class: the ${event} event carries no pull request, so there is nothing to judge.`);
  process.exit(0);
}
if (event !== PR_EVENT) fail(`the ${JSON.stringify(event)} event is not one this check judges`);

const prFile = value('--pr');
const filesFile = value('--files');
if (prFile === undefined || filesFile === undefined) fail('usage: change-class.ts --event <name> --pr <pull.json> --files <files.json>');

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    fail(`cannot read ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

const pr = readJson(prFile);
if (!isObj(pr)) fail(`${prFile} is not a pull request object`);
const body = pr['body'] === null || pr['body'] === undefined ? '' : pr['body'];
if (typeof body !== 'string') fail(`${prFile}: body is not a string`);
const changedFiles = pr['changed_files'];
if (typeof changedFiles !== 'number') fail(`${prFile}: changed_files is not a number`);

const listed = readJson(filesFile);
if (!Array.isArray(listed)) fail(`${filesFile} is not an array`);
const entries: unknown[] = listed.every((page) => Array.isArray(page)) ? listed.flat() : listed;
const files: ChangedFile[] = entries.map((entry, i) => {
  if (!isObj(entry) || typeof entry['filename'] !== 'string') fail(`${filesFile}: entry ${i} has no filename`);
  const previous = entry['previous_filename'];
  return typeof previous === 'string' ? { filename: entry['filename'], previous_filename: previous } : { filename: entry['filename'] };
});

const verdict = judge(body, files, changedFiles);
console.log(`change-class: ${files.length} changed files; the path rule says ${verdict.pathClass}.`);
for (const hit of verdict.hits.slice(0, 20)) console.log(`  - ${JSON.stringify(hit.path)}: ${hit.rule.why}`);
if (verdict.hits.length > 20) console.log(`  - and ${verdict.hits.length - 20} more`);
console.log(`change-class: the body declares ${verdict.declared ?? 'no class'}; the class is ${verdict.effective}.`);
if (verdict.declared !== undefined && verdict.declared !== verdict.effective) {
  console.log(`change-class: the path rule raised the declared ${verdict.declared} to ${verdict.effective}; a body may raise the class, never lower it.`);
}
if (verdict.problems.length === 0) {
  if (verdict.effective !== 'Standard') console.log('change-class: the body carries a rollback plan and a risk assessment.');
  process.exit(0);
}
for (const problem of verdict.problems) console.error(`::error title=change-class::${verdict.effective}: ${problem}`);
console.error(
  'change-class: a Significant or Live-affecting pull request carries a "Rollback plan" and a "Risk assessment" ' +
    'heading, each with real text (not empty, not a placeholder, not "N/A"). Edit the body; the check runs again.',
);
process.exit(1);
