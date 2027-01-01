"""granivan-broker-alpaca: alpaca-read, the market-data read service on Alpaca's free plan.

Step 1b (OD-98): the broker contract's option chain, quotes and market hours, over
alpaca-py pinned exactly, with no library retry and a deadline per call. ``endpoints``
is its whole reach; ``http.GuardedSession`` holds it; ``service`` maps Alpaca's answers
to the contract; ``main`` is the start. The probes under ``probes/`` are run by hand only.
"""

PACKAGE_NAME = "granivan-broker-alpaca"
