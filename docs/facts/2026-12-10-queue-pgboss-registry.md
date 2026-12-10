# CI-10

- Statement: `pg-boss` 12.41.0 is the latest release (published 2026-12-04T02:18:11Z), MIT, `"type": "module"` with no `exports` map, engines `node >=22.12.0`, schema version 48 (`package.json` field `pgboss.schema`). Its dependencies are `pg ^8.23.1`, `cron-parser ^5.10.7`, `rrule-temporal ^2.3.0`, `serialize-error ^13.1.0`, with `@opentelemetry/api ^1.9.0` as a peer. Installed with `@opentelemetry/api` 1.10.0 (Apache-2.0) it adds 10 packages to the lockfile, every licence on the allowlist. Four of them ship ES modules only (`pg-boss`, `serialize-error` 13.1.0, `non-error` 0.1.0, `rrule-temporal` 2.3.1, `temporal-spec` 1.0.1); Jest's CommonJS runtime refuses `pg-boss` ("Must use import to load ES Module") until SWC transforms those five, after which it loads.
- Confidence: high
- Source: `npm view pg-boss@12.41.0` and `npm view @opentelemetry/api@1.10.0` on 2026-12-10; `npm install -w apps/worker`; a Jest probe in the Step 0f session
- Measured: 2026-12-10
- Binds: 0f
