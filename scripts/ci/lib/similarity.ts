// G33: the similarity scan. Finds any file in this repository that shares a run of at
// least `min_token_run` tokens with a file of a copyleft or unlicensed repository that
// docs/roadmap/04-port-github.md names. The sources and the run length live in
// deploy/similarity-sources.yaml. scripts/ci/similarity-scan.ts fetches the sources and
// runs this; .github/workflows/similarity-scan.yml runs that weekly and on dispatch.
//
// Pure: no file system, process or network access.
//
// Tokens are language-agnostic: identifiers and words, numbers, and each other
// non-space character on its own. Whitespace is dropped, and so are comments, in the
// comment syntax the file's name implies (// and /* */, #, --, or <!-- -->). A string
// literal is kept, so a comment marker inside one does not start a comment.
//
// Matching hashes every window of `minRun` tokens in this repository into an index,
// then rolls the same hash over each source file. A hash hit is checked token by token
// (a hash collision is never reported) and extended to the longest shared run. A
// window seeds a match only when it holds enough distinct tokens: a run of `0, 0, 0`
// or of closing brackets is not evidence of copying, and it would make the matcher
// quadratic. A seeded run still extends through such a stretch.
import { parse as parseYaml } from 'yaml';

// ── Tokens ─────────────────────────────────────────────────────────────────────────────

export type CommentStyle = 'c' | 'hash' | 'dash' | 'markup' | 'none';

const C_LIKE = [
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'hxx', 'ipp', 'inl',
  'rs', 'go', 'java', 'kt', 'kts', 'scala', 'cs', 'swift', 'dart', 'proto', 'css', 'scss', 'less', 'groovy', 'gradle',
  'zig', 'sol', 'm', 'mm', 'php', 'jsonc', 'json5', 'v', 'sv',
];
const HASH = [
  'py', 'pyi', 'pyx', 'pxd', 'sh', 'bash', 'zsh', 'fish', 'yml', 'yaml', 'toml', 'rb', 'pl', 'pm', 'r', 'cfg', 'conf',
  'ini', 'mk', 'cmake', 'nix', 'tf', 'hcl', 'ps1', 'properties', 'env', 'gitignore', 'gitattributes', 'dockerignore',
  'npmrc', 'editorconfig', 'awk', 'tcl', 'jl', 'ex', 'exs', 'nim', 'cr', 'coffee',
];
const DASH = ['sql', 'lua', 'hs', 'lhs', 'elm', 'ada', 'adb', 'ads'];
const MARKUP = ['html', 'htm', 'xml', 'xhtml', 'svg', 'md', 'markdown', 'mdx', 'vue', 'svelte'];
const HASH_NAMES = ['dockerfile', 'makefile', 'gnumakefile', 'rakefile', 'gemfile', 'cmakelists.txt', 'procfile', 'justfile'];

const STYLE_BY_EXTENSION = new Map<string, CommentStyle>([
  ...C_LIKE.map((e): [string, CommentStyle] => [e, 'c']),
  ...HASH.map((e): [string, CommentStyle] => [e, 'hash']),
  ...DASH.map((e): [string, CommentStyle] => [e, 'dash']),
  ...MARKUP.map((e): [string, CommentStyle] => [e, 'markup']),
]);

/** The comment syntax a file's name implies; 'none' strips nothing. */
export function commentStyleFor(path: string): CommentStyle {
  const name = (path.slice(path.lastIndexOf('/') + 1) || path).toLowerCase();
  if (HASH_NAMES.includes(name) || name.startsWith('dockerfile.') || name.endsWith('.dockerfile')) return 'hash';
  const dot = name.lastIndexOf('.');
  if (dot < 0) return 'none';
  // `.gitignore` has an empty stem: the extension is the whole name after the dot.
  return STYLE_BY_EXTENSION.get(name.slice(dot + 1)) ?? 'none';
}

const NEWLINE = 10;

