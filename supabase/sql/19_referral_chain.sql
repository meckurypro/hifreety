-- Hifreety | 19 | Investment chaining, referrals, good standing, bonus gate
-- Rules implemented:
--  * Good standing (of an investment): not in default AND thrift weeks paid > 50% of its duration.
--  * Each member's investments form a chain: #1 is the master, every new one is chained to the member's latest.
--    A member can hold at most 50 (the master + 49 child investments).
--  * A referred member's master investment becomes a child of the referrer's latest investment.
--  * The cash bonus (Total Payout) is paid at clearance only if the cleared investment has at least one child
--    investment in good standing at that moment. Otherwise the payout is total thrift paid (weekly thrift x weeks).
--  * Checked and locked in at clearance time (payout_kobo / bonus_awarded).

-- 1. Referral identity -------------------------------------------------------------------------------------------
alter table public.profiles
  add column if not exists referral_code text,
  add column if not exists referred_by uuid references public.profiles(id) on delete set null;
alter table public.profiles drop constraint if exists profiles_no_self_referral;
alter table public.profiles add constraint profiles_no_self_referral check (referred_by is null or referred_by <> id);
create unique index if not exists profiles_referral_code_key on public.profiles(referral_code);
create index if not exists profiles_referred_by_idx on public.profiles(referred_by);

create or replace function public.generate_referral_code()
returns text language plpgsql volatile set search_path = '' as $$
declare v_alpha constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; v_code text; v_i int;
begin
  loop
    v_code := 'HF';
    for v_i in 1..6 loop v_code := v_code || substr(v_alpha, 1 + floor(random() * length(v_alpha))::int, 1); end loop;
    exit when not exists (select 1 from public.profiles where referral_code = v_code);
  end loop;
  return v_code;
end; $$;

create or replace function public.profiles_set_referral_code()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.referral_code is null then new.referral_code := public.generate_referral_code(); end if;
  return new;
end; $$;
drop trigger if exists profiles_referral_code on public.profiles;
create trigger profiles_referral_code before insert on public.profiles
for each row execute function public.profiles_set_referral_code();

update public.profiles set referral_code = public.generate_referral_code() where referral_code is null;
alter table public.profiles alter column referral_code set not null;

-- Clients can never edit referral fields (column grants already exclude them; this is belt and braces)
create or replace function public.guard_referral_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.referral_code is distinct from old.referral_code or new.referred_by is distinct from old.referred_by)
     and current_user not in ('postgres','supabase_admin','service_role') then
    raise exception 'Referral details cannot be changed';
  end if;
  return new;
end; $$;
drop trigger if exists profiles_guard_referral on public.profiles;
create trigger profiles_guard_referral before update on public.profiles
for each row execute function public.guard_referral_fields();

-- Signup stores who referred the new member. An unknown code never blocks signup.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text; v_phone text; v_ref text; v_referrer uuid;
begin
  v_name := left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120);
  v_phone := public.normalize_phone(new.raw_user_meta_data ->> 'phone');
  if v_phone is not null and exists (select 1 from public.profiles where phone = v_phone) then
    raise exception 'This phone number is already registered';
  end if;
  v_ref := upper(trim(coalesce(new.raw_user_meta_data ->> 'referral_code', '')));
  if v_ref <> '' then select id into v_referrer from public.profiles where referral_code = v_ref; end if;
  insert into public.profiles(id, full_name, phone, referred_by) values (new.id, v_name, v_phone, v_referrer)
  on conflict (id) do nothing;
  insert into public.wallets(member_id) values (new.id) on conflict (member_id) do nothing;
  return new;
end; $$;

create or replace function public.referral_code_valid(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where referral_code = upper(trim(coalesce(p_code, '')))) $$;
revoke all on function public.referral_code_valid(text) from public;
grant execute on function public.referral_code_valid(text) to anon, authenticated;

-- A referrer may see their referrals' profile photos (private bucket)
create or replace function public.is_my_referral(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id::text = p_member and referred_by = (select auth.uid())) $$;
revoke all on function public.is_my_referral(text) from public, anon;
grant execute on function public.is_my_referral(text) to authenticated;

drop policy if exists avatars_select on storage.objects;
create policy avatars_select on storage.objects for select to authenticated
using (bucket_id = 'avatars' and (
  (storage.foldername(name))[1] = (select auth.uid())::text
  or public.is_admin()
  or public.is_my_referral((storage.foldername(name))[1])
));

-- 2. Chain columns on investments ---------------------------------------------------------------------------------
alter table public.savings_slots
  add column if not exists parent_slot_id uuid references public.savings_slots(id) on delete set null,
  add column if not exists chain_index integer not null default 1,
  add column if not exists payout_kobo bigint check (payout_kobo is null or payout_kobo >= 0),
  add column if not exists bonus_awarded boolean;
alter table public.savings_slots drop constraint if exists savings_slots_chain_index_range;
alter table public.savings_slots add constraint savings_slots_chain_index_range check (chain_index between 1 and 50);
create unique index if not exists savings_slots_member_chain_key on public.savings_slots(member_id, chain_index);
create index if not exists savings_slots_parent_idx on public.savings_slots(parent_slot_id);

-- 3. Standing ------------------------------------------------------------------------------------------------------
create or replace function public.slot_standing(p_status public.slot_status, p_weeks_paid integer, p_duration integer)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_status = 'defaulted' then 'defaulted'
    when p_status = 'cancelled' then 'inactive'
    when p_weeks_paid * 2 > p_duration then 'good'
    else 'building' end $$;
