-- Hifreety Savings | 05 | Member RPCs and financial operations
-- SECURITY DEFINER functions validate auth.uid() and perform all money movement server-side.

create or replace function public.create_savings_slot(p_package_id uuid, p_slot_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_package public.savings_packages%rowtype;
  v_wallet public.wallets%rowtype; v_slot_id uuid; v_next_local timestamp;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_package from public.savings_packages
   where id = p_package_id and is_published = true;
  if not found then raise exception 'Savings package is unavailable'; end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_wallet.balance_kobo < v_package.weekly_amount_kobo then
    raise exception 'Insufficient wallet balance for the first contribution';
  end if;

  v_next_local := date_trunc('week', timezone('Africa/Lagos', now())) + interval '5 days';
  if v_next_local <= timezone('Africa/Lagos', now()) then v_next_local := v_next_local + interval '7 days'; end if;

  insert into public.savings_slots(
    member_id, package_id, name, package_snapshot, weekly_amount_kobo,
    duration_weeks, fixed_maturity_amount_kobo, maturity_terms,
    default_clearance_multiplier, maturity_fee_kobo, weeks_paid, status, next_due_at
  ) values (
    v_user, v_package.id, coalesce(nullif(trim(p_slot_name),''),v_package.name),
    jsonb_build_object(
      'id',v_package.id,'name',v_package.name,'description',v_package.description,
      'weekly_amount_kobo',v_package.weekly_amount_kobo,'duration_weeks',v_package.duration_weeks,
      'fixed_maturity_amount_kobo',v_package.fixed_maturity_amount_kobo,
      'maturity_terms',v_package.maturity_terms,
      'default_clearance_multiplier',v_package.default_clearance_multiplier,
      'maturity_fee_kobo',v_package.maturity_fee_kobo
    ),
    v_package.weekly_amount_kobo, v_package.duration_weeks,
    v_package.fixed_maturity_amount_kobo, v_package.maturity_terms,
    v_package.default_clearance_multiplier, v_package.maturity_fee_kobo,
    1, case when v_package.duration_weeks = 1 then 'matured'::public.slot_status else 'active'::public.slot_status end,
    case when v_package.duration_weeks = 1 then null else v_next_local at time zone 'Africa/Lagos' end
  ) returning id into v_slot_id;

  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values (v_wallet.id,v_user,'slot_opening_contribution','debit',v_package.weekly_amount_kobo,
    'slot-open:'||v_slot_id::text,'First contribution for savings slot',jsonb_build_object('slot_id',v_slot_id));
  insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
  values (v_slot_id,v_user,'contribution',v_package.weekly_amount_kobo,
    'slot-open-contribution:'||v_slot_id::text,jsonb_build_object('cycle',1,'source','wallet'));
  if v_package.duration_weeks = 1 then
    update public.savings_slots set matured_at = now() where id = v_slot_id;
  end if;
  return v_slot_id;
end; $$;

create or replace function public.clear_savings_default(p_slot_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_wallet public.wallets%rowtype;
  v_charge bigint; v_next_local timestamp;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_slot from public.savings_slots where id=p_slot_id and member_id=v_user for update;
  if not found then raise exception 'Savings slot not found'; end if;
  if v_slot.status <> 'defaulted' then raise exception 'This slot is not in default'; end if;
  -- Current product interpretation: total clearance payment is 2x weekly amount,
  -- not the missed contribution plus an additional 2x penalty. Confirm before go-live.
  v_charge := round(v_slot.weekly_amount_kobo * v_slot.default_clearance_multiplier)::bigint;
  select * into v_wallet from public.wallets where member_id=v_user for update;
  if v_wallet.balance_kobo < v_charge then raise exception 'Insufficient wallet balance'; end if;
  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values(v_wallet.id,v_user,'default_clearance','debit',v_charge,
    'default-clear:'||p_slot_id::text||':'||v_slot.missed_cycles::text,
    'Default clearance for savings slot',jsonb_build_object('slot_id',p_slot_id,'missed_cycles',v_slot.missed_cycles));
  insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
  values(p_slot_id,v_user,'default_clearance',v_charge,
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

create or replace function public.clear_savings_maturity(p_slot_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_wallet public.wallets%rowtype; v_fee bigint;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_slot from public.savings_slots where id=p_slot_id and member_id=v_user for update;
  if not found then raise exception 'Savings slot not found'; end if;
  if v_slot.status <> 'matured' then raise exception 'Slot must be matured and have no unresolved default'; end if;
  v_fee := v_slot.maturity_fee_kobo;
  if v_fee > 0 then
    select * into v_wallet from public.wallets where member_id=v_user for update;
    if v_wallet.balance_kobo < v_fee then raise exception 'Insufficient wallet balance for maturity clearance fee'; end if;
    insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
    values(v_wallet.id,v_user,'maturity_fee','debit',v_fee,'maturity-fee:'||p_slot_id::text,
      'Maturity clearance fee',jsonb_build_object('slot_id',p_slot_id));
    insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
    values(p_slot_id,v_user,'maturity_fee',v_fee,'slot-maturity-fee:'||p_slot_id::text,jsonb_build_object('fee_kobo',v_fee));
  end if;
  update public.savings_slots set status='cleared',cleared_at=now() where id=p_slot_id;
  return v_fee;
end; $$;

create or replace function public.request_savings_withdrawal(
  p_slot_id uuid, p_account_number text, p_account_name text, p_bank_code text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_request uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_slot from public.savings_slots where id=p_slot_id and member_id=v_user for update;
  if not found then raise exception 'Savings slot not found'; end if;
  if v_slot.status <> 'cleared' then raise exception 'Clear the matured slot before requesting withdrawal'; end if;
  if length(trim(coalesce(p_account_number,''))) < 10 then raise exception 'Enter a valid bank account number'; end if;
  -- Provisional: fixed maturity amount is used as requested payout. Confirm whether it
  -- represents total payout or a bonus before enabling real disbursement.
  if v_slot.fixed_maturity_amount_kobo <= 0 then raise exception 'This package has no configured fixed payout amount'; end if;
  insert into public.withdrawal_requests(member_id,slot_id,amount_kobo,account_number,account_name,bank_code)
  values(v_user,p_slot_id,v_slot.fixed_maturity_amount_kobo,trim(p_account_number),nullif(trim(p_account_name),''),nullif(trim(p_bank_code),''))
  returning id into v_request;
  return v_request;
end; $$;

-- Paystack webhook handler calls this ONLY after verifying the raw-body HMAC signature
-- and transaction status/amount/currency with Paystack on the server.
create or replace function public.record_verified_paystack_topup(
  p_member_id uuid, p_provider_reference text, p_amount_kobo bigint,
  p_event_type text, p_payload jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_wallet public.wallets%rowtype; v_event_id uuid;
begin
  if p_amount_kobo <= 0 or p_provider_reference is null or length(trim(p_provider_reference))=0 then
    raise exception 'Invalid payment details';
  end if;
  insert into public.payment_events(provider,provider_reference,event_type,payload)
  values('paystack',p_provider_reference,p_event_type,coalesce(p_payload,'{}'::jsonb))
  on conflict(provider,provider_reference,event_type) do nothing returning id into v_event_id;
  if v_event_id is null then return false; end if;
  select * into v_wallet from public.wallets where member_id=p_member_id for update;
  if not found then raise exception 'Member wallet not found'; end if;
  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values(v_wallet.id,p_member_id,'top_up','credit',p_amount_kobo,'paystack:'||p_provider_reference,
    'Paystack wallet funding',jsonb_build_object('provider_reference',p_provider_reference,'event_type',p_event_type));
  update public.payment_events set processed_at=now() where id=v_event_id;
  return true;
end; $$;

-- Admin package change audit. Admin can publish/update via RLS; this RPC is an optional audited path.
create or replace function public.admin_set_package_published(p_package_id uuid,p_published boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  update public.savings_packages set is_published=p_published where id=p_package_id;
  if not found then raise exception 'Package not found'; end if;
  insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
  values(auth.uid(),'package_publication_changed','savings_package',p_package_id,jsonb_build_object('is_published',p_published));
end; $$;

-- Privileges: no anon access; member RPCs authenticated; Paystack RPC service_role only.
revoke all on function public.create_savings_slot(uuid,text) from public, anon;
revoke all on function public.clear_savings_default(uuid) from public, anon;
revoke all on function public.clear_savings_maturity(uuid) from public, anon;
revoke all on function public.request_savings_withdrawal(uuid,text,text,text) from public, anon;
revoke all on function public.record_verified_paystack_topup(uuid,text,bigint,text,jsonb) from public, anon, authenticated;
revoke all on function public.admin_set_package_published(uuid,boolean) from public, anon;
grant execute on function public.create_savings_slot(uuid,text) to authenticated;
grant execute on function public.clear_savings_default(uuid) to authenticated;
grant execute on function public.clear_savings_maturity(uuid) to authenticated;
grant execute on function public.request_savings_withdrawal(uuid,text,text,text) to authenticated;
grant execute on function public.record_verified_paystack_topup(uuid,text,bigint,text,jsonb) to service_role;
grant execute on function public.admin_set_package_published(uuid,boolean) to authenticated;
