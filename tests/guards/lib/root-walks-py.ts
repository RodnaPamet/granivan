// Finds, in a Python file, every directory read that is handed the repository root.
// Used by tests/guards/source-scan-population-from-git.test.ts.
//
// A small lexer (comments and strings are never code) and a parser for the part of
// Python a path expression uses: names, strings, attributes, calls, subscripts and the
// `/` join. Statements are read as logical lines; `def` bodies are found by indent.
//
// A walk is one of: os.listdir / os.scandir (no argument is the working directory),
// os.walk / os.fwalk, a path's iterdir / rglob / walk / glob, glob.glob / glob.iglob (on
// root_dir, the working directory by default, narrowed by the pattern's static prefix),
// a call to a function (in the file, or in a module imported from tests/py or beside
// the file) that walks one of its parameters, and an unresolved callee named *walk*.
//
// The root: Path(__file__).resolve().parents[n] and .parent chains that climb to it,
// os.path.dirname(...) chains, os.getcwd(), Path.cwd(), Path('.'), Path(), and a
// relative string such as '.' (pytest runs from the root).
import { posix } from 'node:path';
import {
  UNKNOWN,
  asPath,
  globBase,
  isRoot,
  joinValues,
  paramIndex,
  parentOf,
  pathAt,
  str,
  type Value,
} from './path-values.ts';
import type { ReadModule, RootWalk } from './root-walks-js.ts';

// ---- lexer -----------------------------------------------------------------------

interface Tok {
  kind: 'name' | 'string' | 'number' | 'op';
  text: string;
  /** A string's value, or null when it cannot be known (an f-string with fields, bytes). */
  value: string | null;
  line: number;
}

interface Line {
  indent: number;
  toks: Tok[];
}

