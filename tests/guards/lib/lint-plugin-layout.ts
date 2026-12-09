// The layout of eslint-rules/ (eslint-rules/README.md): one rule per file in rules/,
// registered in index.js under its file name, with a .d.ts and a RuleTester test
// beside it. Used by tests/guards/local-lint-rules-are-registered-and-tested.test.ts.
const RULE_FILE = /^eslint-rules\/rules\/([^/]+)\.js$/;
const COMPANION = /^eslint-rules\/rules\/([^/]+?)\.(?:d\.ts|test\.ts|config\.test\.ts)$/;
const REQUIRED_COMPANIONS = ['.d.ts', '.test.ts'];

/** One message per break of the layout, given the files git lists and the names index.js registers. */
export function lintPluginLayoutProblems(files: readonly string[], registered: readonly string[]): string[] {
  const present = new Set(files);
  const rules = files.flatMap((f) => RULE_FILE.exec(f)?.[1] ?? []);
  const problems: string[] = [];
  if (rules.length === 0) problems.push('eslint-rules/rules/ holds no rule file');
  for (const name of rules) {
    if (!registered.includes(name)) {
      problems.push(`eslint-rules/rules/${name}.js is not registered in eslint-rules/index.js as "${name}"`);
    }
    for (const ext of REQUIRED_COMPANIONS) {
      if (!present.has(`eslint-rules/rules/${name}${ext}`)) problems.push(`eslint-rules/rules/${name}.js has no ${name}${ext} beside it`);
    }
  }
  for (const name of registered) {
    if (!rules.includes(name)) problems.push(`eslint-rules/index.js registers "${name}", but eslint-rules/rules/${name}.js does not exist`);
  }
  for (const f of files) {
    if (!f.startsWith('eslint-rules/rules/') || RULE_FILE.test(f)) continue;
    const owner = COMPANION.exec(f)?.[1];
    if (owner === undefined || !rules.includes(owner)) problems.push(`${f} belongs to no rule in eslint-rules/rules/`);
  }
  return problems;
}
