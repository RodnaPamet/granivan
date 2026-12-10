// local/single-import-seam (G1), run through ESLint's RuleTester. Valid: the wrapper
// itself, an unrelated module whose name starts the same, a computed specifier (residual).
import { RuleTester } from 'eslint';
import { parser } from 'typescript-eslint';
import rule from './single-import-seam.js';

const ruleTester = new RuleTester({ languageOptions: { parser, ecmaVersion: 2024, sourceType: 'module' } });
const options = [{ 'decimal.js': ['packages/core/src/decimal.ts'] }];
const elsewhere = `${process.cwd()}/packages/core/src/money.ts`;
const seam = (source: string) => ({ messageId: 'seam', data: { source, allowed: 'packages/core/src/decimal.ts' } });

describe('local/single-import-seam', () => {
  ruleTester.run('single-import-seam', rule, {
    assertionOptions: { requireMessage: 'messageId', requireData: true },
    valid: [
      { name: 'the wrapper loads the library', code: "import Decimal from 'decimal.js';", filename: `${process.cwd()}/packages/core/src/decimal.ts`, options },
      { name: 'a module whose name only starts the same', code: "import x from 'decimal.js-light';", filename: elsewhere, options },
      { name: 'the wrapper, imported elsewhere', code: "import { Dec } from './decimal.ts';", filename: elsewhere, options },
      { name: 'a computed specifier is not seen (residual)', code: "const m = 'decimal.js'; await import(m);", filename: elsewhere, options },
      { name: 'no option, no seam', code: "import Decimal from 'decimal.js';", filename: elsewhere },
    ],
    invalid: [
      { name: 'a default import', code: "import Decimal from 'decimal.js';", filename: elsewhere, options, errors: [seam('decimal.js')] },
      { name: 'a type import', code: "import type Decimal from 'decimal.js';", filename: elsewhere, options, errors: [seam('decimal.js')] },
      { name: 'a subpath', code: "import Decimal from 'decimal.js/decimal.mjs';", filename: elsewhere, options, errors: [seam('decimal.js/decimal.mjs')] },
      { name: 'a re-export', code: "export { default } from 'decimal.js';", filename: elsewhere, options, errors: [seam('decimal.js')] },
      { name: 'export * from', code: "export * from 'decimal.js';", filename: elsewhere, options, errors: [seam('decimal.js')] },
      { name: 'import()', code: "const D = await import('decimal.js');", filename: elsewhere, options, errors: [seam('decimal.js')] },
      { name: 'require()', code: "const D = require('decimal.js');", filename: elsewhere, options, errors: [seam('decimal.js')] },
      { name: 'import = require()', code: "import D = require('decimal.js');", filename: elsewhere, options, errors: [seam('decimal.js')] },
    ],
  });
});
