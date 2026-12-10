# `eslint-rules/`: this repository's own ESLint rules

A rule about syntax belongs here, as an AST rule: a banned import, a forbidden
call, a helper that must not be defined. An AST rule survives reformatting and
renaming, and it never takes a comment or a string for code. A regex over source
text does neither, and it fails silently.

## Layout

```text
eslint-rules/
  index.js                     the plugin, registered as `local` in eslint.config.mjs
  index.d.ts                   its types, for TypeScript tests
  rules/<name>.js              one rule per file
  rules/<name>.d.ts            the rule's types
  rules/<name>.test.ts         RuleTester cases, valid and invalid
  rules/<name>.config.test.ts  the repository config applies the rule where it should
```

`eslint.config.mjs` imports `index.js`, registers it as `local`, and turns each
rule on by its `local/<name>` id, with the files it binds.
`tests/guards/local-lint-rules-are-registered-and-tested.test.ts` holds this
layout: every rule file is registered under its name, with a `.d.ts` and a test
beside it.

## Module format: CommonJS `.js`, and why

- `package.json` declares no `"type"`, so a `.js` file here is CommonJS for Node,
  Jest and ESLint alike. `eslint.config.mjs` imports `index.js` through Node's
  CommonJS interop. A test loads a rule with no transform, because Jest's
  transform covers only `.ts`.
- `.mjs` does not work: with this repository's Jest config a test that imports
  an `.mjs` file fails with "Must use import to load ES Module", so the rules
  could not be tested.
- `.cjs` would work, but it needs `.d.cts` declarations and buys nothing.
- Each `.js` has a `.d.ts` beside it. `tsconfig.json` has no `allowJs`, so a
  TypeScript test that imports a `.js` file with no declaration fails with
  TS7016. The declaration says what the module exports (`export =`).
- `tsconfig.json` includes `eslint-rules/`, so the tests and declarations are
  type-checked. Jest runs only `*.test.ts`, so the tests are TypeScript.
- `eslint.config.mjs` has a block for `eslint-rules/**/*.js`: `sourceType:
  'commonjs'`, and `@typescript-eslint/no-require-imports` off, because
  `require()` is how a CommonJS module loads another.

## A rule, a selector or a guard

- **A rule here** when the thing policed is syntax inside one file, and saying it
  takes more than one selector: scope resolution, the subtree of a definition, a
  type-position test, a computed message.
- **A `no-restricted-syntax` selector** in `eslint.config.mjs` when one esquery
  selector says the whole thing. No rule file is needed. Know the trap: a later
  config block that sets `no-restricted-syntax` for the same files replaces the
  earlier list. A rule is turned on once and stays on.
- **A guard in `tests/guards/`** when the claim spans files, or reads something
  ESLint cannot see from inside one file: a population from git, a count, a
  workflow, a schema.

## Adding a rule

1. Write `rules/<name>.js`, a rule module (`meta.type`, `meta.docs`,
   `meta.schema`, `meta.messages`, `create`). Its header says what it refuses,
   what it leaves alone and what it cannot see.
2. Write `rules/<name>.d.ts`, and register the rule in `index.js` under `<name>`.
3. Write `rules/<name>.test.ts` with ESLint's `RuleTester`, parsed by
   typescript-eslint's parser (`import { parser } from 'typescript-eslint'`).
   Give it **both** valid and invalid cases. An invalid-only suite passes
   against a rule that flags everything, so every narrowing the rule makes
   needs a valid case that turns red if the narrowing breaks. Call
   `ruleTester.run(...)` in a `describe` body, never inside a `test`: RuleTester
   makes its own `describe` and `it` for each case.
4. Turn it on in `eslint.config.mjs`, with `files` when it binds some
   directories. When the scope matters, write `rules/<name>.config.test.ts`: it
   lints planted files with the real config in a child process, inside and
   outside the scope, with a canary rule so a file the config ignores cannot
   pass by never being linted.
5. Run `npm run lint` before choosing a severity. A hit on existing code is a
   true positive to fix, or a sign the rule is wrong.
6. If the rule enforces a G rule, the G-rule index in the root `CLAUDE.md` names
   it.

## Rules

### `no-retrying-http` (G7)