/**
 * The text with every comment replaced by spaces (newlines kept, so line numbers hold).
 * String literals are skipped over, so a comment marker inside one is text.
 */
export function stripComments(text: string, style: CommentStyle): string {
  if (style === 'none') return text;
  const out: string[] = [];
  let kept = 0; // text[kept, i) is copied as is when the next comment starts
  const blank = (from: number, to: number): void => {
    out.push(text.slice(kept, from));
    out.push(text.slice(from, to).replace(/[^\n]/g, ' '));
    kept = to;
  };
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i] as string;
    if (style === 'markup') {
      if (text.startsWith('<!--', i)) {
        const end = text.indexOf('-->', i + 4);
        const to = end < 0 ? n : end + 3;
        blank(i, to);
        i = to;
      } else i += 1;
      continue;
    }
    // A string literal: skip to its closing quote. ' and " end at a newline too.
    if (ch === '"' || ch === "'" || (ch === '`' && style === 'c')) {
      const triple = style === 'hash' && text.startsWith(ch.repeat(3), i);
      const close = triple ? ch.repeat(3) : ch;
      let j = i + close.length;
      while (j < n) {
        const c = text[j] as string;
        if (c === '\\') {
          j += 2;
          continue;
        }
        if (text.startsWith(close, j)) {
          j += close.length;
          break;
        }
        if (!triple && ch !== '`' && c === '\n') break;
        j += 1;
      }
      i = j;
      continue;
    }
    let commentEnd = -1;
    if (style === 'c' && ch === '/' && text[i + 1] === '/') commentEnd = lineEnd(text, i);
    else if (style === 'c' && ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      commentEnd = end < 0 ? n : end + 2;
    } else if (style === 'hash' && ch === '#') commentEnd = lineEnd(text, i);
    else if (style === 'dash' && ch === '-' && text[i + 1] === '-') commentEnd = lineEnd(text, i);
    if (commentEnd >= 0) {
      blank(i, commentEnd);
      i = commentEnd;
    } else i += 1;
  }
  out.push(text.slice(kept));
  return out.join('');
}

function lineEnd(text: string, from: number): number {
  const end = text.indexOf('\n', from);
  return end < 0 ? text.length : end;
}

// An identifier or word; a number (with its suffix, decimal point and exponent letters);
// any other single non-space character.
const TOKEN = /[\p{L}\p{M}_$][\p{L}\p{M}\p{N}_$]*|\p{N}[\p{L}\p{M}\p{N}_.]*|\S/gu;

/** Calls `visit` with each token of the file and the 1-based line it starts on. */
export function forEachToken(path: string, text: string, visit: (token: string, line: number) => void): void {
  const code = stripComments(text, commentStyleFor(path));
  let line = 1;
  let at = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(code); m !== null; m = TOKEN.exec(code)) {
    for (; at < m.index; at += 1) if (code.charCodeAt(at) === NEWLINE) line += 1;
    visit(m[0], line);
  }
}

export function tokenize(path: string, text: string): { tokens: string[]; lines: number[] } {
  const tokens: string[] = [];
  const lines: number[] = [];
  forEachToken(path, text, (t, l) => {
    tokens.push(t);
    lines.push(l);
  });
  return { tokens, lines };
}

// ── The index of this repository ───────────────────────────────────────────────────────

export interface IndexedFile {
  readonly path: string;
  readonly ids: Int32Array;
  readonly lines: Uint32Array;
}

export interface TokenIndex {
  readonly minRun: number;
  /** A window seeds a match only with at least this many distinct tokens. */
  readonly minDistinct: number;
  readonly vocab: ReadonlyMap<string, number>;
  readonly files: readonly IndexedFile[];
  /** Window hash -> encoded (file, position) of every window that starts a run. */
  readonly windows: ReadonlyMap<number, number | number[]>;
  readonly tokenCount: number;
}

