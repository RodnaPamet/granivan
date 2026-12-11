# CI-14

- Statement: The Python Postgres driver is asyncpg 0.32.0, whose installed metadata declares `License-Expression: Apache-2.0`; its type stubs, asyncpg-stubs 0.32.0, declare `License-Expression: BSD-3-Clause`. Both are `use: any` in `deploy/licence-allowlist.yaml`, so neither needs an exception. psycopg 3 was not chosen: it is LGPL-3.0-only (Step 0c, plan Q9), outside the allowlist. The `audit` job's licence check (`node scripts/ci/check-licences.ts`) re-reads both on every run.
- Confidence: high
- Source: `.venv/lib/python3.12/site-packages/asyncpg-0.32.0.dist-info/METADATA` and `asyncpg_stubs-0.32.0.dist-info/METADATA` as installed by `uv sync --all-packages --frozen` from `uv.lock`; `deploy/licence-allowlist.yaml`
- Measured: 2026-12-11
- Binds: 0c, 0d2
