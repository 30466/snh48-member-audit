#!/usr/bin/env bash
# Run inside a private Linux scratch directory, with an isolated MySQL socket.
set -euo pipefail
umask 077
export BENCH_NGINX="${BENCH_NGINX:-$(command -v nginx)}"
pids=()
for engine in json sqlite static hybrid hybrid-lean hybrid-raw mysql; do
 node measure.ts "$engine" >"$engine.log" 2>&1 &
 pid=$!
 pids+=("$pid")
 until grep -qs '^idle-start' "$engine.log"; do
    if ! kill -0 "$pid" 2>/dev/null; then tail -c 900 "$engine.log"; exit 1; fi
    sleep 1
 done
 tail -4 "$engine.log"
done
for pid in "${pids[@]}"; do wait "$pid"; done
