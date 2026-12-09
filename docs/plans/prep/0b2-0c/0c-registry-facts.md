# Step 0c: registry facts (read 2026-12-09)

**Revised 2026-12-09 (v2)** after an independent check: the telemetry rows (three channels, not one), the alpine digest, the `created` labels, the preinstall warning, the engine environment variables, the React peers, the config candidates, the docs-version attribution and the wheel tags were corrected. Each correction below names how it was re-verified. The v1 text is in `prep/history/v1/`.

Read-only preparation for Step 0c (`docs/plans/phase-0-plan.md` §5.3, tasks 2 to 4). Every fact names its source, the date read and a confidence. All reads were made on 2026-12-09 between about 19:04 and 19:20 UTC. Downloads are under `/tmp/claude-0/s/375971675767/scratchpad/prep/dl/` (subdirectories named below). Probe sources I wrote are under `/tmp/claude-0/s/375971675767/scratchpad/prep/probe-0c-src/`. Nothing was written to either repository.

Tools: curl and jq for the registry API; Node 26.14.0 with npm 11.21.3 (`/tmp/claude-0/s/375971675767/scratchpad/node/node-v26.14.0-linux-x64/bin`); uv 0.13.13; pyright 1.1.414 and TypeScript 6.0.3 installed into scratch directories. skopeo, crane and regctl are not installed, so the Docker registry HTTP API was used directly.

Confidence key: **high** means read directly from the registry, a hash I recomputed, or source code I read in the published package. **medium** means one probe or an inference from code paths. **low** means not checked, or a documented default that I did not observe.

---

## 1. Postgres 18.7 official image (docker.io/library/postgres)

### Commands

```sh
TOKEN=$(curl -sS "https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/postgres:pull" | jq -r .token)
curl -sS -D headers-18.7.txt -o manifest-18.7.json -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json" \
  https://registry-1.docker.io/v2/library/postgres/manifests/18.7
sha256sum manifest-18.7.json        # equals the docker-content-digest header
# per-platform manifests: same URL with /manifests/<digest>; recomputed sha256 of each body
# tag list: https://hub.docker.com/v2/repositories/library/postgres/tags?page_size=100&name=18 (pages 1-2), and name=19
# HEAD /v2/library/postgres/manifests/{18.5,18.8,latest,19,18.7-bookworm,18.7-alpine}
# v2: HEAD .../manifests/18.7-alpine3.25 answered 429 (rate limit); its digest was read from
#     https://hub.docker.com/v2/repositories/library/postgres/tags/18.7-alpine3.25 instead
# v2: per-arch image configs: GET /v2/library/postgres/blobs/<config digest>, sha256 recomputed
# version table: https://www.postgresql.org/versions.json
```

Files: `dl/pg-registry/` (index, platform manifests, amd64 config, tag lists), `dl/pg-org/versions.json`.

### Facts

| Fact | Value | Source | Confidence |
|---|---|---|---|
| `18.7` index digest (OCI image index) | `sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328` (10229 bytes; my sha256 of the body matches the `docker-content-digest` header) | registry API, `manifests/18.7` | high |
| Tags with that same digest | `18.7`, `18.7-trixie`, `18`, `18-trixie` (Debian trixie-slim base) | Hub tags API | high |
| linux/amd64 manifest | `sha256:32f5fdbf4d27ebe0d4552313126a593400f40b21bff207e43617b2305838bce3` (config `sha256:71351f08f4be0e8675d0c8c35c7613b37a8e247e1a346e87ae06592cfa6e2b63`, 12 layers, 168,524,163 bytes compressed). Created: the image config says 2026-11-24T04:30:03.43Z; the index's annotation `org.opencontainers.image.created` on this descriptor says 04:29:44Z | registry API, hash recomputed; config blob `dl/cf-pg/config-71351f08….json` (hash recomputed) | high |
| linux/arm64/v8 manifest | `sha256:a86f3436d25922261becd750696f3d8212ee14164b87793f408c85011cad3b5a` (config `sha256:69e7693b7e20729cd21cdb936b66c8128533cfc143759aa5a8e450d575981d1c`, 12 layers, 167,036,223 bytes). Created: the image config says 2026-11-24T04:34:22.91Z; the index annotation says 04:33:36Z | registry API, hash recomputed; config blob `dl/cf-pg/config-69e7693b….json` (hash recomputed) | high |
| Other platforms in the index | arm/v5, arm/v7, 386, ppc64le, riscv64, s390x, plus one attestation manifest per platform | index body | high |
| `18.7-bookworm` index | `sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35`; amd64 `sha256:e7213419f07ddec4185ba84d357ab644cf19c52e7ef95ac59ff37cb6c8e1c763`, arm64 `sha256:d7248351f1bd64a582662497b1a447f970d384fd386e095e44ef0b8170a69ed7` | registry API | high |
| `18.7-alpine` (= `18-alpine`) index | `sha256:4239b4eefbca93fc6c8acc998198c6fdccfdf74d1c05f4aebf882998bdc01411`, rebuilt 2026-12-08 on alpine:3.25; amd64 `sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272`, arm64 `sha256:529fa6f100dd3362fc5b69b5202def03967083406037ab20033ad0748ac70d0a`. **`18.7-alpine3.25` is a different index**, `sha256:28d7b78a525431923d3d0131e6c35b0daea76c6f05d764fecfadc72f6203e607`, over the same amd64 and arm64 manifests; a pin binds the index, so the two are not interchangeable (v1 wrote them as equal without reading the second). Also `18.7-alpine3.24` `sha256:7cfc08c8…e00e` and `18.7-alpine3.23` `sha256:339a86bf…59d5` | registry API; Hub tags API (`dl/pg-registry/hub-tags-18.json` and the re-fetch `dl/cf-pg/hubtag-18.7-alpine3.25.json` agree) | high |
| Tags move | Hub shows `18.7` last pushed 2026-11-26 (riscv64 added after the 11-24 build) and the alpine tags re-pushed 2026-12-08. A tag is not a pin; the digest is. | Hub tags API `last_updated` | high |
| Image packaging | `PG_VERSION=18.7-1.pgdg13+5` (apt.postgresql.org trixie package), `PG_MAJOR=18`, `PGDATA=/var/lib/postgresql/18/docker`, `GOSU_VERSION=1.20`, entrypoint `docker-entrypoint.sh`, `StopSignal SIGINT`, exposes 5432 | amd64 config blob | high |
| Is 18.7 the newest 18.x? | **Yes.** postgresql.org: major 18 `latestMinor` 7, released 2026-11-12, EOL 2030-11-14. Registry: `18.8` is 404. (No `18.5` tag exists on Hub either; it is 404.) | versions.json; registry HEAD | high |
| Newest major | **PostgreSQL 19.0 is GA** (first release 2026-11-19, `current: true`, EOL 2031-11-19). `latest`, `19`, `19.0`, `19-trixie` all point to `sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e`. The plan's "Postgres 18.7" is therefore one major behind current; 18 is supported to 2030. | versions.json; registry | high |
| Rate limit seen | anonymous pulls: `ratelimit-limit: 100;w=3600` | response header | high |

