// Finds, in a TypeScript or JavaScript file, every directory read that is handed the
// repository root. Read from the syntax tree, so a comment or a string that mentions a
// walk is never one. Used by tests/guards/source-scan-population-from-git.test.ts.
//
// A walk is one of:
// - a directory read (readdirSync, readdir, opendirSync, opendir), on its first argument;
// - a glob (glob, globSync, ...), on its cwd option (the working directory when it names
//   none) narrowed by the static prefix of its pattern;
// - a call to a function that walks one of its parameters, defined in the file or in a
//   module it imports by a relative path (followed a few modules deep);
// - a call to an unresolved function whose name contains "walk", on its first argument.
//
// The root is any value that works out to the repository root: REPO_ROOT and the like
// (followed through imports), __dirname or import.meta joined back up to the root,
// process.cwd(), and a relative string such as '.' (tests run from the root).
import { posix } from 'node:path';
import * as ts from 'typescript';
import {
  UNKNOWN,
  asPath,
  globBase,
  isRoot,
  joinValues,
  paramIndex,
  parentOf,
  pathAt,
  resolveValues,
  str,
  type Value,
} from './path-values.ts';

export type ReadModule = (rel: string) => string | undefined;

export interface RootWalk {
  line: number;
  what: string;
}

const FS_MODULES = new Set(['fs', 'node:fs', 'fs/promises', 'node:fs/promises']);
const PATH_MODULES = new Set(['path', 'node:path', 'path/posix', 'node:path/posix']);
const URL_MODULES = new Set(['url', 'node:url']);
const DIR_READS = new Set(['readdirSync', 'readdir', 'opendirSync', 'opendir']);
const GLOBS = new Set(['glob', 'globSync', 'globStream', 'globStreamSync', 'globIterate', 'globIterateSync']);
const MAX_DEPTH = 40;
const MAX_MODULE_HOPS = 4;

type FunctionLike = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;
type Frame = ReadonlyMap<ts.Symbol, Value>;
const NO_FRAME: Frame = new Map();

type Callee =
  | { kind: 'member'; module: string | undefined; name: string }
  | { kind: 'function'; module: JsModule; fn: FunctionLike; name: string }
  | { kind: 'other'; name: string };

interface Context {
  read: ReadModule;
  modules: Map<string, JsModule | null>;
  walked: Map<FunctionLike, Set<number>>;
}

function isFunctionLike(n: ts.Node | undefined): n is FunctionLike {
  return n !== undefined && (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n));
}

function unwrap(e: ts.Expression): ts.Expression {
  let x = e;
  while (
    ts.isParenthesizedExpression(x) ||
    ts.isAsExpression(x) ||
    ts.isSatisfiesExpression(x) ||
    ts.isNonNullExpression(x) ||
    ts.isTypeAssertionExpression(x) ||
    ts.isAwaitExpression(x)
  ) {
    x = x.expression;
  }
  return x;
}

function isImportMeta(e: ts.Expression): boolean {
  return ts.isMetaProperty(e) && e.keywordToken === ts.SyntaxKind.ImportKeyword && e.name.text === 'meta';
}

