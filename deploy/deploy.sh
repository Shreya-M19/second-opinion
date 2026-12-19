#!/usr/bin/env bash
set -euo pipefail

# P7 Cloud Run single-service deployment script (remote Cloud Build from source).
# DO NOT RUN until human reviews and replies "APPROVED".
# Pre-requisite: create the Gemini API key secret yourself in terminal:
#   printf %s "PASTE_KEY" | gcloud secrets create gemini-api-key --data-file=-
#
# Usage:
#   MODEL_FAST=... MODEL_REASONING=... MODEL_TRANSCRIBE=... MODEL_TTS=... \
#   VITE_FIREBASE_API_KEY=... VITE_FIREBASE_AUTH_DOMAIN=... \
#   ./deploy/deploy.sh <PROJECT_ID> <BUCKET> [REGION=asia-south1]

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <PROJECT_ID> <BUCKET> [REGION=asia-south1]" >&2
  exit 1
fi

PROJECT_ID="$1"
BUCKET="$2"
REGION="${3:-asia-south1}"
SA_NAME="so-run"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

: "${MODEL_FAST:?Set MODEL_FAST to an exact AI Studio model ID}"
: "${MODEL_REASONING:?Set MODEL_REASONING to an exact AI Studio model ID}"
: "${MODEL_TRANSCRIBE:=${MODEL_FAST}}"
: "${MODEL_TTS:?Set MODEL_TTS to an exact AI Studio TTS model ID}"
: "${VITE_FIREBASE_API_KEY:?Set VITE_FIREBASE_API_KEY}"
: "${VITE_FIREBASE_AUTH_DOMAIN:?Set VITE_FIREBASE_AUTH_DOMAIN}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${REPO_ROOT}"

# 1. Enable required Google Cloud APIs
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  storage.googleapis.com \
  --project="${PROJECT_ID}"

# 2. Least-privilege service account
if ! gcloud iam service-accounts describe "${SA_EMAIL}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud iam service-accounts create "${SA_NAME}" \
    --display-name="Second Opinion Cloud Run" \
    --project="${PROJECT_ID}"
fi

# 3. Create session-secret if not already present (never handle gemini-api-key here)
if ! gcloud secrets describe session-secret --project="${PROJECT_ID}" >/dev/null 2>&1; then
  openssl rand -base64 32 | gcloud secrets create session-secret \
    --data-file=- \
    --project="${PROJECT_ID}"
fi

for SECRET_NAME in gemini-api-key session-secret; do
  gcloud secrets add-iam-policy-binding "${SECRET_NAME}" \
    --member="serviceAccount:${SA_EMAIL}" \
    --role="roles/secretmanager.secretAccessor" \
    --project="${PROJECT_ID}"
done

gcloud storage buckets add-iam-policy-binding "gs://${BUCKET}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/storage.objectAdmin" \
  --project="${PROJECT_ID}"

# Copy Dockerfile to root temporarily for gcloud run deploy --source . (Mac is arm64; build in cloud)
cp deploy/Dockerfile ./Dockerfile
trap 'rm -f ./Dockerfile' EXIT

# Notes on Cloud Run flags:
# - max-instances 1 because SQLite and in-memory SSE events live on one instance.
# - no-cpu-throttling keeps async comparison runs going after POST /api/runs returns.
# - min-instances 0 scales to zero when idle to stay well inside the $5 credit.
# - allow-unauthenticated serves the public web page; FastAPI enforces sign-in on /api.
gcloud run deploy second-opinion \
  --source . \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --service-account="${SA_EMAIL}" \
  --set-build-env-vars="VITE_FIREBASE_API_KEY=${VITE_FIREBASE_API_KEY},VITE_FIREBASE_AUTH_DOMAIN=${VITE_FIREBASE_AUTH_DOMAIN},VITE_FIREBASE_PROJECT_ID=${PROJECT_ID},VITE_DEMO_MODE=true,VITE_SHOW_POWERED_BY=true" \
  --set-secrets="GOOGLE_API_KEY=gemini-api-key:latest,SESSION_SECRET=session-secret:latest" \
  --set-env-vars="APP_ENV=prod,DEMO_MODE=true,AUTH_MODE=firebase,IMAGE_PROVIDER=gemini,ALLOW_MOCK_INFERENCE=false,CASE_STORE=gcs,GCS_BUCKET=${BUCKET},GCP_PROJECT_ID=${PROJECT_ID},MODEL_FAST=${MODEL_FAST},MODEL_REASONING=${MODEL_REASONING},MODEL_TRANSCRIBE=${MODEL_TRANSCRIBE},MODEL_TTS=${MODEL_TTS}" \
  --max-instances=1 \
  --min-instances=0 \
  --cpu=1 \
  --memory=1Gi \
  --timeout=300 \
  --concurrency=20 \
  --no-cpu-throttling \
  --allow-unauthenticated

SERVICE_URL="$(gcloud run services describe second-opinion --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)')"
echo ""
echo "Deployed URL: ${SERVICE_URL}"
echo "REMINDER: Add the domain (${SERVICE_URL#https://}) to Firebase Console -> Authentication -> Settings -> Authorized domains."
