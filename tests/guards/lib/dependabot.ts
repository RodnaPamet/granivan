// Checks over `.github/dependabot.yml`.
import { parse } from 'yaml';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function parseDependabot(text: string): Obj[] {
  const doc: unknown = parse(text);
  return isObj(doc) && Array.isArray(doc['updates']) ? doc['updates'].filter(isObj) : [];
}

function dockerEntries(updates: Obj[]): Obj[] {
  return updates.filter((u) => u['package-ecosystem'] === 'docker');
}

/** The directories the docker entries watch, as Dependabot writes them ("/py/quant"). */
export function watchedDockerDirectories(updates: Obj[]): Set<string> {
  const dirs = new Set<string>();
  for (const entry of dockerEntries(updates)) {
    if (typeof entry['directory'] === 'string') dirs.add(entry['directory']);
    for (const d of strings(entry['directories'])) dirs.add(d);
  }
  return dirs;
}

/** Every Dockerfile whose directory no docker entry watches. */
export function unwatchedDockerfileProblems(dockerfiles: string[], updates: Obj[]): string[] {
  const watched = watchedDockerDirectories(updates);
  return dockerfiles.flatMap((file) => {
    const slash = file.lastIndexOf('/');
    const dir = slash < 0 ? '/' : `/${file.slice(0, slash)}`;
    return watched.has(dir) ? [] : [`${file}: Dependabot's docker entries do not watch ${dir}`];
  });
}

const MINOR_AND_MAJOR = ['version-update:semver-major', 'version-update:semver-minor'];

/**
 * Every docker entry ignores minor and major bumps of the python base image, so that
 * Dependabot offers only patch releases of the minor that requires-python names.
 */
export function pythonMinorIgnoreProblems(updates: Obj[]): string[] {
  const entries = dockerEntries(updates);
  if (entries.length === 0) return ['dependabot.yml: no docker entry'];
  return entries.flatMap((entry, i) => {
    const ignores = Array.isArray(entry['ignore']) ? entry['ignore'].filter(isObj) : [];
    const python = ignores.find((ig) => ig['dependency-name'] === 'python');
    const types = strings(python?.['update-types']);
    const missing = MINOR_AND_MAJOR.filter((t) => !types.includes(t));
    return missing.length === 0 ? [] : [`dependabot.yml docker entry ${i}: python is not ignored for ${missing.join(' and ')}`];
  });
}
