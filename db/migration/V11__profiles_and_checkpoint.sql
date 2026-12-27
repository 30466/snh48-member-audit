CREATE TABLE official_profile_runs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 captured_at DATETIME(3) NOT NULL,
 source_url VARCHAR(255) NOT NULL,
 manifest_sha CHAR(64) NOT NULL,
 member_count INT UNSIGNED NOT NULL
);
CREATE TABLE official_profiles (
 run_id BIGINT UNSIGNED NOT NULL,
 sid VARCHAR(50) NOT NULL,
 profile JSON NOT NULL,
 PRIMARY KEY(run_id,sid),
 INDEX(sid,run_id),
 FOREIGN KEY(run_id) REFERENCES official_profile_runs(id)
);
CREATE TABLE identity_checkpoints (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 completed_at DATETIME(3) NOT NULL,
 batches JSON NOT NULL,
 records JSON NOT NULL
);
