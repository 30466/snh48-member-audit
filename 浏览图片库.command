#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then npm ci; fi
npm run build
npm run publish:data
(sleep 1; open http://127.0.0.1:18808/) &
exec node server.ts
