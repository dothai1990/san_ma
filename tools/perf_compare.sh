#!/usr/bin/env bash
# Before/after table: q=full vs q=mobile for 3 ghosts + gun and three bosses (frozen scenes, noroom=1). Needs tools/serve.py.
cd "$(dirname "$0")/.."
OUT="${1:-/d/Users/thaidv/AppData/Local/Temp/claude/861c63e851138fd2/4d8e9542-420a-40a7-893d-0a13d1f70e0f/scratchpad/perf_table.txt}"
: > "$OUT"
for Q in full mobile; do
  for S in "ghosts|perfghosts=nam,sua,oc&perfage=6&freeze=1&ff=60" \
           "dua|boss=dua&bossnow=1&freeze=8&ff=240" \
           "choi|boss=choi&bossnow=1&freeze=8&ff=240" \
           "goi|boss=goi&bossnow=1&freeze=8&ff=240"; do
    N="${S%%|*}"; P="${S#*|}"
    echo "### $Q $N" >> "$OUT"
    bash tools/perfrun.sh "q=$Q&noroom=1&$P" "pc_${Q}_$N" 40000 2>&1 | tail -1 >> "$OUT"
  done
done
echo done >> "$OUT"
