// G33: every direct Python dependency is pinned with == to the version uv.lock holds.
import { parse } from 'smol-toml';

type Toml = Record<string, unknown>;
const PIN = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*==\s*([0-9][0-9A-Za-z.+!-]*)\s*(?:;.*)?$/;

const normalise = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

export function lockedVersions(lockText: string): Map<string, string | null> {
  const lock = parse(lockText) as Toml;
  const out = new Map<string, string | null>();
  for (const pkg of (lock['package'] as Toml[] | undefined) ?? []) {
    const name = pkg['name'];
    if (typeof name !== 'string') continue;
    const source = pkg['source'] as Toml | undefined;
    const isWorkspace = source !== undefined && ('editable' in source || 'virtual' in source);
    out.set(normalise(name), isWorkspace ? null : String(pkg['version']));
  }
  return out;
}

function requirementsOf(project: Toml): string[] {
  const out: string[] = [];
  const proj = project['project'] as Toml | undefined;
  for (const r of (proj?.['dependencies'] as unknown[] | undefined) ?? []) out.push(String(r));
  for (const group of Object.values((proj?.['optional-dependencies'] as Toml | undefined) ?? {})) {
    for (const r of group as unknown[]) out.push(String(r));
  }
  for (const group of Object.values((project['dependency-groups'] as Toml | undefined) ?? {})) {
    for (const r of group as unknown[]) if (typeof r === 'string') out.push(r);
  }
  return out;
}

export function pythonPinProblems(file: string, pyprojectText: string, lock: Map<string, string | null>): string[] {
  const project = parse(pyprojectText) as Toml;
  const problems: string[] = [];
  for (const requirement of requirementsOf(project)) {
    const bare = normalise(requirement.split(/[\s;[<>=!~]/)[0] ?? '');
    if (lock.get(bare) === null) continue; // a workspace member: versioned by the workspace, not a pin
    const match = PIN.exec(requirement.trim());
    if (match === null) {
      problems.push(`${file}: "${requirement}" is not pinned with ==`);
      continue;
    }
    const [, name = '', version = ''] = match;
    const locked = lock.get(normalise(name));
    if (locked === undefined) problems.push(`${file}: ${name}==${version} is not in uv.lock`);
    else if (locked !== version) problems.push(`${file}: ${name}==${version} but uv.lock holds ${locked}`);
  }
  const build = (project['build-system'] as Toml | undefined)?.['requires'] as unknown[] | undefined;
  for (const requirement of build ?? []) {
    if (!PIN.test(String(requirement).trim())) {
      problems.push(`${file}: build requirement "${String(requirement)}" is not pinned with ==`);
    }
  }
  return problems;
}
