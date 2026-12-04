-- Hifreety Savings | 14 | Plain vocabulary + remove unrequested basket-delivery tracking
-- Supersedes the wording and the incentive-tracking parts of 13. Apply after 13.
-- Vocabulary (see lib/terms.ts): Activation Fee, Weekly Thrift, Cash Bonus, Due,
-- Clearance Fee, Incentives, Total Payout. Total Payout = weekly thrift x weeks + cash bonus.

drop function if exists public.admin_mark_incentive_delivered(uuid, text);
alter table public.savings_slots
  drop column if exists incentive_status,
  drop column if exists incentive_delivered_at;

create or replace function public.create_savings_slot(p_package_id uuid, p_slot_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_package public.savings_packages%rowtype;
  v_wallet public.wallets%rowtype; v_slot_id uuid; v_next_local timestamp; v_name text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_package from public.savings_packages
   where id = p_package_id and is_published = true;
  if not found then raise exception 'This plan is unavailable'; end if;
  v_name := left(trim(coalesce(p_slot_name, '')), 60);
  if v_name = '' then v_name := left(v_package.name, 60); end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_wallet.balance_kobo < v_package.registration_fee_kobo + v_package.weekly_amount_kobo then
    raise exception 'Insufficient wallet balance for the activation fee and first weekly thrift';
  end if;
  v_next_local := date_trunc('week', timezone('Africa/Lagos', now())) + interval '5 days';
  if v_next_local <= timezone('Africa/Lagos', now()) then v_next_local := v_next_local + interval '7 days'; end if;
  insert into public.savings_slots(
    member_id, package_id, name, package_snapshot, weekly_amount_kobo,
    duration_weeks, fixed_maturity_amount_kobo, maturity_terms,
    default_clearance_multiplier, maturity_fee_kobo,
    registration_fee_kobo, bonus_kobo, incentive_title, incentive_details,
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

create or replace function public.clear_savings_maturity(p_slot_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_wallet public.wallets%rowtype; v_fee bigint;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_slot from public.savings_slots where id=p_slot_id and member_id=v_user for update;
  if not found then raise exception 'Investment not found'; end if;
  if v_slot.status <> 'matured' then raise exception 'Investment must be due and have no unresolved default'; end if;
  v_fee := v_slot.maturity_fee_kobo;
  if v_fee > 0 then
    select * into v_wallet from public.wallets where member_id=v_user for update;
    if v_wallet.balance_kobo < v_fee then raise exception 'Insufficient wallet balance for the clearance fee'; end if;
    insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
    values(v_wallet.id,v_user,'maturity_fee','debit',v_fee,'maturity-fee:'||p_slot_id::text,
      'Clearance fee',jsonb_build_object('slot_id',p_slot_id));
    insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
    values(p_slot_id,v_user,'maturity_fee',v_fee,'slot-maturity-fee:'||p_slot_id::text,jsonb_build_object('fee_kobo',v_fee));
  end if;
  update public.savings_slots set status='cleared', cleared_at=now() where id=p_slot_id;
  return v_fee;
end; $$;

-- Plan wording (figures are untouched: they live in the columns)
update public.savings_packages set
  description = 'Invest weekly for 25 weeks and receive your total contributions plus a cash bonus.',
  maturity_terms = 'Pay the activation fee to open your investment. Your weekly thrift is debited from your wallet every Saturday. When the investment is due, pay the clearance fee to unlock your total payout: everything you contributed plus the cash bonus. An investment with an unresolved default cannot be cleared.'
where name = '6 Months Plan';

update public.savings_packages set
  description = 'Invest weekly for 50 weeks and receive your total contributions, a bigger cash bonus and incentives.',
  incentive_title = 'Foodstuff and farm produce',
  incentive_details = 'Hifreety provides foodstuff and farm produce as incentives once your investment is cleared.',
  maturity_terms = 'Pay the activation fee to open your investment. Your weekly thrift is debited from your wallet every Saturday. When the investment is due, pay the clearance fee to unlock your total payout: everything you contributed plus the cash bonus. Your incentives are arranged after clearance. An investment with an unresolved default cannot be cleared.'
where name = '1 Year Plan';
