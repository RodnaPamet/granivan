<!--
  One step, one pull request, one session (G34). Fill the sections that apply and keep
  every heading: the change-class check (.github/workflows/change-class.yml) reads them.
  Text inside these comment markers is not read, so delete nothing you mean to say.
-->

## Step

<!-- The step id and title, as in docs/roadmap/05-step-index.md, or "not a roadmap step". -->

## What and why

<!-- One or two sentences: what this pull request changes and the reason. -->

## Change class

<!--
  Tick one (docs/roadmap/02-architecture.md §13.4). The path rule in
  scripts/ci/lib/change-class.ts may raise the class; ticking a lower one never lowers it.
-->

- [ ] Standard: no money path, no schema migration, no security boundary.
- [ ] Significant: a schema migration, a new egress path, a security boundary, a CI gate, a dependency change, or any change to the Validator, the Executor, the ticket, the journal, the ledger or a soak-frozen component (G42).
- [ ] Live-affecting: anything a live process would run. It reaches live only through a promoted manifest (G31) after the D47 dwell.

## Hardening checklist

<!--
  Copy the step's hardening list. Tick an item only beside the test or the recorded
  run that proves it; an item with no proof stays unticked (§13.5). For example:
  - [x] An unlisted dependency licence fails CI. Proof: `tests/guards/<file>.test.ts`, "<test name>".
  - [ ] The similarity scan has run once. Proof: none yet, recorded after merge.
-->

## Rollback plan

<!--
  Required for a Significant or Live-affecting change; the check fails it when empty,
  a placeholder or "N/A". How to undo this change, and what a revert leaves behind: a
  migration, stored data, a rotated key, a soak segment restarted (G42).
-->

## Risk assessment

<!--
  Required for a Significant or Live-affecting change, on the same terms. What could go
  wrong, how it would show, and what bounds it.
-->

## Definition of done

<!-- §13.5. Tick each that applies; delete a line that does not. -->

- [ ] An implementation note in `docs/implementation-notes/<date>-<slug>.md`.
- [ ] A measured fact as a new file in `docs/facts/`, and `01-facts.md` regenerated.
- [ ] A settled or default-applied OD recorded as `docs/decisions/<OD-id>.md`.
- [ ] A new rule in the `CLAUDE.md` of the directory it binds.

## Verification

<!-- What you ran: lint, type check, both test suites, the roadmap check. -->