function scriptKind(rel: string): ts.ScriptKind {
  if (rel.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (/\.[cm]?ts$/.test(rel)) return ts.ScriptKind.TS;
  if (rel.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return ts.ScriptKind.JS;
}

/** A relative import specifier, as the repository path it names (or undefined). */
function resolveSpecifier(from: string, spec: string, read: ReadModule): string | undefined {
  if (!spec.startsWith('./') && !spec.startsWith('../')) return undefined;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  const candidates = [base, base.replace(/\.js$/, '.ts'), base.replace(/\.mjs$/, '.mts')];
  for (const ext of ['.ts', '.mts', '.js', '.mjs', '.cjs', '/index.ts', '/index.js']) candidates.push(base + ext);
  return candidates.find((c) => read(c) !== undefined);
}

class JsModule {
  readonly rel: string;
  readonly ctx: Context;
  readonly hops: number;
  readonly sf: ts.SourceFile;
  readonly checker: ts.TypeChecker;
  readonly dir: string;

  constructor(rel: string, text: string, ctx: Context, hops: number) {
    this.rel = rel;
    this.ctx = ctx;
    this.hops = hops;
    const fileName = `/${rel}`;
    this.sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKind(rel));
    const sf = this.sf;
    const host: ts.CompilerHost = {
      getSourceFile: (name) => (name === fileName ? sf : undefined),
      getDefaultLibFileName: () => '/lib.d.ts',
      writeFile: () => undefined,
      getCurrentDirectory: () => '/',
      getCanonicalFileName: (f) => f,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      fileExists: (f) => f === fileName,
      readFile: () => undefined,
    };
    const options: ts.CompilerOptions = { noLib: true, noResolve: true, allowJs: true, types: [] };
    this.checker = ts.createProgram({ rootNames: [fileName], options, host }).getTypeChecker();
    this.dir = posix.dirname(rel) === '.' ? '' : posix.dirname(rel);
  }

  /** Every walk in the file that is handed the repository root. */
  rootWalks(): RootWalk[] {
    const out: RootWalk[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        for (const w of this.walkTargets(n, NO_FRAME)) {
          if (isRoot(w.target)) out.push({ line: this.sf.getLineAndCharacterOfPosition(n.getStart(this.sf)).line + 1, what: w.what });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(this.sf);
    return out;
  }

  // ---- what a call walks -------------------------------------------------------

  walkTargets(call: ts.CallExpression, frame: Frame): { what: string; target: Value }[] {
    const callee = this.callee(call.expression);
    const args = call.arguments;
    const arg = (i: number): Value => {
      const a = args[i];
      return a === undefined || ts.isSpreadElement(a) ? UNKNOWN : this.evaluate(a, frame, 0);
    };
    if (callee.kind === 'function') {
      const out: { what: string; target: Value }[] = [];
      for (const i of callee.module.walkedParams(callee.fn)) {
        const param = callee.fn.parameters[i];
        let target = UNKNOWN;
        if (args.slice(0, i).some((a) => ts.isSpreadElement(a))) target = UNKNOWN;
        else if (args[i] !== undefined) target = asPath(arg(i));
        else if (param?.initializer !== undefined) target = asPath(callee.module.evaluate(param.initializer, NO_FRAME, 0));
        out.push({ what: callee.name, target });
      }
      return out;
    }
    if (DIR_READS.has(callee.name)) return [{ what: callee.name, target: asPath(arg(0)) }];
    if (GLOBS.has(callee.name)) {
      const options = args[1] === undefined ? undefined : this.objectLiteral(args[1]);
      const cwdProp = options?.properties.find((p) => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && p.name.getText(this.sf) === 'cwd');
      let cwd: Value | undefined;
      if (args[1] !== undefined && options === undefined) cwd = UNKNOWN;
      else if (cwdProp !== undefined && ts.isPropertyAssignment(cwdProp)) cwd = this.evaluate(cwdProp.initializer, frame, 0);
      else if (cwdProp !== undefined && ts.isShorthandPropertyAssignment(cwdProp)) cwd = this.evaluate(cwdProp.name, frame, 0);
      else if (cwdProp !== undefined) cwd = UNKNOWN;
      const first = args[0];
      const patterns = first !== undefined && ts.isArrayLiteralExpression(unwrap(first)) ? [...(unwrap(first) as ts.ArrayLiteralExpression).elements] : [first];
      return patterns.map((p) => ({
        what: callee.name,
        target: globBase(p === undefined || ts.isSpreadElement(p) ? UNKNOWN : this.evaluate(p, frame, 0), cwd),
      }));
    }
    // A walker this guard cannot read (a package's, or a method): trust its name.
    if (/walk/i.test(callee.name)) return [{ what: callee.name, target: asPath(arg(0)) }];
    return [];
  }

  /** The parameters a function hands, unchanged, to a walk. */
  walkedParams(fn: FunctionLike): Set<number> {
    const memo = this.ctx.walked.get(fn);
    if (memo !== undefined) return memo;
    const walked = new Set<number>();
    this.ctx.walked.set(fn, walked); // a recursive call sees what is known so far
    const frame = new Map<ts.Symbol, Value>();
    fn.parameters.forEach((p, i) => {
      const sym = ts.isIdentifier(p.name) ? this.checker.getSymbolAtLocation(p.name) : undefined;
      if (sym !== undefined) frame.set(sym, pathAt(`param:${i}`, ''));
    });
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        for (const w of this.walkTargets(n, frame)) {
          const i = paramIndex(w.target);
          if (i !== undefined) walked.add(i);
        }
      }
      ts.forEachChild(n, visit);
    };
    if (fn.body !== undefined) visit(fn.body);
    return walked;
  }

  // ---- what a callee is --------------------------------------------------------

  callee(expr: ts.Expression): Callee {
    const e = unwrap(expr);
    if (ts.isIdentifier(e)) return this.identifierCallee(e);
    if (ts.isPropertyAccessExpression(e)) {
      const name = e.name.text;
      const module = this.moduleOf(e.expression);
      if (module !== undefined) {
        const rel = resolveSpecifier(this.rel, module, this.ctx.read);
        const fn = rel === undefined ? undefined : this.moduleAt(rel)?.exportedFunction(name);
        if (fn !== undefined) return { kind: 'function', module: fn.module, fn: fn.fn, name };
        return { kind: 'member', module, name };
      }
      return { kind: 'other', name };
    }
    return { kind: 'other', name: '' };
  }

  private identifierCallee(id: ts.Identifier): Callee {
    const decl = this.declarationOf(id);
    const name = id.text;
    if (decl === undefined) return { kind: 'other', name };
    if (isFunctionLike(decl)) return { kind: 'function', module: this, fn: decl, name };
    if (ts.isVariableDeclaration(decl) && decl.initializer !== undefined) {
      const init = unwrap(decl.initializer);
      if (isFunctionLike(init)) return { kind: 'function', module: this, fn: init, name };
    }
    const imported = this.importOf(decl);
    if (imported !== undefined) {
      const rel = resolveSpecifier(this.rel, imported.module, this.ctx.read);
      const fn = rel === undefined || imported.name === undefined ? undefined : this.moduleAt(rel)?.exportedFunction(imported.name);
      if (fn !== undefined) return { kind: 'function', module: fn.module, fn: fn.fn, name };
      return { kind: 'member', module: imported.module, name: imported.name ?? name };
    }
    return { kind: 'other', name };
  }

  /** The module a namespace expression stands for: `fs`, `fs.promises`, `path.posix`. */
  private moduleOf(e: ts.Expression): string | undefined {
    const x = unwrap(e);
    if (ts.isPropertyAccessExpression(x)) return this.moduleOf(x.expression);
    if (!ts.isIdentifier(x)) return undefined;
    const decl = this.declarationOf(x);
    const imported = decl === undefined ? undefined : this.importOf(decl);
    return imported !== undefined && imported.name === undefined ? imported.module : undefined;
  }

  /** An import or require binding: the module, and the exported name (none for a namespace). */
  private importOf(decl: ts.Declaration): { module: string; name: string | undefined } | undefined {
    if (ts.isImportSpecifier(decl)) {
      const spec = decl.parent.parent.parent.moduleSpecifier;
      return ts.isStringLiteral(spec) ? { module: spec.text, name: (decl.propertyName ?? decl.name).text } : undefined;
    }
    if (ts.isNamespaceImport(decl) || ts.isImportClause(decl)) {
      const importDecl = ts.isNamespaceImport(decl) ? decl.parent.parent : decl.parent;
      const spec = importDecl.moduleSpecifier;
      return ts.isStringLiteral(spec) ? { module: spec.text, name: undefined } : undefined;
    }
    if (ts.isVariableDeclaration(decl) && decl.initializer !== undefined) {
      const module = requiredModule(decl.initializer);
      return module === undefined ? undefined : { module, name: undefined };
    }
    if (ts.isBindingElement(decl) && ts.isObjectBindingPattern(decl.parent) && ts.isVariableDeclaration(decl.parent.parent)) {
      const init = decl.parent.parent.initializer;
      const module = init === undefined ? undefined : requiredModule(init);
      const prop = decl.propertyName ?? decl.name;
      return module !== undefined && ts.isIdentifier(prop) ? { module, name: prop.text } : undefined;
    }
    return undefined;
  }

  private declarationOf(id: ts.Identifier): ts.Declaration | undefined {
    const sym = this.checker.getSymbolAtLocation(id);
    return sym?.declarations?.[0];
  }

  private moduleAt(rel: string): JsModule | undefined {
    if (this.hops >= MAX_MODULE_HOPS) return undefined;
    const cached = this.ctx.modules.get(rel);
    if (cached !== undefined) return cached ?? undefined;
    const text = this.ctx.read(rel);
    const mod = text === undefined ? null : new JsModule(rel, text, this.ctx, this.hops + 1);
    this.ctx.modules.set(rel, mod);
    return mod ?? undefined;
  }

  // ---- exports -----------------------------------------------------------------

  private exportedLocal(name: string): ts.Node | undefined {
    for (const s of this.sf.statements) {
      const exported = ts.canHaveModifiers(s) && ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      if (exported && ts.isFunctionDeclaration(s) && s.name?.text === name) return s;
      if (exported && ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name) return d;
      }
      if (ts.isExportDeclaration(s) && s.moduleSpecifier === undefined && s.exportClause !== undefined && ts.isNamedExports(s.exportClause)) {
        for (const el of s.exportClause.elements) {
          if (el.name.text === name) return this.localDeclaration((el.propertyName ?? el.name).text);
        }
      }
    }
    return undefined;
  }

  private localDeclaration(name: string): ts.Node | undefined {
    for (const s of this.sf.statements) {
      if (ts.isFunctionDeclaration(s) && s.name?.text === name) return s;
      if (ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name) return d;
      }
    }
    return undefined;
  }

  exportedFunction(name: string): { module: JsModule; fn: FunctionLike } | undefined {
    const decl = this.exportedLocal(name);
    if (isFunctionLike(decl)) return { module: this, fn: decl };
    if (decl !== undefined && ts.isVariableDeclaration(decl) && decl.initializer !== undefined) {
      const init = unwrap(decl.initializer);
      if (isFunctionLike(init)) return { module: this, fn: init };
    }
    return undefined;
  }

  exportedValue(name: string, depth: number): Value {
    const decl = this.exportedLocal(name);
    if (decl !== undefined && ts.isVariableDeclaration(decl) && decl.initializer !== undefined) return this.evaluate(decl.initializer, NO_FRAME, depth + 1);
    return UNKNOWN;
  }

  // ---- what an expression is ---------------------------------------------------

  private objectLiteral(e: ts.Expression): ts.ObjectLiteralExpression | undefined {
    const x = unwrap(e);
    if (ts.isObjectLiteralExpression(x)) return x;
    if (!ts.isIdentifier(x)) return undefined;
    const decl = this.declarationOf(x);
    if (decl !== undefined && ts.isVariableDeclaration(decl) && decl.initializer !== undefined) {
      const init = unwrap(decl.initializer);
      return ts.isObjectLiteralExpression(init) ? init : undefined;
    }
    return undefined;
  }

  evaluate(expr: ts.Expression, frame: Frame, depth: number): Value {
    if (depth > MAX_DEPTH) return UNKNOWN;
    const e = unwrap(expr);
    if (ts.isStringLiteralLike(e)) return str(e.text);
    if (ts.isTemplateExpression(e)) return this.template(e, frame, depth);
    if (ts.isIdentifier(e)) return this.identifier(e, frame, depth);
    if (ts.isPropertyAccessExpression(e) && isImportMeta(e.expression)) {
      if (e.name.text === 'dirname') return pathAt('repo', this.dir);
      if (e.name.text === 'filename') return pathAt('repo', this.rel);
      if (e.name.text === 'url') return { kind: 'url', base: 'repo', rel: this.rel };
      return UNKNOWN;
    }
    if (ts.isNewExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'URL') return this.newUrl(e, frame, depth);
    if (ts.isCallExpression(e)) return this.callValue(e, frame, depth);
    return UNKNOWN;
  }

  private identifier(id: ts.Identifier, frame: Frame, depth: number): Value {
    if (id.text === '__dirname') return pathAt('repo', this.dir);
    if (id.text === '__filename') return pathAt('repo', this.rel);
    const sym = this.checker.getSymbolAtLocation(id);
    if (sym === undefined) return UNKNOWN;
    const bound = frame.get(sym);
    if (bound !== undefined) return bound;
    const decl = sym.declarations?.[0];
    if (decl === undefined) return UNKNOWN;
    if (ts.isVariableDeclaration(decl) && decl.initializer !== undefined && ts.isIdentifier(decl.name)) return this.evaluate(decl.initializer, frame, depth + 1);
    const imported = this.importOf(decl);
    if (imported?.name !== undefined) {
      const rel = resolveSpecifier(this.rel, imported.module, this.ctx.read);
      const mod = rel === undefined ? undefined : this.moduleAt(rel);
      return mod === undefined ? UNKNOWN : mod.exportedValue(imported.name, depth);
    }
    return UNKNOWN;
  }

  private template(e: ts.TemplateExpression, frame: Frame, depth: number): Value {
    const parts: Value[] = [str(e.head.text)];
    for (const span of e.templateSpans) parts.push(this.evaluate(span.expression, frame, depth + 1), str(span.literal.text));
    if (parts.every((p) => p.kind === 'string')) return str(parts.map((p) => (p.kind === 'string' ? p.text : '')).join(''));
    // `${ROOT}` or `${ROOT}/rest`: a path, then text that starts a new segment.
    const [head, first, ...rest] = parts;
    if (head?.kind !== 'string' || head.text !== '' || first === undefined || first.kind !== 'path') return UNKNOWN;
    if (!rest.every((p) => p.kind === 'string')) return UNKNOWN;
    const tail = rest.map((p) => (p.kind === 'string' ? p.text : '')).join('');
    if (tail !== '' && !tail.startsWith('/')) return UNKNOWN;
    return joinValues(first, [str(tail.replace(/^\/+/, '') || '.')]);
  }

  private newUrl(e: ts.NewExpression, frame: Frame, depth: number): Value {
    const [specNode, baseNode] = e.arguments ?? [];
    if (specNode === undefined) return UNKNOWN;
    const spec = this.evaluate(specNode, frame, depth + 1);
    if (baseNode === undefined) return spec.kind === 'url' ? spec : UNKNOWN;
    const base = this.evaluate(baseNode, frame, depth + 1);
    if (base.kind !== 'url' || spec.kind !== 'string' || spec.text.startsWith('/') || /^[a-z]+:/i.test(spec.text)) return UNKNOWN;
    // A URL resolves against its base's directory unless the base ends in '/'.
    const dir = posix.dirname(base.rel || '.');
    return { kind: 'url', base: base.base, rel: posix.normalize(posix.join(dir, spec.text || '.')).replace(/\/+$/, '').replace(/^\.$/, '') };
  }

  private callValue(call: ts.CallExpression, frame: Frame, depth: number): Value {
    const e = unwrap(call.expression);
    const args = call.arguments.map((a) => (ts.isSpreadElement(a) ? UNKNOWN : this.evaluate(a, frame, depth + 1)));
    if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'process' && e.name.text === 'cwd') {
      // The global process, or the one imported from node:process.
      const decl = this.declarationOf(e.expression);
      const module = decl === undefined ? 'process' : this.importOf(decl)?.module;
      return module === 'process' || module === 'node:process' ? pathAt('repo', '') : UNKNOWN;
    }
    const callee = this.callee(e);
    if (callee.kind !== 'member') return UNKNOWN;
    const [first] = args;
    if (PATH_MODULES.has(callee.module ?? '')) {
      if (callee.name === 'join') return first === undefined ? UNKNOWN : joinValues(first, args.slice(1));
      if (callee.name === 'resolve') return resolveValues(args);
      if (callee.name === 'normalize') return first ?? UNKNOWN;
      if (callee.name === 'dirname') return first === undefined ? UNKNOWN : parentOf(first);
    }
    if (URL_MODULES.has(callee.module ?? '')) {
      if (callee.name === 'fileURLToPath') return first?.kind === 'url' ? { kind: 'path', base: first.base, rel: first.rel } : UNKNOWN;
      if (callee.name === 'pathToFileURL') {
        const p = first === undefined ? UNKNOWN : asPath(first);
        return p.kind === 'path' ? { kind: 'url', base: p.base, rel: p.rel } : UNKNOWN;
      }
    }
    if (FS_MODULES.has(callee.module ?? '') && (callee.name === 'realpathSync' || callee.name === 'realpath')) return first ?? UNKNOWN;
    return UNKNOWN;
  }
}

function requiredModule(init: ts.Expression): string | undefined {
  const e = unwrap(init);
  if (!ts.isCallExpression(e) || !ts.isIdentifier(e.expression) || e.expression.text !== 'require') return undefined;
  const [spec] = e.arguments;
  return spec !== undefined && ts.isStringLiteral(spec) ? spec.text : undefined;
}

/** Every walk in one TypeScript or JavaScript file that is handed the repository root. */
export function jsRootWalks(rel: string, text: string, read: ReadModule): RootWalk[] {
  const ctx: Context = { read, modules: new Map(), walked: new Map() };
  const mod = new JsModule(rel, text, ctx, 0);
  ctx.modules.set(rel, mod);
  return mod.rootWalks();
}
