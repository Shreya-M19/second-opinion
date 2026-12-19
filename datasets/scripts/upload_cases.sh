#!/usr/bin/env bash
set -euo pipefail

# Copy prepared demo cases (manifests + stripped JPEGs) to Cloud Storage.
# Usage: ./datasets/scripts/upload_cases.sh <GCS_BUCKET>
# NOTE: Written by D1 prep; run manually only after approving bucket setup (P7).

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <GCS_BUCKET>" >&2
  exit 1
fi

BUCKET="$1"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CASES_DIR="$(cd "${SCRIPT_DIR}/../cases" && pwd)"

gcloud storage rsync --recursive "${CASES_DIR}" "gs://${BUCKET}/cases/"
echo "Uploaded ${CASES_DIR} -> gs://${BUCKET}/cases/"
