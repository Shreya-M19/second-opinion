#!/usr/bin/env bash
set -euo pipefail

# P7 Bucket setup: private uniform bucket + 1-day medgemma/** lifecycle + upload cases.
# DO NOT RUN until human reviews and replies "APPROVED".
# Usage: ./deploy/bucket_setup.sh <PROJECT_ID> <BUCKET> [REGION]

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <PROJECT_ID> <BUCKET> [REGION=asia-south1]" >&2
  exit 1
fi

PROJECT_ID="$1"
BUCKET="$2"
REGION="${3:-asia-south1}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! gcloud storage buckets describe "gs://${BUCKET}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --uniform-bucket-level-access \
    --public-access-prevention
else
  gcloud storage buckets update "gs://${BUCKET}" \
    --project="${PROJECT_ID}" \
    --uniform-bucket-level-access \
    --public-access-prevention
fi

LIFECYCLE_FILE="$(mktemp)"
cat > "${LIFECYCLE_FILE}" <<'JSON'
{
  "rule": [
    {
      "action": { "type": "Delete" },
      "condition": {
        "age": 1,
        "matchesPrefix": ["medgemma/"]
      }
    }
  ]
}
JSON

gcloud storage buckets update "gs://${BUCKET}" \
  --project="${PROJECT_ID}" \
  --lifecycle-file="${LIFECYCLE_FILE}"
rm -f "${LIFECYCLE_FILE}"

"${SCRIPT_DIR}/../datasets/scripts/upload_cases.sh" "${BUCKET}"
echo "Bucket gs://${BUCKET} configured (private, uniform access, 1-day medgemma/ lifecycle) and cases uploaded."
