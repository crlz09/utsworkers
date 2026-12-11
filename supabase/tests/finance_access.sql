-- Run as database owner after provisioning the two Finance members.
-- Every test write (including audit entries) is rolled back.
begin;
select set_config('request.jwt.claim.sub',(select user_id::text from finance_private.allowed_users order by user_id limit 1),true);
set local role authenticated;
do $$declare item uuid;before_count bigint;v integer;begin
 if not public.finance_can_access() then raise exception 'First member denied';end if;
 perform public.finance_snapshot();
 select count(*) into before_count from public.finance_changes;
 insert into public.finance_expenses(reference_date,description,category,amount) values('2099-01-01','Synthetic transaction rollback check','other',1.25) returning id into item;
 update public.finance_expenses set amount=2.50 where id=item and version=1;
 select version into v from public.finance_expenses where id=item;
 if v<>2 then raise exception 'Version guard did not increment';end if;
 if (select count(*) from public.finance_changes)<>before_count+2 then raise exception 'Audit history missing';end if;
 update public.finance_expenses set voided=true where id=item and version=2;
 if not (select voided from public.finance_expenses where id=item) then raise exception 'Soft cancellation failed';end if;
end$$;
reset role;
select set_config('request.jwt.claim.sub',(select user_id::text from finance_private.allowed_users order by user_id offset 1 limit 1),true);
set local role authenticated;
do $$begin if not public.finance_can_access() then raise exception 'Second member denied';end if;perform public.finance_snapshot();end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-999999999999',true);
set local role authenticated;
do $$begin
 if public.finance_can_access() then raise exception 'Non-member permitted';end if;
 if (select count(*) from public.finance_entries)<>0 or (select count(*) from public.finance_expenses)<>0 or (select count(*) from public.finance_annotations)<>0 or (select count(*) from public.finance_changes)<>0 then raise exception 'Non-member data leak';end if;
 begin perform public.finance_snapshot();raise exception 'Non-member RPC permitted';exception when insufficient_privilege then null;end;
 begin insert into public.finance_expenses(reference_date,description,category,amount) values('2099-01-01','Must be denied','other',1);raise exception 'Non-member insert permitted';exception when insufficient_privilege then null;end;
 begin perform user_id from finance_private.allowed_users;raise exception 'Membership table exposed';exception when insufficient_privilege then null;end;
 begin insert into public.finance_changes(record_table,record_id,new_value) values('test',gen_random_uuid(),'{}');raise exception 'Audit writes exposed';exception when insufficient_privilege then null;end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $$begin
 begin perform * from public.finance_entries;raise exception 'Anonymous data access permitted';exception when insufficient_privilege then null;end;
 begin perform public.finance_can_access();raise exception 'Anonymous RPC access permitted';exception when insufficient_privilege then null;end;
end$$;
rollback;
select 'Finance members, non-member, anonymous, audit and rollback checks passed' as verification;
