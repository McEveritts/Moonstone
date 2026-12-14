#!/usr/bin/env bash
# stop-server.sh - stop the harness Jellyfin instance and the Live TV static server.
#
# Each daemon was started with setsid, so it leads its own process group; the
# whole group is signalled, which also ends ffmpeg children of the static server.
# A pid file is trusted only while that pid still runs the expected command, so a
# stale file (after a reboot, say) never signals an unrelated process.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR="${MOONSTONE_HARNESS_DIR:-$(cd "$HERE/../.." && pwd)/.harness}"

command_of() { # pid
  if [[ -r "/proc/$1/cmdline" ]]; then
    tr '\0' ' ' <"/proc/$1/cmdline"
  else
    ps -o command= -p "$1" 2>/dev/null || true
  fi
}

stop_pid() { # name pidfile expected-substring
  local name="$1" file="$2" expect="$3" pid cmd
  [[ -f "$file" ]] || { echo "$name: not running (no pid file)"; return 0; }
  pid="$(cat "$file")"
  if ! [[ "$pid" =~ ^[0-9]+$ ]] || ! kill -0 "$pid" 2>/dev/null; then
    echo "$name: not running"; rm -f "$file"; return 0
  fi
  cmd="$(command_of "$pid")"
  if [[ "$cmd" != *"$expect"* ]]; then
    echo "$name: pid $pid now runs something else; leaving it alone and removing the stale pid file"
    rm -f "$file"; return 0
  fi
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid"
  for _ in $(seq 1 30); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  if kill -0 "$pid" 2>/dev/null; then
    kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid"
    echo "$name: killed (pid $pid)"
  else
    kill -KILL -- "-$pid" 2>/dev/null || true # any children left in the group
    echo "$name: stopped (pid $pid)"
  fi
  rm -f "$file"
}

stop_pid jellyfin "$DIR/run/jellyfin.pid" "$DIR/data"
stop_pid static-server "$DIR/run/static-server.pid" "static-server.js"
