// The change-class check (docs/roadmap/02-architecture.md §13.4 and §13.5). Pure: no
// file system, no git, no network. scripts/ci/change-class.ts feeds it the pull
// request's body and its changed files, read live from the GitHub API.
//
// The class of a pull request is the higher of two answers:
// - the path rule below, which classes a change Significant when it touches a
//   soak-frozen component (G42), a schema, a security boundary, a CI gate or a file
//   that changes the resolved dependencies;
// - the class the body declares (a ticked box in its "Change class" section).
// So the body may raise the class and never lower it.
//
// A Significant or Live-affecting pull request carries a "Rollback plan" and a
// "Risk assessment" section. A section that is missing, empty, a placeholder or
// "N/A" fails the check.

export type ChangeClass = 'Standard' | 'Significant' | 'Live-affecting';

/** Lowest first. A class at or above Significant needs the two sections. */
export const CLASSES: readonly ChangeClass[] = ['Standard', 'Significant', 'Live-affecting'];

const rank = (c: ChangeClass): number => CLASSES.indexOf(c);
const higher = (a: ChangeClass, b: ChangeClass): ChangeClass => (rank(a) >= rank(b) ? a : b);

/** One entry of GET /repos/{owner}/{repo}/pulls/{n}/files. */
export interface ChangedFile {
  filename: string;
  previous_filename?: string;
}

export interface PathRule {
  /**
   * `dir`: the path or anything under it. `file`: exactly this path. `name`: this file
   * name at any depth, where `*` stands for any run of characters other than `/`.
   */
  kind: 'dir' | 'file' | 'name';
  path: string;
  why: string;
}

const SOAK = 'soak-frozen (G42)';
const GATE = 'a CI gate';
const SECRETS = 'the secret scan, a security boundary';
const DEPS = 'changes the resolved dependencies';

/**
 * The paths that force a change up to Significant. Directories match on a path
 * boundary: `packages/core` covers `packages/core/x` and not `packages/core-x/y`.
 */
