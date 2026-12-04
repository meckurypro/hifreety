-- NOTE: the wording in this file (Planting Fee, Seed, Harvest, Farm Basket) and the incentive_status tracking were superseded by 14_plain_terms_and_trim.sql.
-- Hifreety Savings | 13 | Plan economics: planting fee, growth bonus, release fee, farm basket
-- Vocabulary (see lib/terms.ts):
--   Planting Fee  = one-time registration fee, paid to open a slot
--   Weekly Seed   = the weekly saving, debited every Saturday
--   Growth Bonus  = fixed cash bonus added at harvest
--   Harvest       = maturity
--   Release Fee   = maturity clearance fee, paid to release the harvest
--   Farm Basket   = non-cash incentive (foodstuff/produce), only on plans that offer one
--   Harvest Total = Weekly Seed x weeks + Growth Bonus (always derived, never typed in)

-- 1. Enum values (committed before use)
alter type public.wallet_entry_kind add value if not exists 'slot_registration_fee';
alter type public.slot_entry_kind add value if not exists 'registration_fee';

-- 2. Package columns
alter table public.savings_packages
  add column if not exists registration_fee_kobo bigint not null default 0 check (registration_fee_kobo >= 0),
  add column if not exists bonus_kobo bigint not null default 0 check (bonus_kobo >= 0),
  add column if not exists incentive_title text check (incentive_title is null or char_length(incentive_title) between 1 and 80),
  add column if not exists incentive_details text check (incentive_details is null or char_length(incentive_details) <= 1000);

-- 3. Slot snapshot columns (terms are frozen per slot, like the other terms)
alter table public.savings_slots
  add column if not exists registration_fee_kobo bigint not null default 0 check (registration_fee_kobo >= 0),
  add column if not exists bonus_kobo bigint not null default 0 check (bonus_kobo >= 0),
  add column if not exists incentive_title text,
  add column if not exists incentive_details text,
  add column if not exists incentive_status text not null default 'none' check (incentive_status in ('none','pending','delivered')),
  add column if not exists incentive_delivered_at timestamptz;

-- 4. Harvest Total is derived so it can never disagree with its parts
create or replace function public.derive_package_payout()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.fixed_maturity_amount_kobo := new.weekly_amount_kobo * new.duration_weeks + new.bonus_kobo;
  new.incentive_title := nullif(trim(coalesce(new.incentive_title, '')), '');
  new.incentive_details := case when new.incentive_title is null then null else nullif(trim(coalesce(new.incentive_details, '')), '') end;
  return new;
end; $$;
drop trigger if exists packages_derive_payout on public.savings_packages;
create trigger packages_derive_payout before insert or update on public.savings_packages
for each row execute function public.derive_package_payout();

-- 5. Slot creation: charge the Planting Fee, then the first Weekly Seed
create or replace function public.create_savings_slot(p_package_id uuid, p_slot_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_package public.savings_packages%rowtype;
  v_wallet public.wallets%rowtype; v_slot_id uuid; v_next_local timestamp; v_name text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_package from public.savings_packages
   where id = p_package_id and is_published = true;
  if not found then raise exception 'Savings package is unavailable'; end if;
  v_name := left(trim(coalesce(p_slot_name, '')), 60);
  if v_name = '' then v_name := left(v_package.name, 60); end if;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_wallet.balance_kobo < v_package.registration_fee_kobo + v_package.weekly_amount_kobo then
    raise exception 'Insufficient wallet balance for the planting fee and first weekly seed';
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
      'slot-reg:'||v_slot_id::text,'Planting fee for savings slot',jsonb_build_object('slot_id',v_slot_id));
    insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
    values (v_slot_id,v_user,'registration_fee',v_package.registration_fee_kobo,
      'slot-reg-fee:'||v_slot_id::text,jsonb_build_object('source','wallet'));
  end if;
  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values (v_wallet.id,v_user,'slot_opening_contribution','debit',v_package.weekly_amount_kobo,
    'slot-open:'||v_slot_id::text,'First weekly seed for savings slot',jsonb_build_object('slot_id',v_slot_id));
  insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
  values (v_slot_id,v_user,'contribution',v_package.weekly_amount_kobo,
    'slot-open-contribution:'||v_slot_id::text,jsonb_build_object('cycle',1,'source','wallet'));
  if v_package.duration_weeks = 1 then
    update public.savings_slots set matured_at = now() where id = v_slot_id;
  end if;
  return v_slot_id;
