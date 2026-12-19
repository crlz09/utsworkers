-- Preserve Billing/Concept history separately from the sheet projection.
create table finance_private.cts_sheet (
 singleton boolean primary key default true check(singleton),
 modified_at timestamptz not null,
 entries jsonb not null check(jsonb_typeof(entries)='array' and jsonb_array_length(entries)>0)
);
revoke all on finance_private.cts_sheet from public,anon,authenticated;

create function finance_private.read_cts_sheet() returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(s) from finance_private.cts_sheet s where finance_private.can_access()
$$;
revoke all on function finance_private.read_cts_sheet() from public,anon;
grant execute on function finance_private.read_cts_sheet() to authenticated;

revoke insert,update,delete on public.finance_entries,public.finance_annotations,public.finance_expenses from authenticated;
grant insert(id,reference_date,description,category,amount,notes) on public.finance_expenses to authenticated;

create or replace function public.finance_snapshot() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare sheet jsonb;
begin
 if not public.finance_can_access() then raise insufficient_privilege using message='Acceso a Finanzas no autorizado'; end if;
 sheet:=finance_private.read_cts_sheet();
 if sheet is null then raise exception 'Pendiente de lectura de CTS INVOICES'; end if;
 return jsonb_build_object(
 'entries',sheet->'entries','sheet_modified_at',sheet->'modified_at',
 'expenses',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_expenses e),'[]'::jsonb),
 'annotations',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_annotations e),'[]'::jsonb));
end;$$;
notify pgrst,'reload schema';
