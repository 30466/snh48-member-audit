#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
mkdir -p local
# Linux scheduled jobs share one advisory lock. A killed job releases it automatically.
if command -v flock >/dev/null; then
  exec 9>local/weekly.lock
  flock -n 9 || { echo "本周任务仍在运行"; exit 1; }
fi
trap 'echo "$(date -u) 周任务退出码 $?"' EXIT
echo "$(date -u) 开始三源采集"
node src/jobs.ts validate
result=0
/bin/bash 采集官网.command || result=1
/bin/bash 采集合作者原库.command || result=1
/bin/bash 采集粉丝站.command --weekly || result=1
if [[ "$result" != 0 ]]; then
  echo "采集未完成，保留上次网站索引"
  exit 1
fi
node src/jobs.ts retired
node src/jobs.ts mapping
node src/jobs.ts catalog --weekly
node src/exportStatic.ts
