// local/no-retrying-http (G7), run through ESLint's RuleTester.
//
// The valid cases are the load-bearing half (eslint-rules/README.md): an
// invalid-only suite passes against a rule that flags everything. Each narrowing the
// rule makes has a valid case that turns red if the narrowing breaks: type-only
// imports, undici without its retry exports, a retry name with no HTTP, HTTP with no
// retry name, words that start like retry, a retry word read off a local value, fetch
// in a type position, `get` calls, shorthand properties and first-party packages.
//
// Cases are parsed with typescript-eslint's parser, because `import type`, inline
// `type` specifiers, `import x = require()` and `typeof fetch` are TypeScript syntax,
// and the rule reads the TS-only importKind and exportKind fields.
//
// eslint-rules/rules/no-retrying-http.config.test.ts proves the repository's config
// applies the rule to the order path and nowhere else.
import { Linter, RuleTester } from 'eslint';
import { parser } from 'typescript-eslint';
import rule from './no-retrying-http.js';

const ruleTester = new RuleTester({
  languageOptions: { parser, ecmaVersion: 2024, sourceType: 'module' },
});

const RETRYING_PACKAGES = [
  // Named in Step 0a2: retry helpers whose names say so, and got and ky, which retry by default.
  'axios-retry',
  'fetch-retry',
  'p-retry',
  'async-retry',
  'retry',
  'got',
  'ky',
  // Others the rule knows by name or by its list.
  'promise-retry',
  'exponential-backoff',
  'ofetch',
  'cockatiel',
  'requestretry',
  '@lifeomic/attempt',
  '@octokit/plugin-retry',
];

const define = (name: string) => ({ messageId: 'define', data: { name } });
const load = (source: string) => ({ messageId: 'load', data: { source } });
const retryExport = (name: string, source: string) => ({ messageId: 'retryExport', data: { name, source } });

test('the cases below need the TypeScript parser: espree cannot read them', () => {
  // The valid cases with `import type` pass below only because RuleTester parses them as TypeScript.
  const code = `import type X from 'p-retry';`;
  const [espree] = new Linter().verify(code, { languageOptions: { sourceType: 'module' } });
  expect(espree?.fatal).toBe(true);
  expect(new Linter().verify(code, { languageOptions: { parser, sourceType: 'module' } })).toEqual([]);
});

