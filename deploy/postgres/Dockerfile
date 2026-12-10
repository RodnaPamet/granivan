# The one pinned Postgres image (Step 0c): PostgreSQL 18.7 on Debian trixie, the
# multi-arch index digest (amd64 runners pull sha256:32f5fdbf…bce3, the arm64 host
# sha256:a86f3436…3b5a). Every Postgres service in .github/workflows must name this exact
# reference (tests/guards/postgres-image-pinned-once.test.ts). Dependabot watches this
# directory; a bump here fails that guard until the ci.yml image lines follow.
FROM --platform=linux/arm64 postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
