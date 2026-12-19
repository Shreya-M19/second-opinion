# 90-Second Live Demo Script · Second Opinion

1. **[0:00–0:15] Problem & Sign-in:**
   - Open the Cloud Run URL on `/login`. Point to *"What changed since the last scan?"*
   - Click **Use demo account** to enter the dark radiology Workspace.
2. **[0:15–0:35] Side-by-Side Viewer & Compare (`DEMO-CT-01`):**
   - Show **PRIOR** (left) and **CURRENT** (right, blue border) chest CT scans with linked slice scrolling and **Lung / Soft tissue** window presets.
   - Click **Compare** (or click **Speak** and ask *"What changed since the last scan?"*, then press **Ask**).
   - Watch the 5 live progress steps complete in the right panel (`Got your request` → `Checked the evidence`).
3. **[0:35–1:05] Evidence Verification & Human Review Gate:**
   - Point out **"AI draft · Review required"** and the held-back item under **Not assessed** (unclear findings are held back with a plain reason, never guessed).
   - Click **Show on scan** on **Finding A** — both viewports jump to the matched slices with dashed marks.
   - Notice **Save report** is disabled until every finding has a decision.
   - **Accept** A, **Edit** B, and **Reject** C. Click **Read aloud** to hear the concise spoken summary.
4. **[1:05–1:20] Cross-Modality Safety (`DEMO-MX-01`):**
   - Briefly switch Case to `DEMO-MX-01` (prior chest X-ray vs current chest CT) to highlight the yellow cross-modality safety banner (*sizes are never compared across different scan types*).
5. **[1:20–1:30] Save & Download PDF Report:**
   - Click **Save report**, open **Preview report**, and click **Download PDF** — showing that accepted/edited findings and held-back items are documented cleanly while rejected text is excluded.

### Live-Failure Backup Plan
If venue Wi-Fi or external model quota fails during live judging, open the pre-recorded screen capture MP4 and state plainly: *"Live analysis is unavailable right now; this is a recording of the deployed app."* Never present an earlier run as live.
