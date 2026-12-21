#!/bin/bash
# Start (or reset with --reset) the sandbox database, migrate and seed it.
set -e
source "$(dirname "$0")/env.sh"
cd "$SANDBOX_DIR/.."
if [ "$1" = "--reset" ] && [ -d "$SANDBOX_DIR/pg" ]; then
  $PG_BIN/pg_ctl -D "$SANDBOX_DIR/pg" stop -m fast >/dev/null 2>&1 || true
  rm -rf "$SANDBOX_DIR/pg"
fi
mkdir -p "$SANDBOX_DIR"
[ -d "$SANDBOX_DIR/pg" ] || $PG_BIN/initdb -D "$SANDBOX_DIR/pg" -U sandbox --auth=trust >/dev/null
$PG_BIN/pg_isready -h 127.0.0.1 -p 54329 >/dev/null 2>&1 || \
  $PG_BIN/pg_ctl -D "$SANDBOX_DIR/pg" -o "-p 54329 -k /tmp" -l "$SANDBOX_DIR/pg.log" start >/dev/null
for i in 1 2 3 4 5 6 7 8 9 10; do $PG_BIN/pg_isready -h 127.0.0.1 -p 54329 >/dev/null 2>&1 && break; sleep 0.5; done
$PG_BIN/psql -h 127.0.0.1 -p 54329 -U sandbox -d postgres -tc "select 1 from pg_database where datname='$SANDBOX_DB'" | grep -q 1 || \
  $PG_BIN/createdb -h 127.0.0.1 -p 54329 -U sandbox "$SANDBOX_DB"
npx tsx tests/sandbox/migrate.mts
npx tsx tests/sandbox/seed.mts
