'use strict';

/**
 * `local/no-raw-prompt-logging` (Step 0f, spec 2.5.5; G20, G21)
 *
 * A model's prompt, its answer and the raw request or response around them carry
 * untrusted text and whatever fields the model was shown. They are recorded where the
 * model-view rules hold them (Step 10a0), never in a log line, a metric label or a span
 * attribute, which are kept 30 days and read by people and tools with no allowlist.
 *
 * eslint.config.mjs turns this rule on for the code that talks to models:
 * apps/worker/src/model-slots/**, services/validator-review/** and
 * packages/model-client/** (held by no-raw-prompt-logging.config.test.ts).
 *
 * ── What it refuses ─────────────────────────────────────────────────
 *
 * At a call to a log method (`debug`, `info`, `warn`, `error`, `page`, `fatal`, `trace`,
 * `log`) on a receiver whose last name says log (`log`, `logger`, `ctx.log`,
 * `this.logger`, `jobLog`), or at a metric or span call (`counter`, `histogram`, `gauge`,
 * `setAttribute`, `setAttributes`, `addEvent`) on any receiver, every value position of
 * every argument is read:
 *
 * - a bare identifier (`log.info('x', prompt)`);
 * - the final property of a member chain (`req.body`, `result.completion`);
 * - an object-literal key, shorthand included (`{ prompt }`, `{ text: t }`), and its
 *   value, recursively; a spread, an array element, a template expression and both
 *   branches of `?:`, `&&`, `||` and `??`.
 *
 * A name reads as content when one of its words (split at camelCase and non-letters) is
 * prompt, completion, messages, system, body, content, input, output or text (and their
 * plurals), or when it says raw request or raw response. A name whose last word is a
 * reduction (digest, hash, length, count, id, ids, tokens) is fine: `promptDigest`,
 * `outputTokens`, `textLength`.
 *
 * ── What it leaves alone, and what it cannot see ────────────────────
 *
 * String literals (an event name is text, not a value). The arguments of a nested call
 * (`hash(prompt)` is a reduction the rule cannot judge). It does no data-flow analysis:
 * `const x = prompt; log.info('y', { x })` passes, and so does a logger stored under a
 * name that does not say log. A green rule proves these shapes are absent, not that no
 * prompt reaches a log.
 */

const LOG_METHODS = new Set(['debug', 'info', 'warn', 'error', 'page', 'fatal', 'trace', 'log']);
const SINK_METHODS = new Set(['counter', 'histogram', 'gauge', 'setAttribute', 'setAttributes', 'addEvent']);
const CONTENT_WORDS = new Set([
  'prompt', 'prompts', 'completion', 'completions', 'messages', 'system', 'body', 'bodies',
  'content', 'contents', 'input', 'inputs', 'output', 'outputs', 'text', 'texts',
]);
const CONTENT_PAIRS = new Set(['raw request', 'raw response']);
const REDUCTION_WORDS = new Set(['digest', 'hash', 'length', 'count', 'id', 'ids', 'tokens']);

/** The words of a name: camelCase, snake_case and kebab-case split, lower-cased. */
function words(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0);
}

function readsAsContent(name) {
  const w = words(name);
  if (w.length === 0 || REDUCTION_WORDS.has(w[w.length - 1])) return false;
  if (w.some((x) => CONTENT_WORDS.has(x))) return true;
  return w.some((x, i) => i + 1 < w.length && CONTENT_PAIRS.has(`${x} ${w[i + 1]}`));
}

/** The last name of a receiver: `log`, `ctx.log` → log, `this.logger` → logger. */
function receiverName(node) {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.type === 'ChainExpression') return receiverName(node.expression);
  return null;
}

function isSinkCall(node) {
  const callee = node.callee.type === 'ChainExpression' ? node.callee.expression : node.callee;
  if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier') return false;
  const method = callee.property.name;
  if (SINK_METHODS.has(method)) return true;
  if (!LOG_METHODS.has(method)) return false;
  const receiver = receiverName(callee.object);
  return receiver !== null && words(receiver).some((w) => w === 'log' || w === 'logger');
}

function keyName(prop) {
  if (prop.computed) return null;
  if (prop.key.type === 'Identifier') return prop.key.name;
  if (prop.key.type === 'Literal' && typeof prop.key.value === 'string') return prop.key.value;
  return null;
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Refuse passing a raw prompt, completion or request/response body to a log, metric or span call' },
    schema: [],
    messages: {
      rawContent: '"{{name}}" reads as model content. Log a reduction (a digest, a length, a count or an id), never the content (G20, G21).',
    },
  },
  create(context) {
    function check(node) {
      if (node === null || node === undefined) return;
      switch (node.type) {
        case 'Identifier':
          if (readsAsContent(node.name)) context.report({ node, messageId: 'rawContent', data: { name: node.name } });
          return;
        case 'MemberExpression':
          if (!node.computed && node.property.type === 'Identifier' && readsAsContent(node.property.name)) {
            context.report({ node, messageId: 'rawContent', data: { name: node.property.name } });
          }
          return;
        case 'ChainExpression':
        case 'TSAsExpression':
        case 'TSNonNullExpression':
        case 'TSSatisfiesExpression':
        case 'AwaitExpression':
          check(node.expression ?? node.argument);
          return;
        case 'ObjectExpression':
          for (const prop of node.properties) {
            if (prop.type === 'SpreadElement') {
              check(prop.argument);
              continue;
            }
            const name = keyName(prop);
            if (name !== null && readsAsContent(name)) {
              context.report({ node: prop, messageId: 'rawContent', data: { name } });
              continue;
            }
            if (!prop.shorthand) check(prop.value);
          }
          return;
        case 'ArrayExpression':
          for (const el of node.elements) check(el);
          return;
        case 'SpreadElement':
          check(node.argument);
          return;
        case 'TemplateLiteral':
          for (const e of node.expressions) check(e);
          return;
        case 'ConditionalExpression':
          check(node.consequent);
          check(node.alternate);
          return;
        case 'LogicalExpression':
          check(node.left);
          check(node.right);
          return;
        default:
      }
    }

    return {
      CallExpression(node) {
        if (!isSinkCall(node)) return;
        for (const arg of node.arguments) check(arg);
      },
    };
  },
};
