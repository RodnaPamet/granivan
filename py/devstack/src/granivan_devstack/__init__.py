"""granivan-devstack: the dev stack's own services (Step 1a2). Development only.

- ``replay_clock_service``: the replayed trading day every service of the stack reads.
- ``model_fixtures``: the fake Claude and the fake Jev, which answer only from recorded
  fixture files and refuse any request they have no fixture for.
- ``day``: the recorded day file (calendar, chain slices, quotes, account).
- ``seed``: loads one recorded day into the fake brokers.
- ``smoke``: the stack's smoke test, run on its internal network.

Nothing here runs in paper or live: no registry process imports it, and its image is the
dev stack's only (deploy/dev/).
"""

PACKAGE_NAME = "granivan-devstack"
