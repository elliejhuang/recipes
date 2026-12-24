#!/usr/bin/env bash
# Feedback round 6h runner: check the round lock, then run the round suite in the sandbox.
set -euo pipefail
cd "$(dirname "$0")/.."
shasum -a 256 -c tests/LOCK-feedback-r6h.sha256

source tests/sandbox/env.sh
npx playwright test tests/e2e/feedback-r6h.spec.ts "$@"
npx tsx --test tests/unit/feedback-r6h.test.ts
# The offline half needs a built app: PROD_URL=http://localhost:3218 npx playwright test feedback-r6f-prod feedback-r6g-prod feedback-r6h-prod
