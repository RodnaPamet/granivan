# CI-17

- Statement: The `dev-stack` job of `ci.yml` (Step 1a2), on GitHub's hosted `ubuntu-24.04-arm` runner, built the dev stack's two native linux/arm64 images, brought the whole stack up healthy, seeded it and passed its smoke test in 52 s of job time (step "make dev" to "make dev-down"). The pull request's whole CI run took 3m 38s from start to last job, with `test-ts` (208 s) the longest job, so the new job does not lengthen the run and stays inside G50's 15 minutes. Confidence is medium: one run, with no image layer cached from an earlier run.
- Confidence: medium
- Source: pull request #33, head 58927b7, CI run https://github.com/RodnaPamet/granivan/actions/runs/48972774704 (check-run start and end times read through the GitHub API on 2026-12-12; the job log shows every service healthy and the five smoke steps ok).
- Measured: 2026-12-12
- Binds: 1a2, 7H-evidence
