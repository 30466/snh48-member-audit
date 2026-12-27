-- Clear provisional links created during the first fan catalogue rehearsal.
-- No original or official row is touched. Reconciliation comes later.
UPDATE fan_members SET member_id=NULL WHERE member_id IS NOT NULL;

CREATE TABLE source_exports (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
 source_label VARCHAR(64) NOT NULL,
 captured_at DATETIME(6) NOT NULL,
 manifest_sha CHAR(64) CHARACTER SET ascii NOT NULL,
 UNIQUE(source_label,captured_at)
);
CREATE TABLE source_export_members (
 export_id BIGINT UNSIGNED NOT NULL,
 source_member_id INT NOT NULL,
 profile JSON NOT NULL,
 PRIMARY KEY(export_id,source_member_id),
 FOREIGN KEY(export_id) REFERENCES source_exports(id)
);
CREATE TABLE source_export_images (
 export_id BIGINT UNSIGNED NOT NULL,
 source_member_id INT NOT NULL,
 kind VARCHAR(24) NOT NULL,
 position_no INT NOT NULL,
 source_url TEXT NOT NULL,
 PRIMARY KEY(export_id,source_member_id,kind,position_no),
 FOREIGN KEY(export_id,source_member_id) REFERENCES source_export_members(export_id,source_member_id)
);
