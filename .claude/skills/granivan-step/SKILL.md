---
name: granivan-step
description: How to run one roadmap step of granivan, from reading its prompt to a merged pull request. Use when asked to implement, continue or review a step named by its id (0a2, 1e, 4H-review and so on).
---

# Running one step

This skill makes no rule. Each instruction below points at the rule it applies: a G rule
in `docs/roadmap/02-architecture.md` §11, or a line of the root `CLAUDE.md`. Where this
file and its source disagree, the source wins and this file is the bug: fix it in the
pull request that finds it. It was written in this repository, not vendored.

## 1. Find the step

- `docs/roadmap/05-step-index.md` gives the step's phase file and what it depends on.
  Every step it depends on must be merged first.
- The phase file in `docs/roadmap/phases/` holds the step (§13.2): Goal, Depends on,
  Change class, the prompt in a `text` block, the Hardening checklist and the Exit line.
- If `docs/plans/` has a plan for the phase, read the step's section: it lists the
  read-as-built differences already found and the reading the owner accepted for each.

## 2. Read the prompt, then read as built

- Read the prompt's "Read first" list: the architecture sections, the G rules, the facts
  and the decisions it names.
- Then read the code as built for every contract the step relies on (§13.3; root
  `CLAUDE.md`, "Read as built, and stop on a difference").
- If a contract differs from what the prompt assumes, stop. Report each difference as
  three parts: the prompt assumes / as built / what you propose. Do not build on the
  assumption. A difference the plan already records is settled by its reading.

## 3. Build it as one pull request

- One step, one branch, one pull request (G34). Steps may run in turn in one session (OD-95).
- The rules to follow are the root `CLAUDE.md` index and the `CLAUDE.md` of every
  directory you change. A rule the step adds goes in the `CLAUDE.md` of the directory it
  binds (§13.5).
- A structural rule is a lint rule or a guard named for its invariant (G35), and each
  ships a test that fails when the behaviour regresses (G36): plant the failure, watch
  the test turn red, restore.
- Pin every dependency exactly, and treat a new one as a decision (G33).

## 4. Check

- Run every command under "Commands" in the root `CLAUDE.md`, not only the ones you
  think the change touches.
- A failing test is a failure whether or not it was red before: find its cause.

## 5. Done

The Definition of done is §13.5:

- one branch, one pull request, green, merged;
- the hardening checklist in the body, each item ticked only beside the test or the
  recorded run that proves it;
- an implementation note in `docs/implementation-notes/<date>-<slug>.md`;
- a measured fact as a new file in `docs/facts/`; a settled decision as
  `docs/decisions/<OD-id>.md`.

Open the pull request from `.github/PULL_REQUEST_TEMPLATE.md`. A Significant change
carries a rollback plan and a risk assessment (§13.4; root `CLAUDE.md`, "A Significant
change carries a rollback plan and a risk assessment"). Merge when it is green as the
root `CLAUDE.md` defines green ("Merge every green pull request").

## 6. Report

List the files you changed, the tests you added, each mutation you ran by hand (what
you changed, which test failed, that you restored it), every read-as-built difference,
and anything left undone with its reason.
