create table public.contractor_paystub_resends (
  id uuid primary key default gen_random_uuid(),
  paystub_id uuid not null references public.contractor_paystub_deliveries(paystub_id),
  attempt integer not null check (attempt > 0),
  unique(paystub_id,attempt),
  email_to text not null,
  email_from text not null,
  subject text not null,
  request_payload jsonb not null,
  review_key text not null,
  state text not null default 'sending' check (state in ('sending','sent')),
  started_at timestamptz not null default now(),
  sent_at timestamptz,
  provider_id text unique,
  last_error text,
  sent_by uuid not null references auth.users(id),
  check ((state='sent' and sent_at is not null and provider_id is not null) or (state='sending' and sent_at is null and provider_id is null))
);

alter table public.contractor_paystub_resends enable row level security;
revoke all on public.contractor_paystub_resends from public, anon, authenticated;
grant select, insert, update(state,sent_at,provider_id,last_error)
  on public.contractor_paystub_resends to service_role;
create trigger protect_resend_request before update on public.contractor_paystub_resends
  for each row execute function public.protect_paystub_delivery_request();
notify pgrst,'reload schema';