export const SIGNIFICANT_PATHS: readonly PathRule[] = [
  // G42: the soak-frozen components. G42 leaves the worker's model-slot directory
  // (apps/worker/src/model-slots/, created in Step 0f) out of the freeze. A change there is
  // still Significant, for model authority rather than the soak: it matches first.
  { kind: 'dir', path: 'apps/worker/src/model-slots', why: 'the model slots: outside the soak freeze (G42), but model authority (G23, G46)' },
  { kind: 'dir', path: 'services/validator', why: SOAK },
  { kind: 'dir', path: 'services/executor', why: SOAK },
  { kind: 'dir', path: 'packages/core', why: SOAK },
  { kind: 'dir', path: 'packages/ledger', why: SOAK },
  { kind: 'dir', path: 'py/core', why: SOAK },
  { kind: 'dir', path: 'py/broker_*', why: SOAK },
  { kind: 'dir', path: 'py/quant', why: SOAK },
  { kind: 'dir', path: 'apps/worker', why: SOAK },
  { kind: 'dir', path: 'prisma', why: 'a schema migration' },
  // Step 0c: the per-role grant boundary and the migration runner (scripts/ is a gate already).
  { kind: 'dir', path: 'packages/db', why: 'the database client, grant manifest and migration runner, a security boundary' },
  // Step 0e: the start sequence every process runs (the live brake, the configuration and
  // secret checks, the database-binding check), a security boundary on every order path.
  { kind: 'dir', path: 'packages/runtime', why: 'the process start sequence, a security boundary' },
  { kind: 'file', path: 'prisma.config.ts', why: 'a schema migration' },
  { kind: 'dir', path: 'deploy', why: 'deployment, egress and the licence allowlist' },
  // The CI gates: what decides whether a pull request is green.
  { kind: 'dir', path: '.github', why: `${GATE} (workflows, actions, toolchain, Dependabot, this template)` },
  // The configuration of every gate, at any depth and in every file name its tool
  // reads, so moving a setting to another accepted name cannot lower the class.
  { kind: 'name', path: 'jest.config.*', why: GATE },
  { kind: 'name', path: '.swcrc', why: `${GATE} (how Jest compiles the tests)` },
  { kind: 'dir', path: 'tests/setup', why: `${GATE} (the network guard and the quarantine, G49 and G51)` },
  { kind: 'dir', path: 'tests/guards', why: GATE },
  { kind: 'dir', path: 'tests/helpers', why: `${GATE} (the population every guard reads)` },
  { kind: 'dir', path: 'tests/py', why: `${GATE} (the pytest network guard and population helper)` },
  { kind: 'file', path: 'tests/quarantine.json', why: `${GATE} (G51)` },
  { kind: 'name', path: 'conftest.py', why: `${GATE} (pytest setup, G49 and G51)` },
  { kind: 'name', path: 'pytest.ini', why: GATE },
  { kind: 'name', path: '.pytest.ini', why: GATE },
  { kind: 'name', path: 'tox.ini', why: GATE },
  { kind: 'name', path: 'setup.cfg', why: GATE },
  { kind: 'name', path: 'ruff.toml', why: GATE },
  { kind: 'name', path: '.ruff.toml', why: GATE },
  { kind: 'name', path: 'pyrightconfig.json', why: GATE },
  { kind: 'dir', path: 'scripts', why: GATE },
  { kind: 'name', path: 'eslint.config.*', why: GATE },
  { kind: 'dir', path: 'eslint-rules', why: GATE },
  { kind: 'name', path: 'tsconfig.json', why: GATE },
  { kind: 'name', path: 'tsconfig.*.json', why: GATE },
  // What git does to a file before the secret scan reads it (filters, encodings), and
  // who must review what.
  { kind: 'name', path: '.gitattributes', why: `${SECRETS} (git filters and encodings)` },
  { kind: 'name', path: 'CODEOWNERS', why: 'who reviews what' },
  // The secret scan: its patterns, its hook, its vectors and its one carve-out.
  { kind: 'file', path: '.secret-patterns', why: SECRETS },
  { kind: 'dir', path: '.githooks', why: SECRETS },
  { kind: 'dir', path: 'tests/fixtures/secrets', why: `${SECRETS} (files here are not scanned)` },
  { kind: 'dir', path: 'evals/secret-patterns', why: SECRETS },
  // Dependabot updates npm and uv at the root, so a bump changes only these files.
  // pyproject.toml at the root also holds the ruff, pyright and pytest settings.
  { kind: 'name', path: 'package.json', why: DEPS },
  { kind: 'name', path: 'package-lock.json', why: DEPS },
  { kind: 'name', path: 'npm-shrinkwrap.json', why: DEPS },
  { kind: 'name', path: '.npmrc', why: DEPS },
  { kind: 'name', path: '.nvmrc', why: DEPS },
  { kind: 'name', path: 'pyproject.toml', why: DEPS },
  { kind: 'name', path: 'uv.lock', why: DEPS },
  { kind: 'name', path: 'uv.toml', why: DEPS },
  { kind: 'name', path: '.python-version', why: DEPS },
];

function ruleMatches(rule: PathRule, path: string): boolean {
  if (rule.kind === 'file') return path === rule.path;
  if (rule.kind === 'name') {
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (!rule.path.includes('*')) return name === rule.path;
    const pattern = rule.path.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*');
    return new RegExp(`^${pattern}$`).test(name);
  }
  if (rule.path.endsWith('*')) {
    // `py/broker_*`: any directory whose name starts that way, and everything under it.
    const prefix = rule.path.slice(0, -1);
    return path.startsWith(prefix) && path.length > prefix.length && !path.slice(prefix.length).startsWith('/');
  }
  return path === rule.path || path.startsWith(`${rule.path}/`);
}

