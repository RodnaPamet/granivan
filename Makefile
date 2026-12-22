# The dev stack (Step 1a2; deploy/README.md). DAY picks the recorded day to replay:
#   make dev DAY=2026-12-14   (a file deploy/dev/days/<DAY>.json)
COMPOSE := docker compose -f deploy/compose.dev.yml
DAY ?= 2026-12-14
export GRANIVAN_DEV_DAY := $(DAY)

.PHONY: dev dev-seed dev-smoke dev-down

dev:
	$(COMPOSE) up --detach --build --wait

dev-seed:
	$(COMPOSE) run --rm seed

# The smoke test, then one skeleton cycle to its sealed Proposal (Step 1c), then the replay of
# the recorded day (Step 1f: `granivan replay --day`, 100% or it fails).
dev-smoke:
	$(COMPOSE) run --rm smoke
	$(COMPOSE) run --rm cycle
	$(COMPOSE) run --rm replay

dev-down:
	$(COMPOSE) down --volumes --remove-orphans

# The paper stack (Step 1b0; deploy/README.md "The paper stack"). Run on the machine that
# holds the paper login, never in CI (G49). PAPER_CONFIG is ibkr-read-paper's configuration;
# PAPER_ENV receives the two gateway settings derived from it (no secret is written there).
PAPER_CONFIG ?= /etc/granivan/ibkr-read-paper.yaml
PAPER_ENV ?= /tmp/granivan-paper.env
PAPER_COMPOSE := docker compose -f deploy/compose.paper.yml --env-file $(PAPER_ENV)
PAPER_IN_CONTAINER := /etc/granivan/ibkr-read-paper.yaml

.PHONY: paper-up paper-check paper-read paper-orders paper-down

# Refuses unless the image digest and its cosign signature match deploy/ibgw/image.yaml.
paper-up:
	node scripts/deploy/verify-ibgw-image.ts
	uv run python -m granivan_broker_ibkr.deploy env --process ibkr-read-paper --config $(PAPER_CONFIG) > $(PAPER_ENV)
	$(PAPER_COMPOSE) up --detach ibgw-paper

# Once the gateway has logged in: the health check, on the private network, on the health
# clientId. Prints "healthy" or a refusal (GATEWAY_NOT_STARTED, GATEWAY_UNHEALTHY,
# BINDING_MISMATCH) and exits non-zero.
paper-check:
	$(PAPER_COMPOSE) run --rm --no-deps --entrypoint python ibkr-read-paper -m granivan_broker_ibkr.deploy check --process ibkr-read-paper --config $(PAPER_IN_CONTAINER)

paper-read: paper-check
	$(PAPER_COMPOSE) up --detach --no-deps ibkr-read-paper

# The order service (Step 1b2). It refuses to start (CONFIG_REFUSED) until probe (a)'s fact
# file records the combination limit's sign convention (granivan_broker_ibkr.bag.SIGN_FACT).
paper-orders: paper-check
	$(PAPER_COMPOSE) up --detach --no-deps ibkr-orders-paper

paper-down:
	$(PAPER_COMPOSE) down --remove-orphans
