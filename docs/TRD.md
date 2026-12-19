# Technical Research & Architecture Document (TRD) · Second Opinion
**Scope:** System Architecture, Clinical Imaging Research, and Production Readiness Roadmap  
**Owner:** Principal Clinical & Cloud Systems Architect Agent (`dev_harness/prompts/architect.md`)

---

## 1. Prototype vs. Production Architecture Matrix

| Subsystem | Current Hackathon Build (Live Prototype) | Production Hospital Target Architecture |
|---|---|---|
| **Imaging Ingestion** | Pre-extracted de-identified TCIA `512 px` 8-bit lung/soft JPEGs + `manifest.json` (`local` or `GCS`) | **DICOMweb** (`QIDO-RS` study query, `WADO-RS` 16-bit full-resolution DICOM frames) + event-driven HL7v2 ORM / FHIR `ImagingStudy` trigger |
| **Viewport Rendering** | HTML5 `<img>` + CSS contrast/invert + synchronized pan/zoom + `±5` slice preload | **Cornerstone3D / WebGL2** 16-bit Hounsfield Unit (`HU`) GPU windowing, MPR (axial/coronal/sagittal), interactive DICOM length/ROI calipers |
| **Longitudinal Slice Matching** | 1D `nearest_z` (`ImagePositionPatient[2]`) + `10 mm` axial MIP slabs (`MAX_SLABS=24`) | **3D Volumetric Thoracic Registration** (lung-mask segmentation + SimpleITK affine & B-spline deformable registration handling respiratory phase differences) |
| **Medical Vision Models** | `GeminiImagingProvider` (`gemini-3.5-flash-lite`) or `MedGemmaQueueProvider` polling GCS from a Colab T4 (`litert-lm`) | Dedicated **Vertex AI Endpoints** (autoscaled L4/A100 GPUs running **MedGemma 2** in VPC-SC) orchestrated via **Cloud Tasks / PubSub** with dead-letter queues |
| **Agent Orchestration** | Google ADK (`SequentialAgent`, `ParallelAgent`, `LoopAgent`, `RUN_MAX_STEPS=8`) in-process `asyncio` task + SQLite SSE replay | **Stateless ADK Workers** backed by **Cloud Run / GKE** + **Redis Streams** for multi-instance SSE fanout + durable workflow checkpoints |
| **Speech Pipeline** | Browser 16 kHz PCM16 WAV → Gemini STT (`MODEL_TRANSCRIBE`) & Gemini Audio TTS (`MODEL_TTS`) | **Google Cloud Medical Speech-to-Text / MedASR** streaming WebSockets with radiology lexicon boosting |
| **Persistence & Audit** | Single-instance SQLite (`WAL` + `BEFORE UPDATE/DELETE` append-only audit triggers) + GCS JSON mirror | **Cloud SQL for PostgreSQL** (HA, CMEK) + **Cloud Storage WORM** (Bucket Lock retention policy) for 7-year HIPAA/regulatory audit immutability |
| **Authentication** | Dev session or Firebase Auth (Email, Google, Anonymous) → HMAC-SHA256 `httpOnly`, `Secure`, `SameSite=Strict` cookie + `X-Requested-With` CSRF | **Google Identity Platform (Enterprise OIDC / SAML 2.0)** federated with Hospital IdP (Entra ID / Okta), **SMART-on-FHIR** launch context, MFA, Redis session revocation |

---

## 2. Production Technical Research Pillars

### 2.1 Volumetric Registration & Nodule Mensuration Research
- **Limitation of `nearest_z`:** Patient repositioning and inspiratory effort shift basal lung structures by `15–30 mm` along `z` between annual scans.
- **Production Upgrade:**
  1. Run fast thoracic lung-field segmentation (TotalSegmentator / lungmask) on prior and current volumes upon study arrival.
  2. Compute a 3D affine + coarse B-spline deformation field $T: \Omega_{\text{current}} \to \Omega_{\text{prior}}$ using `SimpleITK`.
  3. Store the dense voxel lookup grid so clicking any `[x, y, z]` coordinate on the current CT jumps both the prior slice *and* crosshair `[x', y', z']` to the anatomically registered locus (`< 3 mm` target registration error).
  4. Replace static `demo_annotations` with semi-automated 3D RECIST / Lung-RADS long- and perpendicular-short-axis caliper proposals that the radiologist drags to adjust before accepting.

