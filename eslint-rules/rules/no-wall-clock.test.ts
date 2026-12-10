// local/no-wall-clock (G3), run through ESLint's RuleTester. Valid cases pin each
// narrowing: a conversion with an argument, Date.UTC and Date.parse, a `now` on another
// object, a shadowing local, and the allowed file. Residual, by design: computed access
// and destructuring are not seen (the rule's header lists them).
import { RuleTester } from 'eslint';
import { parser } from 'typescript-eslint';
import rule from './no-wall-clock.js';

const ruleTester = new RuleTester({ languageOptions: { parser, ecmaVersion: 2024, sourceType: 'module' } });
const member = (what: string) => ({ messageId: 'member', data: { what } });

describe('local/no-wall-clock', () => {
  ruleTester.run('no-wall-clock', rule, {
    assertionOptions: { requireMessage: 'messageId' },
    valid: [
      { name: 'a conversion of a given instant', code: 'const d = new Date(0);' },
      { name: 'a conversion of a string', code: "const d = new Date('2026-12-09T00:00:00Z');" },
      { name: 'Date.UTC and Date.parse read no clock', code: "Date.UTC(2026, 0, 1); Date.parse('2026-01-01');" },
      { name: 'an injected clock', code: 'declare const clock: { now(): unknown }; clock.now();' },
      { name: 'a local Date shadows the global', code: 'class Date { static now() { return 0; } }\nDate.now();' },
      { name: 'a local performance shadows the global', code: 'const performance = { now: () => 0 };\nperformance.now();' },
      { name: 'a parameter named process', code: 'function f(process: { hrtime(): number }) { return process.hrtime(); }' },
      {
        name: 'the allowed file is not checked',
        code: 'export const t = Date.now();',
        filename: `${process.cwd()}/packages/core/src/clock.ts`,
        options: [{ allow: ['packages/core/src/clock.ts'] }],
      },
      { name: 'computed access is not seen (residual)', code: "globalThis['Da' + 'te'].now();" },
    ],
    invalid: [
      { name: 'Date.now()', code: 'const t = Date.now();', errors: [member('Date.now')] },
      { name: 'Date.now passed as a value', code: 'const f = Date.now;', errors: [member('Date.now')] },
      { name: 'new Date() with no argument', code: 'const d = new Date();', errors: [{ messageId: 'newDate' }] },
      { name: 'Date() as a function', code: 'const s = Date();', errors: [{ messageId: 'callDate' }] },
      { name: 'performance.now()', code: 'const t = performance.now();', errors: [member('performance.now')] },
      { name: 'performance.timeOrigin', code: 'const t = performance.timeOrigin;', errors: [member('performance.timeOrigin')] },
      { name: 'process.hrtime()', code: 'const t = process.hrtime();', errors: [member('process.hrtime')] },
      { name: 'process.hrtime.bigint()', code: 'const t = process.hrtime.bigint();', errors: [member('process.hrtime')] },
      { name: 'Temporal.Now.instant()', code: 'const t = Temporal.Now.instant();', errors: [member('Temporal.Now')] },
      { name: 'through globalThis', code: 'const t = globalThis.Date.now();', errors: [member('Date.now')] },
      { name: 'through window', code: 'const t = window.performance.now();', errors: [member('performance.now')] },
      { name: 'new globalThis.Date()', code: 'const d = new globalThis.Date();', errors: [{ messageId: 'newDate' }] },
      { name: 'a computed literal key', code: "const t = Date['now']();", errors: [member('Date.now')] },
      {
        name: 'a file the option does not name',
        code: 'export const t = Date.now();',
        filename: `${process.cwd()}/packages/core/src/money.ts`,
        options: [{ allow: ['packages/core/src/clock.ts'] }],
        errors: [member('Date.now')],
      },
    ],
  });
});
