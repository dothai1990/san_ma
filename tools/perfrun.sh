#!/usr/bin/env bash
# Measure one scene in headless Edge and print the last [perf] line (steady frozen scene).
# Usage: tools/perfrun.sh "<query string without ?>" [label] [budget_ms]
# Needs python tools/serve.py running. Use freeze=1&ff=60 in the query so the scene is frozen and the numbers are pure rendering cost.
cd "$(dirname "$0")/.."
SP="${SCRATCH:-/d/Users/thaidv/AppData/Local/Temp/claude/861c63e851138fd2/4d8e9542-420a-40a7-893d-0a13d1f70e0f/scratchpad}"
Q="$1"; L="${2:-run}"; B="${3:-25000}"
bash tools/shot.sh "http://localhost:8000/game/?sim=1&autostart=1&seed=5&perflog=1&$Q" "$SP/$L.png" 500 900 "$B" | head -3
echo "== $L : $Q"
grep "\[perf\] t=" "$SP/$L.png.log" | tail -1 | sed 's/.*\[perf\]/[perf]/; s/", source.*//'
