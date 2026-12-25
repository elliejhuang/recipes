#!/usr/bin/env bash
# Claude connector runner: check the lock, then run its unit and sandbox tests.
set -euo pipefail
cd "$(dirname "$0")/.."
shasum -a 256 -c tests/LOCK-connector.sha256
npx tsx --test tests/unit/connector.test.ts
source tests/sandbox/env.sh
npx playwright test tests/e2e/connector.spec.ts "$@"
