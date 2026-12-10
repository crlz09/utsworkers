alter policy "Kei isolation" on storage.objects to authenticated;
create policy "Kei no anonymous access" on storage.objects as restrictive
for all to anon using (bucket_id <> 'kei-videos') with check (bucket_id <> 'kei-videos');
-- Supporting poster/subtitle assets remain private; movie uploads are MP4 only.
update storage.buckets set allowed_mime_types = array['video/mp4','text/vtt','image/jpeg'] where id = 'kei-videos';
