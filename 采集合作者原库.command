#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
python3 -m member_audit.photo_db validate
conf="$HOME/.config/snh48-member-audit"
if [[ $# -eq 0 ]]; then
  if [[ ! -s "$conf/source.database" ]]; then
    echo "请先配置 source.database 与 source.cnf，详见 README.md。"
    exit 1
  fi
  set -- --database "$(cat "$conf/source.database")"
fi
exec python3 -m member_audit.partner --upgrade --images "$@"
