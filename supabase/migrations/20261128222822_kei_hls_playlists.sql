-- Permit server-generated HLS manifests; owner uploads remain MP4-only under existing RLS.
update storage.buckets set allowed_mime_types = array['video/mp4','text/vtt','image/jpeg','application/vnd.apple.mpegurl'] where id = 'kei-videos';
