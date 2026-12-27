#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
exec node src/jobs.ts official -o "local/official-runs/$(date -u +%Y%m%dT%H%M%SZ)" "$@"
