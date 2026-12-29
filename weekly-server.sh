#!/bin/bash
# Run via systemd as root. Only preparation and publication require privileges.
set -euo pipefail
umask 077
cd /opt/snh48-member-audit
export PATH=/www/server/nodejs/v24.22.1/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin
site=/www/storage/photo.abm48.com
cfg=/root/.config/snh48-member-audit
worker=/var/lib/photo_collect/.config/snh48-member-audit
case "${1:-}" in ""|--offline-check|--publish-local|--check) ;; *) exit 2 ;; esac
as_worker() { runuser -u photo_collect -- "$@"; }
exec 9>/run/photo-weekly.lock
flock -n 9 || exit 1
[[ $(df -B1 --output=avail "$site"|tail -1) -gt 5368709120 ]] || { echo "空间不足 5 GiB"; exit 1; }
as_worker mysql --defaults-file="$worker/writer.cnf" -BN snh48_photos -e 'SELECT version,script,checksum,success FROM flyway_schema_history ORDER BY installed_rank' | cmp - weekly-schema.tsv
as_worker test -s "$worker/restore-sandbox.cnf"
as_worker test -f "$worker/unattended"
for dir in images previews; do
  [[ $(realpath "local/$dir") == "$site/$dir" ]]
done
previous="$site/catalog.json"
if [[ -L "$site/current" ]]; then previous="$site/current/catalog.json"; fi
as_worker bash -c 'umask 077; cat >local/catalog.json' <"$previous"
if [[ ${1:-} != --offline-check && ${1:-} != --publish-local ]]; then
  chmod 600 "$cfg/source.cnf"
  for key in user password; do
    grep -Eq "^${key}=.+" "$cfg/source.cnf" || { echo "请填写 source.cnf 的 $key"; exit 1; }
  done
  db=$(cat "$cfg/source.database")
  [[ "$db" =~ ^[a-zA-Z0-9_]+$ ]]
  as_worker bash -c 'umask 077; cat >"$1"; chmod 600 "$1"' _ "$worker/source.cnf" <"$cfg/source.cnf"
  trap 'as_worker rm -f "$worker/source.cnf"' EXIT
  as_worker mysql --defaults-file="$worker/source.cnf" --protocol=TCP --ssl-mode=REQUIRED --connect-timeout=12 -BN "$db" -e 'SELECT 1 FROM member_details_zh LIMIT 1' >/dev/null 2>&1 || { echo "源库连接或读取失败"; exit 1; }
  [[ ${1:-} != --check ]] || exit 0
  as_worker node src/jobs.ts partner --images --database "$db"
  as_worker rm -f "$worker/source.cnf"
  as_worker node src/jobs.ts official
  as_worker node src/jobs.ts fans --weekly
  as_worker node src/jobs.ts retired
fi
as_worker node src/jobs.ts mapping
as_worker node src/jobs.ts catalog --weekly
as_worker node src/exportStatic.ts
# Existing uploads already carry a read ACL. Newly written files are private.
find "$site/images" "$site/previews" -type f -user photo_collect -exec setfacl -m u:photo_api:r {} +
tmp=$(mktemp "$site/.catalog.XXXXXXXX")
trap 'rm -f "$tmp"; as_worker rm -f "$worker/source.cnf"' EXIT
as_worker cat local/catalog.json >"$tmp"
chgrp photo_api "$tmp"
chmod 640 "$tmp"
runuser -u photo_api -- node --input-type=module - "$tmp" "$site" "$previous" <<'JS'
import fs from "node:fs";
const [file,dir,previous]=process.argv.slice(2);
const photos=JSON.parse(fs.readFileSync(file)).flatMap(m=>m.photos);
const old=JSON.parse(fs.readFileSync(previous)).flatMap(m=>m.photos);
if(!photos.length || photos.length<old.length*0.8) throw Error("发布数量异常");
for(const p of photos) {
  if(p.path && /^images\/[a-f0-9]{2}\/[a-f0-9]{64}\.(jpg|webp|png)$/.test(p.path))
    fs.accessSync(dir+"/"+p.path,fs.constants.R_OK);
  if(!p.url) fs.accessSync(dir+"/previews/"+p.sha+".webp",fs.constants.R_OK);
}
console.log("候选索引可读",photos.length);
JS
[[ ${1:-} != --offline-check ]] || exit 0
# Immutable public shards and private files. Switch one pointer only after all checks.
version=$(as_worker node -p 'require("./local/public/data/home.json").version')
[[ "$version" =~ ^[a-f0-9]{16}$ ]]
install -d -m 711 "$site/releases"
setfacl -m u:www:--x "$site"
stage=$(mktemp -d "$site/releases/.build.XXXXXXXX")
link="$site/.current-$$"
trap 'rm -f "$tmp" "$link"' EXIT
mv "$tmp" "$stage/catalog.json"
as_worker cat local/allow.json >"$stage/allow.json"
as_worker cat local/public/data/home.json >"$stage/home.json"
chgrp photo_api "$stage/"*.json
chmod 640 "$stage/"*.json
chmod 711 "$stage"
setfacl -m u:www:r "$stage/home.json"
mkdir "$stage/public"
# Validate filenames and data before writing files owned by the publisher.
as_worker node src/release.ts send "local/public/data/$version" | node src/release.ts receive "$stage/public"
runuser -u www -- test -r "$stage/home.json"
runuser -u www -- test -r "$stage/public/index.json"
runuser -u photo_api -- test -r "$stage/allow.json"
if [[ -d "$site/releases/$version" ]]; then
  diff -qr "$stage" "$site/releases/$version"
  rm -r -- "$stage"
else
  mv "$stage" "$site/releases/$version"
fi
ln -s "releases/$version" "$link"
mv -Tf "$link" "$site/current"
echo "已发布"
