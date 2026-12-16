-- Add DT without rewriting historical reports or invoices. Flat fee is not multiplied.
-- Positive deduction inputs become negative invoice lines; older reports remain compatible.
-- Source reports remain separate from daily timesheets; invoice creation is atomic.
create or replace function public.cts_weekly_invoice_lines(p jsonb) returns jsonb
language plpgsql immutable security invoker set search_path = '' as $$
declare e jsonb; a jsonb; k text; n numeric; fee numeric; rate numeric; result jsonb := '[]';
begin
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p->'entries') is distinct from 'array'
     or jsonb_typeof(p->'adjustments') is distinct from 'array' then raise exception 'Invalid report'; end if;
  if p ? 'deductions' and jsonb_typeof(p->'deductions') is distinct from 'array' then raise exception 'Invalid deductions'; end if;
  if jsonb_array_length(p->'entries') < 1 or jsonb_array_length(p->'entries') > 500 then raise exception 'Report requires 1–500 employees'; end if;
  if jsonb_typeof(p->'fee') is distinct from 'number' then raise exception 'Invalid fee'; end if;
  fee := (p->>'fee')::numeric;
  if fee < 0 or fee > 10000 then raise exception 'Invalid fee'; end if;
  for e in select value from jsonb_array_elements(p->'entries') loop
    if nullif(trim(e->>'name'),'') is null or nullif(trim(e->>'contractor'),'') is null then raise exception 'Employee and contractor required'; end if;
    foreach k in array array['regular','overtime','rate','perDiemDays','perDiemRate'] loop
      if jsonb_typeof(e->k) is distinct from 'number' then raise exception 'Invalid %', k; end if;
      n := (e->>k)::numeric;
      if n < 0 or n > 1000000 then raise exception 'Invalid %', k; end if;
    end loop;
    if e ? 'doubleTime' then
      if jsonb_typeof(e->'doubleTime') is distinct from 'number' then raise exception 'Invalid doubleTime'; end if;
      if (e->>'doubleTime')::numeric < 0 or (e->>'doubleTime')::numeric > 1000000 then raise exception 'Invalid doubleTime'; end if;
    end if;
    if (e->>'regular')::numeric > 40 or (e->>'rate')::numeric < fee then raise exception 'Check regular hours and CTS RATE'; end if;
    if (e->>'regular')::numeric > 0 then
      result := result || jsonb_build_array(jsonb_build_object('line_type','hours','product_service_name','Regular hours','worker_name',e->>'name','project_name',e->>'contractor','qty',(e->>'regular')::numeric,'rate',(e->>'rate')::numeric,'amount',round((e->>'regular')::numeric*(e->>'rate')::numeric,2)));
    end if;
    if (e->>'overtime')::numeric > 0 then
      rate := ((e->>'rate')::numeric-fee)*1.5+fee;
      result := result || jsonb_build_array(jsonb_build_object('line_type','hours','product_service_name','Overtime hours','worker_name',e->>'name','project_name',e->>'contractor','qty',(e->>'overtime')::numeric,'rate',rate,'amount',round((e->>'overtime')::numeric*rate,2)));
    end if;
    if (e->>'doubleTime')::numeric > 0 then
      rate := ((e->>'rate')::numeric-fee)*2+fee;
      result := result || jsonb_build_array(jsonb_build_object('line_type','hours','product_service_name','Double time hours','worker_name',e->>'name','project_name',e->>'contractor','qty',(e->>'doubleTime')::numeric,'rate',rate,'amount',round((e->>'doubleTime')::numeric*rate,2)));
    end if;
    if (e->>'perDiemDays')::numeric > 0 and (e->>'perDiemRate')::numeric > 0 then
      result := result || jsonb_build_array(jsonb_build_object('line_type','hours','product_service_name','Per diem','worker_name',e->>'name','project_name',e->>'contractor','qty',(e->>'perDiemDays')::numeric,'rate',(e->>'perDiemRate')::numeric,'amount',round((e->>'perDiemDays')::numeric*(e->>'perDiemRate')::numeric,2)));
    end if;
  end loop;
  for a in select value from jsonb_array_elements(p->'adjustments') loop
    if nullif(trim(a->>'description'),'') is null or jsonb_typeof(a->'amount') is distinct from 'number' then raise exception 'Invalid additional charge'; end if;
    n := (a->>'amount')::numeric;
    if n < 0 or n > 1000000 then raise exception 'Invalid additional charge'; end if;
    if n > 0 then result := result || jsonb_build_array(jsonb_build_object('line_type','hours','product_service_name','Reimbursement / additional charge','worker_name','','project_name',a->>'description','qty',1,'rate',n,'amount',round(n,2))); end if;
  end loop;
  for a in select value from jsonb_array_elements(coalesce(p->'deductions','[]'::jsonb)) loop
    if nullif(trim(a->>'description'),'') is null or jsonb_typeof(a->'amount') is distinct from 'number' then raise exception 'Invalid deduction'; end if;
    n := (a->>'amount')::numeric;
    if n < 0 or n > 1000000 then raise exception 'Deduction must be a non-negative amount'; end if;
    if n > 0 then result := result || jsonb_build_array(jsonb_build_object('line_type','manual','product_service_name','Deduction / credit to CTS','worker_name','','project_name',a->>'description','qty',1,'rate',-n,'amount',-round(n,2))); end if;
  end loop;
  if jsonb_array_length(result) = 0 then raise exception 'No billable lines'; end if;
  return result;
