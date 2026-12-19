# Architecture & Scope Decisions

| date | decision | reason |
|---|---|---|
| 2026-12-19 | Skip optional H0 dev harness | Solo developer starting 19 Dec 12:46 IST; save ~60-90 min for core MVP and Cloud Run deployment before 20 Dec 18:00 IST freeze. |
| 2026-12-19 | Ship Gemini-first through P7 Cloud Run; gate P5 Colab MedGemma at Sun 15:00 IST | Guarantees a working live HTTPS demo before taking on Colab T4 LiteRT-LM risk; no silent provider fallback. |
| 2026-12-19 | Follow P1 functional spec styled with mockup dark polish | Preserves P1 Playwright acceptance tests (linked slider, bottom Save/Preview/Download footer, collapsible rail). |
| 2026-12-19 | Keep prior_report null unless a real prior report exists | Follows strict D1 safety rule; report_reader.md tested with unit fixtures unless a verified prior report exists. |
| 2026-12-19 | Use OpenAPI 3.1 exported from FastAPI with openapi-typescript | Single source of truth for backend Pydantic v2 and frontend TypeScript contracts under shared/contracts/. |
| 2026-12-19 | Align pitch deck claims (MedASR, 5->8 mm growth, two priors) to actual live build and TCIA data | Protects technical credibility under judge scrutiny; zero fabricated measurements or live-feature claims. |
| 2026-12-19 | Omit literal word "Gemini" from About footer ("Built in Pune · Research prototype") | Enforces Brief §9 strict zero-match forbidden-word rule across every screen including /about. |
| 2026-12-19 | Pin google-adk 2.17.1 SequentialAgent, ParallelAgent, and LoopAgent via InMemoryRunner | Uses verified ADK 2.17.1 workflow primitives with custom BaseAgent sub-agents and asyncio Future pause/resume for needs_choice. |
| 2026-12-19 | Honor explicit tcia_date_clamped flag on LIDC-IDRI-0004 (DEMO-MX-01) without relabeling dates | TCIA anonymized both CR and CT StudyDate to 2000-01-01; preserves original dates while allowing xr_ct pairing on user-confirmed LIDC-IDRI-0004. |
