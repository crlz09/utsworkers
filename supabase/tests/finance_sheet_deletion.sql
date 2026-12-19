begin;
do $$
declare secret_key text; target uuid; costs jsonb; invoices jsonb;
begin
 select secret into strict secret_key from finance_private.bridge where approved;
 select e.id into strict target from public.finance_expenses e join finance_private.delivery d using(id)
 where not e.voided and d.synced=e.version order by e.created_at desc limit 1;
 select jsonb_agg(jsonb_build_array((v->>'reference_date')::date-date '1899-12-30',v->>'description','Otros',(v->>'amount')::numeric,'Sheets',v->>'id'))
 into costs from finance_private.cts_sheet s,jsonb_array_elements(s.expenses) v where v->>'id'<>target::text;
 invoices:='[[46010,10,null,null,5,null,null,null,null,2]]';
 if exists(select from jsonb_array_elements(public.uts_bridge(secret_key,'{"op":"pull","present":[]}')) r where r->>'id'=target::text) then raise exception 'Recreated deleted expense';end if;
 perform public.uts_bridge(secret_key,jsonb_build_object('op','push','expenses',costs,'invoices',invoices));
 if not exists(select from finance_expenses where id=target and voided) then raise exception 'Deletion not acknowledged';end if;
 perform public.uts_bridge(secret_key,jsonb_build_object('op','push','expenses',costs,'invoices',invoices));
 if exists(select from jsonb_array_elements(public.uts_bridge(secret_key,'{"op":"pull"}')) r where r->>'id'=target::text) then raise exception 'Resurrected on retry';end if;
end;$$;
select true as passed;
rollback;
