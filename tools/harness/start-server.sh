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

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR="${MOONSTONE_HARNESS_DIR:-$(cd "$HERE/../.." && pwd)/.harness}"
PORT="${MOONSTONE_JF_PORT:-18096}"
STATIC_PORT="${MOONSTONE_STATIC_PORT:-18097}"
JELLYFIN_BIN="${JELLYFIN_BIN:-/usr/lib/jellyfin/bin/jellyfin}"
WEB_DIR="${JELLYFIN_WEB_DIR:-/usr/share/jellyfin/web}"
FFMPEG="${MOONSTONE_FFMPEG:-/usr/lib/jellyfin-ffmpeg/ffmpeg}"
JEMALLOC="${JELLYFIN_JEMALLOC:-/usr/lib/jellyfin/libjemalloc.so}"
export MOONSTONE_HARNESS_DIR="$DIR" MOONSTONE_JF_PORT="$PORT" MOONSTONE_STATIC_PORT="$STATIC_PORT" MOONSTONE_FFMPEG="$FFMPEG"

die() { echo "start-server: $*" >&2; exit 1; }
alive() { [[ -f "$1" ]] && kill -0 "$(cat "$1")" 2>/dev/null; }

[[ -x "$JELLYFIN_BIN" ]] || die "jellyfin binary not found at $JELLYFIN_BIN"
[[ -d "$WEB_DIR" ]] || die "jellyfin-web not found at $WEB_DIR"
[[ -x "$FFMPEG" ]] || die "ffmpeg not found at $FFMPEG"
[[ -d "$DIR/media" ]] || die "no media at $DIR/media - run generate-library.js first"

mkdir -p "$DIR"/{config,data,cache,log,run,recordings}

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
if alive "$DIR/run/static-server.pid"; then
  echo "static server already running (pid $(cat "$DIR/run/static-server.pid"))"
else
  setsid nohup node "$HERE/static-server.js" >>"$DIR/log/static-server.log" 2>&1 </dev/null &
  echo $! >"$DIR/run/static-server.pid"
  echo "static server started (pid $!) on 127.0.0.1:$STATIC_PORT"
fi

# --- Jellyfin
if alive "$DIR/run/jellyfin.pid"; then
  echo "jellyfin already running (pid $(cat "$DIR/run/jellyfin.pid"))"
else
  if ss -ltn "( sport = :$PORT )" | grep -q LISTEN; then die "port $PORT is already in use by another process"; fi
  PRELOAD=""
  [[ -f "$JEMALLOC" ]] && PRELOAD="$JEMALLOC"
  setsid nohup env ${PRELOAD:+LD_PRELOAD="$PRELOAD"} MALLOC_TRIM_THRESHOLD_=131072 \
    "$JELLYFIN_BIN" \
      --datadir "$DIR/data" --configdir "$DIR/config" --cachedir "$DIR/cache" --logdir "$DIR/log" \
      --webdir "$WEB_DIR" --ffmpeg "$FFMPEG" --nonetchange \
      >>"$DIR/log/jellyfin-stdout.log" 2>&1 </dev/null &
  echo $! >"$DIR/run/jellyfin.pid"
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
echo "OK: Jellyfin http://127.0.0.1:$PORT (pid $JF_PID), static http://127.0.0.1:$STATIC_PORT (pid $(cat "$DIR/run/static-server.pid"))"
