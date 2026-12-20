# PoC Production-Readiness Assessment & Execution Plan · Second Opinion

## 1. Executive Verdict: Is This Pipeline Ready for a PoC?

**YES — Ready for a De-Identified Research / Clinical Feedback PoC today; NOT YET ready for live patient-identifiable hospital PACS traffic without completing Phase 1 & Phase 2 below.**

| Dimension | Current PoC Status | Clinical Hospital Pilot Requirement |
|---|---|---|
| **End-to-End UX & Workflow** | **Ready** — Light clinical PACS viewer, top Patient Context Banner, live DICOM/ZIP/image upload, linked scroll/zoom/pan/window/invert, voice Q&A, PDF report | HL7 / DICOM SR dictation export into PowerScribe / RIS |
| **Safety & Review Gate** | **Ready** — Mandatory human Accept/Edit/Reject gate, deterministic `mm` calipers, `xr_ct` qualitative-only rule, zero diagnostic words, explicit `Held back` drawer | Multi-reader clinical validation (`n >= 100` paired thoracic cases) |
| **Sample & Upload Ingestion** | **Ready** — 8 TCIA cases (4 NLST CT-CT + 4 LIDC XR-CT) + live `.dcm`/`.zip`/image upload with header stripping, z-sorting, and cross-patient mismatch blocking | Asynchronous background worker + DICOMweb (`WADO-RS`/`QIDO-RS`) + 3D spatial registration |
| **Imaging Inference** | **Ready for PoC** — Async Gemini multimodal (`~9.5–11s`) + optional MedGemma 2 Colab worker | Dedicated HIPAA/BAA Vertex AI or private L4 GPU endpoint (no consumer Colab queue) |
| **State & Audit Persistence** | **Single-Node Ready** — SQLite WAL + append-only `audit` triggers + in-process SSE | Cloud SQL PostgreSQL (`pgAudit`) + Redis/PubSub SSE fanout across multi-instance replicas |
| **Auth & Security** | **PoC Ready** — Signed `HttpOnly` `SameSite=Strict` cookie, CSRF header, rate limits, Firebase SSO option | Hospital OIDC/SAML SSO + MFA + RBAC + HIPAA BAA / India DPDP compliance |

---

## 2. Exact Technical Gaps Identified in Current Pipeline

1. **2D Axial Slab Sampling vs. 3D Volumetric Registration (`backend/app/agents/graph.py`):**
   - Today, CT series are compressed into up to 24 axial 10 mm MIP slabs (`512x512` JPEG) and aligned by nearest DICOM `ImagePositionPatient[2]` (`nearest_z`). If a patient inspires more deeply on follow-up CT, lung bases shift by 1–3 cm, so `nearest_z` can misalign lower-lobe slices, and sub-5 mm nodules can be attenuated by 512 px JPEG downsampling.
2. **Calipers Require Explicit Endpoints (`backend/app/tools/measure.py`):**
   - `measure_pair` computes exact `PixelSpacing` millimeter distances when lesion endpoints exist, rather than hallucinating sizes from an LLM. However, automated 2D/3D nodule contour segmentation (e.g., MONAI / LungMask / RECIST longest-diameter) is not yet wired in, so unannotated nodules fall back to qualitative location/change descriptions or `Held back`.
3. **Synchronous Upload Conversion (`backend/app/imaging/ingest.py`):**
   - `POST /api/cases/upload` decodes and windows up to 400 DICOM slices inside the HTTP request (~3–6 s for 250 slices locally). On Cloud Run behind load-balancer request limits (32 MB HTTP payload cap), large 300-slice uncompressed DICOM series (~150 MB) should upload directly to GCS via signed URLs and process asynchronously.
4. **In-Memory Run Subscriptions (`backend/app/runs/engine.py`):**
   - Active run tasks and `needs_choice` futures live in process memory (`--max-instances=1`). Scaling horizontally to `N > 1` containers requires moving run state and SSE pub/sub to Redis + Cloud Tasks.

---

## 3. Step-by-Step Plan to Reach Hospital PoC & Pilot

### Phase 1: Cloud Demo & Clinician Feedback PoC (1–3 Days)
- **Goal:** Share a public HTTPS link with radiologist advisors using de-identified cases only.
- **Actions:**
  1. Enable **Firebase Authentication** (`AUTH_MODE=firebase`, Google SSO + allowlisted advisor emails) and deploy single-instance Cloud Run (`deploy/deploy.sh`, `--max-instances=1`).
  2. Switch `POST /api/cases/upload` for large `.zip` archives (`>25 MB`) to **GCS V4 Signed Upload URLs** + background task status polling.
  3. Add **structured clinician feedback capture** on rejected/edited cards (*"Why rejected: registration offset / false positive / phrasing"*) stored in the audit DB to build a golden evaluation set.

### Phase 2: Clinical Imaging Precision Upgrade (Weeks 1–2)
- **Goal:** Eliminate respiratory shift errors and enable automatic millimeter RECIST calipers on uploaded CTs.
- **Actions:**
  1. Integrate **3D lung mask + affine/deformable registration** (`SimpleITK` / `ANTsPy`) during ingestion to replace `nearest_z` with true anatomical voxel correspondence (`slice_map_method="registered_3d"`).
  2. Add a deterministic **3D pulmonary nodule segmenter** (e.g., open-weights MONAI thoracic CT bundle) that proposes axial longest-diameter endpoints into `measure_pair` so every CT nodule gets calibrated `mm` measurements automatically.
  3. Deploy **MedGemma 2** on a dedicated **Vertex AI L4 endpoint** (replacing the manual Colab notebook worker) with strict schema-constrained decoding.

### Phase 3: Hospital Sandbox / Shadow Pilot (Weeks 3–6)
- **Goal:** Run shadow evaluations on de-identified hospital cohorts under institutional governance.
- **Actions:**
  1. Replace SQLite + in-memory `RunEngine` with **Cloud SQL PostgreSQL** + **Cloud Tasks / Redis Streams**.
  2. Add a **DICOM De-Identification Gate** (DICOM PS3.15 Basic Application Level Confidentiality Profile + pixel burned-in text OCR scrubber for portable chest X-rays) before any frame enters storage.
  3. Wire **OIDC / SAML 2.0 + SMART-on-FHIR** launch and **Vertex AI enterprise BAA** (zero data retention, CMEK encryption, VPC Service Controls) per `docs/SECURITY_GUARDRAILS.md`.
  4. Run a **100-case multi-radiologist reader study** via `tests/evaluation/run_eval.py` gating releases on sensitivity, false-positive rate per scan, and `0` safety-rule violations.
