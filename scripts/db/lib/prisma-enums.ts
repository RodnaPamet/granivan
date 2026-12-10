// The enums a Prisma schema declares, with their database names and member order.
// Pure; enough of the schema grammar for `enum X { A B @map("b") @@map("x") }`.
export interface SchemaEnum {
  readonly name: string;
  readonly members: readonly string[];
}

export function schemaEnums(text: string): SchemaEnum[] {
  const out: SchemaEnum[] = [];
  for (const m of text.matchAll(/^\s*enum\s+([A-Za-z][A-Za-z0-9_]*)\s*\{([\s\S]*?)^\s*\}/gm)) {
    let name = m[1] as string;
    const members: string[] = [];
    for (const raw of (m[2] as string).split('\n')) {
      const line = raw.replace(/\/\/.*$/, '').trim();
      if (line === '') continue;
      const map = /^@@map\("([^"]+)"\)/.exec(line);
      if (map !== null) {
        name = map[1] as string;
        continue;
      }
      const member = /^([A-Za-z_][A-Za-z0-9_]*)(?:\s+@map\("([^"]+)"\))?/.exec(line);
      if (member !== null) members.push(member[2] ?? (member[1] as string));
    }
    out.push({ name, members });
  }
  return out;
}

/** Differences between the database's enums and the schema's, by type, in order. */
export function enumOrderProblems(db: readonly SchemaEnum[], schema: readonly SchemaEnum[]): string[] {
  const out: string[] = [];
  const s = new Map(schema.map((e) => [e.name, e.members]));
  const d = new Map(db.map((e) => [e.name, e.members]));
  for (const [name, members] of d) {
    const want = s.get(name);
    if (want === undefined) out.push(`${name}: in the database only`);
    else if (JSON.stringify(want) !== JSON.stringify(members)) out.push(`${name}: database [${members.join(',')}] schema [${want.join(',')}]`);
  }
  for (const name of s.keys()) if (!d.has(name)) out.push(`${name}: in the schema only`);
  return out;
}
