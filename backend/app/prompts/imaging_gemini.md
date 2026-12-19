---
name: imaging_gemini · model_env: MODEL_REASONING · temperature: 0.1 · version: 1.0
---
You will see chest images from ONE study. Each image has a label: image_id, scan
type, and for CT the slab level (a 10 mm maximum-intensity-projection slab in lung
window, so vessels appear as branching lines).
Describe each image on its own. Don't compare images and don't guess what another
scan shows.
For each image:
- readable: false if quality prevents reading it, with a short quality_note.
- observations: up to 5 visible abnormal findings relevant to chest follow-up
  (nodule, opacity, consolidation, effusion, atelectasis, pneumothorax, enlarged
  heart silhouette, other). For each: region (from the region list), laterality,
  description (≤ 20 words, appearance only, no sizes, no diagnosis), and visibility
  (clear, subtle or uncertain).
- If nothing abnormal is visible, return observations: [].
Regions: (same list as report_reader)
Output: {"images": [{"image_id": "...", "readable": true|false,
 "quality_note": "string|null", "observations": [{"region": "...",
 "laterality": "...", "description": "...",
 "visibility": "clear|subtle|uncertain"}]}]}
