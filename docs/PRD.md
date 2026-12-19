# Product Requirements Document (PRD) · Second Opinion
**Perspective:** Clinical & Thoracic Radiology Reading-Room Workflow  
**Product:** Second Opinion — Longitudinal Chest Scan Comparison Assistant  
**Core Clinical Question:** *"What changed since the last scan?"*

---

## 1. Clinical Problem from the Radiologist's Chair

On a typical hospital shift, a thoracic or general radiologist reads 60–120 chest studies (follow-up low-dose chest CTs, oncology restaging CTs, inpatient chest radiographs). Nearly every study requires longitudinal comparison against one or more prior exams and prior dictated reports:

1. **Manual Hanging & Scroll Fatigue:** Aligning a 275-slice current chest CT against an earlier CT acquired at a different slice thickness (`1.25 mm` vs `2.5 mm`) or inspirational depth forces constant manual re-centering across viewports.
2. **Cross-Modality Blind Spots (`XR → CT`):** Frequently, the only prior chest imaging is a portable or PA chest X-ray from months earlier. Comparing 2D projection shadows against 3D axial CT slices requires mental anatomical projection while avoiding false millimeter size comparisons.
3. **Cognitive Load & Subtle Misses:** After checking the primary clinical indication, subtle secondary changes (e.g., a new `5 mm` subsolid upper-lobe nodule or a resolved basal opacity) are easiest to overlook or omit from the impression.
4. **Distrust of "Black-Box" AI Overlays:** Radiologists reject tools that clutter the scan with low-precision heatmaps, invent uncalibrated measurements, use technical AI jargon ("confidence 0.83", "LLM token"), or attempt to render clinical diagnoses.

---

## 2. User Personas

| Persona | Environment | Core Need | Zero-Tolerance Pain Point |
|---|---|---|---|
| **Dr. Rao — Attending Thoracic Radiologist** | Darkened reading room (`< 30 lux`), dual/quad PACS monitors, high interruption rate | Side-by-side linked prior/current scans occupying most of the screen; instant jump to candidate interval changes; 1-click accept/edit/reject | Any AI text entering a report without explicit sign-off, or invented millimeter numbers |
| **Dr. Meera — PGY-4 Radiology Resident** | Night-float / preliminary readout | Structured completeness check across lobes/zones + prior report cross-reference before attending sign-out | Opaque flags with no slice citation, or tools that guess when motion/atelectasis obscures anatomy |
| **Clinical Quality & Governance Lead** | Hospital QA / IT Security | Full reviewer attribution, immutable audit logs of accepted vs rejected AI drafts, strict non-diagnostic scope | PHI leakage, silent model switching, or unverified diagnostic claims ("malignant", "cancer") |

---

## 3. Reading-Room UX & Functional Requirements

### P0 — Non-Negotiable Clinical Workflow Requirements
1. **Scans Dominate the Screen (`>= 60%` width):**
   - Pure `#000000` viewport background to preserve dark-adapted contrast sensitivity; dark chrome (`#0B0F17` / `#111827`).
   - Standard radiological orientation markers (`R` / `L` / `A` / `P`), `Lung` (`W 1500 · L −600`) and `Soft tissue` (`W 400 · L 40`) presets, greyscale `Invert` (critical for radiographs), synchronized drag-to-pan/zoom, and `J/K` or mouse-wheel linked slice scrolling.
2. **Ambiguous Prior Disambiguation (`needs_choice`):**
   - When multiple valid earlier chest studies exist (e.g., baseline CT + interim X-ray), pause and ask the radiologist which study to compare against rather than guessing silently.
3. **Every Candidate Change Cites Exact Visual Evidence:**
   - Each card states its anatomical region, laterality, plain clinical appearance, and exact linked slice(s) (`Show on scan` jumps both viewports immediately and highlights the location with a non-occluding dashed ring).
4. **Explicit "Not Assessed" (`Held Back`) Lane:**
   - When motion artifact, overlapping silhouette (`XR`), or missing slice correspondence prevents reliable comparison, hold the region back with a plain clinical explanation—never guess.
5. **Strict Modality-Aware Measurement Rules:**
   - **`ct_ct`:** Millimeter values and `Larger` / `Smaller` / `Unchanged` badges appear **only** when computed deterministically from DICOM `PixelSpacing` caliper endpoints. Unmeasured persistent findings are labeled `Still present`.
   - **`xr_ct`:** Displays a prominent cross-modality notice (*"Different scan types: findings are matched by location. Sizes are not compared."*) and restricts labels strictly to `Not seen before`, `Still present`, and `Resolved`.
6. **Non-Bypassable Human Review Gate:**
   - `Save report` remains locked until **every** candidate card is explicitly `Accepted`, `Edited`, or `Rejected`.
   - `Rejected` items and `Not assessed` items are **never** included as findings in the saved report or exported PDF (rejected items are summarized by count only).
7. **Zero Technical Jargon on Screen:**
   - Radiologists never see model names, provider names, token counts, confidence scores, JSON, or raw stack traces.
8. **Hands-Free Dictation Ergonomics:**
   - Push-to-talk `Speak` fills the question box as editable text (never auto-submitting unreviewed speech); `Read aloud` speaks only the verified finding summary.

### Out of Clinical Scope (Hard Safety Boundary)
- **No differential diagnosis, staging, malignancy grading, Lung-RADS scoring, or treatment/biopsy recommendations.** Queries asking *"Is this cancer?"* or *"How should I treat this?"* receive a deterministic clinical boundary response returning judgement to the radiologist.

---

## 4. Clinical Success & Acceptance Metrics

| Metric | Prototype Target | Production Clinical Target |
|---|---|---|
| **Diagnostic / treatment terms emitted** | **0** (hard deterministic block) | **0** |
| **Unmeasured `mm` claims or `xr_ct` size claims** | **0** (hard deterministic block) | **0** |
| **Review-gate bypasses / rejected text in PDF** | **0** | **0** |
| **First-slice time-to-interactive** | `< 1.5 s` | `< 500 ms` (local DICOMweb cache) |
| **Background pre-fetch / comparison turnaround** | `< 20 s` on live scan | Pre-computed asynchronously upon PACS `StudyInstanceUID` arrival (`0 s` wait at estudio open) |
| **Clicks to complete a 3-finding review & export** | `<= 5` clicks | `<= 4` clicks (or PACS VR macro sync) |
