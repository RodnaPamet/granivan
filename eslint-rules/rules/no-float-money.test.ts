// local/no-float-money (G1), run through ESLint's RuleTester with type information. The
// planted files import the real types from packages/core/src, so the rule resolves them
// as it does in the repository. Valid cases pin each narrowing: methods, rendering, a
// Money type declared elsewhere, === on two decimal strings, a comparison with null, the
// defining modules and plain numbers. A defining module is planted under its own name
// here: planting text at the path of a real module would replace that module in the
// project service for every later case.
import { RuleTester } from 'eslint';
import { parser } from 'typescript-eslint';
import rule from './no-float-money.js';

const ruleTester = new RuleTester({
  languageOptions: {
    parser,
    parserOptions: { projectService: { allowDefaultProject: ['planted-*.ts'] }, tsconfigRootDir: __dirname },
  },
});

const HEADER = [
  "import { Money } from '../../packages/core/src/money.ts';",
  "import { Price } from '../../packages/core/src/price.ts';",
  "import { Quantity } from '../../packages/core/src/quantity.ts';",
  "import { Dec } from '../../packages/core/src/decimal.ts';",
  "import type { DecimalString } from '../../packages/core/src/decimal-string.ts';",
  'declare const m: Money<"USD">;',
  'declare const n: Money<"USD">;',
  'declare const p: Price<"USD">;',
  'declare const q: Quantity<"CONTRACT">;',
  'declare const d: Dec;',
  'declare const s: DecimalString;',
  'declare const t: DecimalString;',
  'declare const maybe: Money<"USD"> | null;',
  '',
].join('\n');

const file = (name: string) => `${__dirname}/planted-${name}.ts`;
const valid = (name: string, body: string, extra: object = {}) => ({ name, code: HEADER + body, filename: file('valid'), ...extra });
const invalid = (name: string, body: string, errors: object[], extra: object = {}) => ({ name, code: HEADER + body, filename: file('invalid'), errors, ...extra });
const op = (o: string, kind: string) => ({ messageId: 'operation', data: { op: o, kind } });
const member = (o: string, kind: string, m: string) => ({ messageId: 'member', data: { op: o, kind, member: m } });

describe('local/no-float-money', () => {
  ruleTester.run('no-float-money', rule, {
    assertionOptions: { requireMessage: 'messageId', requireData: true },
    valid: [
      valid('methods are the way', 'm.plus(n); m.compare(n); d.times(d); q.plus(q); p.compare(p);'),
      valid('rendering is not coercion', 'const a = `${m}`; const b = String(d); const c = m.amount();'),
      valid('plain numbers', 'const x = 1 + 2; const y = Number("3") * 4; const z = Math.max(1, 2);'),
      valid('two decimal strings compare as strings', 'const same = s === t;'),
      valid('a nullable Money compared with null', 'if (maybe === null) {} if (maybe !== undefined) {}'),
      valid('a Money declared elsewhere is not ours', 'class Money2 { minor = 1n; } const k = new Money2(); const x = k.minor + 1n;'),
      valid('a local named Money is not ours', 'namespace local { export class Money { value = 1; } } const lm = new local.Money(); const v = lm.value * 2;'),
      valid('the defining module may do arithmetic on minor units', 'const sum = m.minor + n.minor;', {
        filename: file('defining'),
        options: [{ definingModules: ['eslint-rules/rules/planted-defining.ts'] }],
      }),
      valid('a bigint copied out first is not seen (residual)', 'const raw = m.minor; const twice = raw * 2n;'),
    ],
    invalid: [
      invalid('parseFloat, whatever its argument', 'const x = parseFloat("1.25");', [{ messageId: 'parseFloat', data: { name: 'parseFloat' } }]),
      invalid('Number.parseFloat of a money string', 'const x = Number.parseFloat(m.amount());', [{ messageId: 'parseFloat', data: { name: 'Number.parseFloat' } }]),
      invalid('parseFloat in a defining module', 'const x = parseFloat(m.amount());', [{ messageId: 'parseFloat', data: { name: 'parseFloat' } }], {
        filename: file('defining'),
        options: [{ definingModules: ['eslint-rules/rules/planted-defining.ts'] }],
      }),
      invalid('Number() of a price text', 'const x = Number(p.text());', [op('Number()', 'DecimalString')]),
      invalid('Number() of a Money', 'const x = Number(m);', [op('Number()', 'Money')]),
      invalid('BigInt() of a decimal string', 'const x = BigInt(s);', [op('BigInt()', 'DecimalString')]),
      invalid('Math.round of a Dec', 'const x = Math.round(d as unknown as Dec);', [op('Math.round()', 'Dec')]),
      invalid('unary plus', 'const x = +m;', [op('unary +', 'Money')]),
      invalid('unary minus', 'const x = -q;', [op('unary -', 'Quantity')]),
      invalid('quantity times price', 'const x = (q as never as number) * 0 + (q as unknown as Quantity<"CONTRACT">) * (p as unknown as number);', [op('*', 'Quantity')]),
      invalid('Money plus a number', 'const x = (m as unknown as Money<"USD">) + 1;', [op('+', 'Money')]),
      invalid('a decimal string concatenated', 'const x = "USD " + s;', [op('+', 'DecimalString')]),
      invalid('< on two Money', 'const x = m < n;', [op('<', 'Money')]),
      invalid('=== on two Money is identity', 'const x = m === n;', [op('===', 'Money')]),
      invalid('arithmetic on minor units outside the defining modules', 'const x = m.minor + n.minor;', [member('+', 'Money', 'minor')]),
      invalid('a count times a ratio by hand', 'const x = q.count * 3n;', [member('*', 'Quantity', 'count')]),
      invalid('Number() of minor units', 'const x = Number(m.minor);', [member('Number()', 'Money', 'minor')]),
      invalid('a compound assignment', 'let x = 0n; x += m.minor;', [member('+=', 'Money', 'minor')]),
    ],
  });
});
