-- Dedicated access list: managed only by the project owner through SQL/Studio.
create table public.kei_users (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.kei_users enable row level security;
revoke all on public.kei_users from anon, authenticated;
grant select on public.kei_users to authenticated;
create policy "Kei users see own membership" on public.kei_users
  for select to authenticated using (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kei-videos', 'kei-videos', false, 5368709120, array['video/mp4']);

-- Restrictive guard prevents unrelated permissive Storage policies granting access.
create policy "Kei isolation" on storage.objects as restrictive
  for all to anon, authenticated
  using (bucket_id <> 'kei-videos' or exists (
    select 1 from public.kei_users where user_id = (select auth.uid())
  ))
  with check (bucket_id <> 'kei-videos' or (
    lower(storage.extension(name)) = 'mp4' and exists (
      select 1 from public.kei_users where user_id = (select auth.uid())
    )
  ));
create policy "Kei members read videos" on storage.objects
  for select to authenticated
  using (bucket_id = 'kei-videos' and exists (
    select 1 from public.kei_users where user_id = (select auth.uid())
  ));
create policy "Kei members upload MP4" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'kei-videos' and lower(storage.extension(name)) = 'mp4'
    and exists (select 1 from public.kei_users where user_id = (select auth.uid())));
