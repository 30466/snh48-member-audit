export function queries(e: number, b: number, c: number) {
  return [
    `SELECT JSON_ARRAY(m.source_member_id,
      profile->'$."姓名"',profile->'$."SID"',profile->'$."口袋ID"',profile->'$."所属团体"',
      profile->'$."所属队伍"',profile->'$."期数"',profile->'$."入团时间"',f.storage_path)
      FROM source_export_members m LEFT JOIN original_photos o ON o.member_id=m.source_member_id
      AND o.kind='avatar' AND o.position_no=1 AND o.original_path=profile->>'$."头像"'
      LEFT JOIN photo_files f ON f.sha256=COALESCE(o.file_sha,(SELECT file_sha FROM link_checks WHERE url_key=UNHEX(SHA2(o.original_path,256)) AND file_sha IS NOT NULL ORDER BY id DESC LIMIT 1)) WHERE export_id=${e}`,
    `SELECT JSON_ARRAY(m.sid,official_name,group_code,f.storage_path)
      FROM batch_members m LEFT JOIN captured_photos p ON p.batch_id=m.batch_id AND p.sid=m.sid AND p.kind='avatar'
      LEFT JOIN photo_files f ON f.sha256=p.file_sha WHERE m.batch_id=${b}`,
    `SELECT JSON_ARRAY(s.fan_sid,s.source_path,f.storage_path)
      FROM fan_slots s JOIN fan_versions v USING(catalog_id,version_code)
      LEFT JOIN fan_downloads d ON d.source_path=s.source_path AND d.file_sha IS NOT NULL
      LEFT JOIN photo_files f ON f.sha256=d.file_sha WHERE s.catalog_id=${c} AND s.slot='DTM'
      ORDER BY f.storage_path IS NULL,v.version_year DESC,s.source_path`,
    `SELECT JSON_ARRAY(m.fan_sid,display_name,
      GROUP_CONCAT(DISTINCT team ORDER BY team SEPARATOR ' / '),GROUP_CONCAT(DISTINCT historical_sid))
      FROM fan_members m LEFT JOIN fan_identities i USING(catalog_id,fan_sid)
      WHERE m.catalog_id=${c} GROUP BY m.fan_sid,display_name`,
  ];
}
