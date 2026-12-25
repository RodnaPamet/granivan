# The one pinned Postgres image (Step 0c): PostgreSQL 18.7 on Debian trixie, the
# multi-arch index digest (amd64 runners pull sha256:07315615…f786, the arm64 host
# sha256:3f8da32b…dc7e). Every Postgres service in .github/workflows must name this exact
# reference (tests/guards/postgres-image-pinned-once.test.ts). Dependabot watches this
# directory; a bump here fails that guard until the ci.yml image lines follow.
FROM --platform=linux/arm64 postgres:18.7-trixie@sha256:5bf055c7e002b432aea71501b03b09c53097f68e4456a87529efb48637fae579
