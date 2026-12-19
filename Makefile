UV ?= $(shell command -v uv 2>/dev/null || echo $(HOME)/.local/bin/uv)

.PHONY: setup dev test lint contracts check-contracts build

setup:
	cd backend && $(UV) sync --extra dev
	cd frontend && npm install

dev:
	trap 'kill 0' INT TERM EXIT; \
	(cd backend && $(UV) run uvicorn app.main:app --reload --port 8000) & \
	(cd frontend && npm run dev) & \
	wait

test:
	cd backend && $(UV) run pytest -m "not live"
	cd frontend && npm run test

lint:
	cd backend && $(UV) run ruff check app ../tests ../colab ../scripts ../datasets/scripts ../dev_harness
	cd frontend && npm run lint

contracts:
	cd backend && $(UV) run python -m app.export_openapi
	cd frontend && npx openapi-typescript ../shared/contracts/openapi.json -o ../shared/contracts/api.ts

check-contracts: contracts
	git diff --exit-code shared/contracts/
	cd frontend && npm run lint

build:
	cd frontend && npm run build
