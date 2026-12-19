begin;
select set_config('request.jwt.claim.sub',(select user_id::text from finance_private.allowed_users limit 1),true);
set local role authenticated;
do $$
declare e public.finance_expenses;
begin
 select * into strict e from public.finance_expenses where source_ref is not null and not voided limit 1;
 begin
  perform public.finance_delete_expense(e.id,e.version);
  raise exception 'Sheet deletion allowed';
 exception when raise_exception then
  if sqlerrm not like 'Gasto de Sheets%' then raise; end if;
 end;
 insert into public.finance_expenses(id,reference_date,description,amount,category,notes)
 values(gen_random_uuid(),current_date,'Rollback deletion',10,'other','') returning * into e;
 begin
  perform public.finance_delete_expense(e.id,e.version+1);
  raise exception 'Stale version allowed';
 exception when raise_exception then
  if sqlerrm not like 'Gasto de Sheets%' then raise; end if;
 end;
 perform public.finance_delete_expense(e.id,e.version);
 if exists(select from jsonb_array_elements(public.finance_snapshot()->'expenses') x where x->>'id'=e.id::text) then raise exception 'Deleted row visible';end if;
end;$$;
reset role;
do $$
declare k text; x text;
begin
 select secret into strict k from finance_private.bridge where approved;
 select id::text into strict x from public.finance_expenses where description='Rollback deletion' and voided order by created_at desc limit 1;
 if exists(select from jsonb_array_elements(public.uts_bridge(k,jsonb_build_object('op','pull','present',jsonb_build_array(x)))) r where r->>'id'=x) then raise exception 'Unsafe legacy client';end if;
 if not exists(select from jsonb_array_elements(public.uts_bridge(k,jsonb_build_object('op','pull','supportsRemoval',true,'present',jsonb_build_array(x)))) r where r->>'id'=x and r->>'remove'='true') then raise exception 'Missing removal';end if;
end;$$;
select true as passed;
rollback;
