-- Preparation only: CTS remains the hours/invoice source; no paystub is issued here.
create table public.payroll_weekly_preparations (
  report_id uuid primary key references public.cts_weekly_reports(id) on delete restrict,
  source_revision integer not null check (source_revision > 0),
  revision integer not null default 1 check (revision > 0),
  inputs jsonb not null,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payroll_weekly_preparations_created_by_idx on public.payroll_weekly_preparations(created_by);
create index payroll_weekly_preparations_updated_by_idx on public.payroll_weekly_preparations(updated_by);
alter table public.payroll_weekly_preparations enable row level security;
revoke all on public.payroll_weekly_preparations from public, anon, authenticated;
grant select, insert, update on public.payroll_weekly_preparations to authenticated;
create policy "Supervisors prepare CTS payroll" on public.payroll_weekly_preparations
  for all to authenticated using ((select public.can_access_payroll())) with check ((select public.can_access_payroll()));

create function public.check_payroll_weekly_preparation()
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
    foreach k in array array['baseRate','perDiemRate','perDiemDays','perDiemWeekly','extras','recoveries','w2Cost'] loop
      v:=line->>k;
      if v is not null and v<>'' and (v !~ '^[0-9]+([.][0-9]{1,2})?$' or length(v)>12) then raise exception 'Invalid amount: %',k; end if;
      if v is not null and v<>'' and v::numeric>999999.99 then raise exception 'Amount too large: %',k; end if;
    end loop;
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
revoke all on function public.check_payroll_weekly_preparation() from public, anon, authenticated;
create trigger check_payroll_weekly_preparation before insert or update on public.payroll_weekly_preparations
for each row execute function public.check_payroll_weekly_preparation();

create function public.save_payroll_weekly_preparation(p_report_id uuid,p_source_revision integer,p_revision integer,p_inputs jsonb)
returns public.payroll_weekly_preparations language plpgsql security invoker set search_path = '' as $$
declare result public.payroll_weekly_preparations;
begin
  if not coalesce((select public.can_access_payroll()),false) then raise exception 'Supervisor access required.'; end if;
  if p_revision is null then
    insert into public.payroll_weekly_preparations(report_id,source_revision,inputs) values(p_report_id,p_source_revision,p_inputs) returning * into result;
  else
    update public.payroll_weekly_preparations set source_revision=p_source_revision,inputs=p_inputs
      where report_id=p_report_id and revision=p_revision returning * into result;
    if not found then raise exception 'Preparation changed. Reload before saving.'; end if;
  end if;
  return result;
end $$;

-- Deliberate per-assignment conversion, guarded against stale or unrelated edits.
create function public.confirm_owned_hourly_per_diem(p_assignment_id uuid,p_expected_value text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not coalesce((select public.can_access_payroll()),false) then raise exception 'Supervisor access required.'; end if;
  update public.cts_job_candidates set per_diem_snapshot='$10/hr'
    where id=p_assignment_id and hiring_mode='owned' and per_diem_snapshot is not distinct from p_expected_value
    and regexp_replace(lower(coalesce(per_diem_snapshot,'')),'[[:space:]$]','','g') ~ '^100([.]0{1,2})?(/(day|dia|día)|daily|diario)?$';
  if not found then raise exception 'Assignment changed or is not an OWNED $100 daily allowance. Refresh before reviewing.'; end if;
end $$;
revoke all on function public.save_payroll_weekly_preparation(uuid,integer,integer,jsonb),public.confirm_owned_hourly_per_diem(uuid,text) from public,anon;
grant execute on function public.save_payroll_weekly_preparation(uuid,integer,integer,jsonb),public.confirm_owned_hourly_per_diem(uuid,text) to authenticated;
notify pgrst,'reload schema';