const OPS = ['**=', '//=', '>>=', '<<=', '...', '==', '!=', '<=', '>=', '**', '//', '->', ':=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '>>', '<<', '@='];
const STRING_START = /^([rRbBuUfF]{0,2})('''|"""|'|")/;

function stringValue(prefix: string, body: string): string | null {
  const p = prefix.toLowerCase();
  if (p.includes('b')) return null;
  if (p.includes('f') && /\{[^{]/.test(body.replace(/\{\{/g, ''))) return null;
  const raw = p.includes('r') ? body : body.replace(/\\(.)/gs, (_m, c: string) => ({ n: '\n', t: '\t', '\\': '\\', "'": "'", '"': '"' })[c] ?? `\\${c}`);
  return p.includes('f') ? raw.replace(/\{\{/g, '{').replace(/\}\}/g, '}') : raw;
}

export function pythonLines(src: string): Line[] {
  const lines: Line[] = [];
  let toks: Tok[] = [];
  let indent = 0;
  let atLineStart = true;
  let depth = 0;
  let line = 1;
  let i = 0;
  const end = (): void => {
    if (toks.length > 0) lines.push({ indent, toks });
    toks = [];
    atLineStart = true;
  };
  while (i < src.length) {
    const c = src[i] as string;
    if (atLineStart && depth === 0) {
      let col = 0;
      while (src[i] === ' ' || src[i] === '\t') {
        col += src[i] === '\t' ? 8 - (col % 8) : 1;
        i++;
      }
      indent = col;
      atLineStart = false;
      continue;
    }
    if (c === '\n') {
      line++;
      i++;
      if (depth === 0) end();
      continue;
    }
    if (c === '\\' && src[i + 1] === '\n') {
      line++;
      i += 2;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f') {
      i++;
      continue;
    }
    if (c === '#') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    const prevIsWord = i > 0 && /[A-Za-z0-9_]/.test(src[i - 1] as string);
    const sm = prevIsWord ? null : STRING_START.exec(src.slice(i, i + 5));
    if (sm !== null) {
      const prefix = sm[1] as string;
      const quote = sm[2] as string;
      const startLine = line;
      let j = i + prefix.length + quote.length;
      const bodyStart = j;
      let closed = false;
      while (j < src.length) {
        if (src.startsWith(quote, j)) {
          closed = true;
          break;
        }
        if (src[j] === '\n' && quote.length === 1) break;
        if (src[j] === '\\') j++;
        if (src[j] === '\n') line++;
        j++;
      }
      const body = src.slice(bodyStart, j);
      if (closed) j += quote.length;
      toks.push({ kind: 'string', text: src.slice(i, j), value: stringValue(prefix, body), line: startLine });
      i = j;
      continue;
    }
    const nm = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i, i + 200));
    if (nm !== null) {
      toks.push({ kind: 'name', text: nm[0], value: null, line });
      i += nm[0].length;
      continue;
    }
    const num = /^[0-9][0-9_]*(\.[0-9_]*)?([eE][+-]?[0-9_]+)?[jJlL]?/.exec(src.slice(i, i + 100));
    if (num !== null && num[0].length > 0) {
      toks.push({ kind: 'number', text: num[0], value: null, line });
      i += num[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i)) ?? c;
    if ('([{'.includes(op)) depth++;
    if (')]}'.includes(op)) depth = Math.max(0, depth - 1);
    toks.push({ kind: 'op', text: op, value: null, line });
    i += op.length;
  }
  end();
  return lines.flatMap(splitHeader);
}

/** `def f(x): return g(x)` becomes a header line and a body line one deeper. */
function splitHeader(ln: Line): Line[] {
  const k = ln.toks[0]?.text === 'async' ? 1 : 0;
  const head = ln.toks[k]?.text;
  if (head !== 'def' && head !== 'class') return [ln];
  let depth = 0;
  for (let j = k + 1; j < ln.toks.length; j++) {
    const t = ln.toks[j] as Tok;
    if (t.kind !== 'op') continue;
    if ('([{'.includes(t.text)) depth++;
    else if (')]}'.includes(t.text)) depth--;
    else if (t.text === ':' && depth === 0) {
      const body = ln.toks.slice(j + 1);
      return body.length === 0 ? [ln] : [{ indent: ln.indent, toks: ln.toks.slice(0, j + 1) }, { indent: ln.indent + 1, toks: body }];
    }
  }
  return [ln];
}

// ---- parser ------------------------------------------------------------------------

type Node =
  | { t: 'name'; id: string; line: number }
  | { t: 'str'; value: string | null }
  | { t: 'num'; value: number | null }
  | { t: 'attr'; obj: Node; name: string }
  | { t: 'call'; func: Node; args: Node[]; kwargs: Map<string, Node>; line: number; open: Tok }
  | { t: 'sub'; obj: Node; index: Node }
  | { t: 'div'; left: Node; right: Node }
  | { t: 'unknown' };

const KEYWORDS = new Set(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(
    ' ',
  ),
);
const OPENERS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

class Parser {
  readonly toks: readonly Tok[];
  constructor(toks: readonly Tok[]) {
    this.toks = toks;
  }

  private is(i: number, text: string): boolean {
    const t = this.toks[i];
    return t !== undefined && t.kind === 'op' && t.text === text;
  }

  /** The index just past the bracket that closes the one at `i`. */
  skipBalanced(i: number): number {
    let depth = 0;
    for (let j = i; j < this.toks.length; j++) {
      const t = this.toks[j] as Tok;
      if (t.kind !== 'op') continue;
      if (OPENERS[t.text] !== undefined) depth++;
      else if (')]}'.includes(t.text)) {
        depth--;
        if (depth === 0) return j + 1;
      }
    }
    return this.toks.length;
  }

  expr(i: number): { node: Node; end: number } {
    let { node, end } = this.term(i);
    while (this.is(end, '/')) {
      const right = this.term(end + 1);
      node = { t: 'div', left: node, right: right.node };
      end = right.end;
    }
    return { node, end };
  }

  term(i: number): { node: Node; end: number } {
    const atom = this.atom(i);
    let node = atom.node;
    let end = atom.end;
    for (;;) {
      if (this.is(end, '.') && this.toks[end + 1]?.kind === 'name') {
        node = { t: 'attr', obj: node, name: (this.toks[end + 1] as Tok).text };
        end += 2;
      } else if (this.is(end, '(')) {
        const call = this.args(end);
        node = { t: 'call', func: node, args: call.args, kwargs: call.kwargs, line: (this.toks[end] as Tok).line, open: this.toks[end] as Tok };
        end = call.end;
      } else if (this.is(end, '[')) {
        const close = this.skipBalanced(end);
        const inner = this.expr(end + 1);
        node = { t: 'sub', obj: node, index: inner.end === close - 1 ? inner.node : { t: 'unknown' } };
        end = close;
      } else {
        return { node, end };
      }
    }
  }

  private atom(i: number): { node: Node; end: number } {
    const t = this.toks[i];
    if (t === undefined) return { node: { t: 'unknown' }, end: i };
    if (t.kind === 'name') return KEYWORDS.has(t.text) ? { node: { t: 'unknown' }, end: i } : { node: { t: 'name', id: t.text, line: t.line }, end: i + 1 };
    if (t.kind === 'number') return { node: { t: 'num', value: /^[0-9]+$/.test(t.text) ? Number(t.text) : null }, end: i + 1 };
    if (t.kind === 'string') {
      let j = i;
      let value: string | null = '';
      while (this.toks[j]?.kind === 'string') {
        const v = (this.toks[j] as Tok).value;
        value = value === null || v === null ? null : value + v;
        j++;
      }
      return { node: { t: 'str', value }, end: j };
    }
    if (t.text === '(') {
      const close = this.skipBalanced(i);
      const inner = this.expr(i + 1);
      return { node: inner.end === close - 1 ? inner.node : { t: 'unknown' }, end: close };
    }
    if (OPENERS[t.text] !== undefined) return { node: { t: 'unknown' }, end: this.skipBalanced(i) };
    return { node: { t: 'unknown' }, end: i };
  }

  private args(open: number): { args: Node[]; kwargs: Map<string, Node>; end: number } {
    const close = this.skipBalanced(open);
    const args: Node[] = [];
    const kwargs = new Map<string, Node>();
    let i = open + 1;
    while (i < close - 1) {
      const start = i;
      let starred = false;
      if (this.is(i, '*') || this.is(i, '**')) {
        starred = true;
        i++;
      }
      const t = this.toks[i];
      let node: Node = { t: 'unknown' };
      let name: string | undefined;
      if (t?.kind === 'name' && this.is(i + 1, '=')) {
        name = t.text;
        i += 2;
      }
      const parsed = this.expr(i);
      i = parsed.end;
      if (this.is(i, ',') || i >= close - 1) node = parsed.node;
      // Anything else (a lambda, a comprehension, an operator): skip to the next comma.
      while (i < close - 1 && !this.is(i, ',')) i = OPENERS[this.toks[i]?.text ?? ''] !== undefined ? this.skipBalanced(i) : i + 1;
      if (starred && start !== i) node = { t: 'unknown' };
      if (name !== undefined) kwargs.set(name, node);
      else if (!starred) args.push(node);
      i++;
    }
    return { args, kwargs, end: close };
  }
}

/** Every call in a term, nested calls included. */
function callsIn(node: Node, out: Node[]): void {
  switch (node.t) {
    case 'call':
      out.push(node);
      callsIn(node.func, out);
      node.args.forEach((a) => callsIn(a, out));
      node.kwargs.forEach((a) => callsIn(a, out));
      return;
    case 'attr':
      callsIn(node.obj, out);
      return;
    case 'sub':
      callsIn(node.obj, out);
      callsIn(node.index, out);
      return;
    case 'div':
      callsIn(node.left, out);
      callsIn(node.right, out);
      return;
    default:
      return;
  }
}

// ---- scopes and bindings -------------------------------------------------------------

type Binding =
  | { k: 'value'; node: Node; line: number }
  | { k: 'import'; module: string; name: string | undefined; line: number }
  | { k: 'param'; scope: Scope; index: number; line: number }
  | { k: 'def'; scope: Scope; line: number }
  | { k: 'unknown'; line: number };

interface Param {
  name: string;
  default: Node | undefined;
}

interface Scope {
  kind: 'module' | 'def' | 'class';
  indent: number;
  /** The logical line of its `def` or `class`; -1 for the module. */
  line: number;
  parent: Scope | undefined;
  params: Param[];
  bindings: Map<string, Binding[]>;
  /** Logical-line indices whose innermost scope is this one. */
  lines: number[];
  children: Scope[];
}

function bind(scope: Scope, name: string, b: Binding): void {
  const list = scope.bindings.get(name) ?? [];
  list.push(b);
  scope.bindings.set(name, list);
}

const MAX_DEPTH = 40;
const MAX_MODULE_HOPS = 4;
const PYTHONPATH = ['tests/py'];

interface Context {
  read: ReadModule;
  modules: Map<string, PyModule | null>;
  walked: Map<Scope, Set<number>>;
}

interface Call {
  node: Extract<Node, { t: 'call' }>;
  scope: Scope;
  line: number;
}

class PyModule {
  readonly rel: string;
  readonly ctx: Context;
  readonly hops: number;
  readonly lines: Line[];
  readonly module: Scope;
  readonly scopeOfLine: Scope[] = [];

  constructor(rel: string, text: string, ctx: Context, hops: number) {
    this.rel = rel;
    this.ctx = ctx;
    this.hops = hops;
    this.lines = pythonLines(text);
    this.module = { kind: 'module', indent: -1, line: -1, parent: undefined, params: [], bindings: new Map(), lines: [], children: [] };
    this.build();
  }

  private build(): void {
    let scope = this.module;
    this.lines.forEach((ln, idx) => {
      while (scope.parent !== undefined && ln.indent <= scope.indent) scope = scope.parent;
      this.scopeOfLine[idx] = scope;
      scope.lines.push(idx);
      const toks = ln.toks;
      const p = new Parser(toks);
      let k = 0;
      if (toks[0]?.text === 'async') k = 1;
      const head = toks[k]?.text;
      if ((head === 'def' || head === 'class') && toks[k + 1]?.kind === 'name') {
        const name = (toks[k + 1] as Tok).text;
        const child: Scope = { kind: head === 'def' ? 'def' : 'class', indent: ln.indent, line: idx, parent: scope, params: [], bindings: new Map(), lines: [], children: [] };
        if (head === 'def' && toks[k + 2]?.text === '(') child.params = this.params(p, k + 2, child, idx);
        bind(scope, name, head === 'def' ? { k: 'def', scope: child, line: idx } : { k: 'unknown', line: idx });
        scope.children.push(child);
        scope = child;
        return;
      }
      if (head === 'import' || head === 'from') {
        this.imports(toks, scope, idx);
        return;
      }
      // Loop targets and `as` targets are bound to values this guard does not follow.
      if (head === 'for') {
        for (let j = 1; j < toks.length && toks[j]?.text !== 'in'; j++) this.bindUnknown(scope, toks, j, idx);
        return;
      }
      if (head === 'with' || head === 'except') {
        for (let j = 1; j < toks.length; j++) {
          if (toks[j - 1]?.text === 'as') this.bindUnknown(scope, toks, j, idx);
        }
        return;
      }
      const eq = toks.findIndex((t) => t.kind === 'op' && t.text === '=');
      if (eq <= 0) return;
      // NAME [: annotation] = value
      if (toks[0]?.kind === 'name' && !KEYWORDS.has(toks[0].text) && (eq === 1 || toks[1]?.text === ':')) {
        const value = p.expr(eq + 1);
        bind(scope, toks[0].text, value.end === toks.length ? { k: 'value', node: value.node, line: idx } : { k: 'unknown', line: idx });
        return;
      }
      // a, b = ...: each target is bound to something this guard does not follow.
      if (toks.slice(0, eq).every((t) => t.kind === 'name' || t.text === ',' || t.text === '(' || t.text === ')' || t.text === '*')) {
        for (let j = 0; j < eq; j++) this.bindUnknown(scope, toks, j, idx);
      }
    });
  }

  private bindUnknown(scope: Scope, toks: readonly Tok[], j: number, idx: number): void {
    const t = toks[j];
    if (t?.kind === 'name' && !KEYWORDS.has(t.text) && toks[j - 1]?.text !== '.') bind(scope, t.text, { k: 'unknown', line: idx });
  }

  private params(p: Parser, open: number, scope: Scope, idx: number): Param[] {
    const close = p.skipBalanced(open);
    const out: Param[] = [];
    let i = open + 1;
    while (i < close - 1) {
      while (p.toks[i]?.text === '*' || p.toks[i]?.text === '**' || p.toks[i]?.text === '/') i++;
      const t = p.toks[i];
      if (t?.kind === 'name') {
        let def: Node | undefined;
        let j = i + 1;
        if (p.toks[j]?.text === ':') while (j < close - 1 && p.toks[j]?.text !== '=' && p.toks[j]?.text !== ',') j = OPENERS[p.toks[j]?.text ?? ''] !== undefined ? p.skipBalanced(j) : j + 1;
        if (p.toks[j]?.text === '=') {
          const d = p.expr(j + 1);
          def = d.node;
          j = d.end;
        }
        bind(scope, t.text, { k: 'param', scope, index: out.length, line: idx });
        out.push({ name: t.text, default: def });
        i = j;
      }
      while (i < close - 1 && p.toks[i]?.text !== ',') i = OPENERS[p.toks[i]?.text ?? ''] !== undefined ? p.skipBalanced(i) : i + 1;
      i++;
    }
    return out;
  }

  private imports(toks: readonly Tok[], scope: Scope, idx: number): void {
    const names = toks.filter((t) => t.text !== '(' && t.text !== ')');
    if (names[0]?.text === 'import') {
      // import a.b.c [as x], d
      for (let j = 1; j < names.length; ) {
        let module = '';
        while (names[j] !== undefined && names[j]?.text !== ',' && names[j]?.text !== 'as') module += (names[j++] as Tok).text;
        let local = module.split('.')[0] ?? module;
        let target = local;
        if (names[j]?.text === 'as') {
          local = names[j + 1]?.text ?? local;
          target = module;
          j += 2;
        }
        bind(scope, local, { k: 'import', module: target, name: undefined, line: idx });
        j++;
      }
      return;
    }
    // from m import a [as x], b
    const at = names.findIndex((t) => t.text === 'import');
    const module = names.slice(1, at).map((t) => t.text).join('');
    for (let j = at + 1; j < names.length; ) {
      const name = names[j]?.text ?? '';
      let local = name;
      if (names[j + 1]?.text === 'as') {
        local = names[j + 2]?.text ?? name;
        j += 2;
      }
      if (name !== '*') bind(scope, local, { k: 'import', module, name, line: idx });
      j += 2;
    }
  }

  // ---- lookups -------------------------------------------------------------------------

  private lookup(name: string, scope: Scope, line: number): Binding | undefined {
    for (let s: Scope | undefined = scope; s !== undefined; s = s.parent) {
      if (s.kind === 'class' && s !== scope) continue;
      const list = s.bindings.get(name);
      if (list === undefined || list.length === 0) continue;
      // In the scope of the use, the nearest binding above it. In an enclosing scope,
      // the last binding: a function body runs after the module has loaded.
      const seen = s === scope ? list.filter((b) => b.line < line) : list;
      const b = seen[seen.length - 1];
      if (b !== undefined) return b;
    }
    return undefined;
  }

  private moduleAt(module: string): PyModule | undefined {
    if (this.hops >= MAX_MODULE_HOPS) return undefined;
    const relPath = module.replace(/^\.+/, '').split('.').join('/');
    const dots = /^\.+/.exec(module)?.[0].length ?? 0;
    let dir = posix.dirname(this.rel);
    for (let d = 1; d < dots; d++) dir = posix.dirname(dir);
    const bases = dots > 0 ? [dir] : [posix.dirname(this.rel), ...PYTHONPATH];
    for (const b of bases) {
      for (const cand of [`${b}/${relPath}.py`, `${b}/${relPath}/__init__.py`].map((c) => posix.normalize(c))) {
        const cached = this.ctx.modules.get(cand);
        if (cached !== undefined) {
          if (cached !== null) return cached;
          continue;
        }
        const text = this.ctx.read(cand);
        const mod = text === undefined ? null : new PyModule(cand, text, this.ctx, this.hops + 1);
        this.ctx.modules.set(cand, mod);
        if (mod !== null) return mod;
      }
    }
    return undefined;
  }

  /** A stdlib name a node stands for: 'os.path.join', 'pathlib.Path', 'glob.glob'. */
  private qualified(node: Node, scope: Scope, line: number): string | undefined {
    if (node.t === 'name') {
      const b = this.lookup(node.id, scope, line);
      if (b === undefined) return node.id === 'str' ? 'str' : undefined;
      if (b.k !== 'import') return undefined;
      return b.name === undefined ? b.module : `${b.module}.${b.name}`;
    }
    if (node.t === 'attr') {
      const q = this.qualified(node.obj, scope, line);
      return q === undefined ? undefined : `${q}.${node.name}`;
    }
    return undefined;
  }

  // ---- values ----------------------------------------------------------------------------

  evaluate(node: Node, scope: Scope, line: number, frame: Scope | undefined, depth: number): Value {
    if (depth > MAX_DEPTH) return UNKNOWN;
    const ev = (n: Node): Value => this.evaluate(n, scope, line, frame, depth + 1);
    switch (node.t) {
      case 'str':
        return node.value === null ? UNKNOWN : str(node.value);
      case 'name': {
        if (node.id === '__file__') return pathAt('repo', this.rel);
        const b = this.lookup(node.id, scope, line);
        if (b === undefined) return UNKNOWN;
        if (b.k === 'param') return b.scope === frame ? pathAt(`param:${b.index}`, '') : UNKNOWN;
        if (b.k === 'value') return this.evaluate(b.node, this.scopeOfLine[b.line] ?? this.module, b.line, frame, depth + 1);
        if (b.k === 'import' && b.name !== undefined) {
          const mod = this.moduleAt(b.module);
          return mod === undefined ? UNKNOWN : mod.exportedValue(b.name, depth + 1);
        }
        return UNKNOWN;
      }
      case 'div':
        return joinValues(asPath(ev(node.left), true), [ev(node.right)]);
      case 'attr': {
        const q = this.qualified(node, scope, line);
        if (q === 'os.curdir') return str('.');
        if (node.name === 'parent') return parentOf(ev(node.obj));
        return UNKNOWN;
      }
      case 'sub': {
        // x.parents[n] is the (n + 1)-th parent.
        if (node.obj.t !== 'attr' || node.obj.name !== 'parents' || node.index.t !== 'num' || node.index.value === null) return UNKNOWN;
        let v = ev(node.obj.obj);
        for (let n = 0; n <= node.index.value; n++) v = parentOf(v);
        return v;
      }
      case 'call':
        return this.callValue(node, scope, line, frame, depth);
      default:
        return UNKNOWN;
    }
  }

  private callValue(call: Extract<Node, { t: 'call' }>, scope: Scope, line: number, frame: Scope | undefined, depth: number): Value {
    const ev = (n: Node): Value => this.evaluate(n, scope, line, frame, depth + 1);
    const args = call.args.map(ev);
    const q = this.qualified(call.func, scope, line);
    if (q !== undefined && /^pathlib\.(Pure)?(Posix)?Path$/.test(q)) {
      const [head, ...rest] = args;
      return head === undefined ? str('.') : joinValues(asPath(head, true), rest);
    }
    if (q !== undefined && /^pathlib\.(Pure)?(Posix)?Path\.cwd$/.test(q)) return pathAt('repo', '');
    if (q === 'os.getcwd') return pathAt('repo', '');
    if (q === 'os.path.join') return args[0] === undefined ? UNKNOWN : joinValues(args[0], args.slice(1));
    if (q === 'os.path.dirname') return args[0] === undefined ? UNKNOWN : parentOf(args[0]);
    if (q === 'os.path.abspath' || q === 'os.path.realpath' || q === 'os.path.normpath') return args[0] === undefined ? UNKNOWN : asPath(args[0], true);
    if (q === 'os.fspath' || q === 'str') return args[0] ?? UNKNOWN;
    if (call.func.t === 'attr') {
      const m = call.func.name;
      if (m === 'resolve' || m === 'absolute' || m === 'expanduser') return asPath(ev(call.func.obj), true);
      if (m === 'joinpath') return joinValues(asPath(ev(call.func.obj), true), args);
    }
    return UNKNOWN;
  }

  exportedValue(name: string, depth: number): Value {
    const list = this.module.bindings.get(name);
    const b = list?.[list.length - 1];
    if (b?.k === 'value') return this.evaluate(b.node, this.module, b.line, undefined, depth + 1);
    if (b?.k === 'import' && b.name !== undefined) return this.moduleAt(b.module)?.exportedValue(b.name, depth + 1) ?? UNKNOWN;
    return UNKNOWN;
  }

  private exportedDef(name: string): Scope | undefined {
    const list = this.module.bindings.get(name);
    const b = list?.[list.length - 1];
    return b?.k === 'def' ? b.scope : undefined;
  }

  // ---- walks -------------------------------------------------------------------------------

  private calls(scopes: readonly Scope[]): Call[] {
    const out: Call[] = [];
    const seen = new Set<Tok>();
    for (const scope of scopes) {
      for (const idx of scope.lines) {
        const toks = (this.lines[idx] as Line).toks;
        const p = new Parser(toks);
        toks.forEach((t, k) => {
          const prev = toks[k - 1];
          const startsTerm =
            (t.kind === 'name' && !KEYWORDS.has(t.text) && prev?.text !== '.') ||
            (t.text === '(' && (prev === undefined || (prev.kind === 'op' && !')]'.includes(prev.text)) || (prev.kind === 'name' && KEYWORDS.has(prev.text))));
          if (!startsTerm) return;
          const found: Node[] = [];
          callsIn(p.term(k).node, found);
          for (const c of found) {
            if (c.t !== 'call' || seen.has(c.open)) continue;
            seen.add(c.open);
            out.push({ node: c, scope, line: idx });
          }
        });
      }
    }
    return out;
  }

  private within(scope: Scope): Scope[] {
    return [scope, ...scope.children.flatMap((c) => this.within(c))];
  }

  walkTargets(call: Call, frame: Scope | undefined): { what: string; target: Value }[] {
    const { node, scope, line } = call;
    const ev = (n: Node): Value => this.evaluate(n, scope, line, frame, 0);
    const arg = (i: number, kw: string): Value => {
      const n = node.args[i] ?? node.kwargs.get(kw);
      return n === undefined ? UNKNOWN : ev(n);
    };
    const q = this.qualified(node.func, scope, line);
    if (q === 'os.listdir' || q === 'os.scandir') {
      const given = node.args[0] ?? node.kwargs.get('path');
      return [{ what: q, target: given === undefined ? pathAt('repo', '') : asPath(ev(given), true) }];
    }
    if (q === 'os.walk' || q === 'os.fwalk') return [{ what: q, target: asPath(arg(0, 'top'), true) }];
    if (q === 'glob.glob' || q === 'glob.iglob') {
      const rootDir = node.kwargs.get('root_dir');
      return [{ what: q, target: globBase(arg(0, 'pathname'), rootDir === undefined ? undefined : ev(rootDir)) }];
    }
    if (node.func.t === 'attr' && ['iterdir', 'rglob', 'walk', 'glob'].includes(node.func.name)) {
      const m = node.func.name;
      const obj = asPath(ev(node.func.obj), true);
      if (obj.kind === 'path') return [{ what: m, target: m === 'glob' ? globBase(arg(0, 'pattern'), obj) : obj }];
    }
    const fn = this.functionOf(node.func, scope, line);
    if (fn !== undefined) {
      return [...fn.module.walkedParams(fn.scope)].map((i) => {
        const param = fn.scope.params[i];
        const given = node.args[i] ?? (param === undefined ? undefined : node.kwargs.get(param.name));
        let target = UNKNOWN;
        if (given !== undefined) target = asPath(ev(given), true);
        // A default is evaluated where the def stands, when it runs.
        else if (param?.default !== undefined) target = asPath(fn.module.evaluate(param.default, fn.scope.parent ?? fn.module.module, fn.scope.line, undefined, 0), true);
        return { what: fn.name, target };
      });
    }
    // A walker this guard cannot read (a package's, or a method): trust its name.
    const name = node.func.t === 'name' ? node.func.id : node.func.t === 'attr' ? node.func.name : '';
    if (/walk/i.test(name)) return [{ what: name, target: asPath(arg(0, ''), true) }];
    return [];
  }

  private functionOf(func: Node, scope: Scope, line: number): { module: PyModule; scope: Scope; name: string } | undefined {
    if (func.t === 'name') {
      const b = this.lookup(func.id, scope, line);
      if (b?.k === 'def') return { module: this, scope: b.scope, name: func.id };
      if (b?.k === 'import' && b.name !== undefined) {
        const mod = this.moduleAt(b.module);
        const def = mod?.exportedDef(b.name);
        return mod !== undefined && def !== undefined ? { module: mod, scope: def, name: func.id } : undefined;
      }
      return undefined;
    }
    if (func.t === 'attr' && func.obj.t === 'name') {
      const b = this.lookup(func.obj.id, scope, line);
      if (b?.k !== 'import' || b.name !== undefined) return undefined;
      const mod = this.moduleAt(b.module);
      const def = mod?.exportedDef(func.name);
      return mod !== undefined && def !== undefined ? { module: mod, scope: def, name: func.name } : undefined;
    }
    return undefined;
  }

  walkedParams(fn: Scope): Set<number> {
    const memo = this.ctx.walked.get(fn);
    if (memo !== undefined) return memo;
    const walked = new Set<number>();
    this.ctx.walked.set(fn, walked);
    for (const call of this.calls(this.within(fn))) {
      for (const w of this.walkTargets(call, fn)) {
        const i = paramIndex(w.target);
        if (i !== undefined) walked.add(i);
      }
    }
    return walked;
  }

  rootWalks(): RootWalk[] {
    const out: RootWalk[] = [];
    for (const call of this.calls(this.within(this.module))) {
      for (const w of this.walkTargets(call, undefined)) {
        if (isRoot(w.target)) out.push({ line: call.node.line, what: w.what });
      }
    }
    return out;
  }
}

/** Every walk in one Python file that is handed the repository root. */
export function pyRootWalks(rel: string, text: string, read: ReadModule): RootWalk[] {
  const ctx: Context = { read, modules: new Map(), walked: new Map() };
  const mod = new PyModule(rel, text, ctx, 0);
  ctx.modules.set(rel, mod);
  return mod.rootWalks();
}