// (file index, token position) packed into one safe integer.
const POSITION_SPAN = 2 ** 26;
const encode = (file: number, pos: number): number => file * POSITION_SPAN + pos;
const fileOf = (code: number): number => Math.floor(code / POSITION_SPAN);
const posOf = (code: number): number => code % POSITION_SPAN;

const BASE = 0x01000193;

/** FNV-1a over the UTF-16 code units, never 0. */
function tokenHash(token: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < token.length; i += 1) h = Math.imul(h ^ token.charCodeAt(i), 0x01000193);
  return h >>> 0 || 1;
}

function power(base: number, exponent: number): number {
  let r = 1;
  for (let i = 0; i < exponent; i += 1) r = Math.imul(r, base);
  return r >>> 0;
}

/** The distinct-token floor for a window seed: 12, or a quarter of a short run. */
export function minDistinctFor(minRun: number): number {
  return Math.max(2, Math.min(12, Math.floor(minRun / 4)));
}

/**
 * Calls `visit(position, hash)` for every window of `k` ids that holds no -1 (a token
 * the index has never seen, which cannot be part of a match) and at least
 * `minDistinct` distinct ids.
 */
function forEachWindow(
  ids: Int32Array,
  values: Uint32Array,
  k: number,
  minDistinct: number,
  counts: Int32Array,
  visit: (pos: number, hash: number) => void,
): void {
  const top = power(BASE, k - 1);
  let start = 0;
  while (start + k <= ids.length) {
    // Find the next stretch of k ids with no -1 in it.
    let bad = -1;
    for (let j = start; j < start + k; j += 1) if ((ids[j] as number) < 0) bad = j;
    if (bad >= 0) {
      start = bad + 1;
      continue;
    }
    let hash = 0;
    let distinct = 0;
    for (let j = start; j < start + k; j += 1) {
      const id = ids[j] as number;
      hash = (Math.imul(hash, BASE) + (values[id] as number)) >>> 0;
      if (counts[id] === 0) distinct += 1;
      counts[id] = (counts[id] as number) + 1;
    }
    let pos = start;
    for (;;) {
      if (distinct >= minDistinct) visit(pos, hash);
      const next = pos + k;
      const out = ids[pos] as number;
      counts[out] = (counts[out] as number) - 1;
      if (counts[out] === 0) distinct -= 1;
      if (next >= ids.length || (ids[next] as number) < 0) {
        // Clear the counts of the window that just ended, then look past the gap.
        for (let j = pos + 1; j < next; j += 1) counts[ids[j] as number] = 0;
        start = next + 1;
        break;
      }
      const inId = ids[next] as number;
      if (counts[inId] === 0) distinct += 1;
      counts[inId] = (counts[inId] as number) + 1;
      hash = (Math.imul((hash - Math.imul(values[out] as number, top)) >>> 0, BASE) + (values[inId] as number)) >>> 0;
      pos += 1;
    }
  }
}

export interface RepositoryFile {
  readonly path: string;
  readonly text: string;
}

/** Indexes every window of `minRun` tokens in this repository's files. */
export function buildIndex(files: readonly RepositoryFile[], minRun: number): TokenIndex {
  if (!Number.isInteger(minRun) || minRun < 2) throw new Error(`similarity: minRun must be an integer of at least 2, not ${minRun}`);
  const vocab = new Map<string, number>();
  const indexed: IndexedFile[] = [];
  let tokenCount = 0;
  for (const f of files) {
    const ids: number[] = [];
    const lines: number[] = [];
    forEachToken(f.path, f.text, (t, l) => {
      let id = vocab.get(t);
      if (id === undefined) {
        id = vocab.size;
        vocab.set(t, id);
      }
      ids.push(id);
      lines.push(l);
    });
    if (ids.length >= POSITION_SPAN) throw new Error(`similarity: ${f.path} has more than ${POSITION_SPAN} tokens`);
    indexed.push({ path: f.path, ids: Int32Array.from(ids), lines: Uint32Array.from(lines) });
    tokenCount += ids.length;
  }
  const values = valuesOf(vocab);
  const minDistinct = minDistinctFor(minRun);
  const counts = new Int32Array(vocab.size);
  const windows = new Map<number, number | number[]>();
  indexed.forEach((f, fi) =>
    forEachWindow(f.ids, values, minRun, minDistinct, counts, (pos, hash) => {
      const code = encode(fi, pos);
      const had = windows.get(hash);
      if (had === undefined) windows.set(hash, code);
      else if (typeof had === 'number') windows.set(hash, [had, code]);
      else had.push(code);
    }),
  );
  return { minRun, minDistinct, vocab, files: indexed, windows, tokenCount };
}

