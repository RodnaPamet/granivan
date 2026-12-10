// The Postgres image is pinned once (Step 0c, item 1): deploy/postgres/Dockerfile holds
// the digest, and every Postgres service of a workflow names exactly that reference.
// Other services (a later Redis or a fake) are not read.
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The image of the Dockerfile's one FROM line, without its flags. */
export function pinnedReference(dockerfile: string): string | null {
  const froms = dockerfile
    .split(/\r?\n/)
    .map((l) => l.trim().split(/\s+/))
    .filter((t) => (t[0] ?? '').toUpperCase() === 'FROM')
    .map((t) => t.slice(1).filter((x) => !x.startsWith('--'))[0] ?? '');
  return froms.length === 1 ? (froms[0] as string) : null;
}

const isPostgres = (key: string, image: string): boolean => {
  const repo = image.split('@')[0]?.split(':')[0] ?? '';
  return key === 'postgres' || repo === 'postgres' || repo.endsWith('/postgres');
};

export function postgresServiceProblems(file: string, doc: Obj, reference: string | null): string[] {
  if (reference === null || !/@sha256:[0-9a-f]{64}$/.test(reference)) return ['deploy/postgres/Dockerfile: no single FROM pinned by digest'];
  const problems: string[] = [];
  const jobs = isObj(doc['jobs']) ? doc['jobs'] : {};
  for (const [id, job] of Object.entries(jobs)) {
    const services = isObj(job) && isObj(job['services']) ? job['services'] : {};
    for (const [key, svc] of Object.entries(services)) {
      const image = typeof svc === 'string' ? svc : isObj(svc) && typeof svc['image'] === 'string' ? svc['image'] : '';
      if (!isPostgres(key, image)) continue;
      if (image !== reference) problems.push(`${file} jobs.${id}.services.${key}: image "${image}" is not ${reference}`);
    }
  }
  return problems;
}
