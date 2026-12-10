// Per-zone import rules (G48 is one row): from every production source file of a zone, the
// transitive import closure, resolved with the TypeScript compiler API (static imports,
// export-from, import(), require()), must not reach a forbidden module. Port of inflect's
// worker-import-graph guard, retargeted to zones.
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export interface ZoneRule {
  readonly zone: string;
  /** Repository-relative directories whose production sources are the roots. */
  readonly roots: readonly string[];
  /** A bare package name, or a repository-relative path prefix. */
  readonly forbidden: readonly string[];
}

/** G48: the Executor and the Validator (and validator-review, also GATE) take no work from a queue. */
export const ZONE_RULES: readonly ZoneRule[] = [
  {
    zone: 'G48: the order path takes no work from a queue',
    roots: ['services/executor/src', 'services/validator/src', 'services/validator-review/src'],
    forbidden: ['pg-boss', '@granivan/worker', 'apps/worker/'],
  },
];

function specifiersOf(sf: ts.SourceFile): string[] {
  const out: string[] = [];
  const visit = (n: ts.Node): void => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier !== undefined && ts.isStringLiteral(n.moduleSpecifier)) {
      out.push(n.moduleSpecifier.text);
    } else if (ts.isCallExpression(n) && n.arguments.length > 0 && ts.isStringLiteral(n.arguments[0] as ts.Node)) {
      const callee = n.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')) out.push((n.arguments[0] as ts.StringLiteral).text);
    } else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteral(n.moduleReference.expression)) {
      out.push(n.moduleReference.expression.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

export interface ClosureHit {
  readonly root: string;
  readonly via: string;
  readonly reached: string;
}

/**
 * Walks the closure from each root file. `read` supplies a file's text (a test plants files
 * through it); resolution uses the real tsconfig, with a planted file resolved like a real one.
 */
export function forbiddenReaches(
  repoRoot: string,
  rootFiles: readonly string[],
  forbidden: readonly string[],
  read: (abs: string) => string | undefined = (abs) => {
    try {
      return readFileSync(abs, 'utf8');
    } catch {
      return undefined;
    }
  },
): ClosureHit[] {
  const options: ts.CompilerOptions = { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, allowImportingTsExtensions: true, allowJs: true };
  // realpath: a workspace package resolves through its node_modules symlink to its sources.
  const realpath = (f: string) => {
    try {
      return realpathSync(f);
    } catch {
      return f;
    }
  };
  const host: ts.ModuleResolutionHost = { fileExists: (f) => read(f) !== undefined, readFile: read, realpath };
  const hits: ClosureHit[] = [];
  const rel = (abs: string) => path.relative(repoRoot, abs).split(path.sep).join('/');
  const isForbidden = (spec: string, resolved: string | null) =>
    forbidden.find((f) => spec === f || spec.startsWith(`${f}/`) || (resolved !== null && rel(resolved).startsWith(f)) || (resolved !== null && rel(resolved).includes(`node_modules/${f}/`)));
  for (const root of rootFiles) {
    const seen = new Set<string>();
    const stack: [string, string][] = [[path.join(repoRoot, root), root]];
    while (stack.length > 0) {
      const [abs, via] = stack.pop() as [string, string];
      if (seen.has(abs)) continue;
      seen.add(abs);
      const text = read(abs);
      if (text === undefined) continue;
      const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true);
      for (const spec of specifiersOf(sf)) {
        const r = ts.resolveModuleName(spec, abs, options, host).resolvedModule;
        const resolved = r === undefined ? null : r.resolvedFileName;
        const f = isForbidden(spec, resolved);
        if (f !== undefined) {
          hits.push({ root, via: rel(abs), reached: spec });
          continue;
        }
        if (resolved !== null && !resolved.includes('/node_modules/')) stack.push([resolved, via]);
      }
    }
  }
  return hits;
}

/** Workspace manifests that list a forbidden package as a dependency. */
export function manifestHits(manifests: Readonly<Record<string, string>>, forbidden: readonly string[]): string[] {
  const out: string[] = [];
  for (const [file, text] of Object.entries(manifests)) {
    const pkg = JSON.parse(text) as Record<string, Record<string, string> | undefined>;
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      for (const name of Object.keys(pkg[field] ?? {})) if (forbidden.includes(name)) out.push(`${file}: ${field} lists ${name}`);
    }
  }
  return out;
}
