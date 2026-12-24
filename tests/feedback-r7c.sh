#!/usr/bin/env bash
# Feedback round 7c runner: check the round lock, then run the round suite in the sandbox.
set -euo pipefail
cd "$(dirname "$0")/.."
shasum -a 256 -c tests/LOCK-feedback-r7c.sha256

source tests/sandbox/env.sh
npx playwright test tests/e2e/feedback-r7c.spec.ts "$@"
npx tsx --test tests/unit/feedback-r7c.test.ts
