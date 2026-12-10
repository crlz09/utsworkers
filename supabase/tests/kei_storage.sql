-- Run against the configured kei project. All fixture metadata rolls back.
begin;
select set_config('kei.test_owner', (select user_id::text from public.kei_users limit 1), true);
insert into storage.objects(bucket_id,name,metadata)
values ('kei-videos','__kei_policy_probe.mp4','{"mimetype":"video/mp4"}');
set local role anon;
do $$ begin
  if exists(select 1 from storage.objects where bucket_id='kei-videos') then
    raise exception 'Anonymous access unexpectedly allowed';
  end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
do $$ begin
  if exists(select 1 from storage.objects where bucket_id='kei-videos') then raise exception 'Other user can read'; end if;
  if exists(select 1 from public.kei_users) then raise exception 'Membership leaked'; end if;
  begin
    insert into storage.objects(bucket_id,name) values ('kei-videos','__kei_unauthorized.mp4');
    raise exception 'Other user can upload';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('kei.test_owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$ begin
  if not exists(select 1 from storage.objects where bucket_id='kei-videos' and name='__kei_policy_probe.mp4') then raise exception 'Owner cannot read'; end if;
  insert into storage.objects(bucket_id,name) values ('kei-videos','__kei_owner_probe.mp4');
  begin
    insert into storage.objects(bucket_id,name) values ('kei-videos','__kei_owner_probe.mkv');
    raise exception 'MKV upload unexpectedly allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
select 'kei storage access checks passed' as result;
