// One Python minor version everywhere: `.python-version`, every package's
// `requires-python` and every Dockerfile's `python` base image. No CI job builds the
// images, so without this check a base-image bump to another minor (3.12 to 3.15)
// would pass CI while every package still declares 3.12.

export interface SourceFile {
  file: string;
  text: string;
}

/** The `X.Y` minor of a version such as `3.12` or `3.12.16`, or null. */
export function minorOf(version: string): string | null {
  const m = /^(\d+)\.(\d+)(?:\.\d+)?$/.exec(version.trim());
  return m ? `${m[1]}.${m[2]}` : null;
}

/** The `X.Y` that a `requires-python = "==X.Y.*"` line names, or null for any other form. */
export function requiresPythonMinor(pyproject: string): { found: boolean; minor: string | null } {
  const m = /^\s*requires-python\s*=\s*["']([^"']*)["']\s*$/m.exec(pyproject);
  if (!m) return { found: false, minor: null };
  const pinned = /^==(\d+\.\d+)\.\*$/.exec((m[1] ?? '').trim());
  return { found: true, minor: pinned ? (pinned[1] ?? null) : null };
}

const PYTHON_REPOSITORY = /^(?:(?:docker\.io\/)?library\/)?python$/;

/** Every `FROM` line whose image is the official `python` image, with the minor of its tag. */
export function dockerPythonImages(dockerfile: string): { line: number; image: string; minor: string | null }[] {
  const out: { line: number; image: string; minor: string | null }[] = [];
  dockerfile
    .replace(/\\\r?\n/g, ' ')
    .split(/\r?\n/)
    .forEach((line, index) => {
      const tokens = line.trim().split(/\s+/);
      if ((tokens[0] ?? '').toUpperCase() !== 'FROM') return;
      const image = tokens.slice(1).find((t) => !t.startsWith('--')) ?? '';
      const [nameAndTag = ''] = image.split('@');
      const colon = nameAndTag.lastIndexOf(':');
      const repository = colon < 0 ? nameAndTag : nameAndTag.slice(0, colon);
      if (!PYTHON_REPOSITORY.test(repository)) return;
      const tag = colon < 0 ? '' : nameAndTag.slice(colon + 1);
      const version = /^(\d+\.\d+(?:\.\d+)?)(?:-|$)/.exec(tag);
      out.push({ line: index + 1, image, minor: version ? minorOf(version[1] ?? '') : null });
    });
  return out;
}

/** Every place that names a Python minor other than `.python-version`'s. */
export function pythonMinorProblems(pythonVersion: SourceFile, pyprojects: SourceFile[], dockerfiles: SourceFile[]): string[] {
  const expected = minorOf(pythonVersion.text);
  if (!expected) return [`${pythonVersion.file}: "${pythonVersion.text.trim()}" is not an X.Y or X.Y.Z version`];
  const problems: string[] = [];
  for (const { file, text } of pyprojects) {
    if (!/^\s*\[project\]\s*$/m.test(text)) continue;
    const req = requiresPythonMinor(text);
    if (!req.found) problems.push(`${file}: [project] has no requires-python`);
    else if (req.minor === null) problems.push(`${file}: requires-python is not of the form "==X.Y.*"`);
    else if (req.minor !== expected) problems.push(`${file}: requires-python names ${req.minor}, ${pythonVersion.file} names ${expected}`);
  }
  for (const { file, text } of dockerfiles) {
    for (const { line, image, minor } of dockerPythonImages(text)) {
      if (minor === null) problems.push(`${file}:${line}: python base image ${image} has no X.Y version in its tag`);
      else if (minor !== expected) problems.push(`${file}:${line}: python base image ${image} is ${minor}, ${pythonVersion.file} names ${expected}`);
    }
  }
  return problems;
}
