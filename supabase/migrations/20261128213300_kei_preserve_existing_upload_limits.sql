-- Preserve prior effective limits when the project-wide limit is raised for kei.
update storage.buckets set file_size_limit = 52428800
where id <> 'kei-videos' and (file_size_limit is null or file_size_limit > 52428800);
