// G35: a guard or lint rule is named for the invariant it protects, never for the step,
// pull request, issue or phase that added it. A name like `0a2-helpers` tells a reader
// nothing about what turns it red, and it reads as safe to delete once its step is old.

/**
 * The shape of a step id, copied from STEP_TOKEN in scripts/roadmap/lib.mjs (an ES
 * module that Jest's CommonJS transform cannot load). The guard test runs that module
 * in a child process and fails when the two differ.
 */
export const STEP_TOKEN = String.raw`(?:0-pre|(?:1[0-9]|[0-9])(?:H-review|H-evidence|R|H|[a-z][0-9]?))`;

/** The directories that hold guards and lint rules. Every file under them is checked. */
export const RULE_DIRECTORIES: readonly string[] = ['tests/guards/', 'tests/py/', 'eslint-rules/'];

export const holdsRules = (rel: string): boolean => RULE_DIRECTORIES.some((d) => rel.startsWith(d));

// A name is checked with its separators made `-` and its case folded, so `0A2_x` and
// `0a2-x` are the same name. Each pattern matches whole `-`-separated parts.
const PART = (body: string): RegExp => new RegExp(`(?:^|-)(${body})(?=-|$)`, 'i');
const ID_PATTERNS: readonly { kind: string; re: RegExp }[] = [
  { kind: 'a step', re: PART(`(?:steps?-?)?${STEP_TOKEN}`) },
  { kind: 'a step', re: PART(String.raw`steps?-?\d+`) },
  { kind: 'a pull request', re: PART(String.raw`(?:pr|pull|pull-request)-?\d+`) },
  { kind: 'an issue', re: PART(String.raw`(?:issue|gh)-?\d+`) },
  { kind: 'a phase', re: PART(String.raw`phase-?\d+`) },
];

/** The part of a file or directory name that carries meaning: before the first dot, without a test_ prefix. */
export function stemOf(segment: string): string {
  const dot = segment.indexOf('.');
  const stem = dot < 0 ? segment : segment.slice(0, dot);
  return stem.replace(/^test_/, '');
}

/** The id a name is built on, or undefined when it names something else. */
export function stepIdIn(name: string): { kind: string; id: string } | undefined {
  const normal = name.toLowerCase().replace(/[_.\s]+/g, '-');
  for (const { kind, re } of ID_PATTERNS) {
    const m = re.exec(normal);
    if (m !== null) return { kind, id: m[1] as string };
  }
  return undefined;
}

/** One message per directory or file name, under a rule directory, that names a step, a pull request, an issue or a phase. */
export function guardNameProblems(rel: string): string[] {
  const root = RULE_DIRECTORIES.find((d) => rel.startsWith(d));
  if (root === undefined) return [];
  return rel
    .slice(root.length)
    .split('/')
    .flatMap((segment) => {
      const found = stepIdIn(stemOf(segment));
      if (found === undefined) return [];
      return [
        `${rel}: "${segment}" is named for ${found.kind} ("${found.id}"), not for the invariant it protects (G35). ` +
          'Rename it for the rule it holds; spell out a time span ("seven-day", not "7d").',
      ];
    });
}
