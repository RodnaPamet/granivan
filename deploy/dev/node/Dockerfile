# The dev stack's Node image (Step 1a2): every TypeScript zone service (worker, executor,
# validator, validator-review, desk) and the one-shot database setup. Development only: the
# images Step 7b builds for paper and live are separate. The base is pinned by its index
# digest and built native linux/arm64 (MH-1); CI builds it on a GitHub-hosted arm64 runner.
FROM --platform=linux/arm64 node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389

ENV CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    PRISMA_SCHEMA_ENGINE_BINARY=/opt/prisma/schema-engine
WORKDIR /app

# The schema engine, hash-checked against .github/toolchain/ (no Prisma install script runs).
COPY .github/toolchain/ /tmp/toolchain/
COPY scripts/dev/fetch-schema-engine.ts /tmp/fetch-schema-engine.ts
RUN mkdir -p /opt/prisma && node /tmp/fetch-schema-engine.ts /tmp/toolchain /opt/prisma/schema-engine

# The repository and its locked dependencies, without install scripts.
COPY . .
RUN npm ci --no-audit --no-fund --ignore-scripts && npm run db:generate