describe('local/no-retrying-http', () => {
  ruleTester.run('no-retrying-http', rule, {
    assertionOptions: { requireMessage: 'messageId', requireData: true },
    valid: [
      {
        name: 'a plain send: HTTP with no retry',
        filename: 'services/executor/src/send.ts',
        code: `export async function sendOnce(url: string, body: string) { return fetch(url, { method: 'POST', body }); }`,
      },
      {
        name: 'undici without its retry exports',
        code: `import { request, Agent } from 'undici';\nexport const send = (url: string) => request(url, { dispatcher: new Agent() });`,
      },
      {
        name: 'a namespace import of undici, used for a plain request',
        code: `import * as undici from 'undici';\nexport const send = (url: string) => undici.request(url);`,
      },
      {
        name: 'a type-only import of a retrying package loads nothing',
        code: `import type pRetry from 'p-retry';\nimport type { Options } from 'p-retry';\nexport type Retry = typeof pRetry;\nexport type O = Options;`,
      },
      {
        name: 'a type-only re-export loads nothing',
        code: `export type { Options } from 'p-retry';`,
      },
      {
        name: 'an inline type specifier for a retry export, beside a plain import of the same package',
        code: `import { type RetryAgent, request } from 'undici';\nexport let agent: RetryAgent | undefined;\nexport const send = (url: string) => request(url);`,
      },
      {
        name: 'a name that says retry but reaches no HTTP: a status classifier',
        code: `export function isRetryableStatus(status: number): boolean { return status === 429 || status >= 500; }`,
      },
      {
        name: 'a reason code that says retry',
        code: `export const RETRY_REFUSED = 'RETRY_REFUSED';\nexport const retryPolicy = { maxAttempts: 1 };`,
      },
      {
        name: 'a database retry around a serialization failure, with no HTTP',
        code: [
          'export async function withSerializableRetry(pool, work) {',
          '  for (let attempt = 0; attempt < 3; attempt++) {',
          "    try { return await work(await pool.connect()); } catch (e) { if (e.code !== '40001') throw e; }",
          '  }',
          "  throw new Error('serialization failed three times');",
          '}',
        ].join('\n'),
      },
      {
        name: 'a call whose name says http but sends nothing, imported from a first-party package',
        code: `import { isRetryableHttpStatus } from '@granivan/core';\nexport function retryableFor(res) { return isRetryableHttpStatus(res.status); }`,
      },
      {
        name: 'a first-party package is judged where its helpers are defined, not by an imported name',
        code: `import { retryPolicyFor } from '@granivan/core';\nexport const policy = retryPolicyFor('jev');`,
      },
      {
        name: 'words that start like retry but are not: retrieve, telemetry, back office',
        code: [
          'export async function retrieveQuote(url) { return fetch(url); }',
          'export const telemetryFetch = (url) => fetch(url);',
          'export const backOfficeFetch = (url) => fetch(url);',
        ].join('\n'),
      },
      {
        name: 'a module named for retrieval',
        code: `import { retrieve } from './retrieval.ts';\nexport const quote = (id) => retrieve(id);`,
      },
      {
        name: 'a retry word read off a local value, not off a package',
        code: [
          `export function retryAfterSeconds(response) { return Number(response.headers.get('retry-after')); }`,
          'export const limit = (config) => config.retries;',
        ].join('\n'),
      },
      {
        name: 'get is not a request: Map, Headers and URLSearchParams have it',
        code: `export function retryBudget(budgets, account) { return budgets.get(account); }`,
      },
      {
        name: 'fetch in a type position is not a request',
        code: `export function retryDelayMs(fetchImpl: typeof fetch, attempt: number): number { return attempt * 100; }`,
      },
      {
        name: 'a shorthand property names a value; it defines nothing',
        code: `declare const fetchWithRetry: typeof fetch;\nexport default { fetchWithRetry };`,
      },
      {
        name: 'a class named for retrying that sends nothing',
        code: `export class NonRetryableHttpError extends Error {\n  status;\n  constructor(status, message) { super(message); this.status = status; }\n}`,
      },
      {
        name: 'a computed dynamic import is out of reach, and not reported',
        code: `export const load = (name) => import(name);`,
      },
      {
        name: 'a method named require is not the loader',
        code: `registry.require('p-retry');`,
      },
    ],
    invalid: [
      ...RETRYING_PACKAGES.map((source) => ({
        name: `loads ${source}`,
        code: `import helper from '${source}';\nexport default helper;`,
        errors: [load(source)],
      })),
      {
        name: 'a named, a namespace and a bare import',
        code: `import pRetry, { AbortError } from 'p-retry';\nimport * as backoff from 'exponential-backoff';\nimport 'fetch-retry';`,
        errors: [load('p-retry'), load('exponential-backoff'), load('fetch-retry')],
      },
      {
        name: 'a subpath that says retry',
        code: `import RetryHandler from 'undici/lib/handler/retry-handler.js';`,
        errors: [load('undici/lib/handler/retry-handler.js')],
      },
      {
        name: 're-exports load the module too',
        code: `export { default } from 'p-retry';\nexport * from 'p-retry';\nexport * as retry from 'async-retry';`,
        errors: [load('p-retry'), load('p-retry'), load('async-retry')],
      },
      {
        name: 'import() and require(), with a plain or a template literal',
        code: "const pRetry = await import('p-retry');\nconst retry = require('async-retry');\nconst got = require(`got`);",
        errors: [load('p-retry'), load('async-retry'), load('got')],
      },
      {
        name: 'import = require()',
        code: `import pRetry = require('p-retry');`,
        errors: [load('p-retry')],
      },
      {
        name: 'inline type specifiers still load the module',
        code: `import { type Options } from 'p-retry';\nexport { type Options as O } from 'p-retry';`,
        errors: [
          { messageId: 'inlineTypeOnly', data: { source: 'p-retry' } },
          { messageId: 'inlineTypeOnly', data: { source: 'p-retry' } },
        ],
      },
      {
        name: 'a first-party module whose name says retry or resilience',
        code: [
          `import { fetchWithRetry } from '../lib/fetch-with-retry.ts';`,
          `import { withBackoff } from './http-resilience.ts';`,
          `import { send } from '@granivan/core/retry';`,
        ].join('\n'),
        errors: [load('../lib/fetch-with-retry.ts'), load('./http-resilience.ts'), load('@granivan/core/retry')],
      },
      {
        name: 'a CommonJS file under services/executor',
        filename: 'services/executor/src/send.js',
        code: `'use strict';\nconst fetchRetry = require('fetch-retry');\nmodule.exports = fetchRetry(fetch);`,
        errors: [load('fetch-retry')],
      },
      {
        name: "undici's RetryAgent and RetryHandler, imported by name",
        code: `import { RetryAgent, Agent } from 'undici';\nimport { RetryHandler as Handler } from 'undici';`,
        errors: [retryExport('RetryAgent', 'undici'), retryExport('RetryHandler', 'undici')],
      },
      {
        name: "undici's retry interceptor",
        code: `import { interceptors, Agent } from 'undici';\nexport const agent = new Agent().compose(interceptors.retry());`,
        errors: [retryExport('retry', 'undici')],
      },
      {
        name: 'RetryAgent read off a namespace or a default import',
        code: [
          `import * as undici from 'undici';`,
          `import u from 'undici';`,
          'export const a = new undici.RetryAgent(new undici.Agent());',
          'export const b = new u.RetryAgent(u.getGlobalDispatcher());',
        ].join('\n'),
        errors: [retryExport('RetryAgent', 'undici'), retryExport('RetryAgent', 'undici')],
      },
      {
        name: 'RetryAgent taken from require() or import()',
        code: [
          `const { RetryAgent } = require('undici');`,
          `const { RetryHandler } = await import('undici');`,
          `export const Agent = require('undici').RetryAgent;`,
        ].join('\n'),
        errors: [retryExport('RetryAgent', 'undici'), retryExport('RetryHandler', 'undici'), retryExport('RetryAgent', 'undici')],
      },
      {
        name: 'a named re-export of a retry helper',
        code: `export { RetryAgent } from 'undici';`,
        errors: [retryExport('RetryAgent', 'undici')],
      },
      {
        name: "another package's retry export",
        code: `import { retry } from 'async';\nimport { retry as again, map } from 'rxjs';`,
        errors: [retryExport('retry', 'async'), retryExport('retry', 'rxjs')],
      },
      {
        name: 'a retrying helper under services/executor (Step 0a2), in the shape of inflect fetchWithRetry',
        filename: 'services/executor/src/broker-send.ts',
        code: [
          'export async function fetchWithRetry(url: string, init: RequestInit, maxRetries = 10): Promise<Response> {',
          '  let last: unknown;',
          '  for (let i = 0; i < maxRetries; i++) {',
          '    try {',
          '      const response = await fetch(url, init);',
          '      if (response.status === 429 || response.status >= 500) continue;',
          '      return response;',
          '    } catch (error) {',
          '      last = error;',
          '    }',
          '  }',
          '  throw new Error(`failed after ${maxRetries} attempts`, { cause: last });',
          '}',
        ].join('\n'),
        errors: [define('fetchWithRetry')],
      },
      {
        name: 'an arrow function in a variable',
        code: `export const retryingFetch = async (url) => { for (;;) { try { return await fetch(url); } catch { /* again */ } } };`,
        errors: [define('retryingFetch')],
      },
      {
        name: 'fetch wrapped as a value',
        code: `import { withRetries } from './wrap.ts';\nexport const resilientFetch = withRetries(fetch, 3);`,
        errors: [define('resilientFetch')],
      },
      {
        name: 'globalThis.fetch wrapped as a value',
        code: `export const retryFetch = wrap(globalThis.fetch);`,
        errors: [define('retryFetch')],
      },
      {
        name: 'an injected fetch',
        code: `export function makeRetryingClient(fetchImpl) { return async (url) => fetchImpl(url); }`,
        errors: [define('makeRetryingClient')],
      },
      {
        name: 'a class named for resilience that fetches',
        code: `export class ResilientHttpClient { async get(url) { return fetch(url); } }`,
        errors: [define('ResilientHttpClient')],
      },
      {
        name: 'a method that posts, a field that requests and a private method that puts',
        code: [
          'export class Broker {',
          '  constructor(http) { this.http = http; }',
          '  async postWithRetry(path, body) { return this.http.post(path, body); }',
          '  retryRequest = (path) => this.http.request(path);',
          '  async #putWithRetry(path, body) { return this.http.put(path, body); }',
          '}',
        ].join('\n'),
        errors: [define('postWithRetry'), define('retryRequest'), define('putWithRetry')],
      },
      {
        name: 'object methods and properties that say backoff',
        code: `export const client = {\n  async sendWithBackoff(url) { return fetch(url); },\n  fetchWithBackOff: (url) => fetch(url),\n};`,
        errors: [define('sendWithBackoff'), define('fetchWithBackOff')],
      },
      {
        name: 'assignments to exports and module.exports',
        code: [
          `import axios from 'axios';`,
          'exports.fetchWithRetry = function (url) { return fetch(url); };',
          'module.exports.retryingGet = (url) => axios.get(url);',
        ].join('\n'),
        errors: [define('fetchWithRetry'), define('retryingGet')],
      },
      {
        name: 'a binding from node:http',
        code: `import http from 'node:http';\nexport function sendWithRetry(options) { return http.get(options); }`,
        errors: [define('sendWithRetry')],
      },
      {
        name: 'a binding from a first-party module whose name says http',
        code: `import { send } from './broker-http.ts';\nexport async function sendWithRetry(order) { return send(order); }`,
        errors: [define('sendWithRetry')],
      },
      {
        name: 'XMLHttpRequest',
        code: `export function retryXhr() { return new XMLHttpRequest(); }`,
        errors: [define('retryXhr')],
      },
      {
        name: 'a named function expression',
        code: `export const send = function fetchWithRetry(url) { return fetch(url); };`,
        errors: [define('fetchWithRetry')],
      },
      {
        name: 'a definition and its own named value are reported once',
        code: `export const fetchWithRetry = function fetchWithRetry(url) { return fetch(url); };`,
        errors: [define('fetchWithRetry')],
      },
      {
        name: 'a class and its method both say retry: both are reported',
        code: `export class RetryingClient { fetchWithRetry(url) { return fetch(url); } }`,
        errors: [define('RetryingClient'), define('fetchWithRetry')],
      },
      {
        name: 'a variable named retries that fetches',
        code: `export const retries = await Promise.all(urls.map((url) => fetch(url)));`,
        errors: [define('retries')],
      },
      {
        name: 'names split at case changes and underscores',
        code: [
          'const HTTPRetryAgent = (u) => fetch(u);',
          'const RETRYING_FETCH = (u) => fetch(u);',
          'const fetch_with_retry = (u) => fetch(u);',
        ].join('\n'),
        errors: [define('HTTPRetryAgent'), define('RETRYING_FETCH'), define('fetch_with_retry')],
      },
    ],
  });
});
