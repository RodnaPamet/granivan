// The single-writer classifier (Step 0d item 8, spec 2.8.4). No file outside
// packages/ledger/ and the Python ledger client of Step 0d2 (py/core/src/granivan_core/ledger/)
// may name a ledger table or write function in a write. Default deny: every statement
// that names a guarded object is a violation unless it is one of a few read or
// reader-grant forms, or one of the 0d migration's own definitions. What cannot be
// classified fails closed.
//
// Guarded names: the two tables, the two write functions (bare, public.-qualified or
// double-quoted; SQL folds case), and the Prisma delegates of the two tables.
//
// A string that is only a name (a manifest entry, a function signature) is a name, not
// SQL, and is allowed: it writes nothing by itself. This is the guard's known limit: a
// name used later to build SQL at run time is invisible to it, exactly like a name
// assembled from pieces. The guard proves no file names a ledger table in a write
// outside the seams; the role grants (packages/db/src/grants.ts, the 0d migration) prove
// no role can write one at all.
import ts from 'typescript';

// A string that is only a name is allowed (see above), so these constants pass the guard.
const TABLE_RECORD = 'ledger_record';
const TABLE_STATUS = 'ledger_status';
const FN_APPEND = 'ledger_append';
const FN_STATUS = 'ledger_status_write';
export const GUARDED_TABLES = [TABLE_RECORD, TABLE_STATUS] as const;
export const GUARDED_FUNCTIONS = [FN_APPEND, FN_STATUS] as const;
export const GUARDED_NAMES = [...GUARDED_TABLES, ...GUARDED_FUNCTIONS] as const;
export const GUARDED_DELEGATES = ['ledgerRecord', 'ledgerStatus'] as const;
const READ_DELEGATE_METHODS = new Set(['findFirst', 'findFirstOrThrow', 'findMany', 'findUnique', 'findUniqueOrThrow', 'count', 'aggregate', 'groupBy']);
const LEDGER_ROLES = ['executor', 'registrar', 'updater', 'validator', 'worker'];

export const EXCLUDED_PREFIXES = ['packages/ledger/', 'py/core/src/granivan_core/ledger/'] as const;
export const SCANNED_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.py', '.sql', '.prisma', '.sh', '.bash', '.yml', '.yaml'] as const;
export const LEDGER_MIGRATION_SUFFIX = '_ledger_core';
/**
 * Later migrations, named one by one, that may CREATE OR REPLACE one of the two write
 * functions (and write their table inside its body, as the 0d migration does). Nothing
 * else in them is allowed. Each must exist. Step 0H-review: last_sealed_seq only rises.
 */
export const LEDGER_FUNCTION_REPLACEMENTS = ['20261211200000_ledger_status_sealed_seq_monotonic'] as const;

const NAME_ALT = GUARDED_NAMES.join('|');
const GUARDED_WORD = new RegExp(`(^|[^A-Za-z0-9_$])(${NAME_ALT})(?![A-Za-z0-9_$])`, 'i');
const DELEGATE_WORD = new RegExp(`(^|[^A-Za-z0-9_$])(${GUARDED_DELEGATES.join('|')})(?![A-Za-z0-9_$])`);
/** A string that is only a name: `ledger_record`, `public."ledger_status"`, `public.ledger_append(text, integer)`. */
const NAME_REF = new RegExp(`^\\s*(public\\.)?"?(${NAME_ALT})"?(\\s*\\([a-z0-9_ ,"]*\\))?\\s*$`, 'i');

export interface Violation {
  readonly file: string;
  readonly line: number;
  readonly why: string;
}

export const namesGuarded = (text: string): boolean => GUARDED_WORD.test(text) || DELEGATE_WORD.test(text);

// ---------------------------------------------------------------------------------------
// SQL tokens.

type Tok =
  | { readonly k: 'word'; readonly v: string; readonly line: number } // lower-cased identifier or keyword
  | { readonly k: 'qident'; readonly v: string; readonly line: number } // "quoted", exact
  | { readonly k: 'str'; readonly v: string; readonly line: number } // a string literal's content
  | { readonly k: 'body'; readonly v: string; readonly line: number } // a dollar-quoted body
  | { readonly k: 'param'; readonly v: string; readonly line: number } // $1, or an interpolation placeholder
  | { readonly k: 'punct'; readonly v: string; readonly line: number };

