# Document classes

Every document in this repository belongs to one of three classes. A document is
authoritative unless it says otherwise.

| Class | Meaning | How a document shows it |
| --- | --- | --- |
| authoritative | Every claim in it is true of the repository today. This is the default. | Nothing: no banner means authoritative. |
| living | A design that is partly built. Future tense is intentional, and what is true today is kept apart from what is planned. | The banner `> **Status: living design** — …` at the top. |
| historical | A record of a moment, for example the notes on a step as it was delivered. It is not updated when the system moves on. | Its path, or a `> **Status: historical record (YYYY-MM-DD)** — …` banner. |

## Classes by path

- `docs/implementation-notes/` is historical by path. Its files carry no banner and have
  no entry anywhere.
- The roadmap (`docs/roadmap/`), including every phase file under
  `docs/roadmap/phases/`, is living.
- The facts (`docs/facts/`) and the settled decisions (`docs/decisions/`) are
  authoritative.

There is no per-file manifest and no stored count. A document's class is read from its
path or its banner.
