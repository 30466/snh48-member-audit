ALTER TABLE identity_links
 ADD COLUMN rule_version SMALLINT UNSIGNED NOT NULL DEFAULT 1,
 DROP PRIMARY KEY,
 ADD PRIMARY KEY(export_id,batch_id,catalog_id,rule_version,source_kind,external_id);