export const PLACEHOLDER = '\u0000INTERP\u0000';

/** Tokenises SQL: comments dropped; '…' with '', E'…' with backslashes, $tag$…$tag$, "…". */
export function tokenizeSql(sql: string, firstLine = 1): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  let line = firstLine;
  const n = sql.length;
  const count = (s: string) => (line += (s.match(/\n/g) ?? []).length);
  while (i < n) {
    const c = sql[i] as string;
    const rest = sql.slice(i);
    if (c === '\n') {
      line++;
      i++;
    } else if (/\s/.test(c)) i++;
    else if (rest.startsWith('--')) {
      const e = sql.indexOf('\n', i);
      i = e < 0 ? n : e;
    } else if (rest.startsWith('/*')) {
      const e = sql.indexOf('*/', i + 2);
      if (e < 0) return null;
      count(sql.slice(i, e + 2));
      i = e + 2;
    } else if (rest.startsWith(PLACEHOLDER)) {
      out.push({ k: 'param', v: PLACEHOLDER, line });
      i += PLACEHOLDER.length;
    } else if (/^[eE]'/.test(rest) || c === "'") {
      const esc = c !== "'";
      let j = i + (esc ? 2 : 1);
      let v = '';
      for (;;) {
        if (j >= n) return null;
        const d = sql[j] as string;
        if (esc && d === '\\') {
          v += sql.slice(j, j + 2);
          j += 2;
        } else if (d === "'" && sql[j + 1] === "'") {
          v += "'";
          j += 2;
        } else if (d === "'") break;
        else {
          v += d;
          j++;
        }
      }
      out.push({ k: 'str', v, line });
      count(sql.slice(i, j + 1));
      i = j + 1;
    } else if (c === '$' && /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.test(rest)) {
      const tag = (/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest) as RegExpExecArray)[0];
      const e = sql.indexOf(tag, i + tag.length);
      if (e < 0) return null;
      out.push({ k: 'body', v: sql.slice(i + tag.length, e), line });
      count(sql.slice(i, e + tag.length));
      i = e + tag.length;
    } else if (c === '$' && /^\$[0-9]+/.test(rest)) {
      const m = (/^\$[0-9]+/.exec(rest) as RegExpExecArray)[0];
      out.push({ k: 'param', v: m, line });
      i += m.length;
    } else if (c === '"') {
      const e = sql.indexOf('"', i + 1);
      if (e < 0) return null;
      out.push({ k: 'qident', v: sql.slice(i + 1, e), line });
      i = e + 1;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = (/^[A-Za-z_][A-Za-z0-9_$]*/.exec(rest) as RegExpExecArray)[0];
      out.push({ k: 'word', v: m.toLowerCase(), line });
      i += m.length;
    } else if (/[0-9]/.test(c)) {
      const m = (/^[0-9.eE]+/.exec(rest) as RegExpExecArray)[0];
      i += m.length;
    } else {
      const two = sql.slice(i, i + 2);
      if (['::', '<>', '!=', '>=', '<=', '||', '->', '=>'].includes(two)) {
        out.push({ k: 'punct', v: two, line });
        i += 2;
      } else {
        out.push({ k: 'punct', v: c, line });
        i++;
      }
    }
  }
  return out;
}

