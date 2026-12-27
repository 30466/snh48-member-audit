-- Fan catalogue revisions are independent of official releases and cp_gallery.
CREATE TABLE fan_catalogs (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 manifest CHAR(64) CHARACTER SET ascii NOT NULL UNIQUE,
 source_url VARCHAR(512) NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE fan_members (
 catalog_id INT UNSIGNED NOT NULL,
 fan_sid INT NOT NULL,
 display_name VARCHAR(100) NOT NULL,
 roman VARCHAR(100) NOT NULL,
 member_id INT NULL,
 PRIMARY KEY(catalog_id,fan_sid),
 FOREIGN KEY(catalog_id) REFERENCES fan_catalogs(id),
 FOREIGN KEY(member_id) REFERENCES member_snapshot(唯一ID)
);
CREATE TABLE fan_identities (
 catalog_id INT UNSIGNED NOT NULL,
 fan_sid INT NOT NULL,
 team VARCHAR(64) NOT NULL,
 historical_sid INT NOT NULL,
 relative_id INT NOT NULL,
 PRIMARY KEY(catalog_id,fan_sid,team,historical_sid),
 FOREIGN KEY(catalog_id,fan_sid) REFERENCES fan_members(catalog_id,fan_sid)
);
CREATE TABLE fan_versions (
 catalog_id INT UNSIGNED NOT NULL,
 version_code VARCHAR(80) NOT NULL,
 version_year SMALLINT NOT NULL,
 PRIMARY KEY(catalog_id,version_code),
 FOREIGN KEY(catalog_id) REFERENCES fan_catalogs(id)
);
CREATE TABLE fan_editions (
 catalog_id INT UNSIGNED NOT NULL,
 fan_sid INT NOT NULL,
 version_code VARCHAR(80) NOT NULL,
 team VARCHAR(64) NOT NULL,
 published_on DATE NULL,
 PRIMARY KEY(catalog_id,fan_sid,version_code,team),
 FOREIGN KEY(catalog_id,fan_sid) REFERENCES fan_members(catalog_id,fan_sid),
 FOREIGN KEY(catalog_id,version_code) REFERENCES fan_versions(catalog_id,version_code)
);
CREATE TABLE fan_slots (
 catalog_id INT UNSIGNED NOT NULL,
 fan_sid INT NOT NULL,
 version_code VARCHAR(80) NOT NULL,
 team VARCHAR(64) NOT NULL,
 slot CHAR(3) NOT NULL,
 source_path VARCHAR(384) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 PRIMARY KEY(catalog_id,fan_sid,version_code,team,slot),
 INDEX(source_path),
 FOREIGN KEY(catalog_id,fan_sid,version_code,team) REFERENCES fan_editions(catalog_id,fan_sid,version_code,team)
);
CREATE TABLE fan_downloads (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 source_path VARCHAR(384) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 observed_at DATETIME NOT NULL,
 fetch_status VARCHAR(24) NOT NULL,
 file_sha CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
 INDEX(source_path,id),
 FOREIGN KEY(file_sha) REFERENCES photo_files(sha256),
 CHECK ((fetch_status='ok')=(file_sha IS NOT NULL))
);
