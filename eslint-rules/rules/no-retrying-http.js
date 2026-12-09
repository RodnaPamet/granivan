'use strict';

/**
 * `local/no-retrying-http` (G7)
 *
 * G7: an UNKNOWN outcome is never retried. On the order path a request that timed
 * out may still have reached the broker. It is recorded as UNKNOWN and resolved by
 * reconciliation; it is never sent again. A retrying HTTP helper sends it again
 * without anybody deciding to, and nothing about the call looks wrong in review.
 *
 * eslint.config.mjs turns this rule on for services/executor, services/validator and
 * packages/core. The rule reads no path; the config decides where it applies.
 *
 * ── What it refuses ─────────────────────────────────────────────────
 *
 * 1. Loading a retrying HTTP module, in any form that loads it: a default, named,
 *    namespace or bare import, `import x = require()`, `export … from` and
 *    `export * from`, `import()` and `require()`. A module is retrying when
 *    - its package is one that retries but whose name does not say so
 *      (RETRYING_PACKAGES: got, ky and ofetch retry by default; cockatiel and
 *      @lifeomic/attempt are retry libraries; requestretry wraps request), or
 *    - any word of its specifier says retry (see "Names" below). This covers
 *      axios-retry, fetch-retry, p-retry, async-retry, retry, promise-retry,
 *      exponential-backoff, @octokit/plugin-retry, a subpath such as
 *      undici/lib/handler/retry-handler.js, and a first-party module such as
 *      ./fetch-with-retry.ts or ./http-resilience.ts.
 *    `import type` and `export type` load nothing and are allowed. An import whose
 *    specifiers are all inline `type` is refused: under verbatimModuleSyntax it is
 *    kept as `import {} from '…'`, which loads the module.
 *
 * 2. Taking a retry helper out of a third-party package by name: a named import or
 *    a named re-export whose name says retry, a destructured require or import of
 *    one, and a member read such as `undici.RetryAgent` or `interceptors.retry`
 *    whose object comes from a third-party import. This is how undici's RetryAgent,
 *    RetryHandler and interceptors.retry, async's retry and rxjs's retry are
 *    refused while the rest of those packages stays usable. Third-party means a
 *    bare specifier that is not a Node built-in and not @granivan/*. A first-party
 *    helper is judged where it is defined (3), or by its module's name (1).
 *
 * 3. Defining a retrying HTTP helper: a definition whose name says retry and whose
 *    value reaches HTTP. A definition is a function or class declaration, a named
 *    function or class expression, a variable with an initialiser, an object
 *    property or method (not a shorthand), a class method or field, and an
 *    assignment to a name or a member (`exports.fetchWithRetry = …`). Its value
 *    reaches HTTP when, outside type positions, it holds
 *    - a read of a binding imported from an HTTP module: a package in
 *      HTTP_PACKAGES (node:http, node:https, node:http2, undici, axios, got, ky,
 *      node-fetch, …) or a module whose specifier says fetch or http;
 *    - a read of a name with a fetch word (FETCH_WORDS: fetch, fetcher, axios,
 *      undici, superagent, ofetch, xhr), or of the global XMLHttpRequest: this
 *      covers fetch itself, fetch passed as a value, and an injected fetchImpl;
 *    - a member with a fetch word (`globalThis.fetch`, `this.fetchQuote(…)`);
 *    - a call of a member named request, post, put or patch
 *      (`http.request(…)`, `client.post(…)`). get, delete and head are left out
 *      because Map, Headers and URLSearchParams have them too.
 *    A definition that is the value of another definition with a retry name
 *    (`const fetchWithRetry = function fetchWithRetry() {}`) is reported once.
 *
 * ── Names ───────────────────────────────────────────────────────────
 *
 * A name is split into words at case changes and at non-alphanumerics
 * (fetchWithRetry, HTTPRetryAgent, fetch_with_retry, p-retry). It says retry when a
 * word starts with "retry" (retry, retrying, retryable) or is retries, retried,
 * retrier(s), resilient, resilience, resiliency or backoff(s), or two words read
 * "back off". Retrieve, retrieval, telemetry and backOffice do not.
 *
 * ── What it leaves alone ────────────────────────────────────────────
 *
 * A name that says retry but reaches no HTTP: isRetryableStatus, RETRY_REFUSED, a
 * database retry around a serialization failure. HTTP with no retry name: a plain
 * fetch, `import { request } from 'undici'`. A retry word in a member read whose
 * object is not a third-party import (`response.headers.get('retry-after')`,
 * `config.retries`).
 *
 * ── What it cannot see ──────────────────────────────────────────────
 *
 * - A retry loop in a definition whose name does not say retry, and a definition
 *   with no name (an anonymous default export, a callback).
 * - A send through a client whose call names no HTTP (`broker.placeOrder(order)`).
 * - A first-party helper defined outside the three directories and imported by a
 *   name that says retry from a module whose name does not.
 * - A computed module name (`import(name)`, `require(name)`) and createRequire.
 * - Retries turned on by an option of a client that does not retry by default.
 * G7's other half is behavioural: the journal tests of the order path.
 *
 * ── Why a rule and not a selector or a source scan ──────────────────
 *
 * Judging a definition needs its value's subtree, scope resolution of each read
 * back to its import, and a type-position test. One esquery selector cannot say
 * that, and a regex over source text cannot tell a type from a value or a comment
 * from code.
 */