function valuesOf(vocab: ReadonlyMap<string, number>): Uint32Array {
  const values = new Uint32Array(vocab.size);
  for (const [token, id] of vocab) values[id] = tokenHash(token);
  return values;
}

// The hash values per id, computed once per index.
const VALUES = new WeakMap<TokenIndex, Uint32Array>();
function indexValues(index: TokenIndex): Uint32Array {
  let v = VALUES.get(index);
  if (v === undefined) {
    v = valuesOf(index.vocab);
    VALUES.set(index, v);
  }
  return v;
}

// ── Matching one source file ───────────────────────────────────────────────────────────

/** One maximal run of identical tokens shared by a file here and a source file. */
export interface SharedRun {
  /** The file in this repository. */
  readonly file: string;
  readonly fileLines: readonly [number, number];
  /** The file in the source repository. */
  readonly source: string;
  readonly sourceLines: readonly [number, number];
  /** The run length in tokens; at least the index's minRun. */
  readonly length: number;
}

/** Every maximal shared run of at least `index.minRun` tokens between `source` and the index. */
export function sharedRuns(index: TokenIndex, source: RepositoryFile): SharedRun[] {
  const k = index.minRun;
  const ids: number[] = [];
  const lines: number[] = [];
  forEachToken(source.path, source.text, (t, l) => {
    ids.push(index.vocab.get(t) ?? -1);
    lines.push(l);
  });
  if (ids.length < k || index.windows.size === 0) return [];
  const sIds = Int32Array.from(ids);
  const values = indexValues(index);
  const counts = new Int32Array(index.vocab.size);
  // (file, diagonal) -> the source position the last run on it ended at.
  const runEnds = new Map<string, number>();
  const runs: SharedRun[] = [];
  forEachWindow(sIds, values, k, index.minDistinct, counts, (sp, hash) => {
    const hit = index.windows.get(hash);
    if (hit === undefined) return;
    for (const code of typeof hit === 'number' ? [hit] : hit) {
      const fi = fileOf(code);
      const gp = posOf(code);
      const key = `${fi}:${gp - sp}`;
      if ((runEnds.get(key) ?? -1) > sp) continue; // inside a run already reported
      const g = index.files[fi] as IndexedFile;
      let length = 0;
      while (sp + length < sIds.length && gp + length < g.ids.length && sIds[sp + length] === g.ids[gp + length]) length += 1;
      if (length < k) continue; // a hash collision
      // A run whose first tokens are too uniform to seed a window starts before sp.
      let back = 0;
      while (sp - back > 0 && gp - back > 0 && sIds[sp - back - 1] === g.ids[gp - back - 1]) back += 1;
      const s0 = sp - back;
      const g0 = gp - back;
      length += back;
      runEnds.set(key, s0 + length);
      runs.push({
        file: g.path,
        fileLines: [g.lines[g0] as number, g.lines[g0 + length - 1] as number],
        source: source.path,
        sourceLines: [lines[s0] as number, lines[s0 + length - 1] as number],
        length,
      });
    }
  });
  return runs;
}

// ── The sources file ───────────────────────────────────────────────────────────────────

