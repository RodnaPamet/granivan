// A skill under .claude/skills/ holds no rule of its own: it points at a G rule of
// 02-architecture §11 or at a CLAUDE.md line, and every G id it cites is defined. Its
// front matter names it as its directory does, with a description.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { globalRules, skillProblems } from './lib/claude-md.ts';

const rules = globalRules(readRepoFile('docs/roadmap/02-architecture.md'));
const skills = repoFiles().filter((f) => /^\.claude\/skills\/[^/]+\/SKILL\.md$/.test(f));
const step = readRepoFile('.claude/skills/granivan-step/SKILL.md');
const REL = '.claude/skills/granivan-step/SKILL.md';

// The planted failures start from the real granivan-step skill and count only the
// problems a planted change adds, so each fails only when the check it names is broken.
const baseline = new Set(skillProblems(REL, step, rules));
const added = (text: string): string[] => skillProblems(REL, text, rules).filter((p) => !baseline.has(p));

test('the two skills of this repository exist', () => {
  expect(skills).toEqual(expect.arrayContaining(['.claude/skills/granivan-step/SKILL.md', '.claude/skills/why-no-trade/SKILL.md']));
});

test('every skill git lists is named for its directory and points at defined rules', () => {
  for (const file of skills) expect([file, skillProblems(file, readRepoFile(file), rules)]).toEqual([file, []]);
});

test('a front-matter name that is not the directory fails, and so does a missing one', () => {
  expect(added(step.replace('name: granivan-step', 'name: planted'))).toEqual([
    `${REL}: front matter name is "planted"; it must be "granivan-step", its directory`,
  ]);
  expect(added(step.replace('name: granivan-step\n', ''))).toEqual([
    `${REL}: front matter name is missing; it must be "granivan-step", its directory`,
  ]);
});

test('a skill with no description or no front matter fails', () => {
  expect(added(step.replace(/^description: .*\n/m, ''))).toEqual([`${REL}: front matter has no description`]);
  expect(added(step.replace(/^---\n[\s\S]*?\n---\n/, ''))).toEqual([`${REL} has no front matter between "---" lines`]);
});

test('a skill that cites an undefined rule fails', () => {
  expect(added(`${step}\nSee G99.\n`)).toEqual([`${REL} cites G99, which 02-architecture §11 does not define`]);
});

test('a skill that points at no rule and no CLAUDE.md line fails', () => {
  const planted = '---\nname: granivan-step\ndescription: Planted.\n---\n\nAlways do the planted thing.\n';
  expect(added(planted)).toEqual([`${REL} points at no G rule and no CLAUDE.md line; a skill holds no rule of its own`]);
});
