-- Partner exports and retired URL probes share a chronological ledger.
CREATE TABLE archive_observations (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 export_id BIGINT UNSIGNED NULL,
 source_url TEXT NOT NULL,
 observed_at DATETIME(3) NOT NULL,
 fetch_status VARCHAR(24) NOT NULL,
 file_sha CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
 INDEX(export_id),
 FOREIGN KEY(export_id) REFERENCES source_exports(id),
 FOREIGN KEY(file_sha) REFERENCES photo_files(sha256),
 CHECK ((fetch_status='ok')=(file_sha IS NOT NULL))
);
