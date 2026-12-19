# Demo Case Annotation Configs

Fill `DEMO-CT-01.yaml` and `DEMO-MX-01.yaml` after running:

```bash
uv run --directory backend python ../datasets/scripts/inspect_raw.py
```

Example structure (replace with verified TCIA paths & hand-marked lesion endpoints):

```yaml
title: "Chest CT · Follow-up"
reason_for_exam: "Follow-up evaluation of chest findings."
studies:
  - study_id: "ct-prior-01"
    role: prior
    modality: CT
    raw_path: "NLST/subject-id/prior-series"
    description: "Chest CT (baseline)"
  - study_id: "ct-current-01"
    role: current
    modality: CT
    raw_path: "NLST/subject-id/current-series"
    description: "Chest CT (follow-up)"
ground_truth: []
demo_annotations: []
```
