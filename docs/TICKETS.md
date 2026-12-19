# Tickets · Second Opinion

| id | title | owner | status | priority | acceptance |
|---|---|---|---|---|---|
| SO-001 | Lock pre-flight decisions, GCP budget, Firebase, AI Studio key, CLIs | human | in_progress | P0 | Budget alert live; tools ready |
| SO-002 | Monorepo layout, frontend & backend scaffold, Makefile, gitignore, secret test | backend | in_progress | P0 | make setup, test, lint pass |
| SO-003 | Canonical Pydantic v2 schemas, config, .env.example, OpenAPI + api.ts | backend | in_progress | P0 | api.ts has all schemas; /api/health returns ok via proxy |
| SO-004 | Download NLST-New-lesion-LongCT and LIDC-IDRI subjects to datasets/raw/ | human | open | P0 | Raw DICOMs on disk outside git |
| SO-005 | Run inspect_raw.py, prepare_case.py, annotations, upload_cases.sh | data | open | P0 | test_datasets.py green; valid dates & patient keys |
| SO-006 | Build mocked Login, Workspace, About UI shell | frontend | open | P0 | Viewer >=60% width at 1440x900; screenshots saved |
| SO-007 | Build review cards, Save gate, preview modal, jsPDF export, a11y + copy scan | frontend | open | P0 | Playwright e2e green; PDF excludes rejected/held-back |
| SO-008 | Build case_store, cookie auth + CSRF, rate limits, SQLite append-only audit | backend | open | P0 | 401/403 tests pass; audit UPDATE/DELETE blocked |
| SO-009 | Build studies, slab preprocess, measure tool, rules, guard, SSE engine | backend | open | P0 | SSE replay, needs_choice, 409 double-save, xr_ct tests pass |
| SO-010 | Save §5.2 prompts, ADK graph (max 8 steps), needs_choice pause | backend | open | P0 | Recorded-fixture tests pass; no fallback |
| SO-011 | Build GeminiImagingProvider, Verifier retry/withhold, Drafter, /api/ask | backend | open | P0 | pytest -m live passes on DEMO-CT-01 |
| SO-012 | Wire live.ts + firebase.ts, resolve CONTRACT_REQUESTS.md | integration | open | P0 | Full Step 1-4 flow works on live API locally |
| SO-013 | Add make check-contracts, CI + live E2E, failure-mode test | integration | open | P0 | Contracts clean; E2E suites pass |
| SO-014 | Prepare Dockerfile, .dockerignore, bucket_setup, deploy, smoke, ROLLBACK | cloud | open | P0 | Scripts reviewed and approved by human |
| SO-015 | Deploy Cloud Run (asia-south1), Firebase domain, live smoke test | cloud | open | P0 | /api/health ok; unauth /api/cases 401; smoke passes |
| SO-016 | Build /api/voice/transcribe and browser 16 kHz WAV recorder | integration | open | P1 | Transcript fills Ask input without auto-submit |
| SO-017 | Build /api/runs/{id}/speak and browser playback with fallback | integration | open | P1 | 503 fallback works; 0 forbidden words |
| SO-018 | Build medgemma_queue.py GCS adapter and check_worker.py | ml | open | P2 | Stale heartbeat fails without calling Gemini |
| SO-019 | Build colab/worker.py and medgemma_worker.ipynb (Gate G5 Sun 15:00) | ml | open | P2 | Atomic claim test + live T4 <90s or abort |
| SO-020 | Redeploy Cloud Run RC with final env flags | cloud | open | P0 | Live HTTPS build locked for freeze |
| SO-021 | Sync 3-slide Deck, 1-page Concept PDF, DEMO_SCRIPT.md to live build | human | open | P0 | Zero unsupported claims |
| SO-022 | Run S1-S12 security review, forbidden-word scan, negative test matrix | qa | open | P0 | 0 forbidden words; all negative tests green |
| SO-023 | Run run_eval.py, write EVAL_REPORT.md and README.md | qa | open | P0 | Descriptive metrics + TCIA citations documented |
| SO-024 | Write REHEARSAL.md, 3 timed 90-sec rehearsals, backup MP4 | human | open | P0 | 3 clean runs <=90s; MP4 verified |
| SO-025 | Tag v1.0.0, finalize SUBMISSION.md, submit and verify in incognito | human | open | P0 | Receipt confirmed before 23:59 IST |