### 2.2 Asynchronous Pre-Computation Pipeline (Zero Reading-Room Wait)
In production, inference must **never** make a radiologist wait `13–20 s` after opening a study:
1. PACS sends a DICOM C-STORE / FHIR `ImagingStudy` webhook when the follow-up CT finishes reconstruction.
2. **Pre-Fetch & Coordinator Worker** queries PACS (`QIDO-RS`) for prior chest CTs/CXRs of the same `PatientID`, validates comparability (`pydicom` header checks), and enqueues an ADK comparison run in **Cloud Tasks**.
3. When the radiologist opens the study on their workstation, verified `AI draft · Review required` cards are **already cached and ready (`< 300 ms`)**.

### 2.3 Production Authentication & Authorization Architecture
1. **Federation & MFA:** Replace standalone accounts with Hospital SAML 2.0 / OIDC SSO via Google Identity Platform + mandatory hardware/push MFA.
2. **SMART-on-FHIR Context Launch:** Support EHR/PACS contextual launch (`iss`, `launch` token) binding the session to the active clinician identity and patient context.
3. **Hardened Session Transport:**
   - Browser exchanges short-lived IdP token at `POST /api/session`.
   - Backend mints an opaque session ID backed by **Memorystore Redis** (enabling instant server-side logout/revocation) inside a `__Host-so_session` cookie (`HttpOnly`, `Secure`, `SameSite=Strict`, `Max-Age=28800`).
   - Every state-changing request (`POST`, `PUT`, `DELETE`) enforces custom header `X-Requested-With: SecondOpinion` + strict `Origin` verification.
4. **RBAC Claims:**
   - `resident`: can review findings and save *preliminary* drafts.
   - `attending_radiologist`: can finalize, sign, and push `DiagnosticReport` addenda via FHIR.
   - `quality_auditor`: read-only access to de-identified audit & concordance metrics.

### 2.4 Multi-Agent Engineering Harness Workflow (`dev_harness/`)
To evolve Second Opinion safely toward IEC 62304 / ISO 14971 Software-as-a-Medical-Device (SaMD) discipline, engineering work runs through the local `dev_harness/cli.py` (`so`) state machine:

```mermaid
flowchart LR
    PRD["Radiologist PRD (docs/PRD.md)"] --> ARCH["Architect Agent (architect.md)"]
    ARCH -->|"ADR + TRD update (needs_approval)"| HUMAN["Human Tech/Clinical Lead"]
    HUMAN -->|"so approve SO-###"| ORCH["Orchestrator Agent (orchestrator.md)"]
    ORCH -->|"File-locked scoped ticket"| IMPL["Frontend / Backend / Integration Agent"]
    IMPL -->|"make test + make check-contracts"| SEC["Security & Guardrails Agent (security.md)"]
    SEC -->|"S1-S12 PASS"| MERGE["Release Candidate & Eval (run_eval.py)"]
    SEC -->|"BLOCK / Test Fail"| REOPEN["Auto-reopen ticket in store.db"]
```

---

## 3. Phased Production Rollout Plan

- **Phase 1 — Hardened Cloud Pilot (Weeks 1–3):**
  - Migrate SQLite → Cloud SQL Postgres; deploy dedicated Vertex AI MedGemma 2 endpoint inside VPC-SC; enable Identity Platform OIDC SSO; expand TCIA + retrospective de-identified validation to `N = 250` paired studies.
- **Phase 2 — Shadow PACS Integration (Weeks 4–8):**
  - Add orthanc/DICOMweb gateway + 3D SimpleITK registration + Cornerstone3D 16-bit viewer; run background pre-computation in shadow mode measuring concordance, false-hold-back rate, and p95 latency.
- **Phase 3 — Clinical Governance & Regulatory Readiness (Weeks 9–12):**
  - Complete ISO 14971 clinical hazard traceability, WORM audit retention, drift monitoring alerts, and prospective reader-study validation.
