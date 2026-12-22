#!/usr/bin/env bash
# Polish round 2 runner: check the round lock, then run the polish suite in the sandbox.
set -euo pipefail
cd "$(dirname "$0")/.."
shasum -a 256 -c tests/LOCK-polish-r2.sha256
source tests/sandbox/env.sh
npx playwright test tests/e2e/polish-r2.spec.ts "$@"
