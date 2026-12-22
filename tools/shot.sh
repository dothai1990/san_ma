#!/usr/bin/env bash
# Headless Edge screenshot + console log.  Usage: tools/shot.sh <url> <out.png> [width] [height] [budget_ms]
# Prints the number of console errors (lines with ERROR:CONSOLE or Uncaught) found in <out>.log.
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
URL="$1"; OUT="$2"; W="${3:-420}"; H="${4:-860}"; B="${5:-6000}"
WOUT=$(cygpath -w "$OUT")
"$EDGE" --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --hide-scrollbars \
  --window-size="$W,$H" --virtual-time-budget="$B" --enable-logging=stderr --v=0 \
  --screenshot="$WOUT" "$URL" > "$OUT.log" 2>&1
echo "errors: $(grep -c 'ERROR:CONSOLE\|Uncaught' "$OUT.log")"
grep 'ERROR:CONSOLE\|Uncaught' "$OUT.log" | head -5 | cut -c1-300