const { isBuiltin } = require('node:module');

/** Packages that retry HTTP requests whose names do not say retry. */
const RETRYING_PACKAGES = new Set(['got', 'ky', 'ky-universal', 'ofetch', 'cockatiel', '@lifeomic/attempt', 'requestretry']);

/** Packages whose exports send HTTP requests. Node built-ins are listed without `node:`. */
const HTTP_PACKAGES = new Set([
  'http',
  'https',
  'http2',
  'undici',
  'axios',
  'got',
  'ky',
  'ky-universal',
  'node-fetch',
  'cross-fetch',
  'isomorphic-fetch',
  'superagent',
  'needle',
  'ofetch',
  'make-fetch-happen',
]);

/** Words that mark a name as fetching. */
const FETCH_WORDS = new Set(['fetch', 'fetcher', 'axios', 'undici', 'superagent', 'ofetch', 'xhr']);

/** Words in a module specifier that mark the module as an HTTP client. */
const HTTP_MODULE_WORDS = new Set(['fetch', 'fetcher', 'http', 'https', 'http2']);

/** Member calls that send a request. */
const SENDING_METHODS = new Set(['request', 'post', 'put', 'patch']);

/** TypeScript nodes that hold a value; every other TS node is a type position. */
const VALUE_TS_NODES = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'TSInstantiationExpression',
  'TSParameterProperty',
  'TSExportAssignment',
  'TSEnumDeclaration',
  'TSEnumBody',
  'TSEnumMember',
  'TSModuleDeclaration',
  'TSModuleBlock',
  'TSImportEqualsDeclaration',
  'TSExternalModuleReference',
  'TSAbstractMethodDefinition',
  'TSAbstractPropertyDefinition',
  'TSAbstractAccessorProperty',
  'TSEmptyBodyFunctionExpression',
  'TSDeclareFunction',
]);

const RETRY_WORD = /^(?:retry[a-z0-9]*|retries|retried|retriers?|resilien(?:t|ce|cy)|backoffs?)$/;

/** Splits a name or a module specifier into lower-case words. */
function wordsOf(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}

function saysRetry(name) {
  const words = wordsOf(name);
  return words.some((word, i) => RETRY_WORD.test(word) || (word === 'back' && /^offs?$/.test(words[i + 1] || '')));
}

function hasWordIn(name, set) {
  return wordsOf(name).some((word) => set.has(word));
}

/** The package a bare specifier names, or null for a relative, absolute or `#` specifier. */
function packageOf(source) {
  if (source.startsWith('.') || source.startsWith('/') || source.startsWith('#')) return null;
  const parts = source.split('/');
  return source.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function isThirdParty(source) {
  const pkg = packageOf(source);
  return pkg !== null && !isBuiltin(source) && !pkg.startsWith('@granivan/');
}

function isRetryingModule(source) {
  const pkg = packageOf(source);
  return (pkg !== null && RETRYING_PACKAGES.has(pkg)) || saysRetry(source);
}

function isHttpModule(source) {
  const bare = source.startsWith('node:') ? source.slice('node:'.length) : source;
  const pkg = packageOf(bare);
  return (pkg !== null && HTTP_PACKAGES.has(pkg)) || hasWordIn(bare, HTTP_MODULE_WORDS);
}

/** The string a module-name node holds, or null when it is computed. */
function literalString(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis.map((quasi) => quasi.value.cooked).join('');
  }
  return null;
}

/** The module `require('m')`, `import('m')` or `await import('m')` loads, or null. */
function loadedModule(node) {
  if (!node) return null;
  if (node.type === 'AwaitExpression') return loadedModule(node.argument);
  if (node.type === 'ImportExpression') return literalString(node.source);
  if (
    node.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    node.callee.name === 'require' &&
    node.arguments.length > 0
  ) {
    return literalString(node.arguments[0]);
  }
  return null;
}

/** The plain name of a property key, or null when it is computed. */
function keyName(key, computed) {
  if (computed) return literalString(key);
  if (key.type === 'Identifier' || key.type === 'PrivateIdentifier') return key.name;
  return literalString(key);
}

