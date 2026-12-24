#!/usr/bin/env bash
# Feedback round 5c runner: check the round lock, then run the round suite in the sandbox.
set -euo pipefail
cd "$(dirname "$0")/.."
shasum -a 256 -c tests/LOCK-feedback-r5c.sha256
source tests/sandbox/env.sh
npx playwright test tests/e2e/feedback-r5c.spec.ts "$@"