function splitStatements(toks: readonly Tok[]): Tok[][] {
  const out: Tok[][] = [];
  let cur: Tok[] = [];
  for (const t of toks) {
    if (t.k === 'punct' && t.v === ';') {
      if (cur.length > 0) out.push(cur);
      cur = [];
    } else cur.push(t);
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

const isGuardedIdent = (t: Tok): boolean => (t.k === 'word' || t.k === 'qident') && (GUARDED_NAMES as readonly string[]).includes(t.v);
const isWord = (t: Tok | undefined, ...vs: string[]): boolean => t !== undefined && t.k === 'word' && vs.includes(t.v);

/** The guarded names a statement names directly (not inside a nested body). */
function namedIn(stmt: readonly Tok[]): string[] {
  return stmt.filter(isGuardedIdent).map((t) => t.v);
}

export interface SqlContext {
  readonly file: string;
  /** The 0d migration: its own definitions are allowed. */
  readonly ledgerMigration: boolean;
  /** A migration of LEDGER_FUNCTION_REPLACEMENTS: CREATE OR REPLACE of a write function is allowed. */
  readonly replacesFunctions?: boolean;
  /** Inside a PL/pgSQL or SQL function body. */
  readonly inBody: { readonly fn: string } | null;
}

const WRITE_VERBS = new Set(['insert', 'update', 'delete', 'merge', 'truncate', 'copy', 'alter', 'drop', 'create', 'grant', 'revoke', 'call', 'execute', 'do']);
const SQL_START = new Set([...WRITE_VERBS, 'select', 'with', 'comment', 'perform', 'return', 'declare', 'begin', 'end', 'if', 'set', 'values', 'table', 'lock', 'analyze', 'vacuum', 'explain', 'refresh', 'security', 'reset', 'show']);

/** Classifies SQL text; returns its violations. A string literal or body naming a guarded object is classified too. */
export function classifySql(sql: string, ctx: SqlContext, firstLine = 1): Violation[] {
  const toks = tokenizeSql(sql, firstLine);
  if (toks === null) return namesGuarded(sql) ? [{ file: ctx.file, line: firstLine, why: 'SQL that cannot be tokenised names a ledger object' }] : [];
  const out: Violation[] = [];
  for (const stmt of splitStatements(toks)) out.push(...classifyStatement(stmt, ctx));
  return out;
}

/** A string literal inside SQL: a name, or SQL to classify (format(...)/EXECUTE), or opaque. */
function classifyEmbedded(text: string, line: number, ctx: SqlContext): Violation[] {
  if (!namesGuarded(text) || NAME_REF.test(text)) return [];
  const first = tokenizeSql(text)?.[0];
  if (first !== undefined && first.k === 'word' && SQL_START.has(first.v)) {
    // SQL inside a string inside SQL is built at run time: never one of the allowed forms.
    return [{ file: ctx.file, line, why: 'SQL text inside SQL (format/EXECUTE) names a ledger object' }];
  }
  return [{ file: ctx.file, line, why: 'a string inside SQL names a ledger object and cannot be classified' }];
}

function classifyStatement(stmt: readonly Tok[], ctx: SqlContext): Violation[] {
  const out: Violation[] = [];
  const line = stmt[0]?.line ?? 0;
  const bad = (why: string) => out.push({ file: ctx.file, line, why });

  // Nested bodies: classified with the function they define.
  const fnName = (() => {
    const i = stmt.findIndex((t, j) => isWord(t, 'function', 'procedure') && j > 0);
    if (i < 0) return null;
    let j = i + 1;
    if (isWord(stmt[j], 'public') && stmt[j + 1]?.v === '.') j += 2;
    const t = stmt[j];
    return t !== undefined && (t.k === 'word' || t.k === 'qident') ? t.v : null;
  })();
  for (const t of stmt) {
    if (t.k === 'body') out.push(...classifySql(t.v, { ...ctx, inBody: { fn: fnName ?? 'DO' } }, t.line));
    if (t.k === 'str') out.push(...classifyEmbedded(t.v, t.line, ctx));
  }

  // A guarded name only inside a string (granivan_make_append_only('<table>')) was judged above.
  const names = namedIn(stmt);
  if (names.length === 0) return out;

  const words = stmt.filter((t) => t.k === 'word').map((t) => t.v);
  const calls = stmt.some((t, i) => (t.k === 'word' || t.k === 'qident') && (GUARDED_FUNCTIONS as readonly string[]).includes(t.v) && stmt[i + 1]?.v === '(');
  const first = stmt[0] as Tok;
  if (first.k === 'param') {
    bad('a statement whose verb is built at run time names a ledger object');
    return out;
  }
  const verb = first.k === 'word' ? first.v : '';

  if (ctx.inBody !== null) {
    // Inside a function body the first write verb decides; with none it is a read.
    // FOR UPDATE / FOR NO KEY UPDATE is a row lock on a read; ON CONFLICT … DO is part of an INSERT.
    const w = stmt.find(
      (t, i) =>
        t.k === 'word' &&
        WRITE_VERBS.has(t.v) &&
        !(t.v === 'do' && stmt.some((x) => isWord(x, 'conflict'))) &&
        !(t.v === 'update' && isWord(stmt[i - 1], 'for', 'key')),
    );
    if (w === undefined) {
      if (calls && !((ctx.ledgerMigration || ctx.replacesFunctions === true) && (GUARDED_FUNCTIONS as readonly string[]).includes(ctx.inBody.fn))) bad('a call of a ledger write function');
      return out;
    }
    const target = targetOf(stmt, stmt.indexOf(w));
    const allowed =
      (ctx.ledgerMigration || ctx.replacesFunctions === true) &&
      ((ctx.inBody.fn === FN_APPEND && w.v === 'insert' && target === TABLE_RECORD) ||
        (ctx.inBody.fn === FN_STATUS && (w.v === 'insert' || w.v === 'update') && target === TABLE_STATUS));
    if (!allowed) bad(`${w.v.toUpperCase()} on ${target ?? 'a ledger object'} inside function ${ctx.inBody.fn}`);
    return out;
  }

  if (verb === 'select' || verb === 'with' || verb === 'table' || verb === 'values') {
    if (calls) {
      bad('a call of a ledger write function');
      return out;
    }
    if (verb === 'with' && words.some((w) => ['insert', 'update', 'delete', 'merge'].includes(w))) {
      bad('a data-modifying CTE names a ledger object');
      return out;
    }
    if (verb === 'select' && words.includes('into')) {
      bad('SELECT … INTO creates a table from a ledger table');
      return out;
    }
    return out;
  }
  if (verb === 'comment') return out;
  if (verb === 'create' && (isWord(stmt[1], 'index') || (isWord(stmt[1], 'unique') && isWord(stmt[2], 'index')))) return out;
  // A view that reads a ledger table (Step 1h: the desk's projections, desk_cycle and
  // desk_ledger_tail). Allowed only when its body is one SELECT that writes nothing and joins
  // another relation: PostgreSQL makes a view automatically updatable only when its FROM holds
  // exactly one relation, so a write through a joined view fails (55000) before any grant is
  // read. A one-relation view, a materialized view or a write in the body is flagged.
  if (verb === 'create' && (words[1] === 'view' || (words[1] === 'or' && words[2] === 'replace' && words[3] === 'view'))) {
    const body = words.slice(words.indexOf('as') + 1);
    const writes = body.some((w) => ['insert', 'update', 'delete', 'merge', 'truncate', 'copy', 'into'].includes(w));
    if (words.includes('as') && body[0] === 'select' && body.includes('join') && !writes && !calls) return out;
    bad('a view over a ledger object that a write could pass through (one relation, or a write in its body)');
    return out;
  }
  if (verb === 'grant' || verb === 'revoke') {
    const on = stmt.findIndex((t) => isWord(t, 'on'));
    // The privileges at parenthesis depth 0 (a column list is not a privilege).
    const privs: string[] = [];
    let depth = 0;
    for (const t of stmt.slice(1, on < 0 ? stmt.length : on)) {
      if (t.v === '(') depth++;
      else if (t.v === ')') depth--;
      else if (depth === 0 && t.k === 'word') privs.push(t.v);
    }
    const isFunction = isWord(stmt[on + 1], 'function', 'functions', 'procedure', 'routine', 'all');
    if (!isFunction && privs.length === 1 && privs[0] === 'select') return out;
    if (ctx.ledgerMigration && isFunction) {
      const to = stmt.findIndex((t) => isWord(t, verb === 'grant' ? 'to' : 'from'));
      const grantees = stmt.slice(to + 1).filter((t) => t.k === 'word').map((t) => t.v).sort();
      if (verb === 'revoke' && privs.join(' ') === 'all' && grantees.join(',') === 'public') return out;
      if (verb === 'grant' && privs.join(' ') === 'execute' && JSON.stringify(grantees) === JSON.stringify(LEDGER_ROLES)) return out;
    }
    bad(`${verb.toUpperCase()} ${privs.join(', ').toUpperCase()} on a ledger object`);
    return out;
  }
  if (ctx.ledgerMigration && verb === 'create') {
    const kind = words[1] === 'or' ? words[3] : words[1];
    const target = targetOf(stmt, 0);
    if (kind === 'table' && (target === TABLE_RECORD || target === TABLE_STATUS) && !words.includes('as') && !words.includes('like')) return out;
    if (kind === 'function' && (target === FN_APPEND || target === FN_STATUS) && words[1] !== 'or') return out;
    // Another function whose signature names a guarded type (%ROWTYPE) is caught here.
  }
  if (ctx.replacesFunctions === true && verb === 'create' && words[1] === 'or' && words[2] === 'replace' && words[3] === 'function') {
    const target = targetOf(stmt, 0);
    if (target === FN_APPEND || target === FN_STATUS) return out;
  }
  bad(`${verb === '' ? 'an unclassifiable statement' : verb.toUpperCase()} names ${[...new Set(names)].join(', ')}`);
  return out;
}

/** The first guarded name after index `from`, or the first object name. */
function targetOf(stmt: readonly Tok[], from: number): string | null {
  for (let i = from + 1; i < stmt.length; i++) {
    const t = stmt[i] as Tok;
    if (isGuardedIdent(t)) return t.v;
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// Code strings: a string is a name, SQL, or opaque.

/** A string or template literal in code. `opaque` marks text with interpolations. */
export function classifyCodeString(text: string, file: string, line: number, hasInterpolation: boolean): Violation[] {
  if (!namesGuarded(text)) return [];
  if (!hasInterpolation && NAME_REF.test(text)) return [];
  if (!hasInterpolation && (GUARDED_DELEGATES as readonly string[]).includes(text)) return [];
  if (DELEGATE_WORD.test(text) && !GUARDED_WORD.test(text)) {
    return [{ file, line, why: 'a string names a ledger Prisma delegate' }];
  }
  const toks = tokenizeSql(text, line);
  const first = toks?.[0];
  if (toks === null || first === undefined) return [{ file, line, why: 'a string names a ledger object and cannot be tokenised as SQL' }];
  if (first.k === 'param') return [{ file, line, why: 'a statement whose verb is built at run time names a ledger object' }];
  if (first.k !== 'word' || !SQL_START.has(first.v)) return [{ file, line, why: 'a string names a ledger object and is neither a name nor SQL' }];
  if (hasInterpolation) {
    // An interpolation where a keyword or a table name goes makes the statement opaque.
    for (const [i, t] of toks.entries()) {
      if (t.k !== 'param' || t.v !== PLACEHOLDER) continue;
      const prev = toks[i - 1];
      if (prev === undefined || isWord(prev, 'into', 'from', 'update', 'table', 'join', 'on', 'function', 'only') || prev.v === '.') {
        return [{ file, line, why: 'a template interpolates a keyword or table position in SQL that names a ledger object' }];
      }
    }
  }
  return classifySql(text, { file, ledgerMigration: false, inBody: null }, line);
}

// ---------------------------------------------------------------------------------------
// TypeScript and JavaScript, through the compiler's AST.

export function classifyTs(text: string, file: string): Violation[] {
  if (!namesGuarded(text)) return [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const diagnostics = (sf as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics ?? [];
  if (diagnostics.length > 0) return [{ file, line: 1, why: 'a file TypeScript cannot parse names a ledger object' }];
  const out: Violation[] = [];
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      out.push(...classifyCodeString(node.text, file, lineOf(node), false));
    } else if (ts.isTemplateExpression(node)) {
      const text = node.head.text + node.templateSpans.map((s) => PLACEHOLDER + s.literal.text).join('');
      out.push(...classifyCodeString(text, file, lineOf(node), true));
      for (const s of node.templateSpans) visit(s.expression);
      return;
    } else if (ts.isPropertyAccessExpression(node) && (GUARDED_DELEGATES as readonly string[]).includes(node.name.text)) {
      const parent = node.parent;
      const method = ts.isPropertyAccessExpression(parent) && parent.expression === node ? parent.name.text : null;
      if (method === null || !READ_DELEGATE_METHODS.has(method)) {
        out.push({ file, line: lineOf(node), why: `the Prisma delegate .${node.name.text}${method === null ? '' : `.${method}`} is not a read` });
      }
    } else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && (GUARDED_DELEGATES as readonly string[]).includes(node.argumentExpression.text)) {
      out.push({ file, line: lineOf(node), why: `the Prisma delegate ['${node.argumentExpression.text}'] is reached by a computed name` });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

// ---------------------------------------------------------------------------------------
// Python strings, by a small tokenizer (prefixes r b f u and combinations; ' " ''' """).

export function classifyPython(text: string, file: string): Violation[] {
  if (!namesGuarded(text)) return [];
  const out: Violation[] = [];
  const re = /#[^\n]*|([rRbBuUfF]{0,2})('''|"""|'|")/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].startsWith('#')) continue;
    const prefix = (m[1] ?? '').toLowerCase();
    const q = m[2] as string;
    const start = m.index + m[0].length;
    let j = start;
    for (;;) {
      if (j >= text.length) {
        out.push({ file, line: lineAt(text, m.index), why: 'an unterminated Python string' });
        return out;
      }
      if (!prefix.includes('r') && text[j] === '\\') {
        j += 2;
        continue;
      }
      if (text.startsWith(q, j)) break;
      if (q.length === 1 && text[j] === '\n') break;
      j++;
    }
    const body = text.slice(start, j);
    const line = lineAt(text, m.index);
    if (prefix.includes('f') && /\{[^{]/.test(body.replace(/\{\{/g, ''))) {
      if (namesGuarded(body)) out.push({ file, line, why: 'an f-string with interpolations names a ledger object' });
    } else {
      out.push(...classifyCodeString(body, file, line, false));
    }
    re.lastIndex = j + q.length;
  }
  return out;
}

const lineAt = (text: string, index: number): number => (text.slice(0, index).match(/\n/g) ?? []).length + 1;

// ---------------------------------------------------------------------------------------
// Prisma schema files, shell and YAML.

export function classifyPrisma(text: string, file: string): Violation[] {
  const out: Violation[] = [];
  let model: string | null = null;
  for (const [i, raw] of text.split('\n').entries()) {
    const l = raw.replace(/\/\/.*$/, '');
    const open = /^\s*model\s+([A-Za-z0-9_]+)\s*\{/.exec(l);
    if (open !== null) model = open[1] as string;
    if (/^\s*\}/.test(l)) model = null;
    if (!GUARDED_WORD.test(l)) continue;
    const map = /^\s*@@map\("([a-z_]+)"\)\s*$/.exec(l);
    const ok =
      map !== null &&
      file === 'prisma/schema/ledger.prisma' &&
      ((map[1] === TABLE_RECORD && model === 'LedgerRecord') || (map[1] === TABLE_STATUS && model === 'LedgerStatus'));
    if (!ok) out.push({ file, line: i + 1, why: 'a Prisma model maps to a ledger table outside LedgerRecord/LedgerStatus of prisma/schema/ledger.prisma' });
  }
  return out;
}

export function classifyOpaque(text: string, file: string): Violation[] {
  const out: Violation[] = [];
  for (const [i, l] of text.split('\n').entries()) {
    if (namesGuarded(l)) out.push({ file, line: i + 1, why: 'a shell or YAML file names a ledger object (not parsed: fail closed)' });
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// The population.

export function isScanned(file: string): boolean {
  return (SCANNED_EXTENSIONS as readonly string[]).some((e) => file.endsWith(e));
}

export function isExcluded(file: string, exclusions: readonly string[] = EXCLUDED_PREFIXES): boolean {
  return exclusions.some((p) => file.startsWith(p));
}

/** Every violation in `files` (repo-relative path -> text). */
export function ledgerWriteViolations(files: ReadonlyMap<string, string>, exclusions: readonly string[] = EXCLUDED_PREFIXES): Violation[] {
  const out: Violation[] = [];
  const ledgerMigrations = [...files.keys()].filter((f) => /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(f) && f.split('/')[2]?.endsWith(LEDGER_MIGRATION_SUFFIX));
  if (ledgerMigrations.length !== 1) {
    out.push({ file: 'prisma/migrations', line: 0, why: `exactly one migration directory must end ${LEDGER_MIGRATION_SUFFIX}; found ${ledgerMigrations.length}` });
  }
  const replacements = new Set<string>(LEDGER_FUNCTION_REPLACEMENTS.map((d) => `prisma/migrations/${d}/migration.sql`));
  for (const r of replacements) if (!files.has(r)) out.push({ file: r, line: 0, why: 'a named ledger function replacement is missing' });
  for (const [file, text] of files) {
    if (!isScanned(file) || isExcluded(file, exclusions)) continue;
    if (file.endsWith('.sql')) {
      out.push(...classifySql(text, { file, ledgerMigration: ledgerMigrations.length === 1 && file === ledgerMigrations[0], replacesFunctions: replacements.has(file), inBody: null }));
    } else if (file.endsWith('.prisma')) out.push(...classifyPrisma(text, file));
    else if (file.endsWith('.py')) out.push(...classifyPython(text, file));
    else if (/\.(sh|bash|ya?ml)$/.test(file)) out.push(...classifyOpaque(text, file));
    else out.push(...classifyTs(text, file));
  }
  return out;
}
