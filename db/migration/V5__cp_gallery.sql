-- Only mapped public photos. A successful recheck can keep a URL live but
-- must not attach a replacement image to its previous owner.
CREATE SQL SECURITY DEFINER VIEW cp_gallery AS
WITH history AS (
 SELECT h.*, ROW_NUMBER() OVER (
   PARTITION BY BINARY source_url ORDER BY observed_at DESC,batch_id DESC,origin DESC
 ) AS recency
 FROM photo_link_history h
), live AS (
 SELECT member_id,kind,file_sha,position_no,source_url,batch_id,
        ROW_NUMBER() OVER (PARTITION BY member_id,kind,file_sha
                           ORDER BY batch_id DESC,position_no,source_url) AS preference
 FROM history h
 WHERE member_id IS NOT NULL AND kind IN ('avatar','full_body','uniform_history')
 AND fetch_status='ok' AND EXISTS (
   SELECT 1 FROM history last_seen
   WHERE last_seen.recency=1 AND last_seen.file_sha=h.file_sha
     AND BINARY last_seen.source_url=BINARY h.source_url
 )
)
SELECT l.member_id,m.姓名 AS member_name,l.kind,l.file_sha,l.position_no,l.source_url,l.batch_id
FROM live l JOIN member_snapshot m ON m.唯一ID=l.member_id WHERE l.preference=1;
