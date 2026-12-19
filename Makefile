.PHONY: setup dev test lint contracts build

setup:
	cd backend && uv sync --extra dev
	cd frontend && npm install

dev:
	trap 'kill 0' INT TERM EXIT; \
	(cd backend && uv run uvicorn app.main:app --reload --port 8000) & \
	(cd frontend && npm run dev) & \
	wait

test:
	cd backend && uv run pytest -m "not live"
	cd frontend && npm run test

lint:
	cd backend && uv run ruff check app ../tests
	cd frontend && npm run lint

contracts:
	cd backend && uv run python -m app.export_openapi
	cd frontend && npx openapi-typescript ../shared/contracts/openapi.json -o ../shared/contracts/api.ts

build:
	cd frontend && npm run build
