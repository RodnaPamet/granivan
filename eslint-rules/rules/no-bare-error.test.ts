// local/no-bare-error, run through ESLint's RuleTester. The valid cases are the
// load-bearing half: a coded error, a re-thrown catch binding, a variable from elsewhere,
// a `var` (hoisted, so the rule cannot place it), and a built-in name used for something
// other than a throw.
import { RuleTester } from 'eslint';
import { parser } from 'typescript-eslint';
import rule from './no-bare-error.js';

const ruleTester = new RuleTester({ languageOptions: { parser, ecmaVersion: 2024, sourceType: 'module' } });
const builtin = (name: string) => ({ messageId: 'builtin', data: { name } });

ruleTester.run('no-bare-error', rule, {
  valid: [
    "throw new GranivanError('CONFIG_REFUSED', 'x');",
    "throw new ConfigRefusal('CONFIG_REFUSED', 'x', {});",
    'try { f(); } catch (err) { throw err; }',
    'function f(e) { throw e; }',
    "const e = new GranivanError('CONFIG_REFUSED'); throw e;",
    'const e = make(); throw e;',
    "function g() { const e = new Error('x'); return e; } function h(e) { throw e; }",
    "Promise.reject(new GranivanError('CONFIG_REFUSED'));",
    'Promise.reject(err);',
    "const isErr = x instanceof Error;",
    "const m = new Map();",
    "other.reject(new Error('x'));",
  ],
  invalid: [
    { code: "throw 'x';", errors: [{ messageId: 'literal' }] },
    { code: 'throw `x ${y}`;', errors: [{ messageId: 'literal' }] },
    { code: "throw new Error('x');", errors: [builtin('Error')] },
    { code: "throw new TypeError('x');", errors: [builtin('TypeError')] },
    { code: "throw RangeError('x');", errors: [builtin('RangeError')] },
    { code: "throw new AggregateError([], 'x');", errors: [builtin('AggregateError')] },
    { code: "Promise.reject(new Error('x'));", errors: [builtin('Error')] },
    { code: "Promise.reject('x');", errors: [{ messageId: 'literal' }] },
    { code: "const e = new Error('x'); throw e;", errors: [builtin('Error')] },
    { code: "function f() { let e = new TypeError('x'); throw e; }", errors: [builtin('TypeError')] },
    { code: "const e = new Error('x'); Promise.reject(e);", errors: [builtin('Error')] },
  ],
});
