# Settled decisions

When the owner settles an open decision (an `OD-` row of
[`../roadmap/00-decisions.md`](../roadmap/00-decisions.md)), its answer is written here,
one file per decision, and the register row points at the file.

## The rule

1. The answer goes in `docs/decisions/<OD-id>.md`, for example `docs/decisions/OD-48.md`.
   The file holds:
   - **Question**: the decision's question, as the register row asks it.
   - **Answer**: what was decided, in the owner's terms.
   - **Decided by**: the role that decided (the owner, or a ruling recorded in the
     register). Never a person's name or address.
   - **Date**: the date it was decided.
   - **D id**: the `D` id issued for it, if one was.
   - **Binds**: the step ids the answer binds.
2. The decision's row in `00-decisions.md` reads "settled, see file", with a link to the
   file. The row is not deleted, so every citation of the `OD-` id still resolves.
3. A settled file is not edited afterwards. A later change is a new decision with its
   own id that names the one it replaces.

## Rows that keep their form

The rule applies to decisions settled from Step 0-pre on. Two decisions were settled
before it, and their rows stay as they are:

- OD-43 was decided as D45.
- OD-62 was decided by ruling.

`scripts/roadmap/check-ids.mjs` reads this folder, so an id cited here must resolve like
any other.
