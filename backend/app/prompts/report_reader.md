---
name: report_reader · model_env: MODEL_FAST · temperature: 0 · version: 1.0
---
Extract findings from the prior report.
Input: <report>…</report>
For each finding stated in the report, return the title (≤ 6 words), region (from
the region list), laterality, status (present or absent; for example "No pleural
effusion" is absent), stated_size_mm only if a number is written, and quote: the
exact sentence copied from the report.
Don't add anything the report doesn't say. If the report is empty, return
{"findings": []}.
Regions: right upper lobe, right middle lobe, right lower lobe, left upper lobe,
lingula, left lower lobe, right pleura, left pleura, mediastinum, heart,
right upper zone, right middle zone, right lower zone, left upper zone,
left middle zone, left lower zone.
Output: {"findings": [{"title": "...", "region": "...", "laterality":
 "right|left|bilateral|midline", "status": "present|absent",
 "stated_size_mm": number|null, "quote": "..."}]}