### Image behaviour relevant to OD-91 (read from the image's own layer)

The entrypoint is in layer 11 of the amd64 image (`sha256:61061a425fb05af1901d6af39da4f9172a1a7c26f9ab6f15cc63e132b77418a6`, 6101 bytes, hash recomputed). Extracted to `dl/pg-entrypoint-layer/x/usr/local/bin/docker-entrypoint.sh` and read as text only.

| Fact | Value | Confidence |
|---|---|---|
| Non-local (`host`) rule | `pg_setup_hba_conf` appends `host all all all $POSTGRES_HOST_AUTH_METHOD`, defaulting to `postgres -C password_encryption`, which is `scram-sha-256` on 14+. So TCP from outside the container (for example a mapped port) uses SCRAM unless overridden. | high (code) |
| Lines before it | The entrypoint calls `initdb` without `--auth` unless `POSTGRES_INITDB_ARGS` adds it. The PostgreSQL 18 initdb docs say "`trust` is the default" for the `local` and loopback `host` lines it writes (https://www.postgresql.org/docs/18/app-initdb.html, read 2026-12-09). pg_hba is first-match, so socket and in-container 127.0.0.1/::1 connections are `trust` by default. I did not read the image's `pg_hba.conf.sample`. | medium |
| How to close it | `POSTGRES_INITDB_ARGS="--auth-local=scram-sha-256 --auth-host=scram-sha-256"` (documented initdb options; the entrypoint passes the superuser password via `--pwfile`). | medium (not run) |
| Secret files | `file_env` reads `POSTGRES_PASSWORD_FILE`, `POSTGRES_USER_FILE`, `POSTGRES_DB_FILE` and `POSTGRES_INITDB_ARGS_FILE`, so the superuser password can come from a file. | high (code) |
| Data path | 18+ images use `PGDATA=/var/lib/postgresql/18/docker`. A mount at the old `/var/lib/postgresql/data` path makes the entrypoint stop with an error (`docker_error_old_databases`). A CI service needs no volume. | high (code) |
| Not checked | Which source address a GitHub Actions service container sees for a connection through its `ports:` mapping (so whether CI connections hit the `trust` or the SCRAM line). | low |

---

## 2. npm: Prisma 7.10.1, pg and their tree

### Commands

```sh
export PATH=/tmp/claude-0/s/375971675767/scratchpad/node/node-v26.14.0-linux-x64/bin:$PATH
npm view <pkg> dist-tags --json            # prisma @prisma/client @prisma/adapter-pg pg @types/pg postgres effect
npm view <pkg>@<ver> name version license engines dependencies peerDependencies dist.integrity dist.tarball --json
cd dl/npm-tree && npm install --package-lock-only --ignore-scripts --save-exact \
   prisma@7.10.1 @prisma/client@7.10.1 @prisma/adapter-pg@7.10.1 pg@8.23.1
npm audit --json
npm pack --ignore-scripts prisma@7.10.1 @prisma/engines@7.10.1 @prisma/fetch-engine@7.10.1 \
   @prisma/engines-version@8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8 @prisma/client@7.10.1 @prisma/config@7.10.1
```

Files: `dl/npm-tree/package-lock.json` (sha256 `13b4f0be363422061acc7b4b6944a9ac676857ed83929f7e733254a950917166`), `dl/npm-tree/tree.tsv`, `dl/npm-tree/tree-flat.txt`, `dl/npm-tree/audit.json`; the override variant in `dl/npm-tree-override/` (lock sha256 `b9b6bcf9dc09466721715f47e940daa5ad45eca06d6fdac02c263c0c95d1dd3c`); tarballs in `dl/npm-pack/`.

### Versions and dist-tags

| Package | Fact | Confidence |
|---|---|---|
| `prisma` | 7.10.1 exists (published 2026-10-15T19:25Z), Apache-2.0, engines `node ^20.19 \|\| ^22.12 \|\| >=24.0` (Node 26.14.0 satisfies it, so the repo's `engine-strict=true` passes; so do all 53 node engine ranges in the tree). Its preinstall nevertheless prints a warning box on Node 26 (see the install-scripts table). Integrity `sha512-GoVeErHGGtsSjsflQ1r2BA3RKTXtxNraQJz8OLkLhoLr7OgCscdx4qw4WMM4HnERYc+a1cq2VnMNbep+vOjNcQ==`. Exact deps: `@prisma/config` 7.10.1, `@prisma/dev` 0.24.17, `@prisma/engines` 7.10.1, `@prisma/studio-core` 0.33.0, `mysql2` 3.24.4, `postgres` 3.4.7. Optional peers: `typescript >=5.4.0`, `better-sqlite3 >=9`. | high |
| `prisma` dist-tags | **`latest` = `8.0.0-rc.42`** (published 2026-12-08), `next` = 8.0.0-rc.42, **`prev` = 7.10.1**. So `npm install prisma` today installs a release candidate. 8.0.0-rc.42 needs `node ^22.18 \|\| ^24.11 \|\| >=26` and a different dependency set (Composer, Compute SDK, management API). Prisma's own v7 docs now say to install the 7 CLI as `prisma@prev`. No 7.11.0 stable exists (only `7.11.0-dev.*`). | high |
| `@prisma/client` | 7.10.1 exists, Apache-2.0, `latest` = 7.10.1 (`prev` 6.19.3). Integrity `sha512-5tgAbFGh//zVOC6WPNVgziOErJHYkUE+wmqCwbIyq6IrTXUYtv9y2iBFGh/Owo99Mx0+cr0j1FOrxkYBMuyhaQ==`. Peers `prisma *`, `typescript >=5.4.0`. **No install script** (its `package.json` `scripts` holds only build and test entries), so it does not run `prisma generate` on install. | high |
| `@prisma/adapter-pg` | 7.10.1 exists, Apache-2.0, `latest` = 7.10.1. Integrity `sha512-EP9ruPYHjKP80WZlb5qVaEXKgZjJieBFjAxcBtQnDAHD6+16UN4keVmBh6L/RUpuDQT2FQRbvKNgq5d4Ix+IkQ==`. Runtime deps: `pg ^8.16.3`, **`@types/pg ^8.16.0` (a runtime dependency, not a dev one)**, `postgres-array 3.0.4`, `@prisma/driver-adapter-utils 7.10.1`. | high |
| `pg` | 8.23.1 exists and is `latest`. MIT. `engines node >= 16`. Integrity `sha512-aL96AHANtWjPLDOLqnhx+ngp9+UK7ETEU8VJrDCGvsSSi/mGLcWYsS6Herg7lmaBJe4uwrfqsa7gTEFaSizDoQ==`. Optional dep `pg-cloudflare`; optional peer `pg-native`. | high |
| `@types/pg` | 8.23.1 exists and is `latest`, MIT. Integrity `sha512-fKVHpikPdg4GKks3JuLEhvwSyvwzF23hnabPy6DD8ljVbC7+6J5dQzdv4arV6jqq57djnMgs1HKBxX4P8aBI3A==`. In the resolved tree it dedupes with the copy `@prisma/adapter-pg` pulls. | high |
| `postgres` | `prisma@7.10.1` pins **3.4.7** exactly (published 2025-05-21), Unlicense, integrity `sha512-Jtc2612XINuBjIl/QTWsV5UvE8UHuNblcO3vVADSrKsrc6RqGX6lOW1cEo3CM2v0XG4Nat8nI+YM7/f26VxXLw==`. Today `v3-latest` = 3.4.11 and `latest` = 4.3.0 (both also Unlicense). | high |

### Resolved tree

`npm install --package-lock-only --ignore-scripts` for the four packages resolves **156 packages** (lockfile v3). Every entry carries a licence; none is missing.

Licence counts: MIT 105, ISC 22, Apache-2.0 21, Unlicense 2, BSD-3-Clause 2, BSD-2-Clause 1, EPL-2.0 1, "MIT and ISC" 1, BlueOak-1.0.0 1.

**Outside the allowlist (MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, PSF-2.0, MPL-2.0)**, each confirmed with `npm view <name>@<ver> license`:

| Package | Licence | Pulled in by | Note |
|---|---|---|---|
| `elkjs@0.11.1` | EPL-2.0 | `@prisma/studio-core@0.33.0` (Prisma Studio UI) | expected |
| `robust-predicates@3.0.3` | Unlicense | `delaunator` ← d3 ← `@prisma/studio-core` | expected |
| `postgres@3.4.7` | Unlicense | `prisma@7.10.1` (exact) | expected |
| `@visx/vendor@4.0.0-alpha.0` | `MIT and ISC` | `@visx/curve`, `@visx/scale`, `@visx/shape` ← `@prisma/studio-core` | expected |
| `graceful-fs@4.2.12` | BlueOak-1.0.0 | `proper-lockfile` ← `@prisma/dev` | **already in the repo's lockfile at the same version** (0a2's exception covers it) |

So the 0c tree adds exactly the four exceptions the plan expected (EPL-2.0 elkjs; Unlicense robust-predicates and postgres; `MIT and ISC` @visx/vendor). Confidence high.

Other things the tree brings that are easy to miss (confidence high):
- **React 19.3.1 and react-dom 19.3.1** are required peers of `@prisma/studio-core` (and of the Radix packages), so npm installs them. `@types/react` 19.3.3 is a required peer of `@prisma/studio-core`, an optional peer of the Radix packages, and a direct dependency of five `@visx/*` packages, which is why the lockfile does not flag it `peer`. `scheduler` 0.28.0 is a dependency of react-dom, flagged `peer` only because it is reached through peers. (v2: read in `dl/npm-tree/package-lock.json`.)
- `mysql2@3.24.4`, `@electric-sql/pglite@0.4.3` (+ `-socket`, `-tools`, Apache-2.0) via `@prisma/dev`, `effect@3.20.0`, `fast-check@3.23.2` (the repo itself pins 4.11.0, so a second copy nests).
- Duplicate versions: `@prisma/debug` and `@prisma/get-platform` at 7.10.1 and 7.2.0 (the 7.2.0 copies via `@prisma/dev`), `confbox`, `d3-array`, `postgres-array`, `signal-exit`.
- The full list with licences is in the appendix.

### npm audit: the tree fails the repo's `audit` job as it stands

The repo's `audit` job runs `npm audit --audit-level=moderate` (`.github/workflows/ci.yml:112-113` in the worktree). On the resolved tree, `npm audit` reports **3 high**: `effect <=3.22.0` (GHSA-7589-6fvf-x4pw, "ReDoS in Schema.TemplateLiteral compiled regex", CWE-1333), reached through `@prisma/config@7.10.1`, which pins `effect` **3.20.0 exactly**, so it surfaces on `@prisma/config` and `prisma` too. npm's suggested "fix" is a downgrade to prisma 6.12.0 (semver major). Source: `npm audit --json`, 2026-12-09. Confidence high.

An `overrides` entry `"effect": "3.22.6"` (the newest 3.x, published 2026-12-02, MIT, integrity `sha512-9BPRUonaI5QXfm7Ce64XuNtLGuCnOnc/1WtNohCArIPm2MWI9B4X7H4rbcF1hGxRb7pC0l9+7qoftkOfW0zfeg==`) gives `found 0 vulnerabilities` with the same 156-package tree. With that override, `prisma --version`, `prisma validate` and `prisma generate` ran correctly against a two-file schema and a `prisma.config.ts` (see "Runtime probe" below). That is one small probe, not a test of every config path. Confidence medium.

### Install scripts in the tree, and what they fetch

Only two packages have `hasInstallScript` in the lockfile (confidence high, read from the lockfile and from the scripts in the tarballs):

| Package | Script | What it does |
|---|---|---|
| `prisma@7.10.1` | `preinstall: node scripts/preinstall-entry.js` | Loads `preinstall/index.js`, which only checks the Node version against `{20:19, 22:12, 24:0}`. Too old: prints a box and exits 1. A major above 24, such as the repo's **Node 26**: prints "Prisma only supports Node.js versions 20.19+, 22.12+, 24.0+. / Please use a supported Node.js version." with `console.warn` and **does not exit**. So an install without `--ignore-scripts` on Node 26 shows that warning; it is not a failure. No network. (v2: read in the 7.10.1 tarball.) |
| `@prisma/engines@7.10.1` | `postinstall: node scripts/postinstall.js` → `dist/scripts/postinstall.js` | Calls `@prisma/fetch-engine`'s `download()` for **one binary, `schema-engine`**, at engines commit `d1b3f377ca835d73fd50954a5e22128b9ebdd6b8` (from `@prisma/engines-version@8.1.0-1.d1b3f377…`), into `node_modules/@prisma/engines/`, with `failSilent: true` (a failed download does not fail the install). `PRISMA_CLI_BINARY_TARGETS` selects targets. |

**Where from.** `https://binaries.prisma.sh/all_commits/<commit>/<target>/schema-engine.gz` (Cloudflare-fronted). Base overridable by `PRISMA_ENGINES_MIRROR` or the deprecated `PRISMA_BINARIES_MIRROR`; **when both are set, the deprecated one wins** (`process.env.PRISMA_BINARIES_MIRROR || process.env.PRISMA_ENGINES_MIRROR || "https://binaries.prisma.sh"`). `BINARY_DOWNLOAD_VERSION`, when set, replaces the engines commit that is downloaded. **The engine path is the other way round:** `PRISMA_SCHEMA_ENGINE_BINARY` wins over the deprecated `PRISMA_MIGRATION_ENGINE_BINARY` when both are set, with a `prisma:warn` line (`getEnvVarToUse`, `@prisma/fetch-engine@7.10.1` `dist/chunk-XNR2KDTK.js` lines 89-140, read 2026-12-09; confidence high, code read, not run), and a path that does not exist throws ("is provided but provided path … can't be resolved", `getBinaryEnvVarPath`, same file lines 101-121) rather than falling back to a download. The checker's statement that the deprecated engine variable wins is not what the code does; the setup action still asserts it is unset, so the precedence does not matter in practice. Source: `@prisma/fetch-engine@7.10.1` `dist/chunk-D2GOUA3T.js` `getDownloadUrl` and `download()`, and the same code bundled in `prisma/build/cli.js`. Confidence high (v2: re-read in the tarball).

**Hash-checked?** Only against sidecar files fetched **from the same host**: `fetchChecksum()` downloads `<url>.sha256` (for the `.gz`) and the unzipped `.sha256`, and `downloadZip()` rejects a mismatch. No expected hash is shipped in any npm package. So it detects corruption, not a compromised or substituted mirror. `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1` turns even that off. A cached copy goes to `~/.cache/prisma/master/<commit>/<target>/`. Confidence high (code read).

**The CLI downloads again at run time, even after `--ignore-scripts`.** I installed the tree with `npm ci --ignore-scripts`; `node_modules/@prisma/engines/` held no binary. The first `prisma --version` then downloaded `schema-engine-debian-openssl-3.0.x` (23,516,472 bytes) into `node_modules/@prisma/engines/` and `~/.cache/prisma/`. In `cli.js`, `ensureNeededBinariesExist` runs for `--version` and for the commands `version, init, migrate, db, generate, validate, format, telemetry`, with `failSilent: false`. The download is skipped when `PRISMA_SCHEMA_ENGINE_BINARY` (or the legacy `PRISMA_MIGRATION_ENGINE_BINARY`) names an existing file (`shouldDownload = isSupported && !job.envVarPath && …`). Precedence for the path (`getEnvVarToUse` in `dist/chunk-XNR2KDTK.js`): if both are set, **`PRISMA_SCHEMA_ENGINE_BINARY` wins**, with a warning; the legacy name is used only alone. A path that does not exist **throws** ("Env var … is provided but provided path … can't be resolved"); it never falls back to a download. (A checker's note had the precedence reversed; the code says the new name wins here, unlike the mirror variables.) So `--ignore-scripts` alone does not stop the egress; pointing `PRISMA_SCHEMA_ENGINE_BINARY` at a hash-pinned copy does. Confidence high for the observed download; medium that the env var suppresses it on every command (read in code, not run).

**Engine hashes for 0c to pin** (engines commit `d1b3f377ca835d73fd50954a5e22128b9ebdd6b8`). I downloaded the three `.gz` files, recomputed both hashes, and they match the sidecars. I never executed them.

| Target | `schema-engine.gz` sha256 | unzipped `schema-engine` sha256 | gz bytes |
|---|---|---|---|
| `debian-openssl-3.0.x` (Ubuntu 24.04 runners, Debian trixie) | `5827f56149193f0249b2f4b8a64e60c300c3129ed6514bad0a11c340e1cffad6` | `7116e00278a793ee13db6f0a732c1aaec10f795a37bc02e3a7df3b06b2f1311f` | 8,711,939 |
| `linux-arm64-openssl-3.0.x` | `aee61c23442accf150d3b253d3b829c15085ea810fd690c5f38944cd64f9cb0e` | `81d8f205f0e6ed3240d0bebf2e45a85646dca2c8acb2679781832d5ace7876ce` | 8,358,545 |
| `darwin-arm64` (the owner's Mac) | `d7e50db1fa19f659dc95050e0e5b23bd3699c5db2f33bd0c43cb3e9bf7df3dc6` | `6032ea1bdbd6dc3d453c36a22838d1d3b3554053083bf7695c104e9993637ba1` | 10,411,959 |

Sidecars only (not downloaded): `darwin` gz `83cd59f5…d4cf` / raw `1b51c5ef…b0d9`; `linux-musl-openssl-3.0.x` gz `9a3a5a44…9ace` / raw `c583d08c…56cf`; `linux-musl-arm64-openssl-3.0.x` gz `b7fc4414…377d` / raw `cc7a3e2d…cec0` (full values in `dl/prisma-engine-sums/`). The run-time download above produced a file whose sha256 equals the debian raw hash (`7116e002…311f`).

**What else ships as WASM, needing no download** (confidence high, tarball listing): `prisma/build/` carries `prisma_schema_build_bg.wasm`, `schema_engine_bg.wasm` and the query compilers (`query_compiler_{fast,small}_bg.<provider>.wasm`); `@prisma/client/runtime/` carries the query compilers as base64 JS. The `prisma --version` output reports `Query Compiler: enabled`. But the CLI's migrate path spawns the **native** `schema-engine` binary (class with `spawn(a, ["--datamodels", …, "--datasource", JSON.stringify(datasource), …])`), so `migrate` and `db` need the binary.

### Telemetry in the Prisma 7.10.1 CLI

**Three outbound channels, and `CHECKPOINT_DISABLE` stops only two of them** (v2; v1 listed one channel and called `CHECKPOINT_DISABLE` the only switch).

| Fact | Value | Source | Confidence |
|---|---|---|---|
| Channel 1: checkpoint | `https://checkpoint.prisma.io` (`TELEMETRY_ENDPOINT_URL_PRODUCTION`), overridable by `PRISMA_TELEMETRY_ENDPOINT`. Stopped by **`CHECKPOINT_DISABLE`** (any non-empty value): both the CLI's `runCheckpointClientCheck` and the checkpoint client's `check()` return early on it. | `prisma/build/cli.js` (7.10.1 tarball) | high |
| Channel 2: init activation | A PostHog client posting to `https://proxyhog.prisma-data.net/capture` (two project keys in the bundle) sends the `init` activation events. Also gated by `CHECKPOINT_DISABLE`. | `cli.js` | high (code read; not run) |
| Channel 3: generate-time skills offer and NPS survey | At the end of `prisma generate`, unless **`--no-hints`** is given: `if(!noHints){ let {prompted} = await this.skillsOfferHandler(); prompted \|\| await this.surveyHandler() }`. The skills offer prompts to install Prisma's agent skills and captures `skills_offer_resolved`; the survey fetches `https://pub-833f4cf4b3dc4d17a6db4981affc9fbb.r2.dev/timeframe.json` and captures "NPS feedback" through the same PostHog client. Both **ignore `CHECKPOINT_DISABLE`**. Their only gates: an interactive TTY, not CI, not a git hook, not an npm lifecycle script, not a container, at least one day of command history, and `--no-hints`. So a developer's terminal on the owner's Mac reaches them; CI and the setup action (non-TTY, CI) do not. | `cli.js` (`skillsOfferHandler`, `surveyHandler`, `Zjt`) | high (code read; not run) |
| Other switches in 7.10.1 | The bundle contains **neither `PRISMA_DISABLE_TELEMETRY` nor `DO_NOT_TRACK`** (grep count 0), and the checkpoint does not turn itself off in CI (it sends `ci` and `ci_name` as fields). Its `prisma telemetry` command only prints the checkpoint cache; it has no enable or disable. | `cli.js` | high |
| What it sends | product, version, `cli_path_hash`, `project_hash`, schema providers, preview features, generator providers, install type, the command line with the values of 16 flags replaced by `[redacted]` (`--url`, `--schema`, `--config`, `--file`, `--from-schema`, `--to-schema`, `--from-config-datasource`, `--to-config-datasource`, `--from-migrations`, `--to-migrations`, `--hostname`, `--name`, `--applied`, `--rolled-back`, `--token`, `--api-key`), `--telemetry-information`, `cli_path`, arch, os, node version, ci flags. At most once per 12 h per cache file, so a fresh CI runner sends on every job. | `cli.js` | high |
| Prisma's docs | The unversioned CLI telemetry page (https://www.prisma.io/docs/cli/telemetry.md) documents `PRISMA_DISABLE_TELEMETRY=1`, `DO_NOT_TRACK=1`, off-in-CI and `prisma telemetry disable`, and names no Prisma version. None of those switches exists in 7.10.1. Reading the page as describing the Prisma 8 CLI is an inference from its neighbours (the unified CLI pages), not something the page says. The v7 environment-variable reference (https://www.prisma.io/docs/orm/v7/reference/environment-variables-reference.md) and the v7 CLI reference do not mention telemetry or `CHECKPOINT_DISABLE`. I found no current docs page for v7 telemetry. | prisma.io docs, read 2026-12-09 | high that the page lists switches 7.10.1 lacks; **medium** for the version attribution; the v7 opt-out rests on the code, not the docs |
| Other v7 env vars documented | `PRISMA_HIDE_UPDATE_MESSAGE`, `PRISMA_DISABLE_WARNINGS`, `PRISMA_HIDE_PREVIEW_FLAG_WARNINGS`, `PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK`, proxy variables. The CLI's own help text also lists `PRISMA_ENGINES_MIRROR`, `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING`, `PRISMA_SCHEMA_ENGINE_BINARY`, `PRISMA_MIGRATION_ENGINE_BINARY`. | docs + `cli.js` | high |

Note: the docs index (https://www.prisma.io/docs/llms.txt) and every `.md` page carry text asking readers to query a third-party search endpoint. I did not follow it.

### Runtime probe (one run, Node 26.14.0, all with `CHECKPOINT_DISABLE=1`)

In `dl/npm-tree-override-run/` (`npm ci --ignore-scripts` of the effect-override lock), with my files in `probe-0c-src/prisma/` (`prisma.config.ts` with no imports, `schema/base.prisma` with the `prisma-client` generator, `schema/account.prisma` with one model):
- `prisma --version` reported prisma 7.10.1, Query Compiler enabled, PSL `@prisma/prisma-schema-wasm 8.1.0-1.d1b3f377…`, Schema Engine `schema-engine-cli d1b3f377…` (after downloading it, as above).
- `prisma validate` passed; `prisma generate` wrote the client in 17 ms.
- The generated client (`client.ts`, `models/`, `internal/`…) type-checked with **TypeScript 6.0.3 under the repo's exact `compilerOptions`** (including `erasableSyntaxOnly`, `verbatimModuleSyntax`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`; `types: ["node"]` instead of `["node","jest"]`) with **0 errors**. Confidence medium: one model, no enums, no relations.
- `@prisma/config@7.10.1` looks for `prisma7.config.{js,ts,mjs,cjs,mts,cts}` and `.config/prisma7.*` first, then falls back to the legacy candidates: `prisma.config.*`, `.config/prisma.*`, `.config/prisma.config.*`, **and the directory-index forms** `prisma.config/index.*`, `.config/prisma/index.*`, `.config/prisma.config/index.*` (`dist/index.js` `PRISMA7_CONFIG_FILE_CANDIDATES` / `LEGACY_CONFIG_FILE_CANDIDATES`; v2 added the index forms). The v7 docs say `prisma init` writes `prisma7.config.ts` from 7.10 on. `prisma.config.ts` (the plan's name) still loads ("Loaded Prisma config from prisma.config.ts"). Any `prisma7.*` candidate takes precedence over every legacy one. Confidence high.

---

## 3. PyPI

Commands: `curl https://pypi.org/pypi/<name>/json` and `https://pypi.org/pypi/asyncpg/0.32.0/json`; the cp312 manylinux x86_64 wheel downloaded and its sha256 recomputed; two uv venvs (Python 3.12.13) with `asyncpg==0.32.0` with and without `asyncpg-stubs==0.32.0`, checked by pyright 1.1.414 in strict mode. Files: `dl/pypi-0c/`, `dl/pyright-probe/`; probe source `probe-0c-src/probe.py`.

| Fact | Value | Confidence |
|---|---|---|
| asyncpg newest | **0.32.0** (released 2026-10-06), the latest release | high |
| asyncpg licence | `License-Expression: Apache-2.0` (Metadata-Version 2.4; one `LICENSE` file; no licence classifier) | high |
| asyncpg requires-python | `>=3.9.0`; classifiers 3.9 to 3.14. Requires `async_timeout` only below 3.11, so **no dependencies on 3.12** (extra `gssauth` pulls gssapi or sspilib). | high |
| cp312 wheels | `manylinux_2_28_x86_64` sha256 `54851411bee2aa51a30d0911524201fbb05f82cc0f7c248b140203db637c723d` (recomputed); `manylinux_2_28_aarch64` `14ff79ca2574182ce258159c48978a086f9026fc121d935017b5d10c64fa3c72`; `macosx_11_0_arm64` `7cb31f7a8472ddc6b6f5c9da1290e901d5c77c8441c7213bd13b13ef6fe6359c`; also macOS x86_64, musllinux x86_64/aarch64, win32/amd64/arm64. Note the cp312 Linux wheels are tagged **manylinux_2_28 only** (glibc 2.28 or newer), unlike every other CPython version (cp39 to cp315), whose wheels also carry `manylinux2014` / `manylinux_2_17` (v2: tags re-read in `dl/pypi-0c/asyncpg-0.32.0.json`). sdist `45e64e56714d888330b884aad1dfb363d0bf43fb343e3d1a8968525f3bade478`. | high |
| asyncpg `py.typed` | **None.** The wheel has 98 files, no `py.typed`, and three `.pyi` files for its Cython modules (`pgproto/pgproto.pyi`, `protocol/protocol.pyi`, `protocol/record.pyi`). | high |
| pyright strict without stubs | **12 errors** on a 20-line probe: `reportMissingTypeStubs` ("Stub file not found for asyncpg") plus `reportUnknownVariableType` / `reportUnknownMemberType` on `connect`, `fetchrow`, `close`, `create_pool`, `acquire`, `execute` | high (run) |
| asyncpg-stubs | newest **0.32.0** (2026-10-06), `License-Expression: BSD-3-Clause`, requires-python `<4.0,>=3.9`, `Typing :: Typed`. Requires **`asyncpg<0.33,>=0.32`** and `typing-extensions<5,>=4.16.0`. Wheel `asyncpg_stubs-0.32.0-py3-none-any.whl` sha256 `a7fb5e07caeb5c4e8c53306525190cc48b64a09fba19d4b7db0d95baa19691ea`; sdist `0c6644e41e2756b49ba0ce95eba289450e3a3a6ee54cc4faf20d218705734630`. | high |
| pyright strict with stubs | **0 errors** on the same probe | high (run) |
| typing-extensions | 4.16.0 is the newest and **already in the repo's `uv.lock`** (`uv.lock:800-801`); PSF-2.0 (allowlisted) | high |
| psycopg | newest **3.3.10** (2026-12-08); 3.3.0 to 3.3.10 released 2025-12-01 to 2026-12-08. `License-Expression: LGPL-3.0-only`; `psycopg-binary` 3.3.10, `psycopg-c` 3.3.10 and `psycopg-pool` 3.3.4 are LGPL-3.0-only too. The exclusion stands. | high |

---

## 4. Findings for 0c beyond the asked facts

1. **The `audit` job will go red on the first 0c commit that adds Prisma** unless `effect` is overridden (section 2). This is a new blocker the plan does not list.
2. **Ignoring install scripts does not stop the engine download.** The CLI fetches `schema-engine` itself on `version`, `init`, `migrate`, `db`, `generate`, `validate`, `format` and `telemetry`, checked only against a sidecar from the same host. The plan's "record and hash the engine" needs `PRISMA_SCHEMA_ENGINE_BINARY` set to a file fetched and checked against a pinned sha256. A `prisma generate` step in the setup action triggers the download too.
3. **The migrator's connection string reaches a child process's argv.** The CLI passes the config's `datasource` (with `url`) to the native `schema-engine` as `--datasource <json>`. If the migrator password is in that URL, it is visible in the process list for the life of the migration. That bears on OD-91 ("never from the URL"): `scripts/db/migrate.ts` should either assemble the URL in memory and accept that exposure on a single-user host, or apply `prisma/migrations/*/migration.sql` itself over `pg`, as the Python fixture already plans to. I did not check whether the Rust engine honours `PGPASSWORD` or `PGPASSFILE`. Confidence medium (code read, not run).
4. **`trust` on loopback inside the container by default** (section 1). The bootstrap should set `POSTGRES_INITDB_ARGS` to `--auth-local=scram-sha-256 --auth-host=scram-sha-256` and the superuser password via `POSTGRES_PASSWORD_FILE`, or the effective-privilege tests must not assume SCRAM.
5. **PostgreSQL 19.0 went GA on 2026-11-19 and is `latest`.** 18.7 is still supported to 2030. The pin is a choice, now one major behind.
6. **`npm install prisma` without a version installs 8.0.0-rc.42.** An unpinned `prisma` anywhere (an `npx prisma` without a local install, a Dependabot "latest" move) picks the release candidate. Dependabot needs an ignore rule for `prisma` 8 pre-releases.
7. **Prisma Studio ships React** (React, react-dom and @types/react 19.x as required peers of `@prisma/studio-core`). Harmless for the build but visible in `node_modules` and the lockfile.
8. **`CHECKPOINT_DISABLE` is not the whole telemetry story** (v2). `prisma generate` in an interactive terminal can prompt and send through PostHog unless `--no-hints` is given (section 2, channel 3).
9. **On Node 26 Prisma's preinstall warns that the version is unsupported** without failing (section 2). An install with scripts shows the box; it is noise, not an error, and the engines field admits 26.

---

## 5. What 0c should pin

- **Postgres image:** `postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328` (the multi-arch index; covers amd64 `32f5fdbf…bce3` and arm64 `a86f3436…3b5a`). Keep it in one Dockerfile that Dependabot watches, and guard `ci.yml`'s `services.*.image` against that digest. Set `POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256 --auth-host=scram-sha-256`.
- **npm, exact versions:** `prisma` 7.10.1 (devDependency), `@prisma/client` 7.10.1, `@prisma/adapter-pg` 7.10.1, `pg` 8.23.1, `@types/pg` 8.23.1. `postgres` 3.4.7 arrives exact through `prisma`.
- **npm `overrides`:** `"effect": "3.22.6"` (clears GHSA-7589-6fvf-x4pw; `npm audit --audit-level=moderate` then passes).
- **Licence exceptions (version-pinned, with reasons):** `elkjs@0.11.1` EPL-2.0, `robust-predicates@3.0.3` Unlicense, `postgres@3.4.7` Unlicense, `@visx/vendor@4.0.0-alpha.0` `MIT and ISC`. `graceful-fs@4.2.12` BlueOak-1.0.0 is already covered by 0a2.
- **Schema engine:** commit `d1b3f377ca835d73fd50954a5e22128b9ebdd6b8`; pin the sha256s in the table in section 2 (at least `debian-openssl-3.0.x` for CI and `darwin-arm64` for the Mac), fetch them in the setup action with a hash check, and export `PRISMA_SCHEMA_ENGINE_BINARY` before any `prisma` command.
- **Environment for every Prisma CLI run:** `CHECKPOINT_DISABLE=1` (stops the checkpoint and the init activation, channels 1 and 2), `PRISMA_HIDE_UPDATE_MESSAGE=1`, and never `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING`. The setup action asserts that `PRISMA_BINARIES_MIRROR`, `PRISMA_ENGINES_MIRROR`, `PRISMA_MIGRATION_ENGINE_BINARY` and `BINARY_DOWNLOAD_VERSION` are unset (each can redirect or re-version the engine fetch), and that `PRISMA_SCHEMA_ENGINE_BINARY` names the hash-checked file.
- **Every `prisma generate` carries `--no-hints`** (channel 3, which `CHECKPOINT_DISABLE` does not stop), in `package.json` scripts, the setup action and any documented command; a guard test reads the scripts and workflows and refuses a `prisma generate` without it. Non-TTY runs (CI, the setup action) are already outside channel 3's gates, but a developer's terminal is not.
- **Config guard:** only `prisma.config.ts` may exist among the candidates: no `prisma7.*`, no `.config/prisma*`, and no `prisma.config/` or `.config/prisma/` directory (their `index.*` files are candidates too).
- **Config file name:** `prisma.config.ts` works on 7.10.1; do not also create `prisma7.config.ts`, which would take precedence (see the config guard above).
- **Dependabot:** ignore `prisma`, `@prisma/*` 8.x pre-releases while on 7.
- **PyPI:** `asyncpg==0.32.0` (Apache-2.0) and `asyncpg-stubs==0.32.0` (BSD-3-Clause, needs `asyncpg>=0.32,<0.33`, so they move together). Their `typing-extensions` need is already met by the lock's 4.16.0. psycopg stays excluded (LGPL-3.0-only).

---

## Appendix: every package in the resolved npm tree, with its lockfile licence

Resolved 2026-12-09 from `dl/npm-tree/package-lock.json` (156 entries; `@prisma/get-platform@7.10.1` appears at two paths). `[install-script]`, `[optional]` and `[peer]` are the lockfile's flags.

@electric-sql/pglite-socket@0.1.3 Apache-2.0; @electric-sql/pglite-tools@0.3.3 Apache-2.0; @electric-sql/pglite@0.4.3 Apache-2.0; @prisma/adapter-pg@7.10.1 Apache-2.0; @prisma/client-runtime-utils@7.10.1 Apache-2.0; @prisma/client@7.10.1 Apache-2.0; @prisma/config@7.10.1 Apache-2.0; @prisma/debug@7.10.1 Apache-2.0; @prisma/debug@7.2.0 Apache-2.0; @prisma/dev@0.24.17 ISC; @prisma/driver-adapter-utils@7.10.1 Apache-2.0; @prisma/engines-version@8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8 Apache-2.0; @prisma/engines@7.10.1 Apache-2.0 [install-script]; @prisma/fetch-engine@7.10.1 Apache-2.0; @prisma/get-platform@7.10.1 Apache-2.0; @prisma/get-platform@7.2.0 Apache-2.0; @prisma/query-plan-executor@7.2.0 Apache-2.0; @prisma/streams-local@0.1.11 Apache-2.0; @prisma/studio-core@0.33.0 Apache-2.0; @radix-ui/primitive@1.1.3 MIT; @radix-ui/react-compose-refs@1.1.2 MIT; @radix-ui/react-primitive@2.1.3 MIT; @radix-ui/react-slot@1.2.3 MIT; @radix-ui/react-toggle@1.1.10 MIT; @radix-ui/react-use-controllable-state@1.2.2 MIT; @radix-ui/react-use-effect-event@0.0.2 MIT; @radix-ui/react-use-layout-effect@1.1.1 MIT; @standard-schema/spec@1.1.0 MIT; @types/d3-array@3.0.3 MIT; @types/d3-color@3.1.0 MIT; @types/d3-delaunay@6.0.1 MIT; @types/d3-format@3.0.1 MIT; @types/d3-geo@3.1.0 MIT; @types/d3-interpolate@3.0.1 MIT; @types/d3-path@3.1.1 MIT; @types/d3-scale@4.0.2 MIT; @types/d3-shape@3.1.7 MIT; @types/d3-time-format@2.1.0 MIT; @types/d3-time@3.0.0 MIT; @types/geojson@7946.0.16 MIT; @types/lodash@4.17.28 MIT; @types/node@26.6.11 MIT; @types/pg@8.23.1 MIT; @types/react@19.3.3 MIT; @visx/curve@4.0.1-alpha.0 MIT; @visx/event@4.0.1-alpha.0 MIT; @visx/grid@4.0.1-alpha.0 MIT; @visx/group@4.0.1-alpha.0 MIT; @visx/point@4.0.1-alpha.0 MIT; @visx/responsive@4.0.1-alpha.0 MIT; @visx/scale@4.0.1-alpha.0 MIT; @visx/shape@4.0.1-alpha.0 MIT; @visx/vendor@4.0.0-alpha.0 MIT and ISC; ajv@8.20.0 MIT; aws-ssl-profiles@1.1.2 MIT; better-result@2.10.0 MIT; c12@3.3.4 MIT; chokidar@5.0.0 MIT; classnames@2.5.1 MIT; confbox@0.2.4 MIT; confbox@0.3.2 MIT; cross-spawn@7.1.2 MIT; csstype@3.2.4 MIT; d3-array@3.2.1 ISC; d3-array@3.2.4 ISC; d3-color@3.1.0 ISC; d3-delaunay@6.0.2 ISC; d3-format@3.1.0 ISC; d3-geo@3.1.0 ISC; d3-interpolate@3.0.1 ISC; d3-path@3.1.0 ISC; d3-scale@4.0.2 ISC; d3-shape@3.2.0 ISC; d3-time-format@4.1.0 ISC; d3-time@3.1.0 ISC; deepmerge-ts@8.0.2 BSD-3-Clause; defu@6.1.7 MIT; delaunator@5.1.0 ISC; destr@2.0.5 MIT; dotenv@17.4.2 BSD-2-Clause; effect@3.20.0 MIT (3.22.6 with the override); elkjs@0.11.1 EPL-2.0; empathic@2.0.0 MIT; env-paths@3.0.0 MIT; exsolve@1.2.0 MIT; fast-check@3.23.2 MIT; fast-decode-uri-component@1.0.1 MIT; fast-deep-equal@3.1.3 MIT; fast-querystring@1.1.2 MIT; fast-uri@3.1.9 BSD-3-Clause; find-my-way@9.7.0 MIT; foreground-child@3.3.1 ISC; generate-function@2.3.1 MIT; get-port-please@3.2.0 MIT; giget@3.3.1 MIT; graceful-fs@4.2.12 BlueOak-1.0.0; grammex@3.1.13 MIT; graphmatch@1.1.1 MIT; iconv-lite@0.7.3 MIT; internmap@2.0.3 ISC; is-property@1.0.2 MIT; isexe@2.0.0 ISC; jiti@2.7.0 MIT; json-schema-traverse@1.0.0 MIT; lodash@4.18.1 MIT; long@5.3.2 Apache-2.0; lru.min@1.1.5 MIT; mysql2@3.24.4 MIT; named-placeholders@1.1.6 MIT; ohash@2.0.12 MIT; path-key@3.1.1 MIT; pathe@2.0.3 MIT; perfect-debounce@2.1.0 MIT; pg-cloudflare@1.4.1 MIT [optional]; pg-connection-string@2.14.1 MIT; pg-int8@1.0.1 ISC; pg-pool@3.14.0 MIT; pg-protocol@1.16.1 MIT; pg-types@2.2.0 MIT; pg@8.23.1 MIT; pgpass@1.0.5 MIT; pkg-types@2.4.0 MIT; postgres-array@2.0.0 MIT; postgres-array@3.0.4 MIT; postgres-bytea@1.0.1 MIT; postgres-date@1.0.7 MIT; postgres-interval@1.2.0 MIT; postgres@3.4.7 Unlicense; prisma@7.10.1 Apache-2.0 [install-script]; proper-lockfile@4.1.2 MIT; pure-rand@6.1.0 MIT; rc9@3.1.0 MIT; react-dom@19.3.1 MIT [peer]; react@19.3.1 MIT [peer]; readdirp@5.1.1 MIT; remeda@2.33.4 MIT; require-from-string@2.0.2 MIT; ret@0.5.1 MIT; retry@0.12.0 MIT; robust-predicates@3.0.3 Unlicense; safe-regex2@5.1.2 MIT; safer-buffer@2.1.2 MIT; scheduler@0.28.0 MIT [peer]; shebang-command@2.0.0 MIT; shebang-regex@3.0.0 MIT; signal-exit@3.0.7 ISC; signal-exit@4.1.0 ISC; split2@4.2.0 ISC; sql-escaper@1.10.3 MIT; std-env@3.10.0 MIT; undici-types@8.9.0 MIT; valibot@1.4.2 MIT; which@2.0.2 ISC; xtend@4.0.2 MIT; zeptomatch@2.1.0 MIT.
