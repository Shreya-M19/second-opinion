# Evaluation Report · Second Opinion

> **Sample-size note:** `n` is tiny (2 public TCIA demo cases × 3 repeats). These numbers are descriptive engineering checks, **not** clinical accuracy claims.

| Case | Provider | Repeats | GT Matched | Unmatched | Held Back | `xr_ct` Size Claims | Diagnostic Words | Review-Gate Bypasses | Latency p50 / p95 | Avg Tokens |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `DEMO-CT-01` | `gemini` | 3 | 0/0 | 0 | 3 | 0 | 0 | 0 | 11.0s / 11.0s | 68471 |
| `DEMO-MX-01` | `gemini` | 3 | 0/3 | 19 | 4 | 0 | 0 | 0 | 9.5s / 9.5s | 40720 |
