-- Rechecking a previously seen URL never assigns new people to an existing photograph.
CREATE TABLE link_checks (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    batch_id INT UNSIGNED NOT NULL,
    source_url TEXT NOT NULL,
    url_key BINARY(32) GENERATED ALWAYS AS (UNHEX(SHA2(source_url,256))) STORED,
    observed_at DATETIME NOT NULL,
    fetch_status VARCHAR(24) NOT NULL,
    file_sha CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    UNIQUE (batch_id,url_key),
    FOREIGN KEY (batch_id) REFERENCES photo_batches(id),
    FOREIGN KEY (file_sha) REFERENCES photo_files(sha256),
    CHECK ((fetch_status='ok') = (file_sha IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- The mapping at one observation is unambiguous. Never assume a URL identifies the same bytes forever.
CREATE SQL SECURITY INVOKER VIEW photo_link_history AS
SELECT 'original' AS origin, 0 AS batch_id, o.member_id, NULL AS sid,
       o.kind, o.position_no, o.original_path AS source_url, o.file_sha, o.fetch_status, o.observed_at
FROM original_photos o
UNION ALL
SELECT 'official', p.batch_id, m.member_id, m.sid, p.kind, p.position_no, p.source_url,
       p.file_sha, p.fetch_status, p.observed_at
FROM captured_photos p JOIN batch_members m USING(batch_id,sid)
UNION ALL
SELECT 'check', batch_id, NULL, NULL, NULL, NULL, source_url,file_sha,fetch_status,observed_at
FROM link_checks;

-- Inventory, independent of V3's optional single-batch view.
CREATE SQL SECURITY INVOKER VIEW photo_library AS
SELECT h.member_id, h.kind, h.file_sha, f.storage_path,
       MIN(h.observed_at) AS first_seen, MAX(h.observed_at) AS last_seen,
       MAX(h.batch_id) AS last_batch, COUNT(DISTINCT BINARY h.source_url) AS url_count
FROM photo_link_history h JOIN photo_files f ON f.sha256=h.file_sha
WHERE h.member_id IS NOT NULL AND h.fetch_status='ok'
GROUP BY h.member_id,h.kind,h.file_sha,f.storage_path;
