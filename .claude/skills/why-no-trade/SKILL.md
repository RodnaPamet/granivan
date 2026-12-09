---
name: why-no-trade
description: How to read one cycle's records to answer why granivan did or did not trade. Use when asked why a cycle placed no order, why a proposal was refused, or why an order did not fill. The records it reads do not exist until Phase 1.
---

# Why no trade: reading one cycle

**The records this skill reads do not exist yet.** Phase 1 builds the first of them:
the Snapshot, CandidateSet and Proposal in Step 1c, the Verdict and the ticket in
Step 1d, the journal in Step 1e, the cycle's ledger records in Step 1f, trading state
in Step 1g and the ExitIntent in Step 1g2. The ApprovalRequest (Step 4h) and the
Mandate (Step 4c) come in Phase 4. Until a record's step merges there is nothing to
read. Do not invent a record, a table or a query; say that the record does not exist
yet.

This skill makes no rule. It points at the record types of
`docs/roadmap/02-architecture.md` §4 and §5 and at the G rules that make them
complete. Where this file and the architecture disagree, the architecture wins and
this file is the bug. It was written in this repository, not vendored.

## Why the answer is always in the records

A refusal and a no-trade cycle are recorded as fully as a trade (G26). Every check runs
and every failure is recorded with a stable reason code (G13, §6.3.1). So "why no
trade" is read from the records, never reconstructed from logs or guessed.

## The records, in the order a cycle writes them

Read them in this order and stop at the first that explains the outcome.

1. **Snapshot** (§4.3). Was it `decision_grade`? If not, only binding PAPER runs the
   loop, and every record carries `plumbing_only=true` (G16).
2. **CandidateSet** (§4.4). An empty set leads to a Proposal of `NO_TRADE` with
   `NO_CANDIDATE`.
3. **Proposal** (§4.5). `Selected` is a candidate or `NO_TRADE` with its reason. Compare
   the rules choice, which is always present, with each model slot's choice and its
   authority at the time. An `ABSENT` model answer is an incident, never "hold" (G22).
   `origin` says who selected the candidate.
4. **Verdict** (§4.6). Every check that ran, each with its reason code (§6.3.1) and the
   numbers it used, and the decision: `SIGN`, `ASK_OWNER` or `REFUSE`. A refusal lists
   every failing check. The broker preview decides margin (G9).
5. **ApprovalRequest** (§4.10), after `ASK_OWNER`: did the owner answer before it
   expired?
6. **Mandate** (§4.11): the standing authority the Verdict checked against.
7. **Ticket** (§4.12): what the Validator signed for the Executor.
8. **Journal entry and events** (§4.8): `SEND_ATTEMPTED`, the broker's evidence, and
   any UNKNOWN outcome, which is never retried (G6, G7, G8).
9. **Trading state** (§5.3, §5.4) and its **triggers** (§5.5): REDUCING, HALTED,
   SEND_BLOCKED or a FROZEN structure stops entries; exits continue (G11).
10. **Ledger record** (§4.13): the sealed record of the cycle, which carries the same
    `origin` as its Proposal (G25).

Exits have their own record, the **ExitIntent** (§4.7); read it when the question is
why a position was or was not closed.
