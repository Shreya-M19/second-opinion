# Second Opinion

*"What changed since the last scan?"* — Gemini 4 Sprints hackathon prototype, Pune.

Research demo using public, de-identified TCIA images (`NLST-New-lesion-LongCT` and `LIDC-IDRI`). Not a medical device. Not for clinical decisions.

## Quick Start (Scaffold)

1. Copy `.env.example` to `.env` (never commit `.env`).
2. Install dependencies: `make setup`
3. Generate contracts: `make contracts`
4. Run checks: `make test && make lint`
5. Start dev servers: `make dev` (`http://localhost:5173` proxies `/api` to `http://localhost:8000`)

See `docs/PROJECT_BRIEF.md`, `docs/DECISIONS.md`, and `docs/TICKETS.md`.
