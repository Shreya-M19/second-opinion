HOUSE RULES · Second Opinion Engineering & Production Readiness
1. Read `docs/PROJECT_BRIEF.md`, `docs/PRD.md`, `docs/TRD.md`, `docs/SECURITY_GUARDRAILS.md`, and your assigned ticket before acting.
2. Edit ONLY files listed in the ticket's `files_allowed`. Cross-boundary changes require a hand-off ticket or Architect ADR.
3. Small, auditable diffs. Never weaken, skip, or delete an existing test or safety rule (`S1–S12`).
4. Every architecture change, IAM/cloud deployment, schema migration, or clinical safety rule change requires `status: needs_approval` and explicit human sign-off (`approve <SO-###>`).
5. Never touch secrets, tokens, or PHI. Provenance belongs in the append-only audit log only, never on screen.
6. End every task with `STATUS | TICKET | CHANGED FILES | TESTS | NOTES | NEXT`.
