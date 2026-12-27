#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
node src/jobs.ts validate
exec node src/jobs.ts source --config "$HOME/.config/cp-atlas/local.cnf" --database cp_local --label cp_local --images
