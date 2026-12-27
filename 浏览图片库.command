#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
    python3 -m venv .venv
    .venv/bin/python -m pip install -r requirements-site.txt
fi
python3 -m member_audit.library
(sleep 1; open http://127.0.0.1:18808/) &
exec .venv/bin/python -m member_audit.site
