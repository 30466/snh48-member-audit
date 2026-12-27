-- A release records a selection only. NULL selects the original set.
CREATE TABLE photo_releases (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    batch_id INT UNSIGNED NULL,
    selected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reason VARCHAR(255) NOT NULL CHECK (CHAR_LENGTH(TRIM(reason))>0),
    FOREIGN KEY (batch_id) REFERENCES photo_batches(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO photo_releases(batch_id,reason) VALUES(NULL,'原始快照');

CREATE SQL SECURITY INVOKER VIEW photo_candidates AS
SELECT c.batch_id,m.member_id,c.kind,c.position_no,c.file_sha,c.source_url,c.observed_at
FROM captured_photos c
JOIN batch_members m ON m.batch_id=c.batch_id AND m.sid=c.sid
WHERE m.match_status='matched' AND c.fetch_status='ok';

CREATE SQL SECURITY INVOKER VIEW selected_photos AS
SELECT c.* FROM photo_candidates c
JOIN photo_releases r ON r.batch_id=c.batch_id
WHERE r.id=(SELECT MAX(id) FROM photo_releases);

-- The API reader receives only this view. It can never read member biographies or unmatched records.
CREATE SQL SECURITY DEFINER VIEW current_member_photos AS
SELECT s.member_id,s.kind,s.position_no,'official' AS origin,s.batch_id,s.source_url,
       s.file_sha,f.storage_path,s.observed_at
FROM selected_photos s JOIN photo_files f ON f.sha256=s.file_sha
UNION ALL
SELECT o.member_id,o.kind,o.position_no,'original',NULL,o.original_path,
       o.file_sha,f.storage_path,o.observed_at
FROM original_photos o LEFT JOIN photo_files f ON f.sha256=o.file_sha
WHERE NOT EXISTS (
  SELECT 1 FROM selected_photos s
  WHERE s.member_id=o.member_id AND s.kind=o.kind AND s.position_no=o.position_no
);
