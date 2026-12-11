-- Separate explicitly reviewed UTS payment hours from CTS invoice hours.
begin;
create or replace function public.check_payroll_weekly_preparation()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare r public.cts_weekly_reports%rowtype; line jsonb; a public.cts_job_candidates%rowtype; k text; v text; expected integer;
begin
  if not coalesce((select public.can_access_payroll()),false) then raise exception 'Supervisor access required.'; end if;
  if tg_op='UPDATE' and new.report_id is distinct from old.report_id then raise exception 'Report identity cannot change.'; end if;
  select * into r from public.cts_weekly_reports where id=new.report_id for share;
  if not found or r.revision is distinct from new.source_revision then raise exception 'CTS report changed. Reload before saving.'; end if;
  if jsonb_typeof(new.inputs) is distinct from 'object' or jsonb_typeof(new.inputs->'lines') is distinct from 'array'
     or jsonb_typeof(new.inputs->'adjustmentLinks') is distinct from 'object' or octet_length(new.inputs::text)>2000000 then raise exception 'Invalid weekly preparation.'; end if;
  select count(distinct jsonb_build_array(e->>'name',e->>'contractor')) into expected from jsonb_array_elements(r.payload->'entries') e;
  if jsonb_array_length(new.inputs->'lines') <> expected then raise exception 'Review every CTS employee/project group.'; end if;
  if (select count(distinct (e->>'key')::jsonb) from jsonb_array_elements(new.inputs->'lines') e) <> expected then raise exception 'Duplicate source group.'; end if;
  for line in select value from jsonb_array_elements(new.inputs->'lines') loop
    if jsonb_typeof(line) is distinct from 'object' or jsonb_typeof(line->'notes') is distinct from 'string' then raise exception 'Invalid preparation row or notes.'; end if;
    if jsonb_typeof(line->'key') is distinct from 'string' or not exists(
      select 1 from jsonb_array_elements(r.payload->'entries') e where (line->>'key')::jsonb=jsonb_build_array(e->>'name',e->>'contractor')
    ) then raise exception 'Unknown CTS source group.'; end if;
    if nullif(line->>'assignmentId','') is not null then
      select * into a from public.cts_job_candidates where id=(line->>'assignmentId')::uuid and hiring_mode='owned' for share;
      if not found then raise exception 'Choose an OWNED assignment.'; end if;
      if a.updated_at is distinct from nullif(line->>'assignmentUpdatedAt','')::timestamptz then raise exception 'Assignment changed. Refresh its conditions.'; end if;
    end if;
    if coalesce(line->>'payType','') not in ('','W2','1099') or coalesce(line->>'perDiemMode','') not in ('none','hourly','daily','weekly','review') then raise exception 'Invalid compensation mode.'; end if;
    foreach k in array array['baseRate','perDiemRate','perDiemDays','perDiemWeekly','extras','recoveries','w2Cost','regularOverride','overtimeOverride'] loop
      v:=line->>k;
      if v is not null and v<>'' and (v !~ '^[0-9]+([.][0-9]{1,2})?$' or length(v)>12) then raise exception 'Invalid amount: %',k; end if;
      if v is not null and v<>'' and v::numeric>999999.99 then raise exception 'Amount too large: %',k; end if;
    end loop;
    if nullif(line->>'regularOverride','') is not null or nullif(line->>'overtimeOverride','') is not null then
      if length(btrim(coalesce(line->>'notes','')))<5 then raise exception 'Explain reviewed UTS hours'; end if;
      if coalesce(nullif(line->>'regularOverride','')::numeric,(select sum((e->>'regular')::numeric) from jsonb_array_elements(r.payload->'entries') e where (line->>'key')::jsonb=jsonb_build_array(e->>'name',e->>'contractor')))
       +coalesce(nullif(line->>'overtimeOverride','')::numeric,(select sum((e->>'overtime')::numeric) from jsonb_array_elements(r.payload->'entries') e where (line->>'key')::jsonb=jsonb_build_array(e->>'name',e->>'contractor')))>168 then raise exception 'Reviewed UTS hours exceed 168'; end if;
    end if;
    if length(coalesce(line->>'notes',''))>1000 then raise exception 'Notes exceed 1000 characters.'; end if;
  end loop;
  for k,v in select key,value from jsonb_each_text(new.inputs->'adjustmentLinks') loop
    if k !~ '^(0|[1-9][0-9]{0,3})$' then raise exception 'Invalid CTS adjustment index.'; end if;
    if k::integer>=jsonb_array_length(r.payload->'adjustments') then raise exception 'Unknown CTS adjustment.'; end if;
    if v<>'' and not exists(select 1 from jsonb_array_elements(new.inputs->'lines') e where e->>'key'=v) then raise exception 'Unknown adjustment recipient.'; end if;
  end loop;
  if tg_op='INSERT' then new.revision:=1; new.created_by:=auth.uid(); new.created_at:=now();
  else new.revision:=old.revision+1; new.created_by:=old.created_by; new.created_at:=old.created_at; end if;
  new.updated_by:=auth.uid(); new.updated_at:=now();
  return new;
end $$;
commit;
