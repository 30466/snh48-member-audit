#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
exec python3 -m member_audit.photos -o "local/official-runs/$(date -u +%Y%m%dT%H%M%SZ)" "$@"