export const SOURCES_FILE = 'deploy/similarity-sources.yaml';
export const UNPINNED = 'unpinned';
export const UNRESOLVED = 'unresolved';
export const MIN_TOKEN_RUN_RANGE = [20, 500] as const;

export interface SimilaritySource {
  /** owner/name on GitHub, as the docs write it, or `unresolved` when they name no owner. */
  readonly repository: string;
  readonly licence: string;
  /** A full commit SHA, or `unpinned` (the scan reads the default branch and fails). */
  readonly commit: string;
  readonly why: string;
  /** The other names the docs use for it. */
  readonly namedAs: readonly string[];
}

export interface ExcludedSource {
  readonly name: string;
  readonly licence: string;
  readonly reason: string;
  readonly namedAs: readonly string[];
}

export interface NotCompared {
  readonly path: string;
  readonly reason: string;
}

export interface SimilaritySources {
  readonly minTokenRun: number;
  readonly sources: readonly SimilaritySource[];
  readonly excluded: readonly ExcludedSource[];
  readonly notCompared: readonly NotCompared[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
// owner/name: an owner is letters, digits and hyphens; a name is never only dots.
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.+$)[A-Za-z0-9_.-]+$/;
const SHA = /^[0-9a-f]{40}$/;

function keyProblems(where: string, entry: Obj, required: readonly string[], optional: readonly string[]): string[] {
  const problems: string[] = [];
  for (const key of required) if (!(key in entry)) problems.push(`${where}: ${key} is required`);
  for (const key of Object.keys(entry)) {
    if (!required.includes(key) && !optional.includes(key)) problems.push(`${where}: unknown key ${key}`);
  }
  return problems;
}

function text(where: string, entry: Obj, key: string, problems: string[]): string {
  const v = entry[key];
  if (typeof v !== 'string' || v.trim() === '') {
    if (key in entry) problems.push(`${where}: ${key} must be a non-empty string`);
    return '';
  }
  return v.trim();
}

function names(where: string, entry: Obj, problems: string[]): string[] {
  const v = entry['named_as'];
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length === 0 || !v.every((n) => typeof n === 'string' && n.trim() !== '')) {
    problems.push(`${where}: named_as must be a non-empty list of names`);
    return [];
  }
  return v.map((n) => String(n).trim());
}

