-- supabase/sql/29_activation_merch_suspension.sql
-- Run AFTER 29a (adds the 'merch_purchase' ledger kind): alter type public.wallet_entry_kind add value if not exists 'merch_purchase';
--
-- What this does
--   1. Wording: "investment" -> "contribution", "due" -> "maturity" in member-facing database text.
--   2. Account activation: first contribution + next of kin + payout bank, then two weeks of Weekly Thrift within 48 hours or it reverses (no refund).
--   3. Next of kin (collected at activation, used if a member dies).
--   4. Hifreety T-shirt / cap purchase (once per member, admin sets price).
--   5. Four consecutive default weeks -> account suspended (admin reinstates).
--   6. Account termination processing time (min/max working days) set by admin.
--   7. The 90-day wallet inactivity rule is removed.
--   8. Legal entity name becomes Hifreety Empowerment Foundation.

-- ---------- settings (all editable data, never hard-coded in the app) ----------
insert into public.system_settings(key, value) values
  ('termination_processing', '{"min_days":7,"max_days":30}'::jsonb),
  ('activation_rules',       '{"window_hours":48,"advance_weeks":2}'::jsonb),
  ('default_suspension_weeks', '4'::jsonb)
on conflict (key) do nothing;

create or replace function public.rule_int(p_key text, p_path text[], p_default integer)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> p_path)::integer from public.system_settings where key = p_key), p_default)
$$;
revoke all on function public.rule_int(text, text[], integer) from public, anon, authenticated;

