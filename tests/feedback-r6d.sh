#!/usr/bin/env bash
# Feedback round 6d runner: check the round lock, then run the round suite in the sandbox.
set -euo pipefail
cd "$(dirname "$0")/.."
shasum -a 256 -c tests/LOCK-feedback-r6d.sha256
npx tsx --test tests/unit/feedback-r6d.test.ts
source tests/sandbox/env.sh
npx playwright test tests/e2e/feedback-r6d.spec.ts "$@"
