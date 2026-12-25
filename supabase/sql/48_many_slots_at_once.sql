-- 1. A member can start several contributions in one go, up to 50 per account.
--    First time (activation): N Activation Fees now, then the first weeks of all N together within the window.
--    Later: N x (Activation Fee + first week). All or nothing.
-- 2. Cancelled contributions no longer use up a chain number, so a reversed activation can be tried again.
-- 3. Clearance Fee is 3,000 on both plans. 4. The Christmas Foodie package is published.

drop index if exists public.savings_slots_member_chain_key;
create unique index savings_slots_member_chain_key on public.savings_slots (member_id, chain_index) where status <> 'cancelled';

create or replace function public.create_savings_slots(p_package_id uuid, p_slot_name text default null, p_count integer default 1)
returns uuid[]
language plpgsql security definer set search_path to ''
as $function$
declare
  v_user uuid := auth.uid(); v_package public.savings_packages%rowtype;
  v_wallet public.wallets%rowtype; v_slot_id uuid; v_ids uuid[] := '{}'; v_next_local timestamp; v_base text; v_name text;
  v_count integer; v_parent uuid; v_index integer; v_master_pkg uuid;
  v_state text; v_first boolean; v_done boolean; v_adv integer; v_hours integer; v_i integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_count is null or p_count < 1 or p_count > 50 then raise exception 'Choose between 1 and 50 contributions'; end if;
  perform public.assert_not_suspended(v_user);
  select * into v_package from public.savings_packages where id = p_package_id and is_published = true;
  if not found then raise exception 'This plan is unavailable'; end if;
  v_base := trim(coalesce(p_slot_name, ''));
  if v_base = '' then v_base := v_package.name; end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;

  insert into public.member_account_state(member_id) values (v_user) on conflict (member_id) do nothing;
  select activation_status into v_state from public.member_account_state where member_id = v_user for update;
  if v_state = 'awaiting_advance' then
    raise exception 'Pay your first weeks of Weekly Thrift to finish activating your account before opening another contribution';
  end if;
  v_first := v_state = 'inactive';
  if v_first and not public.account_ready(v_user) then
    raise exception 'Activate your account first: complete your profile, add a payout bank account and add your next of kin';
  end if;

  select package_id into v_master_pkg from public.savings_slots
   where member_id = v_user and status <> 'cancelled' order by chain_index limit 1;
  if v_master_pkg is not null and v_master_pkg <> p_package_id then
    raise exception 'Your next contributions use the same plan as your first one';
  end if;

  select count(*), coalesce(max(chain_index), 0) into v_count, v_index
    from public.savings_slots where member_id = v_user and status <> 'cancelled';
  if greatest(v_count, v_index) + p_count > 50 then
    raise exception 'You can have up to 50 contributions. You can add % more', greatest(0, 50 - greatest(v_count, v_index));
  end if;
  if v_wallet.balance_kobo < p_count * (v_package.registration_fee_kobo + case when v_first then 0 else v_package.weekly_amount_kobo end) then
    raise exception 'Insufficient wallet balance to start this contribution';
  end if;

  select id into v_parent from public.savings_slots where member_id = v_user and status <> 'cancelled' order by chain_index desc limit 1;
  if v_parent is null then
    select s.id into v_parent from public.savings_slots s
      join public.profiles p on p.referred_by = s.member_id
     where p.id = v_user order by s.chain_index desc limit 1;
  end if;

  v_next_local := date_trunc('week', timezone('Africa/Lagos', now())) + interval '5 days';
  if v_next_local <= timezone('Africa/Lagos', now()) then v_next_local := v_next_local + interval '7 days'; end if;
  v_done := v_package.duration_weeks = 1 and not v_first;

  for v_i in 1..p_count loop
    v_index := v_index + 1;
    v_name := case when p_count = 1 then left(v_base, 60) else left(v_base, 57) || ' ' || v_index end;
    insert into public.savings_slots(
      member_id, package_id, name, package_snapshot, weekly_amount_kobo,
      duration_weeks, fixed_maturity_amount_kobo, maturity_terms,
      default_clearance_multiplier, maturity_fee_kobo,
      registration_fee_kobo, bonus_kobo, incentive_title, incentive_details,
      parent_slot_id, chain_index, weeks_paid, status, next_due_at, matured_at
    ) values (
      v_user, v_package.id, v_name,
      jsonb_build_object(
        'id',v_package.id,'name',v_package.name,'description',v_package.description,
        'weekly_amount_kobo',v_package.weekly_amount_kobo,'duration_weeks',v_package.duration_weeks,
        'fixed_maturity_amount_kobo',v_package.fixed_maturity_amount_kobo,
        'maturity_terms',v_package.maturity_terms,
        'default_clearance_multiplier',v_package.default_clearance_multiplier,
        'maturity_fee_kobo',v_package.maturity_fee_kobo,
        'registration_fee_kobo',v_package.registration_fee_kobo,
        'bonus_kobo',v_package.bonus_kobo,
        'incentive_title',v_package.incentive_title,
        'incentive_details',v_package.incentive_details
      ),
      v_package.weekly_amount_kobo, v_package.duration_weeks,
      v_package.fixed_maturity_amount_kobo, v_package.maturity_terms,
      v_package.default_clearance_multiplier, v_package.maturity_fee_kobo,
      v_package.registration_fee_kobo, v_package.bonus_kobo, v_package.incentive_title, v_package.incentive_details,
      v_parent, v_index,
      case when v_first then 0 else 1 end,
      case when v_done then 'matured'::public.slot_status else 'active'::public.slot_status end,
      case when v_done then null else v_next_local at time zone 'Africa/Lagos' end,
      case when v_done then now() else null end
    ) returning id into v_slot_id;

    if v_package.registration_fee_kobo > 0 then
      insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
      values (v_wallet.id,v_user,'slot_registration_fee','debit',v_package.registration_fee_kobo,
        'slot-reg:'||v_slot_id::text,'Activation fee',jsonb_build_object('slot_id',v_slot_id));
      insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
      values (v_slot_id,v_user,'registration_fee',v_package.registration_fee_kobo,
        'slot-reg-fee:'||v_slot_id::text,jsonb_build_object('source','wallet'));
    end if;
    if not v_first then
      insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
      values (v_wallet.id,v_user,'slot_opening_contribution','debit',v_package.weekly_amount_kobo,
        'slot-open:'||v_slot_id::text,'First weekly thrift',jsonb_build_object('slot_id',v_slot_id));
      insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
      values (v_slot_id,v_user,'contribution',v_package.weekly_amount_kobo,
        'slot-open-contribution:'||v_slot_id::text,jsonb_build_object('cycle',1,'source','wallet'));
    end if;
    v_ids := v_ids || v_slot_id;
    v_parent := v_slot_id;
  end loop;

  if v_first then
    v_adv := least(public.rule_int('activation_rules', '{advance_weeks}', 2), v_package.duration_weeks);
    v_hours := public.rule_int('activation_rules', '{window_hours}', 48);
    if v_adv <= 0 then
      update public.member_account_state set activation_status = 'active', activated_at = now(), activation_deadline = null, updated_at = now() where member_id = v_user;
    else
      update public.member_account_state set activation_status = 'awaiting_advance', activation_deadline = now() + make_interval(hours => v_hours), updated_at = now() where member_id = v_user;
      perform public.notify(v_user, 'activation', 'Finish activating your account',
        'Pay ' || public.fmt_naira(p_count * v_adv * v_package.weekly_amount_kobo) || ' within ' || v_hours || ' hours: the first ' || v_adv || ' weeks'
        || case when p_count > 1 then ' of all ' || p_count || ' contributions' else '' end
        || ', together. If you do not, your activation is reversed and nothing is refunded.',
        jsonb_build_object('view', 'savings'), 'activation:' || v_ids[1]);
    end if;
  end if;
  return v_ids;
