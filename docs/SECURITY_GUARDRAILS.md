# Security, Privacy & Clinical Guardrails · Second Opinion

This document specifies the enforced guardrails in the current codebase (`S1–S12`) and the mandatory controls required before connecting Second Opinion to real hospital infrastructure.

---

## 1. Enforced Codebase Guardrails (`S1–S12`)

| ID | Threat / Failure Mode | Active Control in Repo | Automated Verification |
|---|---|---|---|
| **S1** | API key or private key leak in repo or JS bundle | `.gitignore` blocks `.env*`/`*.pem`; secrets injected via env / Secret Manager only | `tests/guardrails/test_no_secrets.py` + `tests/integration/test_full_stack_p6.py` |
| **S2** | Unauthenticated access to scan slices, runs, or reports | `Depends(require_session)` on every `/api` router except `/api/health` & `POST /api/session` | `tests/integration/test_api_p2.py` (verifies `401` across all 14 protected routes) |
| **S3** | Abuse, DoS, or oversized payload attacks | `10` runs/hr & `30` asks/hr per user; `question <= 200`, `edited_text <= 300`, `audio <= 1 MB` & `<= 15 s` | `tests/unit/test_voice_p4.py` + `app/api/limits.py` |
| **S4** | Evaluation ground truth or caliper fixtures leaked to client | `CaseStore.to_public_case()` strips `ground_truth` & `demo_annotations` | `tests/integration/test_api_p2.py` |
| **S5** | Model/infrastructure jargon (`Gemini`, `MedGemma`, `LLM`, `confidence`, etc.) shown to clinician | Centralized copy + `_sanitize_screen_text` + strict whole-word regex scan across DOM & PDF | `frontend/src/test/App.test.tsx` + `tests/e2e/workspace.spec.ts` |
| **S6** | Unapproved, rejected, or held-back AI text entering clinical report | `canSaveReview` UI lock + backend `submit_review` completeness check + `409` duplicate lock + PDF exclusion | `tests/integration/test_api_p2.py` + `frontend/src/test/App.test.tsx` |
| **S7** | Silent fallback to another model or mock inference in production | `create_app()` refuses `mock` without `ALLOW_MOCK_INFERENCE=true`; `MedGemmaQueueProvider` fails closed (`analysis_unavailable`) | `tests/unit/test_medgemma_queue.py` (Gemini spy assertion) |
| **S8** | Stack traces or internal paths leaked in HTTP errors | Global exception handlers map all errors to `{ "message_key": ... }` | `app/main.py` + `tests/integration/test_api_p2.py` |
| **S9** | Stored/reflected XSS from LLM or report text | Pure React text nodes (zero `dangerouslySetInnerHTML`); JSON API responses | `tsc --noEmit` + code review |
| **S10** | Prompt injection inside prior radiology reports or user questions | `<report>` / `<question>` data delimiters + `_safety.md` + post-LLM deterministic `verify_finding` & diagnostic-word scrubber | `tests/guardrails/test_agent_guardrails.py` |
| **S11** | Public storage buckets, broad IAM, or permissive CORS | Uniform bucket access + public-access prevention (`deploy/bucket_setup.sh`); single-bucket SA; same-origin prod CORS | `deploy/bucket_setup.sh` + `deploy/deploy.sh` |
| **S12** | Session hijacking or cross-site request forgery (CSRF) | HMAC-SHA256 `HttpOnly`, `Secure` (prod), `SameSite=Strict` 8 h cookie + mandatory `X-Requested-With: SecondOpinion` on POST/DELETE | `tests/integration/test_api_p2.py` |

---

## 2. Production Hospital Security Requirements (HIPAA / DPDP Act)

1. **Zero-PHI Telemetry & De-Identification Gate:**
   - Strip all 18 HIPAA identifiers (DICOM Basic Application Level Confidentiality Profile) at the hospital edge gateway if cloud-hosted, or run entirely inside a HIPAA BAA / VPC Service Controls perimeter in `asia-south1`.
   - Never write pixel data, report text, or patient identifiers to application stdout/Cloud Logging; log opaque `run_id`, `prompt_version`, token counts, and latency only.
2. **Encryption & Key Management:**
   - Enforce TLS 1.3 in transit and **Customer-Managed Encryption Keys (CMEK)** via Cloud KMS on Cloud SQL, Cloud Storage buckets, and Vertex AI endpoints.
3. **Immutable Audit Trail:**
   - Stream `audit` events (session creation, study access, AI draft generation, reviewer accept/edit/reject decisions, report export) to a WORM-locked Cloud Storage bucket / Cloud Audit Logs with tamper-evident hashes.
4. **Container & Supply-Chain Hardening:**
   - Non-root container user (`uid 10001`), pinned lockfiles (`uv.lock`, `package-lock.json`), Artifact Registry vulnerability scanning, and Cloud Armor WAF rate limiting in front of Cloud Run.
