#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
out="local/runs/$(date +%Y%m%d-%H%M%S)"
python3 -m member_audit.photo_db validate
python3 -m member_audit.photos -o "$out"
python3 -m member_audit.library "$out"
echo "归档完成。请重启本机图片库以载入新索引。"
