# CI-11

- Statement: `graphile-worker` 0.18.1 (MIT, latest, modified 2026-12-02) installs its own schema when a runner starts: on an empty PostgreSQL 18.7 database `run()` created the schema `graphile_worker` with 20 relations, and the library has no option to turn that off. Its `max_attempts` column defaults to 25; jobs are added with the SQL function `graphile_worker.add_job(identifier text, payload json, queue_name text, run_at timestamptz, max_attempts integer, job_key text, priority integer, flags text[], job_key_mode text)`. Its tree holds `graphile-config` 0.0.1-beta.18 (a pre-release, from the range `^0.0.1-beta.16`) and `argparse` 2.0.1 (Python-2.0, not on the licence allowlist). Measured in a scratch directory outside the repository; never added to `package.json`.
- Confidence: high
- Source: `npm view graphile-worker` and a run against the local pinned Postgres 18.7 in the Step 0f session
- Measured: 2026-12-10
- Binds: 0f
