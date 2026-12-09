# CI-3

- Statement: The first reading of pull-request CI wall time (G50) covers 1 run, of `ci.yml` on pull request #2 (run 48194678802, 2026-12-09): p50 0m 33s, p90 0m 33s, within the 15-minute budget. One run is not a distribution; Step 0H-evidence reads a full week.
- Confidence: high
- Source: `node scripts/ci/ci-wall-time.ts --repo rodnapamet/granivan --days 7`, run from the Step 0a branch with the gh CLI token on 2026-12-09
- Measured: 2026-12-09
- Binds: 0a, 0H-evidence
