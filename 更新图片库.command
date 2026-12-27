#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if command -v flock >/dev/null; then
  mkdir -p local
  exec 9>local/update.lock
  flock -n 9 || { echo '已有任务在运行'; exit 1; }
fi
out="local/runs/$(date +%Y%m%d-%H%M%S)"
python3 -m member_audit.photo_db validate
python3 -m member_audit.photos -o "$out"
python3 -m member_audit.library "$out"
echo "归档完成。图库将在下一次请求时自动读取新索引。"
