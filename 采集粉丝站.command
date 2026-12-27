#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
python3 -m member_audit.photo_db validate
exec python3 -u -m member_audit.fans "$@"
