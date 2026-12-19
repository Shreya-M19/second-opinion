# Colab MedGemma 2 E4B Queue Worker

Runs `litert-community/medgemma-2-e4b-it-litert-lm` on a Colab T4 GPU by pulling jobs from a private Cloud Storage bucket (`gs://$GCS_BUCKET/medgemma/`). No inbound ports, public servers, or tunnels are opened.

## Runbook

1. Accept the Health AI Developer Foundations terms on Hugging Face (`litert-community/medgemma-2-e4b-it-litert-lm`) and create a read-only token.
2. Grant your user account bucket-scoped access:
   ```bash
   gcloud storage buckets add-iam-policy-binding gs://<BUCKET> \
     --member=user:<YOUR_EMAIL> --role=roles/storage.objectAdmin
   ```
3. Open `colab/medgemma_worker.ipynb` in Google Colab, upload `colab/worker.py` to the Colab session files, and select **Runtime → Change runtime type → T4 GPU**.
4. Add `HF_TOKEN` under Colab **Secrets** (key icon) and enable notebook access.
5. Fill `PROJECT_ID` and `BUCKET`, run cells **1–6**, and verify the multimodal self-test passes.
6. Run cell **7** to start polling, then check the heartbeat locally:
   ```bash
   uv run --directory backend python ../scripts/check_worker.py
   ```
7. Set `IMAGE_PROVIDER=medgemma` only while the heartbeat is fresh (`< 30 s`). There is never a silent fallback to Gemini.
