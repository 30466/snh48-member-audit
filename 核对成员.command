#!/bin/bash
set -eu
umask 077
cd "$(dirname "$0")"
if curl -fsS http://127.0.0.1:18809/state >/dev/null 2>&1; then open http://127.0.0.1:18809; exit; fi
if [ ! -d node_modules ]; then npm ci; fi
npm run build
(sleep 2; open http://127.0.0.1:18809/) &
exec node src/api.ts
