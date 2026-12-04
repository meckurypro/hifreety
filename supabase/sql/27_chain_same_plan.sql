-- Hifreety | 27 | Chained investments repeat the master's plan
-- A member's own chained (child) investments must use the same plan, and so the same amount, as their first
-- (master) investment. A cross-account child (the first investment of someone the member referred) can be any plan.
-- Only create_savings_slot changes; it is otherwise identical to the version in 19_referral_chain.sql.
-- Applied live as chain_same_plan. Apply after 26.

create or replace function public.create_savings_slot(p_package_id uuid, p_slot_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_package public.savings_packages%rowtype;
  v_wallet public.wallets%rowtype; v_slot_id uuid; v_next_local timestamp; v_name text;
  v_count integer; v_latest uuid; v_parent uuid; v_index integer; v_master_pkg uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_package from public.savings_packages
   where id = p_package_id and is_published = true;
  if not found then raise exception 'This plan is unavailable'; end if;
  v_name := left(trim(coalesce(p_slot_name, '')), 60);
  if v_name = '' then v_name := left(v_package.name, 60); end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  -- Chained (own) investments repeat the plan of the member's first investment, so they carry the same amount.
  -- A referred member's first investment has no earlier investment of their own, so it can be any plan.
  select package_id into v_master_pkg from public.savings_slots where member_id = v_user and chain_index = 1;
  if v_master_pkg is not null and v_master_pkg <> p_package_id then
    raise exception 'Your next investments use the same plan as your first one';
  end if;
  if v_wallet.balance_kobo < v_package.registration_fee_kobo + v_package.weekly_amount_kobo then
    raise exception 'Insufficient wallet balance for the activation fee and first weekly thrift';
  end if;

  -- The wallet lock above serialises this member's openings, so the chain position is race-free.
  select count(*), coalesce(max(chain_index), 0) into v_count, v_index from public.savings_slots where member_id = v_user;
  if v_count >= 50 then raise exception 'You can chain up to 49 additional investments (50 in total)'; end if;
  select id into v_latest from public.savings_slots where member_id = v_user order by chain_index desc limit 1;
  if v_latest is not null then
    v_parent := v_latest;
  else
    -- Master investment of a referred member: child of the referrer's latest investment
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
    parent_slot_id, chain_index,
    weeks_paid, status, next_due_at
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
  return v_slot_id;
end; $$;
