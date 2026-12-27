CREATE TABLE photo_batches (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    manifest_sha CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    fetched_at DATETIME NOT NULL,
    imported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE batch_members (
    batch_id INT UNSIGNED NOT NULL,
    sid VARCHAR(50) NOT NULL,
    official_name VARCHAR(255) NOT NULL,
    group_code VARCHAR(24) NOT NULL,
    member_id INT NULL,
    match_status ENUM('matched','multiple_official','missing_sid','multiple_local','name_conflict') NOT NULL,
    PRIMARY KEY (batch_id,sid),
    UNIQUE (batch_id,member_id),
    FOREIGN KEY (batch_id) REFERENCES photo_batches(id),
    FOREIGN KEY (member_id) REFERENCES member_snapshot(唯一ID),
    CHECK ((match_status='matched') = (member_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE captured_photos (
    batch_id INT UNSIGNED NOT NULL,
    sid VARCHAR(50) NOT NULL,
    kind ENUM('avatar','full_body') NOT NULL,
    position_no INT UNSIGNED NOT NULL,
    source_url VARCHAR(512) NOT NULL,
    fetch_status VARCHAR(24) NOT NULL,
    observed_at DATETIME NOT NULL,
    file_sha CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    PRIMARY KEY (batch_id,sid,kind,position_no),
    FOREIGN KEY (batch_id,sid) REFERENCES batch_members(batch_id,sid),
    FOREIGN KEY (file_sha) REFERENCES photo_files(sha256),
    CHECK ((fetch_status IN ('ok','shared')) = (file_sha IS NOT NULL)),
    CHECK (position_no BETWEEN 1 AND 4 AND (kind='full_body' OR position_no=1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
