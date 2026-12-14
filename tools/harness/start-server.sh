#!/usr/bin/env bash
# start-server.sh - start the disposable, loopback-only Jellyfin instance
# (plus the Live TV static server) for the Moonstone visual-test harness.
#
# Runs as the current user; never touches the system jellyfin service or its
# /etc, /var/lib, /var/cache directories. All state lives in $MOONSTONE_HARNESS_DIR.
#
# Env overrides:
#   MOONSTONE_HARNESS_DIR  (default <repo>/.harness)
#   MOONSTONE_JF_PORT      (default 18096)   MOONSTONE_STATIC_PORT (default 18097)
#   JELLYFIN_BIN           (default /usr/lib/jellyfin/bin/jellyfin)
#   JELLYFIN_WEB_DIR       (default /usr/share/jellyfin/web)
#   MOONSTONE_FFMPEG       (default /usr/lib/jellyfin-ffmpeg/ffmpeg)
#   JELLYFIN_JEMALLOC      (default /usr/lib/jellyfin/libjemalloc.so, used if present)
set -euo pipefail
# The instance's database holds password hashes and API tokens: keep it private.
umask 077

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR="${MOONSTONE_HARNESS_DIR:-$(cd "$HERE/../.." && pwd)/.harness}"
PORT="${MOONSTONE_JF_PORT:-18096}"
STATIC_PORT="${MOONSTONE_STATIC_PORT:-18097}"
JELLYFIN_BIN="${JELLYFIN_BIN:-/usr/lib/jellyfin/bin/jellyfin}"
WEB_DIR="${JELLYFIN_WEB_DIR:-/usr/share/jellyfin/web}"
FFMPEG="${MOONSTONE_FFMPEG:-/usr/lib/jellyfin-ffmpeg/ffmpeg}"
JEMALLOC="${JELLYFIN_JEMALLOC:-/usr/lib/jellyfin/libjemalloc.so}"
export MOONSTONE_HARNESS_DIR="$DIR" MOONSTONE_JF_PORT="$PORT" MOONSTONE_STATIC_PORT="$STATIC_PORT" MOONSTONE_FFMPEG="$FFMPEG"

