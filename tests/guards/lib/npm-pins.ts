// G33: every npm dependency is pinned to one exact version.
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'overrides'] as const;

export function npmPinProblems(file: string, manifest: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const field of FIELDS) {
    const deps = manifest[field];
    if (deps === undefined) continue;
    if (deps === null || typeof deps !== 'object') {
      problems.push(`${file}: ${field} is not an object`);
      continue;
    }
    for (const [name, spec] of Object.entries(deps as Record<string, unknown>)) {
      if (typeof spec !== 'string' || !EXACT.test(spec)) {
        problems.push(`${file}: ${field}.${name} is ${JSON.stringify(spec)}, not one exact version`);
      }
    }
  }
  return problems;
}
