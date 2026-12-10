> **Status: living design** — read-only preparation for Steps 0b2 to 0f, made on 2026-12-09 and saved here so it survives a session break. It is input to each step, never a substitute for the step's own read-as-built check: where the merged code differs, the code wins.

# Prep packs and the handoff of 2026-12-09 (updated 2026-12-10)

## Where things stand

- Merged on main: 0-pre, 0a, 0b, H1 (#9), H2 (#10, owner rulings OD-86 to OD-93), 0a2 (#11), the similarity-scan pins (#12, fact CI-4), these packs (#13, #14), and OD-94 with the last eight similarity pins (#15, fact CI-5).
- The `change-class` check is in the `main` ruleset. The similarity scan has read all 27 sources (runs 48414103242 and 48577299989), 0 hits, and every source is now pinned, so its weekly run can pass.
- Next on the critical path: **0b2 → 0c → 0d → 0e → 0f → 0H-review → 0H-evidence** (plan `docs/plans/phase-0-plan.md` §2). 0c2 can run beside 0d, and 0d2 beside 0e and 0f.

## The packs

- `0b2-0c/`: the 0b2 design spec, the 0c registry facts (Postgres 18.7 digest, Prisma 7.10.1, asyncpg 0.32.0), draft facts MK-27 and MK-28, the OCC notes, and draft vector files for `evals/money/` and `evals/display/`. Its `README.md` lists every check made. The generators (`ref/`) and checkers stayed in the session scratchpad; the vector JSON is complete without them.
- `0c-0f/`: design specs for 0c, 0c2, 0d, 0d2, 0e and 0f, and registry facts for 0c2 to 0f. Final state of the run (it stopped on the weekly usage limit on 2026-12-09): the 0c (21 findings), 0c2 (22), 0d (23) and 0d2 (18) specs were each checked by an adversarial reviewer and revised, and each ends with the findings it rejected and why. The 0e and 0f specs were checked, but their revision was cut off, so they may be partly revised. The work the usage limit cut off was finished by hand on 2026-12-10: the 0e revision (all 18 findings, two rejected in part, its §9), the check that the 0f revision had in fact completed (all 27 findings, its §9), the cross-step seam check (`0c-0f/seam-check.md`, one real seam fixed in 0d and 0e: the `database_binding` read grant), and draft ledger vectors (`0c-0f/vectors/`, checked in Python, Node and PostgreSQL 16). The owner settled 0c's migration-runner question on 2026-12-10 as OD-94: the runner.
- In these copies the dated deferral marker is written as "(deferral marker)", so the repository's deferral guard does not read the specs as deferrals. Write the real marker when a step adopts a deferral.

## Owner answers recorded for the packs (2026-12-09)

- MK-27 (OCC option symbol): accept the four agreeing non-OCC sources; confidence high, with the Statement saying OCC's own text was not read.
- Display readings A1, A4 and A9 of architecture §9.5: accepted as written; the display vectors stay as they are.

## Resuming after a break

1. Start a fresh session on the branch, read this file and the plan.
2. Begin Step 0b2 with its prompt and `0b2-0c/0b2-spec.md`; commit MK-27 and MK-28 to `docs/facts/` first.
3. Steps 0c to 0f start from their specs in `0c-0f/`, read with `seam-check.md`. Step 0d checks its generated `evals/ledger/` vectors against the drafts in `0c-0f/vectors/`. No owner question is open for these steps.
