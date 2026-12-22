'use strict';

/**
 * eslint-plugin-local: this repository's own ESLint rules. eslint.config.mjs
 * registers it as the `local` plugin and turns each rule on by `local/<name>`,
 * with the files it applies to.
 *
 * One rule per file in rules/, a `.d.ts` and a RuleTester test beside each.
 * CommonJS `.js` on purpose: README.md says why, and how to add a rule.
 */

module.exports = {
  meta: {
    name: 'eslint-plugin-local',
    version: '0.0.0',
  },
  rules: {
    'desk-pages-import-no-database': require('./rules/desk-pages-import-no-database.js'),
    'no-bare-error': require('./rules/no-bare-error.js'),
    'no-float-money': require('./rules/no-float-money.js'),
    'no-raw-prompt-logging': require('./rules/no-raw-prompt-logging.js'),
    'no-retrying-http': require('./rules/no-retrying-http.js'),
    'no-wall-clock': require('./rules/no-wall-clock.js'),
    'single-import-seam': require('./rules/single-import-seam.js'),
  },
};
