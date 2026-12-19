# Cloud Run Rollback Runbook

1. List recent revisions for `second-opinion`:
   ```bash
   gcloud run revisions list \
     --service=second-opinion \
     --region=asia-south1 \
     --project=<PROJECT_ID>
   ```
2. Route 100% of traffic back to the previous known-good revision:
   ```bash
   gcloud run services update-traffic second-opinion \
     --to-revisions=<PREVIOUS_REVISION_NAME>=100 \
     --region=asia-south1 \
     --project=<PROJECT_ID>
   ```
3. Re-run `./deploy/smoke.sh <SERVICE_URL>` to confirm recovery.
