#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
python3 -m member_audit.photo_db validate
exec python3 -m member_audit.source_export --config "$HOME/.config/cp-atlas/local.cnf" --database cp_local --label cp_local --images
