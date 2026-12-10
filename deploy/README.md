# deploy

Compose files, zone networks, egress allowlists, launchd plists and the licence
register arrive in later steps.

- `dev-model-budget.yaml`: the development model budget (Step 0a).
- `licence-allowlist.yaml`, `similarity-sources.yaml`: the licence audit (Step 0a2).
- `postgres/`: the pinned Postgres image (Step 0c).
- `config/<process>.yaml`: one configuration file per process of the registry
  (`packages/core/src/process-registry.ts`), checked at start by `@granivan/runtime`
  (Step 0e). Each names its profile and, for an order-path process, its binding. No file
  holds a password, a connection string or a secret path; the role and the password file
  are derived from the registry. The live files are valid but cannot start until Step 7d
  (`LIVE_NOT_ENABLED`). No dev file is committed (Step 1a2).
