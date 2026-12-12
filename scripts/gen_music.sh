#!/usr/bin/env bash
# Render the title and game tracks, one model process per track, under the
# GPU lock that other ACE-Step jobs on this machine use. Logs peak memory.
# Usage: scripts/gen_music.sh <ace-step-root> <out-dir>
set -u
ACE="$1"; OUT="$2"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
LOG="$OUT/gen.log"
: > "$LOG"

until mkdir /tmp/hagale-gpu.lock 2>/dev/null; do echo "waiting for GPU lock $(date +%T)" >> "$LOG"; sleep 15; done
trap 'rmdir /tmp/hagale-gpu.lock 2>/dev/null' EXIT
echo "lock acquired $(date +%T)" >> "$LOG"

rc_all=0
for track in title game; do
  echo "=== $track start $(date +%T)" >> "$LOG"
  ACESTEP_GENERATION_TIMEOUT=3600 /usr/bin/time -l "$ACE/.venv/bin/python" "$HERE/gen_music.py" "$ACE" "$OUT" "$track" >> "$LOG" 2>&1
  rc=$?
  echo "=== $track exit=$rc $(date +%T)" >> "$LOG"
  [ "$rc" -ne 0 ] && rc_all=$rc
done
exit "$rc_all"