end; $function$;
revoke all on function public.create_savings_slots(uuid, text, integer) from public, anon;
grant execute on function public.create_savings_slots(uuid, text, integer) to authenticated;

-- Kept for app versions still open in a browser.
create or replace function public.create_savings_slot(p_package_id uuid, p_slot_name text default null)
returns uuid language sql security definer set search_path to ''
as $$ select (public.create_savings_slots(p_package_id, p_slot_name, 1))[1] $$;
revoke all on function public.create_savings_slot(uuid, text) from public, anon;
grant execute on function public.create_savings_slot(uuid, text) to authenticated;

create or replace function public.pay_activation_advance()
returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare
  v_user uuid := auth.uid(); v_state public.member_account_state%rowtype; v_slot public.savings_slots%rowtype;
  v_wallet public.wallets%rowtype; v_rule integer; v_n integer; v_amt bigint; v_slots integer; v_i integer; v_ref text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  select * into v_state from public.member_account_state where member_id = v_user for update;
  if not found or v_state.activation_status <> 'awaiting_advance' then raise exception 'There is no activation payment waiting'; end if;
  if v_state.activation_deadline < now() then raise exception 'The activation window has closed'; end if;
  v_rule := public.rule_int('activation_rules', '{advance_weeks}', 2);
  perform 1 from public.savings_slots where member_id = v_user and status = 'active' for update;
  select count(*), coalesce(sum(least(v_rule, duration_weeks - weeks_paid) * weekly_amount_kobo), 0) into v_slots, v_amt
    from public.savings_slots where member_id = v_user and status = 'active';
  if v_slots = 0 then raise exception 'Your first contribution is not active'; end if;
  if v_amt <= 0 then raise exception 'There is nothing to pay in advance'; end if;
  if v_wallet.balance_kobo < v_amt then raise exception 'Insufficient wallet balance for the advance Weekly Thrift'; end if;
  for v_slot in select * from public.savings_slots where member_id = v_user and status = 'active' order by chain_index loop
    v_n := least(v_rule, v_slot.duration_weeks - v_slot.weeks_paid);
    for v_i in 1..v_n loop
      v_ref := 'activation-advance:' || v_slot.id::text || ':' || v_i;
      insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
      values (v_wallet.id, v_user, 'weekly_contribution', 'debit', v_slot.weekly_amount_kobo, v_ref,
        'Weekly Thrift paid in advance (activation)', jsonb_build_object('slot_id', v_slot.id, 'advance', true));
      insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
      values (v_slot.id, v_user, 'contribution', v_slot.weekly_amount_kobo, 'slot-' || v_ref,
        jsonb_build_object('cycle', v_slot.weeks_paid + v_i, 'source', 'activation_advance'));
    end loop;
    if v_slot.weeks_paid + v_n >= v_slot.duration_weeks then
      update public.savings_slots set weeks_paid = weeks_paid + v_n, status = 'matured', matured_at = now(), next_due_at = null where id = v_slot.id;
    else
      update public.savings_slots set weeks_paid = weeks_paid + v_n, next_due_at = next_due_at + make_interval(days => 7 * v_n) where id = v_slot.id;
    end if;
  end loop;
  update public.member_account_state set activation_status = 'active', activated_at = now(), activation_deadline = null, updated_at = now() where member_id = v_user;
  perform public.notify(v_user, 'activation', 'Your account is activated',
    'Thank you. ' || public.fmt_naira(v_amt) || ' was taken from your wallet for your first weeks. You can now open more contributions.',
    jsonb_build_object('view', 'savings'), 'activated:' || v_user || ':' || v_state.reversal_count);
  return jsonb_build_object('contributions', v_slots, 'amount_kobo', v_amt);
