begin;
select set_config('request.jwt.claim.sub',(select user_id::text from finance_private.allowed_users limit 1),true);
set local role authenticated;
do $$
declare e public.finance_expenses;
begin
 select * into strict e from public.finance_expenses where source_ref is not null limit 1;
 begin
  perform public.finance_edit_expense(e.id,e.version,e.reference_date,e.description,e.category,1,'');
  raise exception 'Sheets edit allowed';
 exception when raise_exception then
  if sqlerrm not like 'Gasto de Sheets%' then raise;end if;
 end;
 if has_function_privilege('authenticated','public.uts_bridge(text,jsonb)','execute') then raise exception 'Bridge exposed';end if;
 insert into public.finance_expenses(id,reference_date,description,category,amount,notes)
 values(gen_random_uuid(),current_date,'Rollback','other',1,'') returning * into e;
 perform public.finance_edit_expense(e.id,e.version,e.reference_date,e.description,e.category,2,'');
 if not exists(select from jsonb_array_elements(public.finance_snapshot()->'expenses') v where v->>'id'=e.id::text and v->>'status'='pending' and (v->>'amount')::numeric=2) then raise exception 'Pending edit missing';end if;
 begin
  perform public.finance_edit_expense(e.id,e.version,e.reference_date,e.description,e.category,3,'');
  raise exception 'Stale edit allowed';
 exception when raise_exception then
  if sqlerrm not like 'Gasto de Sheets%' then raise; end if;
 end;
end;$$;
select true as passed;
rollback;
