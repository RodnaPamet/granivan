# CI-9

- Statement: With Step 0e's tests (210 Jest files, 3642 tests, among them ten spawned process mains: four live refusals, five paper starts and one with its sealer killed, plus the four mains of the start-sequence guard), the `test-ts` job on the pull request's CI run took 3 min 00 s on `ubuntu-24.04` (22:16:00Z to 22:19:00Z, 2026-12-10). The Jest step took 146 s (Jest reported 144.3 s); the new step that prepares `/run/secrets` with sudo took under 1 s. Step 0d's `test-ts` took 2 min 43 s on its pull request (171 files then), so 0e adds about 17 s to the job, inside the spec's estimate of 15 to 30 s and far inside G50's 15-minute bound. Locally (Postgres 18.7 in Docker) the whole Jest run took 80-131 s.
- Confidence: high
- Source: GitHub Actions job 149559804508 (run 48660501857) of pull request #22, its step timings and log; the Step 0d pull request's `test-ts` check run; local runs in the Step 0e session
- Measured: 2026-12-10
- Binds: 0e
