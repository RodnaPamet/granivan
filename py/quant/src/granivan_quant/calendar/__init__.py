"""The session-table generator (Step 1g0; §17, G3).

The one place in the repository that derives trading sessions: open, close, early close,
option closes per root, expiry days and the quarterly-expiry flags (OD-101). It reads
``pandas_market_calendars`` (MIT, pinned exactly in py/quant's development group; MK-24)
through ``granivan_quant.calendar.library``, the only module that loads a calendar library,
checks the holidays and early closes against MK-17 and MK-18, adds the hand-entered PUBLIC
ex-dividend table (``py/quant/calendar/ex-dividend.json``) and writes one canonical-JSON
document, ``py/quant/calendar/session-table.json``, with its content id beside it. Every
process reads that committed file through the one reader (packages/core
``session-table.ts`` and ``granivan_core.session_table``); none imports this package.

``python -m granivan_quant.calendar check`` regenerates the table and fails on drift (the
pytest drift test runs the same function in CI); ``write --generated-at <instant>`` writes
a new version when the content changed.
"""