end; $function$;

-- Missing the window reverses every contribution started together.
do $mig$
declare v text; a text; b text;
begin
  v := pg_get_functiondef('public.run_activation_expiry(timestamptz)'::regprocedure);
  a := 'if v_slot is not null then update public.savings_slots set status = ''cancelled'', next_due_at = null where id = v_slot; end if;';
  b := 'update public.savings_slots set status = ''cancelled'', next_due_at = null where member_id = r.member_id and status = ''active'';';
  if position(a in v) = 0 then raise exception 'run_activation_expiry has changed'; end if;
  execute replace(v, a, b);
  -- One "account is activated" message instead of one message per week per contribution.
  v := pg_get_functiondef('public.trg_notify_wallet_ledger()'::regprocedure);
  a := 'elsif new.kind = ''weekly_contribution'' then';
  b := 'elsif new.kind = ''weekly_contribution'' and coalesce(new.metadata ->> ''advance'', '''') <> ''true'' then';
  if position(a in v) = 0 then raise exception 'trg_notify_wallet_ledger has changed'; end if;
  execute replace(v, a, b);
end $mig$;

update public.savings_packages set maturity_fee_kobo = 300000 where name = '1 Year Plan';

update public.foodie_packages
set name = 'Christmas Foodie - ₦150,000', registration_fee_kobo = 0, is_published = true, display_order = 3,
    description = 'Save ₦15,000 a month from February to November and receive your Christmas foodstuff package.'
where id = 'c4bdaef5-ed4b-4772-994d-b2c7e2ef1602';