/** The first rule that classes `path` Significant, or undefined. */
export function significantRule(path: string): PathRule | undefined {
  const p = path.replace(/^\.\//, '');
  return SIGNIFICANT_PATHS.find((rule) => ruleMatches(rule, p));
}

export interface PathHit {
  path: string;
  rule: PathRule;
}

/** Every changed path the rule classes Significant. A rename counts at both ends. */
export function significantHits(files: readonly ChangedFile[]): PathHit[] {
  const hits: PathHit[] = [];
  for (const file of files) {
    const paths = [file.filename, ...(file.previous_filename === undefined ? [] : [file.previous_filename])];
    for (const path of new Set(paths)) {
      const rule = significantRule(path);
      if (rule !== undefined) hits.push({ path, rule });
    }
  }
  return hits;
}

// ---------------------------------------------------------------------------------
// The body.

interface Section {
  heading: string;
  content: string;
}

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * HTML comments blanked to spaces, line breaks kept, so nothing inside one is read
 * as a heading or as content. An unclosed comment hides the rest of the body, as
 * GitHub renders it.
 */
function blankComments(text: string): string {
  const blank = (s: string): string => s.replace(/[^\n]/g, ' ');
  const closed = text.replace(/<!--[\s\S]*?-->/g, blank);
  const open = closed.indexOf('<!--');
  return open < 0 ? closed : closed.slice(0, open) + blank(closed.slice(open));
}

export const ROLLBACK = { label: 'Rollback plan', heading: /\brollback\s+plan\b/i };
export const RISK = { label: 'Risk assessment', heading: /\brisk\s+assessment\b/i };
const CHANGE_CLASS = /\bchange\s+class\b/i;

/** The sections the check reads. A heading that names one ends any other one. */
const TRACKED: readonly RegExp[] = [ROLLBACK.heading, RISK.heading, CHANGE_CLASS];
const trackedName = (heading: string): number => TRACKED.findIndex((name) => name.test(heading));

/** Lines inside a fenced code block (fence lines included), by index. */
function fencedLines(lines: readonly string[]): boolean[] {
  let fence: string | undefined;
  return lines.map((line) => {
    const f = FENCE.exec(line)?.[1];
    if (f !== undefined) {
      if (fence === undefined) fence = f;
      else if (f[0] === fence[0] && f.length >= fence.length) fence = undefined;
      return true;
    }
    return fence !== undefined;
  });
}

/**
 * The body's ATX-heading sections. A heading inside a fenced code block or an HTML
 * comment is not one. A section runs to the next heading of the same or a higher level,
 * or to the first heading, at any level, that names another tracked section: a
 * "### Risk assessment" nested under "## Rollback plan" is its own section, and its
 * text never fills the rollback plan.
 */
function sections(body: string): Section[] {
  const lines = blankComments(body.replace(/\r\n?/g, '\n')).split('\n');
  const fenced = fencedLines(lines);
  const heads: { at: number; level: number; text: string }[] = [];
  lines.forEach((line, at) => {
    if (fenced[at] === true) return;
    const m = ATX.exec(line);
    if (m === null) return;
    const text = (m[2] ?? '').replace(/[ \t]+#+$/, '').trim();
    heads.push({ at, level: (m[1] as string).length, text });
  });
  return heads.map((h, i) => {
    const own = trackedName(h.text);
    const next = heads.slice(i + 1).find((n) => {
      if (n.level <= h.level) return true;
      const other = trackedName(n.text);
      return other >= 0 && other !== own;
    });
    return { heading: h.text, content: lines.slice(h.at + 1, next?.at ?? lines.length).join('\n') };
  });
}

function sectionsNamed(body: string, name: RegExp): Section[] {
  return sections(body).filter((s) => name.test(s.heading));
}

/** The HTML elements GitHub renders in a body; their tags are markup, not text. */
const HTML_TAG =
  /<\/?(?:a|abbr|b|bdi|bdo|blockquote|br|caption|center|cite|code|dd|del|details|dfn|div|dl|dt|em|font|h[1-6]|hr|i|img|input|ins|kbd|li|mark|ol|p|picture|pre|q|rp|rt|ruby|s|samp|small|source|span|strike|strong|sub|summary|sup|table|tbody|td|tfoot|th|thead|tr|tt|u|ul|var|video|wbr)\b[^<>]*>/gi;
const ENTITY = /&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/g;
/** Format characters (zero-width spaces, joiners, marks) and the letters that render blank. */
const INVISIBLE = /[\p{Cf}ᅟᅠㅤﾠ]/gu;
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
const LINK_DEFINITION = /^ {0,3}\[[^\]]+\]:/;
/** A line that starts a list item, a quote or a fence cannot be a setext heading's text. */
const BLOCK_START = /^\s*(?:[-*+>]|\d+[.)]|`{3,}|~{3,})/;

/**
 * What a reader sees in a section, as body text: HTML comments, headings (ATX and
 * setext), a <details> block's <summary> label, link reference definitions, images,
 * HTML tags, character entities and format characters removed; a link reduced to its
 * text; list markers, checkboxes, emphasis and fences removed; whitespace collapsed.
 * A heading is a label, not an answer, so a section holding only sub-headings is empty.
 */
export function visibleText(markdown: string): string {
  const lines = blankComments(markdown.replace(/\r\n?/g, '\n'))
    .replace(/<summary\b[^>]*>[\s\S]*?<\/summary\s*>/gi, ' ')
    .split('\n');
  const fenced = fencedLines(lines);
  const dropped = lines.map((line, at) => fenced[at] !== true && (ATX.test(line) || LINK_DEFINITION.test(line)));
  lines.forEach((line, at) => {
    const prev = lines[at - 1];
    if (at === 0 || prev === undefined || fenced[at] === true || fenced[at - 1] === true || dropped[at - 1] === true) return;
    if (SETEXT_UNDERLINE.test(line) && prev.trim() !== '' && !BLOCK_START.test(prev)) {
      dropped[at] = true;
      dropped[at - 1] = true;
    }
  });
  const kept: string[] = [];
  lines.forEach((line, at) => {
    if (dropped[at] === true) return;
    if (fenced[at] === true) {
      if (!FENCE.test(line)) kept.push(line);
      return;
    }
    kept.push(
      line
        .replace(/^\s*(?:>\s*)+/, '')
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
        .replace(/^\[[ xX]\]\s*/, ''),
    );
  });
  return kept
    .join(' ')
    .replace(/!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])/g, ' ')
    .replace(/\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, '$1')
    .replace(HTML_TAG, ' ')
    .replace(ENTITY, ' ')
    .replace(INVISIBLE, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const NON_ANSWERS = new Set([
  'n/a',
  'n.a',
  'na',
  'n a',
  'none',
  'nothing',
  'nil',
  'null',
  'not applicable',
  'not needed',
  'not required',
  'not necessary',
  'tbd',
  'tba',
  'todo',
  'to do',
]);
/** "None needed", "No rollback needed", "No risks identified" and the like. */
const NOTHING_NEEDED =
  /^(?:none|nothing|nil|no(?: (?:rollback|risks?|changes?))?(?: (?:plan|assessment))?)(?: (?:is|are))? (?:needed|required|necessary|applicable|identified|expected|known)$|^no (?:rollback|risks?)(?: (?:plan|assessment))?$/;
const POINTER = /^(?:see|as|same as|refer to) (?:above|below|the (?:description|body|summary))$/;
const LEADING_NON_ANSWER = /^(?:n\s*[/\\.-]?\s*a\.?|not applicable|tbd|todo)(?![a-z0-9])/;
const ONLY_PUNCTUATION = /^[\s\p{P}\p{S}\p{M}\p{C}]*$/u;
const ONLY_PLACEHOLDERS = /^(?:<[^<>]*>\s*)+$/;

/** Why a section's text says nothing, or undefined when it says something. */
export function nonAnswer(text: string): 'empty' | 'a placeholder' | 'N/A' | 'a pointer elsewhere' | undefined {
  const t = text.toLowerCase().trim();
  if (ONLY_PUNCTUATION.test(t)) return 'empty';
  if (ONLY_PLACEHOLDERS.test(t)) return 'a placeholder';
  const bare = t.replace(/[\s.!:;,]+$/, '').replace(/\s+/g, ' ');
  if (bare === 'placeholder' || bare === 'fill in' || bare === 'xxx') return 'a placeholder';
  // "N / A", "n\a", "N-A" and "n.a." read as N/A once the separators go.
  if (bare.replace(/[\s/\\.\-_|]+/g, '') === 'na') return 'N/A';
  if (NON_ANSWERS.has(bare) || NOTHING_NEEDED.test(bare) || LEADING_NON_ANSWER.test(t)) return 'N/A';
  if (POINTER.test(bare)) return 'a pointer elsewhere';
  return undefined;
}

/** One problem per required section that is missing, repeated or says nothing. */
export function analysisProblems(body: string): string[] {
  const problems: string[] = [];
  for (const { label, heading } of [ROLLBACK, RISK]) {
    const found = sectionsNamed(body, heading);
    if (found.length === 0) {
      problems.push(`the body has no "${label}" heading`);
      continue;
    }
    if (found.length > 1) {
      problems.push(`the body has ${found.length} "${label}" headings; keep one`);
      continue;
    }
    const why = nonAnswer(visibleText((found[0] as Section).content));
    if (why !== undefined) problems.push(`the "${label}" section is ${why === 'N/A' ? 'only "N/A"' : why === 'a pointer elsewhere' ? 'only a pointer elsewhere' : why}`);
  }
  return problems;
}

/** The highest class ticked in the body's "Change class" section, or undefined. */
export function declaredClass(body: string): ChangeClass | undefined {
  let declared: ChangeClass | undefined;
  for (const section of sectionsNamed(body, CHANGE_CLASS)) {
    for (const line of section.content.split('\n')) {
      const ticked = /^\s*[-*+]\s+\[[xX]\]\s+[*_]*\s*(standard|significant|live-affecting)\b/i.exec(line)?.[1];
      if (ticked === undefined) continue;
      const cls = CLASSES.find((c) => c.toLowerCase() === ticked.toLowerCase());
      if (cls !== undefined) declared = declared === undefined ? cls : higher(declared, cls);
    }
  }
  return declared;
}

/** GitHub lists at most 3000 files for a pull request. */
export const API_FILE_CAP = 3000;

/** A file list shorter than the pull request is not one the class can be decided from. */
export function fileListProblems(files: readonly ChangedFile[], changedFiles: number | undefined): string[] {
  if (files.length >= API_FILE_CAP) {
    return [`GitHub lists at most ${API_FILE_CAP} files and this pull request reached that; split it`];
  }
  if (changedFiles !== undefined && files.length < changedFiles) {
    return [`GitHub listed ${files.length} of ${changedFiles} changed files, so the class cannot be decided`];
  }
  return [];
}

export interface Verdict {
  pathClass: ChangeClass;
  declared: ChangeClass | undefined;
  effective: ChangeClass;
  hits: PathHit[];
  problems: string[];
}

export function judge(body: string, files: readonly ChangedFile[], changedFiles?: number): Verdict {
  const hits = significantHits(files);
  const pathClass: ChangeClass = hits.length > 0 ? 'Significant' : 'Standard';
  const declared = declaredClass(body);
  const effective = declared === undefined ? pathClass : higher(pathClass, declared);
  const problems = fileListProblems(files, changedFiles);
  if (rank(effective) >= rank('Significant')) problems.push(...analysisProblems(body));
  return { pathClass, declared, effective, hits, problems };
}
