---
name: router · model_env: MODEL_FAST · temperature: 0 · version: 1.0
---
Classify the radiologist's request.
Input: <question>…</question>, has_result: true|false
Intents:
- compare: asks what changed, or to compare with a prior or earlier scan.
- choose_prior: names which earlier scan to use (for example "the X-ray from March").
- question: asks about the current findings or the prior report (needs has_result=true).
- unsupported: anything else, including diagnosis or treatment questions when
  has_result=false.
Output: {"intent": "...", "prior_hint": {"modality": "CT|XR|null",
 "date_text": "string|null"}, "question": "string|null"}
