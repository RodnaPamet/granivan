// What a path expression in a test file points at, worked out without running it.
// The root-walk guard (source-scan-population-from-git) uses this to tell a walk of
// the repository root from a walk of one of its subdirectories.
import { posix } from 'node:path';

/** 'repo' is the repository root; 'param:<i>' is a function's i-th parameter. */
export type Base = 'repo' | `param:${number}`;

export type Value =
  | { kind: 'path'; base: Base; rel: string }
  | { kind: 'url'; base: Base; rel: string }
  | { kind: 'string'; text: string }
  | { kind: 'unknown' };

export const UNKNOWN: Value = { kind: 'unknown' };

/** Normalised, relative to the base; '' is the base itself, and '..' may lead. */
export function normRel(p: string): string {
  const n = posix.normalize(p).replace(/\/+$/, '');
  return n === '.' ? '' : n;
}

export function pathAt(base: Base, rel: string): Value {
  return { kind: 'path', base, rel: normRel(rel) };
}

export function str(text: string): Value {
  return { kind: 'string', text };
}

/**
 * The directory a value names, if it names one. A relative string is relative to the
 * working directory, which is the repository root when a test runner starts.
 * `emptyIsCwd`: Python reads '' as '.', Node's fs refuses it.
 */
export function asPath(v: Value, emptyIsCwd = false): Value {
  if (v.kind === 'path') return v;
  if (v.kind === 'url') return { kind: 'path', base: v.base, rel: v.rel };
  if (v.kind !== 'string') return UNKNOWN;
  if (v.text.startsWith('/') || /^[a-z]+:/i.test(v.text)) return UNKNOWN;
  if (v.text === '' && !emptyIsCwd) return UNKNOWN;
  return pathAt('repo', v.text === '' ? '.' : v.text);
}

/** Append string segments to a path or a string. Any other operand is unknown. */
export function joinValues(head: Value, tail: readonly Value[]): Value {
  const segs: string[] = [];
  for (const t of tail) {
    if (t.kind !== 'string') return UNKNOWN;
    segs.push(t.text);
  }
  if (head.kind === 'path' || head.kind === 'url') return pathAt(head.base, posix.join(head.rel || '.', ...segs));
  if (head.kind === 'string') return str(posix.join(head.text, ...segs));
  return UNKNOWN;
}

/** Node's path.resolve: the last path value anchors; strings before it are dropped. */
export function resolveValues(args: readonly Value[]): Value {
  const segs: string[] = [];
  for (let i = args.length - 1; i >= 0; i--) {
    const a = args[i] as Value;
    if (a.kind === 'path' || a.kind === 'url') return pathAt(a.base, posix.join(a.rel || '.', ...segs));
    if (a.kind !== 'string' || a.text.startsWith('/')) return UNKNOWN;
    segs.unshift(a.text);
  }
  return pathAt('repo', posix.join('.', ...segs));
}

export function parentOf(v: Value): Value {
  const p = asPath(v, true);
  return p.kind === 'path' ? pathAt(p.base, posix.join(p.rel || '.', '..')) : UNKNOWN;
}

export function isRoot(v: Value): boolean {
  return v.kind === 'path' && v.base === 'repo' && v.rel === '';
}

/** The parameter index a value is, unchanged, or undefined. */
export function paramIndex(v: Value): number | undefined {
  if (v.kind !== 'path' || v.rel !== '' || !v.base.startsWith('param:')) return undefined;
  return Number(v.base.slice('param:'.length));
}

const GLOB_MAGIC = /[*?[\]{}()!+@]/;

/** The part of a glob pattern before its first wildcard segment. */
export function globStaticPrefix(pattern: string): string {
  const out: string[] = [];
  for (const seg of pattern.split('/')) {
    if (GLOB_MAGIC.test(seg)) break;
    out.push(seg);
  }
  return out.join('/');
}

/**
 * The directory a glob walks: the static prefix of the pattern, under the working
 * directory when the pattern is relative. `cwd` is undefined when the call names none,
 * which means the working directory, the root. A pattern that cannot be read narrows
 * nothing, so an explicit cwd is then the base; with no cwd it proves nothing.
 */
export function globBase(pattern: Value, cwd: Value | undefined): Value {
  const dir = cwd === undefined ? pathAt('repo', '') : asPath(cwd, true);
  if (pattern.kind === 'path' || pattern.kind === 'url') return pathAt(pattern.base, globStaticPrefix(pattern.rel) || '.');
  if (pattern.kind !== 'string') return cwd === undefined ? UNKNOWN : dir;
  if (pattern.text.startsWith('/')) return UNKNOWN;
  return joinValues(dir, [str(globStaticPrefix(pattern.text) || '.')]);
}