revoke all on function public.slot_standing(public.slot_status, integer, integer) from public, anon;
grant execute on function public.slot_standing(public.slot_status, integer, integer) to authenticated;

-- 4. Open an investment: chain it (max 50 per member) ---------------------------------------------------------------
create or replace function public.create_savings_slot(p_package_id uuid, p_slot_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_package public.savings_packages%rowtype;
  v_wallet public.wallets%rowtype; v_slot_id uuid; v_next_local timestamp; v_name text;
  v_count integer; v_latest uuid; v_parent uuid; v_index integer;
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

-- 5. Clearance decides the bonus ---------------------------------------------------------------------------------------
drop function if exists public.clear_savings_maturity(uuid);
create or replace function public.clear_savings_maturity(p_slot_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_wallet public.wallets%rowtype;
  v_fee bigint; v_ok boolean; v_payout bigint;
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
  v_ok := exists (select 1 from public.savings_slots c
                   where c.parent_slot_id = p_slot_id
                     and public.slot_standing(c.status, c.weeks_paid, c.duration_weeks) = 'good');
  v_payout := case when v_ok then v_slot.fixed_maturity_amount_kobo else v_slot.weekly_amount_kobo * v_slot.duration_weeks end;
  update public.savings_slots set status='cleared', cleared_at=now(), bonus_awarded=v_ok, payout_kobo=v_payout where id=p_slot_id;
  return jsonb_build_object('fee_kobo', v_fee, 'bonus_awarded', v_ok, 'payout_kobo', v_payout);
end; $$;
revoke all on function public.clear_savings_maturity(uuid) from public, anon;
grant execute on function public.clear_savings_maturity(uuid) to authenticated;

-- 6. Withdrawal amount is what clearance locked in (same signature and checks as 18_payout_accounts_and_transfers.sql)
create or replace function public.request_savings_withdrawal(p_slot_id uuid, p_payout_account_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_acct public.payout_accounts%rowtype; v_request uuid; v_amount bigint;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not public.profile_complete(v_user) then raise exception 'Complete your profile before requesting a withdrawal'; end if;
  select * into v_slot from public.savings_slots where id = p_slot_id and member_id = v_user for update;
  if not found then raise exception 'Savings slot not found'; end if;
  if v_slot.status <> 'cleared' then raise exception 'Clear the matured slot before requesting withdrawal'; end if;
  select * into v_acct from public.payout_accounts where id = p_payout_account_id and member_id = v_user;
  if not found then raise exception 'Choose a payout account'; end if;
  if v_acct.paystack_recipient_code is null then raise exception 'This payout account is not ready. Remove it and add it again.'; end if;
  v_amount := coalesce(v_slot.payout_kobo, v_slot.fixed_maturity_amount_kobo);
  if v_amount <= 0 then raise exception 'This package has no configured fixed payout amount'; end if;
  insert into public.withdrawal_requests(member_id, slot_id, amount_kobo, account_number, account_name, bank_code, bank_name,
                                         payout_account_id, recipient_code, account_name_matches)
  values (v_user, p_slot_id, v_amount, v_acct.account_number, v_acct.account_name, v_acct.bank_code,
          v_acct.bank_name, v_acct.id, v_acct.paystack_recipient_code, v_acct.name_matches_profile)
  returning id into v_request;
  return v_request;
end; $$;

-- 7. The member's chain, referrals and standing in one call ---------------------------------------------------------
create or replace function public.get_my_chain()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_out jsonb;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select jsonb_build_object(
    'referral_code', (select referral_code from public.profiles where id = v_user),
    'investments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'chain_index', s.chain_index, 'status', s.status,
        'weeks_paid', s.weeks_paid, 'duration_weeks', s.duration_weeks,
        'standing', public.slot_standing(s.status, s.weeks_paid, s.duration_weeks),
        'has_good_child', exists (select 1 from public.savings_slots c where c.parent_slot_id = s.id
                                   and public.slot_standing(c.status, c.weeks_paid, c.duration_weeks) = 'good'),
        'children', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id, 'name', c.name, 'status', c.status, 'weeks_paid', c.weeks_paid, 'duration_weeks', c.duration_weeks,
            'standing', public.slot_standing(c.status, c.weeks_paid, c.duration_weeks),
            'is_self', c.member_id = v_user, 'owner_id', c.member_id,
            'owner_name', case when c.member_id = v_user then null else pr.full_name end,
            'owner_avatar_path', case when c.member_id = v_user then null else pr.avatar_path end
          ) order by c.created_at)
          from public.savings_slots c join public.profiles pr on pr.id = c.member_id
          where c.parent_slot_id = s.id), '[]'::jsonb)
      ) order by s.chain_index)
      from public.savings_slots s where s.member_id = v_user), '[]'::jsonb),
    'referrals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.full_name, 'avatar_path', r.avatar_path, 'joined_at', r.created_at,
        'investment', (select jsonb_build_object('name', m.name, 'status', m.status, 'weeks_paid', m.weeks_paid,
                          'duration_weeks', m.duration_weeks,
                          'standing', public.slot_standing(m.status, m.weeks_paid, m.duration_weeks))
                       from public.savings_slots m where m.member_id = r.id order by m.chain_index limit 1)
      ) order by r.created_at)
      from public.profiles r where r.referred_by = v_user), '[]'::jsonb)
  ) into v_out;
  return v_out;
end; $$;
revoke all on function public.get_my_chain() from public, anon;
grant execute on function public.get_my_chain() to authenticated;
