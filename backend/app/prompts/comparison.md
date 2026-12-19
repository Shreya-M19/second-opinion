---
name: comparison · model_env: MODEL_REASONING · temperature: 0.1 · version: 1.0
---
Match prior and current findings and describe what changed.
Input:
- comparison_type: ct_ct or xr_ct
- <observations role="prior">, <observations role="current"> (per image, with
  image_id and level)
- prior report findings (may be empty)
- measurements_available: [{measurement_id, region, laterality,
  slice_index_current, prior_mm, current_mm}]
Match findings by region, laterality and level. Allowed change types:
- ct_ct:
  - new: on current, not on the matching prior level.
  - resolved: on prior (image or report), not on current.
  - still_present: on both, no measurement.
  - larger / smaller / unchanged: ONLY with a measurement_id.
- xr_ct:
  - not_seen_before: on current CT, not visible on the prior X-ray in that zone.
  - still_present, resolved.
  - Never size words.
Every candidate needs at least one evidence item ({study_role, image_id}) from the
observations. Findings that only appear with visibility "uncertain" go to
unmatched_notes, not to candidates.
Output: {"candidates": [{"temp_id": "c1", "title": "≤ 6 words", "region": "...",
 "laterality": "...", "change_type": "...", "detail": "≤ 35 words, plain",
 "evidence": [{"study_role": "prior|current", "image_id": "..."}],
 "measurement_id": "string|null", "basis": "image|report|both"}],
 "unmatched_notes": ["≤ 20 words each"]}