function findVariable(scope, name) {
  for (let s = scope; s; s = s.upper) {
    const variable = s.set.get(name);
    if (variable) return variable;
  }
  return null;
}

/** The module a variable was taken from: an import, or `const x = require('m')`. */
function moduleOfVariable(variable) {
  if (!variable) return null;
  for (const def of variable.defs) {
    if (def.type === 'ImportBinding') {
      const decl = def.parent && def.parent.type === 'ImportDeclaration' ? def.parent : def.node;
      if (decl && decl.type === 'ImportDeclaration') return literalString(decl.source);
      if (decl && decl.type === 'TSImportEqualsDeclaration' && decl.moduleReference.type === 'TSExternalModuleReference') {
        return literalString(decl.moduleReference.expression);
      }
    }
    if (def.type === 'Variable' && def.node && def.node.type === 'VariableDeclarator') {
      const source = loadedModule(def.node.init);
      if (source !== null) return source;
    }
  }
  return null;
}

/** True when the node sits inside a type annotation, a type query or another type. */
function inTypePosition(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (n.type.startsWith('TS') && !VALUE_TS_NODES.has(n.type)) return true;
  }
  return false;
}

/** Walks a member or call chain down to the expression it starts from. */
function chainStart(node) {
  let n = node;
  for (;;) {
    if (loadedModule(n) !== null) return n;
    if (n.type === 'MemberExpression') n = n.object;
    else if (n.type === 'CallExpression' || n.type === 'NewExpression') n = n.callee;
    else if (n.type === 'ChainExpression' || n.type === 'TSNonNullExpression' || n.type === 'TSAsExpression') n = n.expression;
    else return n;
  }
}

