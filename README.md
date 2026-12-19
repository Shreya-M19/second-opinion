# Second Opinion · *"What changed since the last scan?"*

Every follow-up chest CT is read against earlier scans and reports by manually cross-checking views and dates, where subtle interval changes can be missed. **Second Opinion** pairs follow-up chest CTs side by side with earlier chest CTs (`ct_ct`) or chest X-rays (`xr_ct`), verifies candidate changes with deterministic rules before showing them, and keeps every final accept/edit/reject decision in the radiologist's hands before generating a PDF comparison report.

> **Safety & Research Notice:** Second Opinion is a hackathon research prototype built with public, de-identified imaging data. It is **not** a medical device, never diagnoses or suggests treatment, and must **not** be used for clinical decisions.

---

## Google Stack & Architecture

| Technology | Role in Second Opinion |
|---|---|
| **Google ADK (`google-adk`)** | Orchestrates the sequential, parallel (`ReportReader` + `ImagingDispatcher`), and bounded verification loop (`Comparison` + `Verifier`, max 1 retry) workflow (`RUN_MAX_STEPS=8`). |
| **Gemini API (`google-genai`)** | Multimodal single-study scan reading (`IMAGE_PROVIDER=gemini`), structured JSON comparison, semantic verification, report drafting, Case Q&A, speech transcription (`MODEL_TRANSCRIBE`), and spoken run summaries (`MODEL_TTS`). |
| **MedGemma 2 E4B (`litert-lm` on Colab T4)** | Optional open-medical-model imaging worker (`IMAGE_PROVIDER=medgemma`) polling jobs from a private GCS queue (`gs://$GCS_BUCKET/medgemma/`) with atomic `if_generation_match=0` claims and 30 s heartbeats (zero silent provider fallback). |
| **Firebase Authentication** | Signs in users (Email/Password, Google, and Demo Anonymous) and exchanges the ID token at `POST /api/session` for a signed `httpOnly`, `Secure`, `SameSite=Strict` session cookie + `X-Requested-With: SecondOpinion` CSRF protection. |
| **Cloud Run + Cloud Storage + Secret Manager** | Single-origin container deployment in `asia-south1` (`min-instances 0`, `max-instances 1`), private case/report storage, and secret injection without keys in code. |

---

## Run Locally

1. **Prerequisites:** Python 3.12 + `uv`, Node.js 20+, `npm`.
2. **Configure `.env`:** Copy `.env.example` to `.env` and fill your exact AI Studio model IDs (`MODEL_FAST`, `MODEL_REASONING`, `MODEL_TRANSCRIBE`, `MODEL_TTS`) and `GOOGLE_API_KEY`.
3. **Install & verify:**
   ```bash
   make setup
   make check-contracts
   make test
   make lint
   ```
4. **Prepare TCIA demo cases (`DEMO-CT-01` & `DEMO-MX-01`):**
   Download 1 longitudinal subject from `NLST-New-lesion-LongCT` and 1 CT+XR subject from `LIDC-IDRI` into `datasets/raw/`, inspect series, and build stripped JPEGs + manifests:
   ```bash
   uv run --directory backend python ../datasets/scripts/inspect_raw.py
   uv run --directory backend python ../datasets/scripts/prepare_case.py DEMO-CT-01 --config ../datasets/annotations/DEMO-CT-01.yaml
   uv run --directory backend python ../datasets/scripts/prepare_case.py DEMO-MX-01 --config ../datasets/annotations/DEMO-MX-01.yaml
   ```
5. **Start dev servers:**
   ```bash
   make dev
   ```
   Open `http://localhost:5173` (mock UI by default; set `VITE_API_MODE=live` in `.env` to run against FastAPI on `:8000`).

---

## Deploy to Cloud Run & Optional Colab MedGemma Worker

- **Cloud Run (`asia-south1`):** Review `deploy/bucket_setup.sh` and `deploy/deploy.sh`, create `gemini-api-key` in Secret Manager yourself, deploy from source, add the `*.a.run.app` domain to Firebase Authorized Domains, and run `./deploy/smoke.sh <URL>`.
- **Colab MedGemma 2 Worker:** Follow [colab/README.md](colab/README.md) to run `colab/medgemma_worker.ipynb` on a T4 GPU and check heartbeat freshness via `scripts/check_worker.py`.

---

## Data Attribution (TCIA)

This prototype uses public, de-identified imaging collections from **The Cancer Imaging Archive (TCIA)**:
- **NLST (`NLST-New-lesion-LongCT`):** National Lung Screening Trial Research Team. *Reduced Lung-Cancer Mortality with Low-Dose Computed Tomographic Screening.* N Engl J Med 2011; 365:395-409. Data hosted on The Cancer Imaging Archive (TCIA).
- **LIDC-IDRI:** Armato SG III, McLennan G, Bidaut L, et al. *The Lung Image Database Consortium (LIDC) and Image Database Resource Initiative (IDRI): A Completed Reference Database of Lung Nodules on CT Scans.* Med Phys. 2011; 38(2):915-931. Clark K, Vendt B, Smith K, et al. *The Cancer Imaging Archive (TCIA): Maintaining and Operating a Public Information Repository.* J Digit Imaging. 2013; 26(6):1045-1057.

---

## Key Safety Guardrails & Limitations

- **Deterministic verification before display:** Code checks slice bounds, laterality consistency, allowed change types, diagnostic-word blocking (`malignant`, `cancer`, `benign`, `carcinoma`, etc.), and requires `measure_tool` pixel-spacing coordinates for any millimeter size claim.
- **Cross-modality safety (`xr_ct`):** Prior X-ray vs current CT comparisons are strictly qualitative (`not_seen_before`, `still_present`, `resolved`); numeric size claims are blocked.
- **Non-bypassable human gate:** Save is locked until every finding is decided; rejected and held-back items never appear as included findings in `SavedReport` or the downloaded PDF.
- **Limitations:** Hackathon prototype evaluated on a small sample (`n=2` demo cases); slab MIP downsampling (`512 px`) can miss sub-centimetre or subtle ground-glass changes; not validated for clinical use.