/** Parses and checks deploy/similarity-sources.yaml. A file with any problem yields none. */
export function parseSimilaritySources(yamlText: string): { sources?: SimilaritySources; problems: string[] } {
  const problems: string[] = [];
  let doc: unknown;
  try {
    doc = parseYaml(yamlText);
  } catch (err) {
    return { problems: [`${SOURCES_FILE}: not valid YAML (${(err as Error).message})`] };
  }
  if (!isObj(doc)) return { problems: [`${SOURCES_FILE}: not a mapping`] };
  problems.push(...keyProblems(SOURCES_FILE, doc, ['min_token_run', 'sources', 'excluded', 'not_compared'], []));

  const run = doc['min_token_run'];
  const [low, high] = MIN_TOKEN_RUN_RANGE;
  if ('min_token_run' in doc && (typeof run !== 'number' || !Number.isInteger(run) || run < low || run > high)) {
    problems.push(`${SOURCES_FILE}: min_token_run must be an integer from ${low} to ${high}`);
  }

  const list = (key: string): Obj[] => {
    const v = doc[key];
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      problems.push(`${SOURCES_FILE}: ${key} must be a list`);
      return [];
    }
    return v.flatMap((e, i) => {
      if (isObj(e)) return [e];
      problems.push(`${SOURCES_FILE}: ${key}[${i}] must be a mapping`);
      return [];
    });
  };

  const sources: SimilaritySource[] = list('sources').map((e, i) => {
    const where = `${SOURCES_FILE}: sources[${i}]`;
    problems.push(...keyProblems(where, e, ['repository', 'licence', 'commit', 'why'], ['named_as']));
    const repository = text(where, e, 'repository', problems);
    const commit = text(where, e, 'commit', problems);
    const namedAs = names(where, e, problems);
    if (repository !== '' && repository !== UNRESOLVED && !REPOSITORY.test(repository)) {
      problems.push(`${where}: repository must be owner/name or ${UNRESOLVED}, not "${repository}"`);
    }
    if (repository === UNRESOLVED && namedAs.length === 0) problems.push(`${where}: an ${UNRESOLVED} repository needs named_as`);
    if (commit !== '' && commit !== UNPINNED && !SHA.test(commit)) {
      problems.push(`${where}: commit must be a full 40-character SHA or ${UNPINNED}, not "${commit}"`);
    }
    if (repository === UNRESOLVED && commit !== UNPINNED) problems.push(`${where}: an ${UNRESOLVED} repository cannot be pinned`);
    return { repository, licence: text(where, e, 'licence', problems), commit, why: text(where, e, 'why', problems), namedAs };
  });
  if ('sources' in doc && sources.length === 0) problems.push(`${SOURCES_FILE}: sources is empty`);

  const excluded: ExcludedSource[] = list('excluded').map((e, i) => {
    const where = `${SOURCES_FILE}: excluded[${i}]`;
    problems.push(...keyProblems(where, e, ['name', 'licence', 'reason'], ['named_as']));
    return {
      name: text(where, e, 'name', problems),
      licence: text(where, e, 'licence', problems),
      reason: text(where, e, 'reason', problems),
      namedAs: names(where, e, problems),
    };
  });

  const notCompared: NotCompared[] = list('not_compared').map((e, i) => {
    const where = `${SOURCES_FILE}: not_compared[${i}]`;
    problems.push(...keyProblems(where, e, ['path', 'reason'], []));
    const path = text(where, e, 'path', problems);
    if (/[*?[\]{}]/.test(path) || path.endsWith('/')) problems.push(`${where}: path must name one file exactly, not "${path}"`);
    return { path, reason: text(where, e, 'reason', problems) };
  });

  const seen = new Map<string, string>();
  const claim = (name: string, where: string): void => {
    if (name === '' || name === UNRESOLVED) return;
    const key = name.toLowerCase();
    const first = seen.get(key);
    if (first !== undefined) problems.push(`${where}: "${name}" is already listed at ${first}`);
    else seen.set(key, where);
  };
  sources.forEach((s, i) => [s.repository, ...s.namedAs].forEach((n) => claim(n, `sources[${i}]`)));
  excluded.forEach((x, i) => [x.name, ...x.namedAs].forEach((n) => claim(n, `excluded[${i}]`)));
  const paths = new Set<string>();
  notCompared.forEach((n, i) => {
    if (paths.has(n.path)) problems.push(`${SOURCES_FILE}: not_compared[${i}]: ${n.path} is listed twice`);
    paths.add(n.path);
  });

  if (problems.length > 0) return { problems };
  return { sources: { minTokenRun: run as number, sources, excluded, notCompared }, problems };
}

// ── The report ─────────────────────────────────────────────────────────────────────────

export interface SourceScan {
  readonly source: SimilaritySource;
  /** The commit read, or null when the repository could not be read. */
  readonly sha: string | null;
  readonly filesCompared: number;
  readonly binaryFiles: number;
  readonly runs: readonly SharedRun[];
  /** Why the source could not be scanned; null when it was. */
  readonly error: string | null;
}

export interface ScanReport {
  readonly minTokenRun: number;
  readonly filesHere: number;
  readonly scans: readonly SourceScan[];
}

