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
  if p ? 'billingVersion' and p->'billingVersion' <> '2'::jsonb then raise exception 'Unknown billing version'; end if;
  for e in select value from jsonb_array_elements(p->'entries') loop
    if nullif(trim(e->>'name'),'') is null or nullif(trim(e->>'contractor'),'') is null then raise exception 'Employee and contractor required'; end if;
    foreach k in array array['regular','overtime','rate','perDiemDays','perDiemRate'] loop
      if jsonb_typeof(e->k) is distinct from 'number' then raise exception 'Invalid %', k; end if;
      n := (e->>k)::numeric;
      if n < 0 or n > 1000000 then raise exception 'Invalid %', k; end if;
    end loop;
    foreach k in array array['otRate','otFeeAmount','otFeeHours'] loop
      if e ? k and (p->'billingVersion' is distinct from '2'::jsonb or jsonb_typeof(e->k) <> 'number'
         or (e->>k)::numeric not between 0 and 1000000) then raise exception 'Invalid %', k; end if;
    end loop;
    if (e ? 'otFeeAmount') <> (e ? 'otFeeHours') or (e->>'otFeeHours')::numeric <= 0 then
      raise exception 'Invalid OT fee or reference hours';
    end if;
    if e ? 'doubleTime' then
      if jsonb_typeof(e->'doubleTime') is distinct from 'number' then raise exception 'Invalid doubleTime'; end if;
      if (e->>'doubleTime')::numeric < 0 or (e->>'doubleTime')::numeric > 1000000 then raise exception 'Invalid doubleTime'; end if;
    end if;
    if (e->>'regular')::numeric > 40 or (e->>'rate')::numeric < fee then raise exception 'Check regular hours and CTS RATE'; end if;
    if (e->>'regular')::numeric > 0 then
      result := result || jsonb_build_array(jsonb_build_object('line_type','hours','product_service_name','Regular hours','worker_name',e->>'name','project_name',e->>'contractor','qty',(e->>'regular')::numeric,'rate',(e->>'rate')::numeric,'amount',round((e->>'regular')::numeric*(e->>'rate')::numeric,2)));
    end if;
    if (e->>'overtime')::numeric > 0 then
      rate := coalesce((e->>'otRate')::numeric, ((e->>'rate')::numeric-fee)*1.5)
        + coalesce((e->>'otFeeAmount')::numeric / (e->>'otFeeHours')::numeric, fee);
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
  -- Older snapshots retain per-line rounding. For new imports, distribute
  -- fractional cents using differences of rounded running totals.
  if p->'billingVersion' = '2'::jsonb then
    with items as (
      select item, pos, round((item->>'qty')::numeric * (item->>'rate')::numeric, 8) as raw
      from jsonb_array_elements(result) with ordinality as x(item,pos)
      where item->>'worker_name' <> ''
    ), running as (
      select *, sum(raw) over(order by pos) as cumulative from items
    )
    select jsonb_agg(case when r.pos is null then x.item else
      jsonb_set(x.item,'{amount}',to_jsonb(round(cumulative,2)-round(cumulative-raw,2))) end order by x.pos)
    into result from jsonb_array_elements(result) with ordinality as x(item,pos)
      left join running r on r.pos=x.pos;
  end if;
  return result;
end $$;


-- Keep the original sanitized CTS billing source separate from editable pay rows.
create or replace function concept_private.validate_invoice_source(p jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare r jsonb; k text;
begin
 if jsonb_typeof(p) is distinct from 'object' then raise exception 'Invalid CTS invoice source'; end if;
 for k in select jsonb_object_keys(p) loop
  if k<>all(array['billingVersion','weekEnding','fee','sourceFee','entries','adjustments','deductions','sourceTotal','sourceFilename','sourceHash','notes','warnings']) then raise exception 'Unknown CTS source field'; end if;
  if k<>all(array['entries','adjustments','deductions','warnings']) and jsonb_typeof(p->k) in ('object','array') then raise exception 'Invalid CTS source value'; end if;
 end loop;
 perform public.cts_weekly_invoice_lines(p);
 for r in select value from jsonb_array_elements(p->'entries') loop
  for k in select jsonb_object_keys(r) loop
   if k<>all(array['otRate','otFeeHours','otFeeAmount','name','contractor','regular','overtime','doubleTime','rate','perDiemDays','perDiemRate','notes']) or jsonb_typeof(r->k) in ('object','array') then raise exception 'Unknown CTS employee field'; end if;
  end loop;
 end loop;
 for r in select value from jsonb_array_elements((p->'adjustments')||coalesce(p->'deductions','[]'::jsonb)) loop
  for k in select jsonb_object_keys(r) loop
   if k<>all(array['description','amount']) or jsonb_typeof(r->k) in ('object','array') then raise exception 'Unknown CTS adjustment field'; end if;
  end loop;
 end loop;
 if p ? 'warnings' then
  if jsonb_typeof(p->'warnings') is distinct from 'array' then raise exception 'Invalid CTS warnings'; end if;
  if exists(select 1 from jsonb_array_elements(p->'warnings') e where jsonb_typeof(e)<>'string') then raise exception 'Invalid CTS warning'; end if;
 end if;
end;$$;
