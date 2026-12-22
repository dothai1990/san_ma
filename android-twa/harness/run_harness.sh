#!/bin/bash
# Compile MiniHttpServer with JDK 17 and test it with System32 curl. Usage: bash run_harness.sh
JDK=/d/Users/thaidv/tools/android/jdk-17
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT="${TMP:-/tmp}/sanma_harness_out"
LOG="${TMP:-/tmp}/sanma_harness.log"
CURL='/c/Windows/System32/curl.exe'
PORT=47651

rm -rf "$OUT"; mkdir -p "$OUT"
"$JDK/bin/javac.exe" -d "$(cygpath -w "$OUT")" \
  "$(cygpath -w "$HERE/../app/src/standalone/java/vn/sanma/game/server/FileSource.java")" \
  "$(cygpath -w "$HERE/../app/src/standalone/java/vn/sanma/game/server/MiniHttpServer.java")" \
  "$(cygpath -w "$HERE/DesktopHarness.java")" || exit 1

"$JDK/bin/java.exe" -cp "$(cygpath -w "$OUT")" DesktopHarness "$(cygpath -w "$REPO")" $PORT 40 > "$LOG" 2>&1 &
JPID=$!
for i in $(seq 1 50); do grep -q PORT "$LOG" && break; sleep 0.2; done
P=$(grep PORT "$LOG" | awk '{print $2}')
echo "server port: $P"

t() { # label, curl args...
  local label="$1"; shift
  printf '%-34s ' "$label"
  "$CURL" -s -o /dev/null -w '%{http_code} %{content_type} size=%{size_download} redirect=%{redirect_url}\n' "$@"
}
B="http://127.0.0.1:$P"
t "GET /"                    "$B/"
t "GET /game"                "$B/game"
t "GET /game/"               "$B/game/"
t "GET /game/index.html"     "$B/game/index.html"
t "GET /game/js/main.js"     "$B/game/js/main.js"
t "GET vendor three.module"  "$B/game/vendor/three/build/three.module.js"
t "GET missing"              "$B/game/nope.js"
t "GET dir /game/js/"        "$B/game/js/"
t "GET dir /game/js"         "$B/game/js"
t "GET README.md (desktop only, not in APK)" "$B/game/README.md"
t "GET outside game /docs"   "$B/docs/MVP-PLAN.md"
t "traversal raw"            --path-as-is "$B/game/../docs/MVP-PLAN.md"
t "traversal raw deep"       --path-as-is "$B/game/js/../../docs/MVP-PLAN.md"
t "traversal %2e%2e"         --path-as-is "$B/game/%2e%2e/docs/MVP-PLAN.md"
t "traversal %2e%2e%2f"      --path-as-is "$B/game/%2e%2e%2fdocs/MVP-PLAN.md"
t "traversal backslash"      --path-as-is "$B/game/..%5cdocs/MVP-PLAN.md"
t "bad escape %zz"           --path-as-is "$B/game/%zz"
t "query string ignored"     "$B/game/js/main.js?v=1"
t "HEAD main.js"             -I "$B/game/js/main.js"
t "POST"                     -X POST -d x "$B/game/"
echo "--- headers of /game/js/main.js"
"$CURL" -s -D - -o /dev/null "$B/game/js/main.js"
echo "--- body identical to file?"
"$CURL" -s "$B/game/js/main.js" | cmp - "$REPO/game/js/main.js" && echo "main.js identical"
"$CURL" -s "$B/game/vendor/three/build/three.module.js" | cmp - "$REPO/game/vendor/three/build/three.module.js" && echo "three.module.js identical"

kill $JPID 2>/dev/null; wait $JPID 2>/dev/null
sleep 0.5
printf 'after stop: '; "$CURL" -s -o /dev/null -w '%{http_code}\n' --max-time 3 "$B/game/" || echo "connection refused (server stopped)"