/** The pairs of files with shared runs, longest first, one line per pair. */
export function hitPairs(scan: SourceScan): { file: string; source: string; longest: SharedRun; runs: number; tokens: number }[] {
  const pairs = new Map<string, { file: string; source: string; longest: SharedRun; runs: number; tokens: number }>();
  for (const r of scan.runs) {
    const key = `${r.file}\0${r.source}`;
    const p = pairs.get(key);
    if (p === undefined) pairs.set(key, { file: r.file, source: r.source, longest: r, runs: 1, tokens: r.length });
    else pairs.set(key, { ...p, longest: r.length > p.longest.length ? r : p.longest, runs: p.runs + 1, tokens: p.tokens + r.length });
  }
  return [...pairs.values()].sort((a, b) => b.longest.length - a.longest.length || a.file.localeCompare(b.file) || a.source.localeCompare(b.source));
}

/**
 * Why the run is not complete and clean: an unresolved or unpinned source, a pinned
 * source read at another commit, a source that could not be read, or any hit. An empty
 * list is the only clean result.
 */
export function incompleteReasons(report: ScanReport): string[] {
  const reasons: string[] = [];
  if (report.filesHere === 0) reasons.push('no file of this repository was compared');
  for (const s of report.scans) {
    const name = s.source.repository === UNRESOLVED ? s.source.namedAs.join(' / ') : s.source.repository;
    if (s.source.repository === UNRESOLVED) {
      reasons.push(`${name}: the docs name no repository for it, so it was not scanned`);
      continue;
    }
    if (s.error !== null) reasons.push(`${name}: not scanned (${s.error})`);
    else if (s.source.commit === UNPINNED) reasons.push(`${name}: unpinned; read at ${s.sha ?? 'an unknown commit'}, pin it`);
    else if (s.sha !== s.source.commit) reasons.push(`${name}: pinned to ${s.source.commit} but read at ${s.sha ?? 'an unknown commit'}`);
    if (s.error === null && s.filesCompared === 0) reasons.push(`${name}: no file was compared`);
    if (s.runs.length > 0) reasons.push(`${name}: ${hitPairs(s).length} file pair(s) share a run of ${report.minTokenRun} tokens or more`);
  }
  return reasons;
}

const span = ([a, b]: readonly [number, number]): string => (a === b ? `${a}` : `${a}-${b}`);

/**
 * Text from a source (its file paths, git's error output) as an inline code span:
 * inside one GitHub renders no markdown, links no @mention and no #reference, and
 * notifies nobody. The fence is longer than any backtick run inside, a `|` is escaped
 * so a table cell cannot be split, and line breaks become spaces.
 */
