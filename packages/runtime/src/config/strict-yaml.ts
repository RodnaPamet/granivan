// The configuration subset of YAML (Step 0e, spec 2.4.2), the same in TypeScript and
// Python (granivan_core/strict_yaml.py). Neither side trusts its library's defaults:
// yaml 2.9.1 reads 017, 0x1F and 1e3 as numbers, accepts anchors, aliases, directives and
// more than one document, and puts the line's text in its error messages; PyYAML's
// safe_load keeps the last of two duplicate keys. So both walk the node tree and accept:
//   - printable ASCII and LF only (a BOM, CR or TAB refuses);
//   - one document, no directive, no --- or ...;
//   - block mappings at most 3 deep; keys ^[a-z][a-z0-9_]*$ at their line's first column,
//     each once;
//   - values: a double-quoted string without a backslash, a plain decimal integer
//     ^(0|[1-9][0-9]{0,14})$, plain true or false.
// No tag, anchor, alias, flow collection, sequence, single-quoted or block scalar.
// A refusal names the file and line only; the library's message is discarded.
import { isAlias, isMap, isScalar, LineCounter, parseDocument, type Node } from 'yaml';
import { ConfigRefusal } from './refusal.ts';

export type YamlValue = string | number | boolean | YamlMap;
export interface YamlMap {
  readonly [key: string]: YamlValue;
}

const KEY_RE = /^[a-z][a-z0-9_]*$/;
const INT_RE = /^(0|[1-9][0-9]{0,14})$/;
const MAX_DEPTH = 3;

function refuse(file: string, line: number): never {
  throw new ConfigRefusal('CONFIG_REFUSED', `${file}: line ${line}: not in the configuration subset`, { file, line });
}

export function parseStrictYaml(src: string, file: string): YamlMap {
  // Bytes first, before the library sees the text.
  let line = 1;
  for (let i = 0; i < src.length; i++) {
    const c = src.charCodeAt(i);
    if (c === 0x0a) {
      line++;
      continue;
    }
    if (c < 0x20 || c > 0x7e) refuse(file, line);
  }
  const lc = new LineCounter();
  const doc = parseDocument(src, { schema: 'failsafe', uniqueKeys: true, merge: false, strict: true, prettyErrors: false, lineCounter: lc });
  const lineOf = (offset: number): number => lc.linePos(offset).line;
  const first = doc.errors[0] ?? doc.warnings[0];
  if (first !== undefined) refuse(file, lineOf(first.pos[0]));
  if (doc.directives.yaml.explicit || doc.directives.docStart !== null || doc.directives.docEnd) refuse(file, 1);
  const lineStart = (offset: number): number => src.lastIndexOf('\n', offset - 1) + 1;
  const firstNonSpace = (offset: number): number => {
    let i = lineStart(offset);
    while (src[i] === ' ') i++;
    return i;
  };

  const walk = (node: Node | null, depth: number, at: number): YamlMap => {
    if (node === null || !isMap(node) || node.flow === true || node.tag !== undefined || node.anchor !== undefined) refuse(file, lineOf(at));
    if (depth > MAX_DEPTH) refuse(file, lineOf(node.range?.[0] ?? at));
    const out: Record<string, YamlValue> = {};
    for (const pair of node.items) {
      const k = pair.key;
      if (!isScalar(k) || k.type !== 'PLAIN' || k.tag !== undefined || k.anchor !== undefined) refuse(file, lineOf(at));
      const kStart = k.range?.[0] ?? at;
      const key = String(k.value);
      if (!KEY_RE.test(key) || kStart !== firstNonSpace(kStart)) refuse(file, lineOf(kStart));
      if (Object.hasOwn(out, key)) refuse(file, lineOf(kStart));
      const v = pair.value as Node | null;
      if (v === null || isAlias(v)) refuse(file, lineOf(kStart));
      if (isMap(v)) {
        out[key] = walk(v, depth + 1, kStart);
        continue;
      }
      if (!isScalar(v) || v.tag !== undefined || v.anchor !== undefined) refuse(file, lineOf(kStart));
      const vLine = lineOf(v.range?.[0] ?? kStart);
      const text = String(v.value);
      if (v.type === 'QUOTE_DOUBLE') {
        const raw = src.slice(v.range?.[0] ?? 0, v.range?.[1] ?? 0);
        if (raw.includes('\\')) refuse(file, vLine);
        out[key] = text;
      } else if (v.type === 'PLAIN') {
        if (INT_RE.test(text)) out[key] = Number(text);
        else if (text === 'true' || text === 'false') out[key] = text === 'true';
        else refuse(file, vLine);
      } else {
        refuse(file, vLine);
      }
    }
    return out;
  };
  return walk(doc.contents as Node | null, 1, 0);
}
