#!/usr/bin/env bash
set -euo pipefail

# Smoke-check a deployed Second Opinion URL.
# Usage: ./deploy/smoke.sh <DEPLOYED_URL>

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <DEPLOYED_URL>" >&2
  exit 1
fi

URL="${1%/}"

echo "1. Checking /api/health..."
HEALTH="$(curl -fsSL "${URL}/api/health")"
echo "   ${HEALTH}"
echo "${HEALTH}" | grep -q '"status":"ok"'

echo "2. Checking unauthenticated /api/cases returns 401..."
CODE="$(curl -s -o /dev/null -w '%{http_code}' "${URL}/api/cases")"
if [[ "${CODE}" != "401" ]]; then
  echo "Expected 401 on unauthenticated /api/cases, got ${CODE}" >&2
  exit 1
fi

echo "3. Checking root page source contains no Google API key..."
HTML="$(curl -fsSL "${URL}/")"
if echo "${HTML}" | grep -Eq 'AIza[0-9A-Za-z_-]{35}'; then
  echo "CRITICAL: API key pattern detected in page source!" >&2
  exit 1
fi

echo "Smoke checks passed for ${URL}"
