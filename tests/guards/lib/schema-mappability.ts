/**
 * Rules every emitted JSON Schema must keep so that the Swift generator maps it
 * exactly (UI-25, architecture §4.1, G1). Pure: it reads a parsed schema and returns
 * the problems.
 *
 * - union-without-discriminator: a `oneOf` or `anyOf` with no
 *   `discriminator.propertyName`.
 * - unbounded-union: a union whose branches do not each pin the discriminator to a
 *   distinct string constant, so a value may match several branches or none can be
 *   told apart. An `anyOf` whose branches are pinned this way is bounded; any other
 *   `anyOf` is not.
 * - non-integer-number: `type: number` anywhere. JSON numbers in a hashed object are
 *   integers (counts and enum codes, §4.1); the Swift generator maps `number` to
 *   Double.
 * - money-field-number: a `number` or `integer` type on a field the name rule or the
 *   `x-granivan-kind` annotation marks as money, price, quantity, rate or IV. Such a
 *   field is a decimal string.
 * - money-annotation-not-string / unknown-granivan-kind: the annotation is on a
 *   non-string (a nullable string, `type: ["string", "null"]`, is a decimal string or
 *   absent and passes), or names a kind that does not exist.
 *
 * The name rule matches whole words of the field name (snake_case or camelCase), so
 * `limit_price` and `limitPrice` match `price`, and `pivot` does not match `iv`. An
 * array's items and a map's values carry the name of the field that holds them.
 */

export const MONEY_NAME_WORDS: readonly string[] = ['amount', 'price', 'qty', 'quantity', 'notional', 'premium', 'rate', 'iv'];
export const GRANIVAN_KINDS: readonly string[] = ['money', 'price', 'quantity', 'rate', 'iv'];
export const GRANIVAN_KIND_KEYWORD = 'x-granivan-kind';

export type SchemaRule =
  | 'union-without-discriminator'
  | 'unbounded-union'
  | 'non-integer-number'
  | 'money-field-number'
  | 'money-annotation-not-string'
  | 'unknown-granivan-kind';

export interface SchemaProblem {
  readonly file: string;
  readonly pointer: string;
  readonly rule: SchemaRule;
  readonly message: string;
}

type Node = Record<string, unknown>;

function isNode(v: unknown): v is Node {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Whole words of a field name: snake_case, kebab-case and camelCase all split. */
export function nameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0);
}

export function nameMarksMoney(name: string | null): boolean {
  return name !== null && nameWords(name).some((w) => MONEY_NAME_WORDS.includes(w));
}

function types(node: Node): string[] {
  const t = node.type;
  if (typeof t === 'string') return [t];
  if (Array.isArray(t)) return t.filter((x): x is string => typeof x === 'string');
  return [];
}

function escapePointer(key: string): string {
  return key.replaceAll('~', '~0').replaceAll('/', '~1');
}

function resolve(root: Node, node: unknown): unknown {
  if (!isNode(node) || typeof node.$ref !== 'string' || !node.$ref.startsWith('#/')) return node;
  let at: unknown = root;
  for (const part of node.$ref.slice(2).split('/')) {
    if (!isNode(at)) return undefined;
    at = at[part.replaceAll('~1', '/').replaceAll('~0', '~')];
  }
  return at;
}

function pinnedConstant(branch: unknown, propertyName: string): string | null {
  if (!isNode(branch) || !isNode(branch.properties)) return null;
  const prop = branch.properties[propertyName];
  if (!isNode(prop)) return null;
  if (typeof prop.const === 'string') return prop.const;
  if (Array.isArray(prop.enum) && prop.enum.length === 1 && typeof prop.enum[0] === 'string') return prop.enum[0];
  return null;
}

