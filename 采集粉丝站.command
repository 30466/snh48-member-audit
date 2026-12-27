#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
node src/jobs.ts validate
exec node src/jobs.ts fans "$@"