end $$;


create or replace function public.get_payroll_cts_week(p_week_start date) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare v_report public.cts_weekly_reports%rowtype; v_entries jsonb; v_lines jsonb;
begin
  if not (select public.can_access_payroll()) then raise exception 'Supervisor access required.'; end if;
  if extract(isodow from p_week_start) <> 1 then raise exception 'Select a Monday week start.'; end if;
  select * into v_report from public.cts_weekly_reports where week_ending=p_week_start+6;
  if not found then return jsonb_build_object('report',null,'entries','[]'::jsonb,'lines','[]'::jsonb); end if;
  with entries as (
    select e.value, e.ordinality-1 as row_index from jsonb_array_elements(v_report.payload->'entries') with ordinality e
  ), candidates as (
    select e.*, a.ids, manual.id as manual_id
    from entries e
    left join lateral (
      select array_agg(c.id order by c.id) as ids from public.cts_job_candidates c
      left join public.workers w on w.id=c.worker_id
      where c.hiring_mode='owned' and (public.payroll_cts_name_matches(e.value->>'name',c.name_snapshot) or public.payroll_cts_name_matches(e.value->>'name',w.name))
    ) a on true
    left join public.payroll_cts_source_links l on l.report_id=v_report.id and l.source_name=e.value->>'name' and l.source_contractor=e.value->>'contractor'
    left join public.cts_job_candidates manual on manual.id=l.assignment_id and manual.hiring_mode='owned'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'row_index',row_index,'name',value->>'name','contractor',value->>'contractor',
    'assignment_id',coalesce(manual_id,case when cardinality(ids)=1 then ids[1] end),
    'match',case when manual_id is not null then 'manual' when cardinality(ids)=1 then 'name' when cardinality(ids)>1 then 'ambiguous' else 'unmatched' end,
    'candidate_ids',coalesce(to_jsonb(ids),'[]'::jsonb),
    'regular',(value->>'regular')::numeric,'overtime',(value->>'overtime')::numeric,
    'cts_rate',(value->>'rate')::numeric,'employee_rate',(value->>'rate')::numeric-(v_report.payload->>'fee')::numeric,
    'per_diem_total',round((value->>'perDiemDays')::numeric*(value->>'perDiemRate')::numeric,2)
  ) || case when coalesce((value->>'doubleTime')::numeric,0) <> 0 then jsonb_build_object('doubleTime',(value->>'doubleTime')::numeric) else '{}'::jsonb end order by row_index),'[]'::jsonb) into v_entries from candidates;
  select coalesce(jsonb_agg(line order by assignment_id),'[]'::jsonb) into v_lines from (
    select e->>'assignment_id' assignment_id, jsonb_build_object(
      'assignment_id',e->>'assignment_id','source_report_id',v_report.id,'version',v_report.revision,
      'official_source','cts_weekly','status','approved',
      'regular_hours',sum((e->>'regular')::numeric),'overtime_hours',sum((e->>'overtime')::numeric),'double_time_hours',sum(coalesce((e->>'doubleTime')::numeric,0)),
      'rate',case when min((e->>'employee_rate')::numeric)=max((e->>'employee_rate')::numeric) then min((e->>'employee_rate')::numeric) end,
      'per_diem_total',sum((e->>'per_diem_total')::numeric),
      'rate_conflict',min((e->>'employee_rate')::numeric)<>max((e->>'employee_rate')::numeric),
      'source_signature',md5(jsonb_build_object('report',v_report.id,'revision',v_report.revision,'rows',jsonb_agg(e order by (e->>'row_index')::integer))::text)
    ) line from jsonb_array_elements(v_entries) e where e->>'assignment_id' is not null group by e->>'assignment_id'
  ) grouped;
  return jsonb_build_object('report',jsonb_build_object('id',v_report.id,'week_ending',v_report.week_ending,'revision',v_report.revision,'invoiced',v_report.invoice_id is not null,'fee',v_report.payload->'fee'),'entries',v_entries,'lines',v_lines);
end; $$;


notify pgrst,'reload schema';
