"""granivan-broker-ibkr: ibkr-read, the paper account's read service over IB Gateway.

Step 1b0 (OD-97): the broker contract's account, position, order, execution and quote
tools for the Validator, over ib_async pinned exactly, with a deadline per call, no retry
and a pacing gate. ``gateway`` holds the one connection and ``health`` checks it;
``service`` maps IBKR's answers to the contract; ``main`` is the start. ``cassette`` replays
recorded conversations in tests. The probes under ``probes/`` are run by hand only.
"""

PACKAGE_NAME = "granivan-broker-ibkr"
