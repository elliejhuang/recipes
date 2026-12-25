# Sandbox env: a throwaway local Postgres, no Supabase storage, no Claude key.
# Real values in .env.local are shadowed because Next never overrides set vars.
export LC_ALL=en_US.UTF-8 LANG=en_US.UTF-8
export PG_BIN=/opt/homebrew/opt/postgresql@16/bin
export SANDBOX_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/.sandbox"
# SANDBOX_DB / SANDBOX_PORT let a second runner (the grader) use its own database and server.
export SANDBOX_DB=${SANDBOX_DB:-recipes}
export DATABASE_URL=postgres://sandbox@127.0.0.1:54329/$SANDBOX_DB
export DIRECT_DATABASE_URL=$DATABASE_URL
export NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_ANON_KEY= SUPABASE_SECRET_KEY= SUPABASE_SERVICE_ROLE_KEY=
export ANTHROPIC_API_KEY= VERCEL_OIDC_TOKEN= APP_PASSCODE= CRON_SECRET=
export OFFLINE_DB=
# A made-up key, so the Claude connector can be tested. Live, it is off until a real one is set.
export MCP_TOKEN=${MCP_TOKEN-sandbox-only-connector-key-000000}
