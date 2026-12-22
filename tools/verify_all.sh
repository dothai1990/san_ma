#!/usr/bin/env bash
# Run the full no-human verification set in headless Edge (each: errors count + "RUN DONE" line).
# Needs python tools/serve.py running. Usage: tools/verify_all.sh [outdir]
cd "$(dirname "$0")/.."
OUT="${1:-${SCRATCH:-/d/Users/thaidv/AppData/Local/Temp/claude/861c63e851138fd2/4d8e9542-420a-40a7-893d-0a13d1f70e0f/scratchpad}}"
BASE="sim=1&autostart=1&auto=1&seed=5&ff=1200"
run() {
  local L="$1" Q="$2"
  bash tools/shot.sh "http://localhost:8000/game/?$BASE&$Q" "$OUT/v_$L.png" 360 640 90000 | head -3 | tr '\n' ' '
  echo "== $L ($Q): $(grep -o 'RUN DONE.*' "$OUT/v_$L.png.log" | tail -1)"
}
run base ""
run rays "simfloor=rays"
run none "simfloor=none"
run mobile "q=mobile"
run dua "boss=dua&bossnow=1&q=mobile"
run choi "boss=choi&bossnow=1&q=mobile"
run baitap "boss=baitap&bossnow=1&q=mobile"
run goi "boss=goi&bossnow=1&q=mobile"
run dongho "boss=dongho&bossnow=1&q=mobile"
