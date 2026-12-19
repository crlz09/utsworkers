begin;
select set_config('request.jwt.claim.sub',(select user_id::text from finance_private.allowed_users limit 1),true) is not null;
set local role authenticated;
insert into public.finance_expenses(id,reference_date,description,amount,category,notes) values(gen_random_uuid(),current_date,'Rollback check',1,'other','') returning amount;
do $$
begin
 if has_any_column_privilege('public.finance_entries','INSERT,UPDATE') or has_any_column_privilege('public.finance_expenses','UPDATE') or has_any_column_privilege('public.finance_annotations','INSERT,UPDATE') then raise exception 'Unexpected Finance edit permission'; end if;
end;$$;
rollback;