const G7 = 'G7: on the order path a request is sent once, and an UNKNOWN outcome is reconciled, never retried.';

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Refuses loading, importing or defining a retrying HTTP helper on the order path (G7). See eslint-rules/README.md.',
    },
    schema: [],
    messages: {
      load: `'{{source}}' retries HTTP requests. ${G7}`,
      inlineTypeOnly: `This still loads '{{source}}', which retries HTTP requests. Write \`import type\` or \`export type\`. ${G7}`,
      retryExport: `'{{name}}' from '{{source}}' retries HTTP requests. ${G7}`,
      define: `'{{name}}' is named for retrying and sends HTTP requests. ${G7}`,
    },
  },

  create(context) {
    const sourceCode = context.sourceCode;
    /** Definitions whose name says retry: { nameNode, name, range of the value }. */
    const definitions = [];
    /** Ranges of member reads and member calls that reach HTTP. */
    const memberTouches = [];

    function reportLoad(node, source, statement) {
      const specifiers = statement ? statement.specifiers : [];
      const inlineTypeOnly =
        specifiers.length > 0 && specifiers.every((s) => s.importKind === 'type' || s.exportKind === 'type');
      context.report({ node, messageId: inlineTypeOnly ? 'inlineTypeOnly' : 'load', data: { source } });
    }

    /** Refuses a retry-named export of a third-party module, unless the module itself is refused. */
    function checkTakenName(node, name, source) {
      if (source === null || name === null || !saysRetry(name) || !isThirdParty(source) || isRetryingModule(source)) {
        return;
      }
      context.report({ node, messageId: 'retryExport', data: { name, source } });
    }

    function assignedName(left) {
      if (left.type === 'Identifier') return left.name;
      if (left.type === 'MemberExpression') return keyName(left.property, left.computed);
      return null;
    }

    function addDefinition(nameNode, name, valueNode) {
      if (name === null || !valueNode || !saysRetry(name)) return;
      definitions.push({ nameNode, name, range: valueNode.range });
    }

    /** True when `node` is the value of a definition whose name already says retry. */
    function isValueOfRetryDefinition(node) {
      const parent = node.parent;
      let name = null;
      if (parent.type === 'VariableDeclarator' && parent.init === node && parent.id.type === 'Identifier') {
        name = parent.id.name;
      } else if (
        (parent.type === 'Property' || parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') &&
        parent.value === node
      ) {
        name = keyName(parent.key, parent.computed);
      } else if (parent.type === 'AssignmentExpression' && parent.right === node) {
        name = assignedName(parent.left);
      }
      return name !== null && saysRetry(name);
    }

    function namedFunctionOrClass(node) {
      if (!node.id || isValueOfRetryDefinition(node)) return;
      addDefinition(node.id, node.id.name, node);
    }

    /** Records a call of a member named request, post, put or patch. */
    function sendingCall(node) {
      const callee = node.callee;
      if (callee.type !== 'MemberExpression' || callee.computed) return;
      const name = keyName(callee.property, false);
      if (name !== null && SENDING_METHODS.has(name)) memberTouches.push(callee.property.range);
    }

    /** Ranges of the reads that reach HTTP: fetch words, XMLHttpRequest, HTTP-module bindings. */
    function referenceTouches() {
      const touches = [];
      for (const scope of sourceCode.scopeManager.scopes) {
        for (const reference of scope.references) {
          if (reference.isValueReference === false || !reference.isRead()) continue;
          const identifier = reference.identifier;
          if (identifier.type !== 'Identifier' || inTypePosition(identifier)) continue;
          const source = moduleOfVariable(reference.resolved);
          const reaches =
            hasWordIn(identifier.name, FETCH_WORDS) ||
            (reference.resolved === null && identifier.name === 'XMLHttpRequest') ||
            (source !== null && isHttpModule(source));
          if (reaches) touches.push(identifier.range);
        }
      }
      return touches;
    }

    return {
      ImportDeclaration(node) {
        if (node.importKind === 'type') return;
        const source = literalString(node.source);
        if (source === null) return;
        if (isRetryingModule(source)) {
          reportLoad(node, source, node);
          return;
        }
        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier' || specifier.importKind === 'type') continue;
          checkTakenName(specifier, keyName(specifier.imported, false), source);
        }
      },

      TSImportEqualsDeclaration(node) {
        if (node.importKind === 'type' || node.moduleReference.type !== 'TSExternalModuleReference') return;
        const source = literalString(node.moduleReference.expression);
        if (source !== null && isRetryingModule(source)) reportLoad(node, source, null);
      },

      ExportNamedDeclaration(node) {
        if (!node.source || node.exportKind === 'type') return;
        const source = literalString(node.source);
        if (source === null) return;
        if (isRetryingModule(source)) {
          reportLoad(node, source, node);
          return;
        }
        for (const specifier of node.specifiers) {
          if (specifier.exportKind === 'type') continue;
          checkTakenName(specifier, keyName(specifier.local, false), source);
        }
      },

      ExportAllDeclaration(node) {
        if (node.exportKind === 'type') return;
        const source = literalString(node.source);
        if (source !== null && isRetryingModule(source)) reportLoad(node, source, null);
      },

      ImportExpression(node) {
        const source = literalString(node.source);
        if (source !== null && isRetryingModule(source)) reportLoad(node, source, null);
      },

      CallExpression(node) {
        const source = loadedModule(node);
        if (source !== null && isRetryingModule(source)) reportLoad(node, source, null);
        sendingCall(node);
      },

      NewExpression: sendingCall,

      MemberExpression(node) {
        if (node.computed) return;
        const name = keyName(node.property, false);
        if (name === null) return;
        if (hasWordIn(name, FETCH_WORDS) && !inTypePosition(node)) memberTouches.push(node.property.range);
        if (!saysRetry(name)) return;
        // undici.RetryAgent, interceptors.retry, require('undici').RetryHandler
        const start = chainStart(node.object);
        let source = loadedModule(start);
        if (source === null && start.type === 'Identifier') {
          source = moduleOfVariable(findVariable(sourceCode.getScope(start), start.name));
        }
        checkTakenName(node.property, name, source);
      },

      VariableDeclarator(node) {
        if (node.id.type === 'Identifier') {
          addDefinition(node.id, node.id.name, node.init);
          return;
        }
        // const { RetryAgent } = require('undici')
        const source = loadedModule(node.init);
        if (node.id.type !== 'ObjectPattern' || source === null) return;
        for (const property of node.id.properties) {
          if (property.type === 'Property') checkTakenName(property.key, keyName(property.key, property.computed), source);
        }
      },

      FunctionDeclaration: namedFunctionOrClass,
      FunctionExpression: namedFunctionOrClass,
      ClassDeclaration: namedFunctionOrClass,
      ClassExpression: namedFunctionOrClass,

      Property(node) {
        if (node.parent.type !== 'ObjectExpression' || node.shorthand) return;
        addDefinition(node.key, keyName(node.key, node.computed), node.value);
      },

      MethodDefinition(node) {
        addDefinition(node.key, keyName(node.key, node.computed), node.value);
      },

      PropertyDefinition(node) {
        addDefinition(node.key, keyName(node.key, node.computed), node.value);
      },

      AssignmentExpression(node) {
        const nameNode = node.left.type === 'MemberExpression' ? node.left.property : node.left;
        addDefinition(nameNode, assignedName(node.left), node.right);
      },

      'Program:exit'() {
        if (definitions.length === 0) return;
        const touches = [...memberTouches, ...referenceTouches()];
        for (const definition of definitions) {
          const [start, end] = definition.range;
          if (touches.some(([s, e]) => s >= start && e <= end)) {
            context.report({ node: definition.nameNode, messageId: 'define', data: { name: definition.name } });
          }
        }
      },
    };
  },
};
