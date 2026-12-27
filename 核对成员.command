#!/bin/bash
set -eu
umask 077
cd "$(dirname "$0")"
out="$HOME/Documents/成员资料核对"
mkdir -p "$out"
stamp=$(date +%Y%m%d-%H%M%S)
report="$out/成员资料差异-$stamp.html"
echo '1  官网对比上一次快照（默认）'
echo '2  官网对比本机 MySQL 只读副本'
echo '3  仅采集官网快照'
echo '4  运行合成示例（离线）'
echo '5  采集当前官网照片并生成离线相册（约数百 MB）'
read -r -p '请选择 [1] ' mode
mode=${mode:-1}
case "$mode" in
  1|2|3) ;;
  4) python3 -m member_audit compare --demo -o "$report"; open "$report"; exit ;;
  5) python3 -m member_audit.photos -o "$out/官网照片-$stamp"; open "$out/官网照片-$stamp/相册.html"; exit ;;
  *) echo '请选择 1 到 5'; exit 1 ;;
esac
prior=''
for file in "$out"/官网-[0-9]*.json; do
  if [ -f "$file" ] && { [ -z "$prior" ] || [ "$file" -nt "$prior" ]; }; then prior=$file; fi
done
current="$out/官网-$stamp.json"
python3 -m member_audit fetch -o "$current"
if [ "$mode" = 3 ]; then exit; fi
if [ "$mode" = 1 ]; then
  if [ -z "$prior" ]; then
    echo '已保存首次基线。下次运行即可对比。'
    exit
  fi
  python3 -m member_audit compare --previous "$prior" --snapshot "$current" -o "$report"
else
  read -r -p '本机数据库名 ' database
  read -r -p '只读用户名 ' username
  read -r -p 'MySQL socket [/tmp/mysql.sock] ' socket
  python3 -m member_audit compare --database "$database" --user "$username" \
    --socket "${socket:-/tmp/mysql.sock}" --snapshot "$current" -o "$report"
fi
open "$report"
