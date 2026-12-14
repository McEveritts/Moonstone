#!/usr/bin/env bash
# stop-server.sh - stop the harness Jellyfin instance and the Live TV static server.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR="${MOONSTONE_HARNESS_DIR:-$(cd "$HERE/../.." && pwd)/.harness}"

stop_pid() { # name pidfile
  local name="$1" file="$2" pid
  [[ -f "$file" ]] || { echo "$name: not running (no pid file)"; return 0; }
  pid="$(cat "$file")"
  if ! kill -0 "$pid" 2>/dev/null; then echo "$name: not running"; rm -f "$file"; return 0; fi
  kill -TERM "$pid"
  for _ in $(seq 1 30); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid"; echo "$name: killed (pid $pid)"; else echo "$name: stopped (pid $pid)"; fi
  rm -f "$file"
}

stop_pid jellyfin "$DIR/run/jellyfin.pid"
stop_pid static-server "$DIR/run/static-server.pid"
