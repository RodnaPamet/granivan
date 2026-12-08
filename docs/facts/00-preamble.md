# granivan — verified facts

This file holds the facts the design rests on: brokers, market rules, data vendors,
regulation, the two model vendors, the Mac host and the desk UI stack. Every phase
file cites a fact here by id (`IB-4`, `MK-12`) instead of restating it. Decisions
(`D`, `OD`, `OA`) are in `00-decisions.md`; rules (`G`) are in `02-architecture.md`.

- **Read date:** 2026-12-08. A source read on another date says so in its row.
- **Confidence:** **high** = read in a primary source (the vendor's or regulator's own
  page, the rulebook, the code). **medium** = a primary source read indirectly (search
  snippet, a page that conflicts with another primary page, a vendor page written for a
  different product line) or a fact inferred from primary sources or from the absence of
  a statement. **low** = a community report or a single third-party measurement.
- **Binds:** the decision, rule or step the fact constrains. Step ids are the current
  ids of `05-step-index.md` (`1b`, `5H-review`, ...).
- **Unknown** means no primary source answers it. Each section ends with the unknowns
  and the step or owner action that settles them. A step that measures a fact writes it
  here with its date (`02-architecture.md` §13).
- Prices carry their read date. All times are US Eastern (ET) unless stated.
- Where two sources disagree, the row holds the verified reading and says what the
  other source claimed.

