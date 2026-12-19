# Multi-stage Cloud Run build for Second Opinion (serves SPA at / and API at /api)
# Stage 1: Build frontend static bundle
FROM node:20-slim AS frontend-builder
WORKDIR /build

COPY shared/contracts ./shared/contracts
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci

COPY frontend ./frontend

ARG VITE_DEMO_MODE=true
ARG VITE_SHOW_POWERED_BY=true
ARG VITE_FIREBASE_API_KEY=""
ARG VITE_FIREBASE_AUTH_DOMAIN=""
ARG VITE_FIREBASE_PROJECT_ID=""

ENV VITE_API_MODE=live \
    VITE_DEMO_MODE=${VITE_DEMO_MODE} \
    VITE_SHOW_POWERED_BY=${VITE_SHOW_POWERED_BY} \
    VITE_FIREBASE_API_KEY=${VITE_FIREBASE_API_KEY} \
    VITE_FIREBASE_AUTH_DOMAIN=${VITE_FIREBASE_AUTH_DOMAIN} \
    VITE_FIREBASE_PROJECT_ID=${VITE_FIREBASE_PROJECT_ID}

RUN cd frontend && npm run build

# Stage 2: Python 3.12 FastAPI runtime with uv (non-root user)
FROM python:3.12-slim AS runtime
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

RUN useradd --create-home --uid 10001 appuser
WORKDIR /app

COPY backend/pyproject.toml backend/uv.lock ./backend/
RUN cd backend && uv sync --frozen --no-dev

COPY backend/app ./backend/app
COPY --from=frontend-builder /build/frontend/dist ./frontend/dist

RUN mkdir -p /app/backend/data && chown -R appuser:appuser /app
USER appuser

ENV PORT=8080 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/backend/.venv/bin:${PATH}"

WORKDIR /app/backend
EXPOSE 8080

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