export function codeSpan(text: string): string {
  const flat = text.replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|');
  const longest = Math.max(0, ...[...flat.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = flat.startsWith('`') || flat.endsWith('`') || flat.startsWith(' ') || flat.endsWith(' ') ? ' ' : '';
  return `${fence}${pad}${flat}${pad}${fence}`;
}

/** The markdown report: one table row per source, then one row per hit pair. */
export function renderReport(report: ScanReport, limit = 200): string {
  const out: string[] = ['## Similarity scan (G33)', ''];
  const hits = report.scans.reduce((n, s) => n + hitPairs(s).length, 0);
  const reasons = incompleteReasons(report);
  out.push(
    `A hit is a run of at least ${report.minTokenRun} tokens shared by a file here and a file of a source. ` +
      `${report.filesHere} file(s) here compared against ${report.scans.length} source(s); ${hits} hit pair(s).`,
    '',
    reasons.length === 0 ? '**Complete and clean.**' : `**Not complete or not clean** (${reasons.length} reason(s) below).`,
    '',
    '| Source | Licence | Pinned | Commit read | Files compared | Binary skipped | Hit pairs |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const s of report.scans) {
    const name = s.source.repository === UNRESOLVED ? `${s.source.namedAs.join(' / ')} (no repository)` : s.source.repository;
    const read = s.error !== null ? `not read: ${codeSpan(s.error)}` : (s.sha ?? '—');
    out.push(
      `| ${name} | ${s.source.licence} | ${s.source.commit === UNPINNED ? 'no' : 'yes'} | ${read} | ${s.filesCompared} | ${s.binaryFiles} | ${hitPairs(s).length} |`,
    );
  }
  if (reasons.length > 0) out.push('', '### Why the run is not complete and clean', '', ...reasons.map((r) => `- ${codeSpan(r)}`));
  const rows = report.scans.flatMap((s) => hitPairs(s).map((p) => ({ s, p })));
  if (rows.length > 0) {
    out.push('', '### Hits', '', '| File here | Lines | Source | Source file | Lines | Longest run | Runs |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const { s, p } of rows.slice(0, limit)) {
      out.push(
        `| ${codeSpan(p.file)} | ${span(p.longest.fileLines)} | ${s.source.repository} | ${codeSpan(p.source)} | ${span(p.longest.sourceLines)} | ${p.longest.length} | ${p.runs} |`,
      );
    }
    if (rows.length > limit) out.push('', `And ${rows.length - limit} more pair(s); the JSON line in the log lists them all.`);
  }
  return `${out.join('\n')}\n`;
}

/** The whole report as one JSON object, for the log. */
export function reportJson(report: ScanReport): string {
  return JSON.stringify({
    minTokenRun: report.minTokenRun,
    filesHere: report.filesHere,
    complete: incompleteReasons(report).length === 0,
    reasons: incompleteReasons(report),
    sources: report.scans.map((s) => ({
      repository: s.source.repository,
      namedAs: s.source.namedAs,
      licence: s.source.licence,
      pinned: s.source.commit === UNPINNED ? null : s.source.commit,
      read: s.sha,
      error: s.error,
      filesCompared: s.filesCompared,
      binaryFiles: s.binaryFiles,
      hits: hitPairs(s).map((p) => ({
        file: p.file,
        fileLines: p.longest.fileLines,
        source: p.source,
        sourceLines: p.longest.sourceLines,
        longest: p.longest.length,
        runs: p.runs,
        tokens: p.tokens,
      })),
    })),
  });
}

// ── What a run does with its result ───────────────────────────────────────────────────

export const ISSUE_TITLE = 'Similarity scan: files share code with a copyleft or unlicensed source (G33)';
/** An issue body holds at most 65,536 characters; the full list is in the run's log. */
export const ISSUE_BODY_LIMIT = 60_000;

/** 0 only when the run is complete and clean; 1 otherwise. */
export const scanExitCode = (report: ScanReport): 0 | 1 => (incompleteReasons(report).length === 0 ? 0 : 1);

export function issueBody(markdown: string, runUrl: string): string {
  const cut = markdown.length > ISSUE_BODY_LIMIT;
  return `${markdown.slice(0, ISSUE_BODY_LIMIT)}${cut ? '\n\n(cut short; the run log has the full list)' : ''}\n\nRun: ${runUrl}\n`;
}

export type IssueAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'open'; readonly title: string; readonly body: string }
  | { readonly kind: 'comment'; readonly issue: number; readonly body: string }
  | { readonly kind: 'close'; readonly issue: number; readonly comment: string };

/**
 * What a run with --issue does: hits open the issue, or comment on the open one; a
 * complete and clean run closes the open one. A run that is incomplete but found no
 * hit changes nothing: it cannot say the code is clean, and its exit code reports it.
 */
export function issueAction(report: ScanReport, markdown: string, runUrl: string, openIssue: number | undefined): IssueAction {
  const hits = report.scans.reduce((n, s) => n + hitPairs(s).length, 0);
  if (hits > 0) {
    const body = issueBody(markdown, runUrl);
    return openIssue === undefined ? { kind: 'open', title: ISSUE_TITLE, body } : { kind: 'comment', issue: openIssue, body };
  }
  if (incompleteReasons(report).length === 0 && openIssue !== undefined) {
    return { kind: 'close', issue: openIssue, comment: `A complete run found no shared run: ${runUrl}` };
  }
  return { kind: 'none' };
}
