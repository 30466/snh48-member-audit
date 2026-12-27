-- Independent links, never overwrite the catalogue or published selections.
CREATE TABLE identity_links (
 export_id BIGINT UNSIGNED NOT NULL,
 batch_id INT UNSIGNED NOT NULL,
 catalog_id INT UNSIGNED NOT NULL,
 source_kind ENUM('official','fan') NOT NULL,
 external_id VARCHAR(50) NOT NULL,
 official_sid VARCHAR(50) COLLATE utf8mb4_bin,
 fan_sid INT,
 source_member_id INT,
 decision ENUM('linked','review','missing') NOT NULL,
 evidence JSON NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(export_id,batch_id,catalog_id,source_kind,external_id),
 FOREIGN KEY(export_id) REFERENCES source_exports(id),
 FOREIGN KEY(batch_id) REFERENCES photo_batches(id),
 FOREIGN KEY(catalog_id) REFERENCES fan_catalogs(id),
 FOREIGN KEY(batch_id,official_sid) REFERENCES batch_members(batch_id,sid),
 FOREIGN KEY(catalog_id,fan_sid) REFERENCES fan_members(catalog_id,fan_sid),
 FOREIGN KEY(export_id,source_member_id) REFERENCES source_export_members(export_id,source_member_id),
 CHECK ((decision='linked')=(source_member_id IS NOT NULL)),
 CHECK ((source_kind='official' AND official_sid IS NOT NULL AND official_sid=external_id AND fan_sid IS NULL)
 OR (source_kind='fan' AND fan_sid IS NOT NULL AND CAST(fan_sid AS CHAR)=external_id AND official_sid IS NULL))
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