**Scope.** `services/executor`, `services/validator` and `packages/core`, every
source extension, set in `eslint.config.mjs` and held by
`rules/no-retrying-http.config.test.ts`. Not `services/validator-review`: it
makes the Validator's model calls, it is not the order path, and G22 governs how
those calls fail. The Python order path (`py/broker_ibkr`, `py/broker_alpaca`) is
not covered: this is an ESLint rule.

**Why.** G7: an UNKNOWN outcome is never retried. A request on the order path
that timed out may still have reached the broker. It is recorded as UNKNOWN and
resolved by reconciliation; it is never sent again. A retrying HTTP helper sends
it again without anybody deciding to. inflect-compliance's `fetchWithRetry`
makes up to ten attempts by default, and a timeout counts as one to retry.

**What it refuses.**

1. Loading a retrying HTTP module, in every form that loads one: a default,
   named, namespace or bare import, `import x = require()`, `export … from`,
   `export * from`, `import()` and `require()`. A module is retrying when its
   package is one the rule lists (got, ky and ofetch retry by default;
   cockatiel and @lifeomic/attempt are retry libraries; requestretry wraps
   request), or when a word of its specifier says retry: axios-retry,
   fetch-retry, p-retry, async-retry, retry, promise-retry,
   exponential-backoff, a subpath such as
   `undici/lib/handler/retry-handler.js`, a first-party
   `./fetch-with-retry.ts` or `./http-resilience.ts`. `import type` and
   `export type` load nothing and pass. An import whose specifiers are all
   inline `type` is refused: under `verbatimModuleSyntax` it is kept as
   `import {} from '…'`, which loads the module.
2. Taking a retry helper out of a third-party package by name: a named import or
   re-export whose name says retry, a destructured `require()` or `import()` of
   one, and a member read off a third-party import (`undici.RetryAgent`,
   `interceptors.retry`). So undici's `RetryAgent`, `RetryHandler` and
   `interceptors.retry` are refused while `request` and `fetch` from undici stay
   usable. Third-party means a bare specifier that is not a Node built-in and
   not `@granivan/*`.
3. Defining a retrying HTTP helper: a definition whose name says retry and whose
   value reaches HTTP. A definition is a function or class declaration, a named
   function or class expression, a variable with an initialiser, an object
   property or method (not a shorthand), a class method or field, or an
   assignment (`exports.fetchWithRetry = …`). Its value reaches HTTP when,
   outside type positions, it reads a binding imported from an HTTP module
   (node:http, node:https, node:http2, undici, axios, got, ky, node-fetch and
   the like, or a module whose specifier says fetch or http), reads a name with
   a fetch word (fetch itself, fetch passed as a value, an injected
   `fetchImpl`), reads `XMLHttpRequest`, reads a member with a fetch word
   (`globalThis.fetch`), or calls a member named `request`, `post`, `put` or
   `patch`.

A name says retry when, split at case changes and non-alphanumerics, a word
starts with "retry" or is retries, retried, retrier, resilient, resilience,
resiliency or backoff, or two words read "back off". Retrieve, retrieval,
telemetry and backOffice do not.

**What it leaves alone.** A retry name that reaches no HTTP: `isRetryableStatus`,
`RETRY_REFUSED`, a database retry around a serialization failure. HTTP with no
retry name: a plain `fetch`, `request` from undici. A retry word read off a value
that is not a third-party import (`config.retries`,
`response.headers.get('retry-after')`). A member call named `get`, `delete` or
`head`, because Map, Headers and URLSearchParams have them too. A first-party
`@granivan/*` export imported by a name that says retry: it is judged where it
is defined.

**What it cannot see.** A retry loop in a definition whose name does not say
retry, and a definition with no name (an anonymous default export, a callback).
A send through a client whose call names no HTTP (`broker.placeOrder(order)`). A
first-party helper defined outside the three directories and imported by a name
that says retry from a module whose name does not. A computed module name
(`import(name)`, `require(name)`) and `createRequire`. Retries turned on by an
option of a client that does not retry by default. A green rule proves these
shapes are absent, not that the order path never retries; the journal tests of
the order path are G7's behavioural half.

**Why a rule and not a selector.** Judging a definition needs its value's
subtree, each read resolved through scope back to its import, and a test for
type positions. One selector cannot say that, and a regex cannot tell a type
from a value or a comment from code.

