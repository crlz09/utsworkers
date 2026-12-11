-- Informational notes remain separate from income and expenses.
begin;
alter table public.finance_annotations
 add column voided boolean not null default false,
 add column version integer not null default 1,
 add column created_at timestamptz not null default now(),
 add column updated_at timestamptz not null default now(),
 add column created_by uuid references auth.users(id),
 add column updated_by uuid references auth.users(id);
alter table public.finance_annotations drop constraint finance_annotations_kind_check;
alter table public.finance_annotations add constraint finance_annotations_kind_check check(kind in ('note','obligation','included_adjustment'));
drop policy finance_annotations_admin on public.finance_annotations;
create policy finance_annotations_admin on public.finance_annotations for all to authenticated
 using((select public.finance_can_access())) with check((select public.finance_can_access()));
grant insert,update on public.finance_annotations to authenticated;
-- Delete through voided=true; the original and audit history remain recoverable.
create trigger finance_annotations_guard before insert or update on public.finance_annotations for each row execute function finance_private.guard_record();
create trigger finance_annotations_audit after insert or update on public.finance_annotations for each row execute function finance_private.audit_record();
notify pgrst,'reload schema';
commit;