-- ---------- next of kin ----------
create table if not exists public.next_of_kin (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) >= 2),
  relationship text not null check (char_length(trim(relationship)) >= 2),
  phone text not null check (char_length(trim(phone)) >= 7),
  address text not null check (char_length(trim(address)) >= 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.next_of_kin enable row level security;
drop policy if exists next_of_kin_read on public.next_of_kin;
drop policy if exists next_of_kin_insert on public.next_of_kin;
drop policy if exists next_of_kin_update on public.next_of_kin;
create policy next_of_kin_read   on public.next_of_kin for select using (member_id = (select auth.uid()) or public.is_admin());
create policy next_of_kin_insert on public.next_of_kin for insert with check (member_id = (select auth.uid()));
create policy next_of_kin_update on public.next_of_kin for update using (member_id = (select auth.uid())) with check (member_id = (select auth.uid()));
revoke all on public.next_of_kin from anon;
grant select, insert, update on public.next_of_kin to authenticated;
drop trigger if exists next_of_kin_set_updated_at on public.next_of_kin;
create trigger next_of_kin_set_updated_at before update on public.next_of_kin for each row execute function public.set_updated_at();

-- ---------- account state: activation + suspension (members can read, never write) ----------
create table if not exists public.member_account_state (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  activation_status text not null default 'inactive' check (activation_status in ('inactive', 'awaiting_advance', 'active')),
  activation_deadline timestamptz,
  activated_at timestamptz,
  reversal_count integer not null default 0,
  consecutive_default_weeks integer not null default 0,
  last_default_check date,
  suspended_at timestamptz,
  suspension_note text,
  updated_at timestamptz not null default now()
);
alter table public.member_account_state enable row level security;
drop policy if exists account_state_read on public.member_account_state;
create policy account_state_read on public.member_account_state for select using (member_id = (select auth.uid()) or public.is_admin());
revoke all on public.member_account_state from anon;
revoke insert, update, delete on public.member_account_state from authenticated;
grant select on public.member_account_state to authenticated;

-- anyone who already holds contributions counts as activated
insert into public.member_account_state(member_id, activation_status, activated_at)
select distinct member_id, 'active', now() from public.savings_slots where status <> 'cancelled'
on conflict (member_id) do nothing;

create or replace function public.assert_not_suspended(p_member uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.member_account_state where member_id = p_member and suspended_at is not null) then
    raise exception 'Your account is suspended. Please contact Hifreety support.';
  end if;
end $$;
revoke all on function public.assert_not_suspended(uuid) from public, anon, authenticated;

create or replace function public.account_ready(p_member uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.profile_complete(p_member)
     and exists (select 1 from public.next_of_kin where member_id = p_member)
     and exists (select 1 from public.payout_accounts where member_id = p_member)
$$;
revoke all on function public.account_ready(uuid) from public, anon, authenticated;

-- ---------- opening a contribution (= activation for the first one) ----------
create or replace function public.create_savings_slot(p_package_id uuid, p_slot_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  v_user uuid := auth.uid(); v_package public.savings_packages%rowtype;
  v_wallet public.wallets%rowtype; v_slot_id uuid; v_next_local timestamp; v_name text;
  v_count integer; v_latest uuid; v_parent uuid; v_index integer; v_master_pkg uuid;
  v_state text; v_adv integer; v_hours integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  perform public.assert_not_suspended(v_user);
  select * into v_package from public.savings_packages where id = p_package_id and is_published = true;
  if not found then raise exception 'This plan is unavailable'; end if;
  v_name := left(trim(coalesce(p_slot_name, '')), 60);
  if v_name = '' then v_name := left(v_package.name, 60); end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;

  -- The wallet lock above serialises this member's openings, so the state below is race-free.
  insert into public.member_account_state(member_id) values (v_user) on conflict (member_id) do nothing;
  select activation_status into v_state from public.member_account_state where member_id = v_user for update;
  if v_state = 'awaiting_advance' then
    raise exception 'Pay your first Weekly Thrift in advance to finish activating your account before opening another contribution';
  end if;
  if v_state = 'inactive' and not public.account_ready(v_user) then
    raise exception 'Activate your account first: complete your profile, add a payout bank account and add your next of kin';
  end if;

  -- Chained (own) contributions repeat the plan of the member's first (non-cancelled) contribution.
  select package_id into v_master_pkg from public.savings_slots
   where member_id = v_user and status <> 'cancelled' order by chain_index limit 1;
  if v_master_pkg is not null and v_master_pkg <> p_package_id then
    raise exception 'Your next contributions use the same plan as your first one';
  end if;
  if v_wallet.balance_kobo < v_package.registration_fee_kobo + v_package.weekly_amount_kobo then
    raise exception 'Insufficient wallet balance for the activation fee and first weekly thrift';
  end if;

  select count(*) into v_count from public.savings_slots where member_id = v_user and status <> 'cancelled';
  select coalesce(max(chain_index), 0) into v_index from public.savings_slots where member_id = v_user;
  if v_count >= 50 or v_index >= 50 then raise exception 'You can chain up to 49 additional contributions (50 in total)'; end if;
  select id into v_latest from public.savings_slots where member_id = v_user and status <> 'cancelled' order by chain_index desc limit 1;
  if v_latest is not null then
    v_parent := v_latest;
  else
    select s.id into v_parent from public.savings_slots s
      join public.profiles p on p.referred_by = s.member_id
     where p.id = v_user order by s.chain_index desc limit 1;
  end if;
  v_index := v_index + 1;

  v_next_local := date_trunc('week', timezone('Africa/Lagos', now())) + interval '5 days';
  if v_next_local <= timezone('Africa/Lagos', now()) then v_next_local := v_next_local + interval '7 days'; end if;
  insert into public.savings_slots(
    member_id, package_id, name, package_snapshot, weekly_amount_kobo,
    duration_weeks, fixed_maturity_amount_kobo, maturity_terms,
    default_clearance_multiplier, maturity_fee_kobo,
    registration_fee_kobo, bonus_kobo, incentive_title, incentive_details,
    parent_slot_id, chain_index, weeks_paid, status, next_due_at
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
    1, case when v_package.duration_weeks = 1 then 'matured'::public.slot_status else 'active'::public.slot_status end,
    case when v_package.duration_weeks = 1 then null else v_next_local at time zone 'Africa/Lagos' end
  ) returning id into v_slot_id;
  if v_package.registration_fee_kobo > 0 then
    insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
    values (v_wallet.id,v_user,'slot_registration_fee','debit',v_package.registration_fee_kobo,
      'slot-reg:'||v_slot_id::text,'Activation fee',jsonb_build_object('slot_id',v_slot_id));
    insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
    values (v_slot_id,v_user,'registration_fee',v_package.registration_fee_kobo,
      'slot-reg-fee:'||v_slot_id::text,jsonb_build_object('source','wallet'));
  end if;
  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values (v_wallet.id,v_user,'slot_opening_contribution','debit',v_package.weekly_amount_kobo,
    'slot-open:'||v_slot_id::text,'First weekly thrift',jsonb_build_object('slot_id',v_slot_id));
  insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
  values (v_slot_id,v_user,'contribution',v_package.weekly_amount_kobo,
    'slot-open-contribution:'||v_slot_id::text,jsonb_build_object('cycle',1,'source','wallet'));
  if v_package.duration_weeks = 1 then
    update public.savings_slots set matured_at = now() where id = v_slot_id;
  end if;

  -- First contribution = account activation. Two weeks of Weekly Thrift must follow within the window.
  if v_state = 'inactive' then
    v_adv := least(public.rule_int('activation_rules', '{advance_weeks}', 2), v_package.duration_weeks - 1);
    v_hours := public.rule_int('activation_rules', '{window_hours}', 48);
    if v_adv <= 0 then
      update public.member_account_state set activation_status = 'active', activated_at = now(), activation_deadline = null, updated_at = now() where member_id = v_user;
    else
      update public.member_account_state set activation_status = 'awaiting_advance', activation_deadline = now() + make_interval(hours => v_hours), updated_at = now() where member_id = v_user;
      perform public.notify(v_user, 'activation', 'Finish activating your account',
        'Pay ' || v_adv || ' weeks of Weekly Thrift together within ' || v_hours || ' hours. If you do not, your activation is reversed and nothing is refunded.',
        jsonb_build_object('view', 'savings'), 'activation:' || v_slot_id);
    end if;
  end if;
  return v_slot_id;
end; $function$;
revoke all on function public.create_savings_slot(uuid, text) from public, anon;
grant execute on function public.create_savings_slot(uuid, text) to authenticated;

-- ---------- the advance payment that completes activation ----------
create or replace function public.pay_activation_advance()
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_user uuid := auth.uid(); v_state public.member_account_state%rowtype; v_slot public.savings_slots%rowtype;
  v_wallet public.wallets%rowtype; v_n integer; v_amt bigint; v_i integer; v_ref text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  select * into v_state from public.member_account_state where member_id = v_user for update;
  if not found or v_state.activation_status <> 'awaiting_advance' then raise exception 'There is no activation payment waiting'; end if;
  if v_state.activation_deadline < now() then raise exception 'The activation window has closed'; end if;
  select * into v_slot from public.savings_slots where member_id = v_user and status <> 'cancelled' order by chain_index limit 1 for update;
  if not found or v_slot.status <> 'active' then raise exception 'Your first contribution is not active'; end if;
  v_n := least(public.rule_int('activation_rules', '{advance_weeks}', 2), v_slot.duration_weeks - v_slot.weeks_paid);
  v_amt := v_n * v_slot.weekly_amount_kobo;
  if v_n <= 0 then raise exception 'There is nothing to pay in advance'; end if;
  if v_wallet.balance_kobo < v_amt then raise exception 'Insufficient wallet balance for the advance Weekly Thrift'; end if;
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
  update public.member_account_state set activation_status = 'active', activated_at = now(), activation_deadline = null, updated_at = now() where member_id = v_user;
  perform public.notify(v_user, 'activation', 'Your account is activated',
    'Thank you. You can now open more contributions. Remember to activate each one before saving in it.',
    jsonb_build_object('view', 'savings'), 'activated:' || v_user || ':' || v_state.reversal_count);
  return jsonb_build_object('weeks', v_n, 'amount_kobo', v_amt);
end; $function$;
revoke all on function public.pay_activation_advance() from public, anon;
grant execute on function public.pay_activation_advance() to authenticated;

-- ---------- reversal when the window is missed (no refund) ----------
create or replace function public.run_activation_expiry(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $function$
declare r record; v_slot uuid; v_n integer := 0;
begin
  for r in select member_id, reversal_count from public.member_account_state
            where activation_status = 'awaiting_advance' and activation_deadline < p_now order by member_id for update skip locked
  loop
    begin
      select id into v_slot from public.savings_slots where member_id = r.member_id and status <> 'cancelled' order by chain_index limit 1;
      if v_slot is not null then update public.savings_slots set status = 'cancelled', next_due_at = null where id = v_slot; end if;
      update public.member_account_state set activation_status = 'inactive', activation_deadline = null, reversal_count = reversal_count + 1, updated_at = now() where member_id = r.member_id;
      insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
      values (null, 'activation_reversed', 'profile', r.member_id, jsonb_build_object('slot_id', v_slot, 'run_at', p_now));
      perform public.notify(r.member_id, 'activation', 'Activation reversed',
        'You did not pay the advance Weekly Thrift in time, so your activation was reversed. The amounts already paid are not refunded. You can activate again by opening a new contribution.',
        jsonb_build_object('view', 'savings'), 'reversed:' || r.member_id || ':' || r.reversal_count);
      v_n := v_n + 1;
    exception when others then
      insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
      values (null, 'activation_reversal_failed', 'profile', r.member_id, jsonb_build_object('error', sqlerrm));
    end;
  end loop;
  return v_n;
end; $function$;
revoke all on function public.run_activation_expiry(timestamptz) from public, anon, authenticated;
select cron.schedule('hifreety-activation-expiry', '*/10 * * * *', 'select public.run_activation_expiry(now());');

-- ---------- Saturday run: skip members still activating; count default weeks; suspend ----------
create or replace function public.run_weekly_savings_deductions(p_run_at timestamptz default now())
returns table(processed_slots integer, charged_slots integer, defaulted_slots integer, failed_slots integer)
language plpgsql security definer set search_path = '' as $function$
declare
  v_slot record; v_wallet public.wallets%rowtype; v_ref text; r record;
  v_processed integer := 0; v_charged integer := 0; v_defaulted integer := 0; v_failed integer := 0;
  v_stopped_member uuid := null; v_day date := (p_run_at at time zone 'Africa/Lagos')::date;
  v_limit integer := public.rule_int('default_suspension_weeks', '{}', 4);
begin
  for v_slot in
    select s.id,s.member_id,s.weekly_amount_kobo,s.duration_weeks,s.weeks_paid,s.next_due_at
    from public.savings_slots s
    where s.status='active' and s.next_due_at <= p_run_at
      and not exists (select 1 from public.member_account_state a where a.member_id = s.member_id and a.activation_status = 'awaiting_advance')
    order by s.member_id, s.created_at, s.id
    for update of s skip locked
  loop
    v_processed := v_processed + 1;
    begin
      if v_stopped_member is not distinct from v_slot.member_id then
        update public.savings_slots set status='defaulted',missed_cycles=missed_cycles+1 where id=v_slot.id;
        v_defaulted := v_defaulted + 1;
        continue;
      end if;
      select * into v_wallet from public.wallets where member_id=v_slot.member_id for update;
      if not found or v_wallet.balance_kobo < v_slot.weekly_amount_kobo then
        v_stopped_member := v_slot.member_id;
        update public.savings_slots set status='defaulted',missed_cycles=missed_cycles+1 where id=v_slot.id;
        v_defaulted := v_defaulted + 1;
      else
        v_ref := 'weekly:'||v_slot.id::text||':'||to_char(v_slot.next_due_at at time zone 'Africa/Lagos','YYYYMMDD');
        insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
        values(v_wallet.id,v_slot.member_id,'weekly_contribution','debit',v_slot.weekly_amount_kobo,v_ref,
          'Scheduled weekly savings contribution',jsonb_build_object('slot_id',v_slot.id,'due_at',v_slot.next_due_at));
        insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
        values(v_slot.id,v_slot.member_id,'contribution',v_slot.weekly_amount_kobo,'slot-'||v_ref,
          jsonb_build_object('due_at',v_slot.next_due_at,'cycle',v_slot.weeks_paid+1));
        if v_slot.weeks_paid + 1 >= v_slot.duration_weeks then
          update public.savings_slots set weeks_paid=weeks_paid+1,status='matured',matured_at=p_run_at,next_due_at=null where id=v_slot.id;
        else
          update public.savings_slots set weeks_paid=weeks_paid+1,next_due_at=next_due_at+interval '7 days' where id=v_slot.id;
        end if;
        v_charged := v_charged + 1;
      end if;
    exception when others then
      v_failed := v_failed + 1;
      v_stopped_member := v_slot.member_id;
      insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
      values(null,'weekly_deduction_failed','savings_slot',v_slot.id,
        jsonb_build_object('error',sqlerrm,'run_at',p_run_at));
    end;
  end loop;

  -- One count per Saturday run (re-running the same Saturday never counts twice).
  begin
    update public.member_account_state a set
      consecutive_default_weeks = case when exists (select 1 from public.savings_slots s where s.member_id = a.member_id and s.status = 'defaulted')
                                       then a.consecutive_default_weeks + 1 else 0 end,
      last_default_check = v_day, updated_at = now()
    where a.last_default_check is distinct from v_day;
    for r in select member_id, consecutive_default_weeks from public.member_account_state
              where suspended_at is null and consecutive_default_weeks >= v_limit loop
      update public.member_account_state set suspended_at = now(), suspension_note = 'In default for ' || r.consecutive_default_weeks || ' consecutive weeks', updated_at = now() where member_id = r.member_id;
      insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
      values (null, 'account_suspended', 'profile', r.member_id, jsonb_build_object('consecutive_default_weeks', r.consecutive_default_weeks, 'run_at', p_run_at));
      perform public.notify(r.member_id, 'suspended', 'Your account is suspended',
        'Your account was suspended because you have been in default for ' || r.consecutive_default_weeks || ' weeks in a row. Contact Hifreety support to have it reviewed.',
        jsonb_build_object('view', 'savings'), 'suspended:' || r.member_id || ':' || v_day);
    end loop;
  exception when others then
    insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
    values(null,'default_week_count_failed','system',null,jsonb_build_object('error',sqlerrm,'run_at',p_run_at));
  end;
  return query select v_processed,v_charged,v_defaulted,v_failed;
end; $function$;

-- ---------- merchandise (Hifreety T-shirt / cap) ----------
create table if not exists public.merch_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) >= 2),
  kind text not null check (kind in ('tshirt', 'cap')),
  price_kobo bigint not null default 0 check (price_kobo >= 0),
  is_published boolean not null default false,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.merch_purchases (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.profiles(id),
  item_id uuid references public.merch_items(id),
  item_name text not null,
  price_kobo bigint not null check (price_kobo > 0),
  created_at timestamptz not null default now()
);
alter table public.merch_items enable row level security;
alter table public.merch_purchases enable row level security;
drop policy if exists merch_items_read on public.merch_items;
drop policy if exists merch_purchases_read on public.merch_purchases;
create policy merch_items_read on public.merch_items for select to authenticated using (is_published or public.is_admin());
create policy merch_purchases_read on public.merch_purchases for select to authenticated using (member_id = (select auth.uid()) or public.is_admin());
revoke all on public.merch_items, public.merch_purchases from anon;
revoke insert, update, delete on public.merch_items, public.merch_purchases from authenticated;
grant select on public.merch_items, public.merch_purchases to authenticated;
drop trigger if exists merch_items_set_updated_at on public.merch_items;
create trigger merch_items_set_updated_at before update on public.merch_items for each row execute function public.set_updated_at();
-- Prices are set by the owners in Admin. Nothing is published until they do.
insert into public.merch_items(name, kind, price_kobo, is_published, display_order)
select 'Hifreety T-shirt', 'tshirt', 0, false, 1 where not exists (select 1 from public.merch_items where kind = 'tshirt');
insert into public.merch_items(name, kind, price_kobo, is_published, display_order)
select 'Hifreety Cap', 'cap', 0, false, 2 where not exists (select 1 from public.merch_items where kind = 'cap');

create or replace function public.buy_merch(p_item_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare v_user uuid := auth.uid(); v_item public.merch_items%rowtype; v_wallet public.wallets%rowtype; v_id uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  if exists (select 1 from public.merch_purchases where member_id = v_user) then
    raise exception 'You have already bought your Hifreety T-shirt or cap. To get another one, please visit the Hifreety office.';
  end if;
  select * into v_item from public.merch_items where id = p_item_id and is_published and price_kobo > 0;
  if not found then raise exception 'This item is not available right now'; end if;
  if v_wallet.balance_kobo < v_item.price_kobo then raise exception 'Insufficient wallet balance'; end if;
  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values (v_wallet.id, v_user, 'merch_purchase', 'debit', v_item.price_kobo, 'merch:' || v_user::text, v_item.name, jsonb_build_object('item_id', v_item.id));
  insert into public.merch_purchases(member_id, item_id, item_name, price_kobo) values (v_user, v_item.id, v_item.name, v_item.price_kobo) returning id into v_id;
  perform public.notify(v_user, 'merch', 'Your ' || v_item.name || ' is bought',
    'Wear it when you come to collect your incentive. Please collect it at the Hifreety office.', jsonb_build_object('view', 'home'), 'merch:' || v_user);
  return v_id;
end; $function$;
revoke all on function public.buy_merch(uuid) from public, anon;
grant execute on function public.buy_merch(uuid) to authenticated;

-- ---------- admin tools ----------
create or replace function public.admin_save_merch_item(p_id uuid, p_name text, p_price_kobo bigint, p_published boolean)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_price_kobo is null or p_price_kobo < 0 then raise exception 'Enter a valid price'; end if;
  if p_published and p_price_kobo <= 0 then raise exception 'Set a price above zero before publishing'; end if;
  update public.merch_items set name = left(trim(p_name), 80), price_kobo = p_price_kobo, is_published = p_published where id = p_id;
  if not found then raise exception 'Item not found'; end if;
  perform public.admin_record_audit('merch_item_saved', 'merch_item', p_id, jsonb_build_object('price_kobo', p_price_kobo, 'published', p_published));
end; $function$;

create or replace function public.admin_set_termination_days(p_min integer, p_max integer)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_min is null or p_max is null or p_min < 1 or p_max < p_min or p_max > 365 then raise exception 'Enter whole numbers of working days, with the maximum not below the minimum'; end if;
  insert into public.system_settings(key, value, updated_by) values ('termination_processing', jsonb_build_object('min_days', p_min, 'max_days', p_max), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end; $function$;

create or replace function public.admin_set_account_suspension(p_member uuid, p_suspended boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  insert into public.member_account_state(member_id) values (p_member) on conflict (member_id) do nothing;
  if p_suspended then
    update public.member_account_state set suspended_at = coalesce(suspended_at, now()), suspension_note = left(coalesce(nullif(trim(p_note), ''), 'Suspended by admin'), 300), updated_at = now() where member_id = p_member;
  else
    update public.member_account_state set suspended_at = null, suspension_note = null, consecutive_default_weeks = 0, updated_at = now() where member_id = p_member;
    perform public.notify(p_member, 'suspended', 'Your account is active again', 'Your account suspension has been lifted.', jsonb_build_object('view', 'home'), 'unsuspended:' || p_member || ':' || to_char(now(), 'YYYYMMDDHH24MISS'));
  end if;
  perform public.admin_record_audit(case when p_suspended then 'account_suspended_manual' else 'account_reinstated' end, 'profile', p_member, jsonb_build_object('note', p_note));
end; $function$;

create or replace function public.admin_merch_purchases()
returns table(member_id uuid, full_name text, phone text, item_name text, price_kobo bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $function$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return query select m.member_id, p.full_name, p.phone, m.item_name, m.price_kobo, m.created_at
    from public.merch_purchases m join public.profiles p on p.id = m.member_id order by m.created_at desc limit 200;
end; $function$;

revoke all on function public.admin_save_merch_item(uuid, text, bigint, boolean), public.admin_set_termination_days(integer, integer),
  public.admin_set_account_suspension(uuid, boolean, text), public.admin_merch_purchases() from public, anon;
grant execute on function public.admin_save_merch_item(uuid, text, bigint, boolean), public.admin_set_termination_days(integer, integer),
  public.admin_set_account_suspension(uuid, boolean, text), public.admin_merch_purchases() to authenticated;

-- Public rules: read by the Terms page, so every number shown there comes from the database.
create or replace function public.get_public_rules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'termination_min_days', public.rule_int('termination_processing', '{min_days}', 7),
    'termination_max_days', public.rule_int('termination_processing', '{max_days}', 30),
    'activation_window_hours', public.rule_int('activation_rules', '{window_hours}', 48),
    'activation_advance_weeks', public.rule_int('activation_rules', '{advance_weeks}', 2),
    'suspension_weeks', public.rule_int('default_suspension_weeks', '{}', 4),
    'merch', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'price_kobo', price_kobo) order by display_order)
                         from public.merch_items where is_published and price_kobo > 0), '[]'::jsonb))
$$;
revoke all on function public.get_public_rules() from public;
grant execute on function public.get_public_rules() to anon, authenticated;

-- ---------- the 90-day wallet rule is removed ----------
do $$ begin
  if exists (select 1 from cron.job where jobname = 'hifreety-wallet-inactivity') then perform cron.unschedule('hifreety-wallet-inactivity'); end if;
end $$;
drop function if exists public.run_wallet_inactivity(timestamptz);
drop function if exists public.get_my_wallet_expiry();
drop function if exists public.wallet_inactivity_days();
delete from public.system_settings where key = 'wallet_inactivity_days';

-- ---------- wording in existing database functions, triggers and data ----------
do $$
declare r record; v_def text;
begin
  for r in select * from (values
    ('trg_notify_welcome', 'Add your phone number and BVN to start an investment. You can fund your wallet at any time.', 'Activate your account to begin: complete your profile, add a payout bank account and your next of kin, then open your first contribution. You can fund your wallet at any time.'),
    ('trg_notify_kyc', 'You can already start an investment.', 'You can carry on activating your account.'),
    ('trg_require_complete_profile', 'before starting an investment', 'before opening a contribution'),
    ('trg_notify_slot_status', ' is now due', ' has reached maturity'),
    ('clear_default_core', 'Investment not found', 'Contribution not found'),
    ('clear_default_core', 'This investment is not in default', 'This contribution is not in default'),
    ('clear_savings_maturity', 'Investment not found', 'Contribution not found'),
    ('clear_savings_maturity', 'Investment must be due and have no unresolved default', 'Contribution must have reached maturity and have no unresolved default'),
    ('clear_savings_maturity', 'if v_user is null then raise exception ''Authentication required''; end if;', 'if v_user is null then raise exception ''Authentication required''; end if; perform public.assert_not_suspended(v_user);'),
    ('request_savings_withdrawal', 'if v_user is null then raise exception ''Authentication required''; end if;', 'if v_user is null then raise exception ''Authentication required''; end if; perform public.assert_not_suspended(v_user);'),
    ('get_my_chain', 'from public.savings_slots m where m.member_id = r.id order by m.chain_index limit 1', 'from public.savings_slots m where m.member_id = r.id and m.status <> ''cancelled'' order by m.chain_index limit 1')
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into v_def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    if v_def is null or position(r.old in v_def) = 0 then raise exception 'wording patch not found in %', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $$;

do $$
declare t record; v text;
begin
  for t in select tgname, tgrelid::regclass as tbl, pg_get_triggerdef(oid) as def from pg_trigger
            where not tgisinternal and tgrelid = 'public.savings_slots'::regclass and pg_get_triggerdef(oid) like '%nvestments are paused%' loop
    execute format('drop trigger %I on %s', t.tgname, t.tbl);
    execute replace(t.def, 'New investments are paused', 'New contributions are paused');
  end loop;
end $$;

update public.notifications set
  title = replace(replace(replace(title, ' is now due', ' has reached maturity'), 'investments', 'contributions'), 'investment', 'contribution'),
  body = replace(replace(replace(replace(body, 'investments', 'contributions'), 'investment', 'contribution'), 'Investment', 'Contribution'), ' is due', ' has reached maturity')
where title ~* 'invest|is now due' or body ~* 'invest|is due';

update public.savings_packages set
  description = replace(replace(replace(description, 'Invest weekly', 'Contribute weekly'), 'a bigger cash bonus and incentives', 'a bigger cash bonus and a non-cash appreciation incentive'), 'investment', 'contribution'),
  maturity_terms = replace(replace(replace(replace(maturity_terms, 'your investment', 'your contribution'), 'the investment is due', 'the contribution reaches maturity'), 'An investment', 'A contribution'), 'Your incentives are arranged after clearance.', 'Your incentive is a non-cash appreciation from Hifreety, collected in person after clearance. A Hifreety T-shirt or cap is required.'),
  incentive_details = case when incentive_details is null then null else 'Hifreety gives foodstuff and farm produce as a non-cash appreciation once your contribution is cleared. It is collected in person, wearing your Hifreety T-shirt or cap.' end;

update public.system_settings set value = value || '{"entity":"Hifreety Empowerment Foundation","rcNumber":"","regulatoryStatus":"Hifreety Empowerment Foundation is a non-governmental organisation. It is not a bank."}'::jsonb
 where key = 'legal_info';
