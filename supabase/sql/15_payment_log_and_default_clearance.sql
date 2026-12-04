-- Hifreety | 15 | Payment trace log + clear-one / clear-all defaults
-- Apply after 14. Safe to re-run.
--
-- 1. payment_log: append-only record of EVERY payment signal we see (webhooks, admin
--    verifications, bad signatures, failed verifications, errors), so a member who was
--    debited by Paystack but not credited can be traced end to end.
-- 2. clear_savings_default (one) and clear_all_savings_defaults (all) share one core.
--    A default is cleared by paying DOUBLE the missed Weekly Thrift (multiplier on the slot).

-- ---------------------------------------------------------------------------
-- 1. Payment log
-- ---------------------------------------------------------------------------
create table if not exists public.payment_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null check (source in ('webhook','admin_verify','admin_sync')),
  event_type text,
  provider_reference text,
  customer_code text,
  member_id uuid references public.profiles(id) on delete set null,
  amount_kobo bigint,
  currency text,
  channel text,
  signature_valid boolean,
  outcome text not null check (outcome in (
    'received','credited','duplicate','unmatched','ignored','verify_failed','error','bad_signature')),
  detail text,
  wallet_ledger_reference text,
  payload jsonb not null default '{}'::jsonb
);
create index if not exists payment_log_reference_idx on public.payment_log(provider_reference, created_at desc);
create index if not exists payment_log_member_idx on public.payment_log(member_id, created_at desc);
create index if not exists payment_log_created_idx on public.payment_log(created_at desc);
create index if not exists payment_log_outcome_idx on public.payment_log(outcome, created_at desc);

alter table public.payment_log enable row level security;
drop policy if exists payment_log_admin_read on public.payment_log;
create policy payment_log_admin_read on public.payment_log for select to authenticated
using (public.is_admin());

revoke all on public.payment_log from anon, authenticated;
grant select on public.payment_log to authenticated;      -- rows filtered by the admin-only policy
grant insert, select on public.payment_log to service_role;

-- Append-only, like the ledgers.
drop trigger if exists payment_log_immutable on public.payment_log;
create trigger payment_log_immutable before update or delete on public.payment_log
for each row execute function public.prevent_ledger_mutation();
drop trigger if exists payment_log_no_truncate on public.payment_log;
create trigger payment_log_no_truncate before truncate on public.payment_log
for each statement execute function public.prevent_ledger_mutation();

-- Fast answer to "was this Paystack reference credited?": the wallet ledger reference is
-- 'paystack:' || reference and is UNIQUE, so a payment can never be credited twice.
create or replace function public.admin_payment_credit_status(p_references text[])
returns table(provider_reference text, credited boolean, amount_kobo bigint, credited_at timestamptz, member_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return query
    select r, (l.id is not null), l.amount_kobo, l.created_at, l.member_id
    from unnest(p_references) as r
    left join public.wallet_ledger l on l.reference = 'paystack:' || r and l.kind = 'top_up';
end; $$;
revoke all on function public.admin_payment_credit_status(text[]) from public, anon;
grant execute on function public.admin_payment_credit_status(text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Default clearance
-- ---------------------------------------------------------------------------
-- Core: clears ONE defaulted slot for the given member. Not callable by clients.
create or replace function public.clear_default_core(p_user uuid, p_slot_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_slot public.savings_slots%rowtype; v_wallet public.wallets%rowtype;
  v_charge bigint; v_next_local timestamp;
begin
  select * into v_slot from public.savings_slots where id=p_slot_id and member_id=p_user for update;
  if not found then raise exception 'Investment not found'; end if;
  if v_slot.status <> 'defaulted' then raise exception 'This investment is not in default'; end if;

  -- The missed Weekly Thrift is cleared by paying double (multiplier, normally 2x).
  -- This is the total payment and it counts as that week being paid.
  v_charge := round(v_slot.weekly_amount_kobo * v_slot.default_clearance_multiplier)::bigint;

  select * into v_wallet from public.wallets where member_id=p_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_wallet.balance_kobo < v_charge then raise exception 'Insufficient wallet balance'; end if;

  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values(v_wallet.id,p_user,'default_clearance','debit',v_charge,
    'default-clear:'||p_slot_id::text||':'||v_slot.missed_cycles::text,
    'Default cleared (double the missed Weekly Thrift)',
    jsonb_build_object('slot_id',p_slot_id,'missed_cycles',v_slot.missed_cycles,
      'missed_amount_kobo',v_slot.weekly_amount_kobo,'multiplier',v_slot.default_clearance_multiplier));
  insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
  values(p_slot_id,p_user,'default_clearance',v_charge,
    'slot-default-clear:'||p_slot_id::text||':'||v_slot.missed_cycles::text,
    jsonb_build_object('weekly_amount_kobo',v_slot.weekly_amount_kobo,'multiplier',v_slot.default_clearance_multiplier));

  if v_slot.weeks_paid + 1 >= v_slot.duration_weeks then
    update public.savings_slots set weeks_paid=weeks_paid+1,status='matured',matured_at=now(),next_due_at=null
    where id=p_slot_id;
  else
    v_next_local := date_trunc('week', timezone('Africa/Lagos', now())) + interval '5 days';
    if v_next_local <= timezone('Africa/Lagos', now()) then v_next_local := v_next_local + interval '7 days'; end if;
    update public.savings_slots set weeks_paid=weeks_paid+1,status='active',
      next_due_at=v_next_local at time zone 'Africa/Lagos' where id=p_slot_id;
  end if;
  return v_charge;
end; $$;
revoke all on function public.clear_default_core(uuid,uuid) from public, anon, authenticated;

-- Clear one default (same signature as before).
create or replace function public.clear_savings_default(p_slot_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return public.clear_default_core(auth.uid(), p_slot_id);
end; $$;
revoke all on function public.clear_savings_default(uuid) from public, anon;
grant execute on function public.clear_savings_default(uuid) to authenticated;

-- Clear every default the member has, all or nothing. Returns how many and the total paid.
create or replace function public.clear_all_savings_defaults()
returns table(cleared_count integer, total_kobo bigint)
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_wallet public.wallets%rowtype; v_slot record;
  v_need bigint; v_count integer := 0; v_paid bigint := 0;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_wallet from public.wallets where member_id=v_user for update;
  if not found then raise exception 'Wallet not found'; end if;

  select coalesce(sum(round(weekly_amount_kobo * default_clearance_multiplier)::bigint),0)
    into v_need from public.savings_slots where member_id=v_user and status='defaulted';
  if v_need = 0 then raise exception 'You have no defaults to clear'; end if;
  if v_wallet.balance_kobo < v_need then raise exception 'Insufficient wallet balance'; end if;

  for v_slot in
    select id from public.savings_slots where member_id=v_user and status='defaulted'
    order by created_at, id
  loop
    v_paid := v_paid + public.clear_default_core(v_user, v_slot.id);
    v_count := v_count + 1;
  end loop;
  return query select v_count, v_paid;
end; $$;
revoke all on function public.clear_all_savings_defaults() from public, anon;
grant execute on function public.clear_all_savings_defaults() to authenticated;