STARTED=0
OK=0
# If startup fails after this run started a daemon, stop what it started.
on_exit() {
  if [[ "$OK" -eq 0 && "$STARTED" -eq 1 ]]; then
    echo "start-server: startup failed; stopping the processes it started" >&2
    "$HERE/stop-server.sh" >&2 || true
  fi
}
trap on_exit EXIT
die() { echo "start-server: $*" >&2; exit 1; }
# A pid file counts only while its pid still runs the expected command, so a
# stale file whose pid now belongs to something else isn't taken for the server.
command_of() { # pid
  if [[ -r "/proc/$1/cmdline" ]]; then
    tr '\0' ' ' <"/proc/$1/cmdline"
  else
    ps -o command= -p "$1" 2>/dev/null || true
  fi
}
alive() { # pidfile expected-substring
  local pid
  [[ -f "$1" ]] || return 1
  pid="$(cat "$1")"
  [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null && [[ "$(command_of "$pid")" == *"$2"* ]]
}
listening() { ss -ltn "( sport = :$1 )" | grep -q LISTEN; }
# A TCP port number from 1 to the given maximum, written without leading zeros.
valid_port() { [[ "$1" =~ ^[1-9][0-9]{0,4}$ ]] && (( $1 <= $2 )); }

# Jellyfin's HTTPS port is set to PORT + 824, so PORT can go no higher than 64711.
valid_port "$PORT" 64711 || die "MOONSTONE_JF_PORT must be a number from 1 to 64711 (got '$PORT')"
valid_port "$STATIC_PORT" 65535 || die "MOONSTONE_STATIC_PORT must be a number from 1 to 65535 (got '$STATIC_PORT')"
[[ "$PORT" != "$STATIC_PORT" ]] || die "MOONSTONE_JF_PORT and MOONSTONE_STATIC_PORT must differ"

[[ -x "$JELLYFIN_BIN" ]] || die "jellyfin binary not found at $JELLYFIN_BIN"
[[ -d "$WEB_DIR" ]] || die "jellyfin-web not found at $WEB_DIR"
[[ -x "$FFMPEG" ]] || die "ffmpeg not found at $FFMPEG"
[[ -d "$DIR/media" ]] || die "no media at $DIR/media - run generate-library.js first"

mkdir -p "$DIR"/{config,data,cache,log,run,recordings}
chmod 700 "$DIR"

# --- network.xml: loopback-only HTTP, no HTTPS/IPv6/UPnP/discovery/remote access.
# Written on every start so the instance can never drift to a wider bind.
cat > "$DIR/config/network.xml" <<XML
<?xml version="1.0" encoding="utf-8"?>
<NetworkConfiguration xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <BaseUrl />
  <EnableHttps>false</EnableHttps>
  <RequireHttps>false</RequireHttps>
  <InternalHttpPort>${PORT}</InternalHttpPort>
  <InternalHttpsPort>$((PORT + 824))</InternalHttpsPort>
  <PublicHttpPort>${PORT}</PublicHttpPort>
  <PublicHttpsPort>$((PORT + 824))</PublicHttpsPort>
  <AutoDiscovery>false</AutoDiscovery>
  <EnableUPnP>false</EnableUPnP>
  <EnableIPv4>true</EnableIPv4>
  <EnableIPv6>false</EnableIPv6>
  <EnableRemoteAccess>false</EnableRemoteAccess>
  <LocalNetworkSubnets>
    <string>127.0.0.0/8</string>
  </LocalNetworkSubnets>
  <LocalNetworkAddresses>
    <string>127.0.0.1</string>
  </LocalNetworkAddresses>
  <KnownProxies />
  <IgnoreVirtualInterfaces>true</IgnoreVirtualInterfaces>
  <VirtualInterfaceNames>
    <string>veth</string>
  </VirtualInterfaceNames>
  <EnablePublishedServerUriByRequest>false</EnablePublishedServerUriByRequest>
  <PublishedServerUriBySubnet />
  <RemoteIPFilter />
  <IsRemoteIPFilterBlacklist>false</IsRemoteIPFilterBlacklist>
</NetworkConfiguration>
XML

# --- static Live TV server
if alive "$DIR/run/static-server.pid" static-server.js; then
  echo "static server already running (pid $(cat "$DIR/run/static-server.pid"))"
else
  if listening "$STATIC_PORT"; then die "port $STATIC_PORT is already in use by another process"; fi
  setsid nohup node "$HERE/static-server.js" >>"$DIR/log/static-server.log" 2>&1 </dev/null &
  echo $! >"$DIR/run/static-server.pid"
  STARTED=1
  for _ in $(seq 1 20); do
    if curl -fsS -m 1 "http://127.0.0.1:$STATIC_PORT/healthz" >/dev/null 2>&1; then break; fi
    alive "$DIR/run/static-server.pid" static-server.js || die "static server exited during startup; see $DIR/log/static-server.log"
    sleep 0.25
  done
  curl -fsS -m 2 "http://127.0.0.1:$STATIC_PORT/healthz" >/dev/null || die "static server did not answer on 127.0.0.1:$STATIC_PORT"
  echo "static server started (pid $(cat "$DIR/run/static-server.pid")) on 127.0.0.1:$STATIC_PORT"
fi

# --- Jellyfin
if alive "$DIR/run/jellyfin.pid" "$DIR/data"; then
  echo "jellyfin already running (pid $(cat "$DIR/run/jellyfin.pid"))"
else
  if listening "$PORT"; then die "port $PORT is already in use by another process"; fi
  ENV_ARGS=(MALLOC_TRIM_THRESHOLD_=131072)
  if [[ -f "$JEMALLOC" ]]; then ENV_ARGS+=("LD_PRELOAD=$JEMALLOC"); fi
  setsid nohup env "${ENV_ARGS[@]}" \
    "$JELLYFIN_BIN" \
      --datadir "$DIR/data" --configdir "$DIR/config" --cachedir "$DIR/cache" --logdir "$DIR/log" \
      --webdir "$WEB_DIR" --ffmpeg "$FFMPEG" --nonetchange \
      >>"$DIR/log/jellyfin-stdout.log" 2>&1 </dev/null &
  echo $! >"$DIR/run/jellyfin.pid"
  STARTED=1
  echo "jellyfin started (pid $!)"
fi
JF_PID="$(cat "$DIR/run/jellyfin.pid")"

# --- wait for the HTTP API (bounded: 90 s)
for _ in $(seq 1 90); do
  if curl -fsS -m 2 "http://127.0.0.1:$PORT/System/Info/Public" >/dev/null 2>&1; then break; fi
  kill -0 "$JF_PID" 2>/dev/null || die "jellyfin exited during startup; see $DIR/log/jellyfin-stdout.log"
  sleep 1
done
curl -fsS -m 2 "http://127.0.0.1:$PORT/System/Info/Public" >/dev/null || die "jellyfin did not answer on 127.0.0.1:$PORT within 90 s"

# --- verify the listeners: Jellyfin must listen on 127.0.0.1:$PORT and nothing wider.
LISTEN="$(ss -Hltnup 2>/dev/null | grep "pid=$JF_PID," || true)"
echo "jellyfin listeners:"; echo "$LISTEN" | awk '{print "  " $1 " " $5}'
BAD="$(echo "$LISTEN" | awk '{print $5}' | grep -v '^127\.0\.0\.1:' || true)"
if [[ -n "$BAD" ]]; then
  echo "start-server: jellyfin is listening beyond loopback: $BAD - stopping it" >&2
  "$HERE/stop-server.sh" >&2 || true
  exit 2
fi
echo "$LISTEN" | grep -q "127.0.0.1:$PORT " || die "expected a listener on 127.0.0.1:$PORT"
OK=1
echo "OK: Jellyfin http://127.0.0.1:$PORT (pid $JF_PID), static http://127.0.0.1:$STATIC_PORT (pid $(cat "$DIR/run/static-server.pid"))"