end; $$;

-- 6. Releasing the harvest queues the Farm Basket for plans that include one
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
    if v_wallet.balance_kobo < v_fee then raise exception 'Insufficient wallet balance for the release fee'; end if;
    insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
    values(v_wallet.id,v_user,'maturity_fee','debit',v_fee,'maturity-fee:'||p_slot_id::text,
      'Release fee',jsonb_build_object('slot_id',p_slot_id));
    insert into public.slot_ledger(slot_id,member_id,kind,amount_kobo,reference,metadata)
    values(p_slot_id,v_user,'maturity_fee',v_fee,'slot-maturity-fee:'||p_slot_id::text,jsonb_build_object('fee_kobo',v_fee));
  end if;
  update public.savings_slots
     set status='cleared', cleared_at=now(),
         incentive_status = case when v_slot.incentive_title is not null then 'pending' else incentive_status end
   where id=p_slot_id;
  return v_fee;
end; $$;

-- 7. Admin marks a Farm Basket as handed over
create or replace function public.admin_mark_incentive_delivered(p_slot_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_slot public.savings_slots%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_slot from public.savings_slots where id=p_slot_id for update;
  if not found then raise exception 'Savings slot not found'; end if;
  if v_slot.incentive_status <> 'pending' then raise exception 'No pending Farm Basket for this slot'; end if;
  update public.savings_slots set incentive_status='delivered', incentive_delivered_at=now() where id=p_slot_id;
  insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
  values(auth.uid(),'incentive_delivered','savings_slot',p_slot_id,
    jsonb_build_object('member_id',v_slot.member_id,'incentive',v_slot.incentive_title,'note',p_note));
end; $$;
revoke all on function public.admin_mark_incentive_delivered(uuid,text) from public, anon;
grant execute on function public.admin_mark_incentive_delivered(uuid,text) to authenticated;

-- 8. Seed the two plans. Terms text carries no figures: the app renders figures from the columns.
insert into public.savings_packages
  (name, description, weekly_amount_kobo, duration_weeks, bonus_kobo, registration_fee_kobo, maturity_fee_kobo,
   incentive_title, incentive_details, maturity_terms, display_order, is_published)
select '6 Months Plan', 'Save weekly for 25 weeks and harvest your savings plus a Growth Bonus.',
       260000, 25, 3500000, 350000, 300000, null, null,
       'Pay the Planting Fee to open your slot, then your Weekly Seed is taken from your wallet every Saturday. When the slot reaches Harvest, pay the Release Fee to unlock your payout: all your savings plus the Growth Bonus. A slot with an unresolved default cannot be released.',
       1, true
where not exists (select 1 from public.savings_packages where name = '6 Months Plan');

-- Seeded as a draft: the figures for this plan must be confirmed before it goes live.
insert into public.savings_packages
  (name, description, weekly_amount_kobo, duration_weeks, bonus_kobo, registration_fee_kobo, maturity_fee_kobo,
   incentive_title, incentive_details, maturity_terms, display_order, is_published)
select '1 Year Plan', 'Save weekly for 50 weeks and harvest your savings, a bigger Growth Bonus and a Farm Basket.',
       180000, 50, 5000000, 350000, 500000, 'Farm Basket',
       'Foodstuff and farm produce from Hifreety, handed over after you release your harvest.',
       'Pay the Planting Fee to open your slot, then your Weekly Seed is taken from your wallet every Saturday. When the slot reaches Harvest, pay the Release Fee to unlock your payout: all your savings plus the Growth Bonus. Your Farm Basket is arranged after release. A slot with an unresolved default cannot be released.',
       2, false
where not exists (select 1 from public.savings_packages where name = '1 Year Plan');
