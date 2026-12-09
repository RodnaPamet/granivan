// Every Dockerfile base image is pinned by digest and built native linux/arm64 (MH-1).
const DIGEST = /@sha256:[0-9a-f]{64}$/;

export function dockerfileProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  const stages = new Set<string>();
  const lines = text.replace(/\\\r?\n/g, ' ').split(/\r?\n/);
  lines.forEach((line, index) => {
    const tokens = line.trim().split(/\s+/);
    if ((tokens[0] ?? '').toUpperCase() !== 'FROM') return;
    const flags = tokens.slice(1).filter((t) => t.startsWith('--'));
    const rest = tokens.slice(1).filter((t) => !t.startsWith('--'));
    const image = rest[0] ?? '';
    if (rest.length >= 3 && (rest[1] ?? '').toUpperCase() === 'AS') stages.add(rest[2] ?? '');
    if (stages.has(image) && !(rest.length >= 3 && rest[2] === image)) return; // FROM <earlier stage>
    const where = `${file}:${index + 1}`;
    if (!DIGEST.test(image)) problems.push(`${where}: base image ${image || '(none)'} has no @sha256 digest`);
    if (!flags.includes('--platform=linux/arm64')) problems.push(`${where}: FROM does not build --platform=linux/arm64`);
  });
  if (!lines.some((l) => /^\s*FROM\s/i.test(l))) problems.push(`${file}: no FROM line`);
  return problems;
}
