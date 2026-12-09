#!/usr/bin/env bash
# The pre-commit secret scan. .githooks/pre-commit runs it, and `npm install` points
# git at .githooks (scripts/ci/install-git-hooks.ts, the prepare script).
#
# It scans the staged content of every added, copied, modified, renamed or
# type-changed file (git diff --cached --name-only --diff-filter=ACMRT) with the
# patterns in .secret-patterns. The work is done in scripts/ci/detect-secrets.ts,
# which uses the matcher the CI guard uses, so the hook and CI cannot disagree.
# Exit 1 refuses the commit. Without node there is no scan, so the commit is refused.
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if ! command -v node >/dev/null 2>&1; then
  echo "detect-secrets: node is not on PATH, so the secret scan cannot run and the commit is refused." >&2
  exit 1
fi
exec node "$here/ci/detect-secrets.ts"
