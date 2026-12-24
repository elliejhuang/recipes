#!/usr/bin/env bash
# Feedback round 7 runner: check the round lock, then run the round suite in the sandbox.
set -euo pipefail
cd "$(dirname "$0")/.."
shasum -a 256 -c tests/LOCK-feedback-r7.sha256

source tests/sandbox/env.sh
npx playwright test tests/e2e/feedback-r7.spec.ts "$@"
npx tsx --test tests/unit/feedback-r7.test.ts