### `no-wall-clock` (G3)

**Scope.** Every file ESLint lints, every source extension. One file is allowed by exact
path in the rule's `allow` option: `packages/core/src/clock.ts`, the injected Clock's
process reader. Held by `rules/no-wall-clock.config.test.ts`, which also lints every real
source file git lists.

**What it refuses.** `Date.now` (called or passed as a value), `new Date()` with no
argument, `Date()` called as a function, `performance.now`, `performance.timeOrigin`,
`process.hrtime` (and `.bigint`), and any member of `Temporal.Now`; each also through
`globalThis.`, `window.` or `self.`, and only when the name is the global.

**What it leaves alone.** `new Date(x)` with an argument (a conversion), `Date.UTC`,
`Date.parse`, a `now()` on anything else, a local that shadows a global.

**What it cannot see.** Computed access (`globalThis['Da' + 'te']`), destructuring
(`const { now } = Date`), and a clock read inside a dependency. Python's twin is ruff's
TID251 list in `pyproject.toml`.

### `no-float-money` (G1)

**Scope.** TypeScript under `packages/`, `services/` and `apps/worker/src`, in a typed
block (`parserOptions.projectService`). `apps/desk` renders preformatted strings and is
left out. JavaScript files carry no types and are outside the block. Held by
`rules/no-float-money.config.test.ts`.

**What it refuses.** `parseFloat` and `Number.parseFloat` everywhere in scope. When an
operand's type is `Money`, `Price`, `Quantity`, `Dec`, `DecimalString` or `PriceText`
declared in `packages/core/src` (or a union or intersection holding one): `Number()`,
`BigInt()`, `Math.*()`, unary `+`/`-`, arithmetic, relational operators, and equality on
the classes (identity, not value). The same on `m.minor` and `q.count`.

**What it leaves alone.** The types' own methods, `String()` and template literals,
`===` on two decimal strings, a comparison with `null` or `undefined`, and the defining
modules the `definingModules` option names by exact path (they implement the arithmetic);
`parseFloat` is refused there too.

**What it cannot see.** A plain `string` holding a decimal (only branded strings are
proved), an `any`, and a bigint copied out of `minor` before the arithmetic. Python's twin
is `tests/py/test_no_float_money.py`.

**Planted files and the project service.** A file no tsconfig includes is refused by
the project service ("was not found by the project service") once a typed block covers
its path. A config test that plants such a file passes it in `allowDefaultProject`, by
exact path, at most 8 per process: `tests/helpers/lint-with-repo-config.ts` does this
for every config test here. A typed RuleTester plants its cases as `planted-*.ts` beside
the rule; never plant text at the path of a real module, which replaces that module in
the project service for every later case.

### `single-import-seam` (G1)

**Scope.** Every file ESLint lints. The option maps a module to the files allowed to load
it, by exact path: `{ "decimal.js": ["packages/core/src/decimal.ts"] }`. Step 0f adds
`pg-boss` (G48): the worker's adapter (`apps/worker/src/queue/pgboss-adapter.ts`), its
test clock and the generator's `scripts/queue/lib/pgboss-plans.ts`.

**What it refuses.** Any import of the module or a subpath from another file: import
(type-only too), `import x = require()`, `export … from`, `export * from`, `import()` and
`require()` with a literal.

**Why a rule.** A later config block that sets `no-restricted-imports` for the same files
replaces the earlier list silently; a rule is turned on once and stays on.

### `no-raw-prompt-logging` (Step 0f)

**Scope.** The code that talks to models: `apps/worker/src/model-slots/**`,
`services/validator-review/**` and `packages/model-client/**`, held by
`rules/no-raw-prompt-logging.config.test.ts`. No model call exists yet; the scope is in
place for Steps 10a0 and 11a.

**What it refuses.** A value whose name reads as model content (prompt, completion,
messages, system, body, content, input, output, text) passed to a log method on a logger
receiver, or to a metric or span call: as an argument, a member chain's last property, an
object key or value, a spread, an array element, a template expression or a branch of a
conditional.

**What it leaves alone and cannot see.** A value passed through another call first
(`hash(prompt)`), a receiver whose last name does not say log, and content under a name
that does not read as content. The rule's header lists the details.
