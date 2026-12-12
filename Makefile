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

dev-smoke:
	$(COMPOSE) run --rm smoke

dev-down:
	$(COMPOSE) down --volumes --remove-orphans