export function schemaMappabilityProblems(schema: unknown, file: string): SchemaProblem[] {
  const problems: SchemaProblem[] = [];
  const root: Node = isNode(schema) ? schema : {};
  const report = (pointer: string, rule: SchemaRule, message: string): void => {
    problems.push({ file, pointer: pointer === '' ? '/' : pointer, rule, message });
  };

  const visit = (node: unknown, pointer: string, fieldName: string | null): void => {
    if (!isNode(node)) return;
    const nodeTypes = types(node);

    if (nodeTypes.includes('number')) {
      report(pointer, 'non-integer-number', 'type "number" maps to Double; a JSON number here is an integer (§4.1)');
    }

    const kind = node[GRANIVAN_KIND_KEYWORD];
    const annotated = kind !== undefined;
    if (annotated && (typeof kind !== 'string' || !GRANIVAN_KINDS.includes(kind))) {
      report(pointer, 'unknown-granivan-kind', `${GRANIVAN_KIND_KEYWORD} ${JSON.stringify(kind)} is not one of ${GRANIVAN_KINDS.join(', ')}`);
    }
    // A decimal string, or a nullable one (Step 1a: a quote's bid may be absent): never a number.
    const decimalTypes = nodeTypes.filter((t) => t !== 'null');
    if (annotated && !(decimalTypes.length === 1 && decimalTypes[0] === 'string' && nodeTypes.length <= 2)) {
      report(pointer, 'money-annotation-not-string', `a field annotated ${GRANIVAN_KIND_KEYWORD} is a decimal string`);
    }
    if ((annotated || nameMarksMoney(fieldName)) && (nodeTypes.includes('number') || nodeTypes.includes('integer'))) {
      report(
        pointer,
        'money-field-number',
        `field ${JSON.stringify(fieldName)} is money, a price, a quantity, a rate or IV: a decimal string, never a JSON number`,
      );
    }

    for (const keyword of ['oneOf', 'anyOf'] as const) {
      const branches = node[keyword];
      if (!Array.isArray(branches)) continue;
      const disc = node.discriminator;
      const propertyName = isNode(disc) && typeof disc.propertyName === 'string' ? disc.propertyName : null;
      if (propertyName === null) {
        report(`${pointer}/${keyword}`, 'union-without-discriminator', `${keyword} without discriminator.propertyName (UI-25, §4.1)`);
      } else {
        const seen = new Set<string>();
        const bounded = branches.every((b) => {
          const c = pinnedConstant(resolve(root, b), propertyName);
          if (c === null || seen.has(c)) return false;
          seen.add(c);
          return true;
        });
        if (!bounded || branches.length === 0) {
          report(
            `${pointer}/${keyword}`,
            'unbounded-union',
            `every ${keyword} branch must pin ${JSON.stringify(propertyName)} to a distinct string constant`,
          );
        }
      }
      branches.forEach((b, i) => visit(b, `${pointer}/${keyword}/${i}`, fieldName));
    }

    if (Array.isArray(node.allOf)) node.allOf.forEach((b, i) => visit(b, `${pointer}/allOf/${i}`, fieldName));
    if (isNode(node.properties)) {
      for (const [key, child] of Object.entries(node.properties)) visit(child, `${pointer}/properties/${escapePointer(key)}`, key);
    }
    visit(node.items, `${pointer}/items`, fieldName);
    if (Array.isArray(node.prefixItems)) node.prefixItems.forEach((b, i) => visit(b, `${pointer}/prefixItems/${i}`, fieldName));
    visit(node.additionalProperties, `${pointer}/additionalProperties`, fieldName);
    for (const keyword of ['not', 'if', 'then', 'else'] as const) visit(node[keyword], `${pointer}/${keyword}`, fieldName);
    for (const defsKey of ['$defs', 'definitions'] as const) {
      const defs = node[defsKey];
      if (isNode(defs)) {
        for (const [key, child] of Object.entries(defs)) visit(child, `${pointer}/${defsKey}/${escapePointer(key)}`, null);
      }
    }
  };

  visit(schema, '', null);
  return problems;
}
