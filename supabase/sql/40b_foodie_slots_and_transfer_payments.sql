-- supabase/sql/40b_foodie_slots_and_transfer_payments.sql
-- Foodie v2: slots, manual bank-transfer payments (receipt upload + admin approval), Easter packages, N2,000 wallet referral bonus.
-- Apply after 40a. Safe to re-run (idempotent).
--
-- RULES ENCODED HERE
--  * A member registers a Foodie SLOT by paying the slot fee (default N5,000, Admin-editable) by bank transfer to the
--    "registration" account, then uploads the receipt. An admin approves the claim, which creates the slot(s).
--  * A paid slot is "open" until the member chooses a package for it (Easter N50,000 or Easter N100,000). Choosing takes no
--    further registration fee. A member can hold any number of slots (the old per-phone / per-BVN limits are not applied here).
--  * Monthly savings are paid by transfer to the "savings" account; the member uploads a receipt for the months paid and an
--    admin approves it, which advances months_paid. Only months that have fallen due can be claimed.
--  * A slot closes when its foodstuff is marked delivered. Closed slots, enrolments and claims are kept for history.
--  * Referral: when a referred member's first slot registration is approved, the referrer's wallet is credited the Foodie
--    referral bonus (default N2,000), once per referred member, no cap on how many members a referrer can refer.
--  * Account details (bank, account name, number) for both accounts are stored in system_settings and edited in Admin.
--    Until a real account number is entered, members are told payment is not open yet.
--  * Wallet-based Foodie (foodie_enroll, automatic monthly debit) is switched off for new joins (execute revoked) and
--    kept for later. The daily collection job only advances months for transfer enrolments; it never touches the wallet for them.

-- ------------------------------------------------------------------ settings
insert into public.system_settings(key, value) values
  ('foodie_slot_fee', jsonb_build_object('amount_kobo', 500000)),
  ('foodie_payment_accounts', jsonb_build_object(
     'registration', jsonb_build_object('bank_name', 'Bank name (set in Admin)', 'account_name', 'Account name (set in Admin)', 'account_number', '0000000000', 'note', ''),
     'savings',      jsonb_build_object('bank_name', 'Bank name (set in Admin)', 'account_name', 'Account name (set in Admin)', 'account_number', '0000000000', 'note', '')))
on conflict (key) do nothing;

-- Referral bonus is N2,000 for Foodie (was N1,500).
insert into public.system_settings(key, value) values ('foodie_referral_bonus', jsonb_build_object('amount_kobo', 200000))
on conflict (key) do update set value = excluded.value, updated_at = now();

-- ------------------------------------------------------------------ tables
create table if not exists public.foodie_slots (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete restrict,
  claim_id uuid,
  status text not null default 'open' check (status in ('open', 'active', 'closed')),
  registration_fee_kobo bigint not null default 0 check (registration_fee_kobo >= 0),
  package_chosen_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists foodie_slots_member_idx on public.foodie_slots(member_id, created_at);
create index if not exists foodie_slots_claim_idx on public.foodie_slots(claim_id);

create table if not exists public.foodie_payment_claims (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete restrict,
  kind text not null check (kind in ('slot_registration', 'savings')),
  quantity int not null default 1 check (quantity between 1 and 36),     -- slots (registration) or months (savings)
  amount_kobo bigint not null check (amount_kobo > 0),
  enrollment_id uuid references public.foodie_enrollments(id) on delete restrict,
  receipt_path text not null,
  transfer_reference text check (transfer_reference is null or char_length(transfer_reference) between 3 and 100),
  payer_name text check (payer_name is null or char_length(payer_name) between 2 and 120),
  paid_to jsonb not null default '{}'::jsonb,                             -- snapshot of the account the member was shown
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'savings') = (enrollment_id is not null))
);
create unique index if not exists foodie_claims_receipt_uq on public.foodie_payment_claims(receipt_path);
create unique index if not exists foodie_claims_one_pending_savings_uq on public.foodie_payment_claims(enrollment_id) where kind = 'savings' and status = 'pending';
create unique index if not exists foodie_claims_reference_uq on public.foodie_payment_claims(lower(transfer_reference)) where transfer_reference is not null and status <> 'rejected';
create index if not exists foodie_claims_member_idx on public.foodie_payment_claims(member_id, created_at desc);
create index if not exists foodie_claims_status_idx on public.foodie_payment_claims(status, created_at);
create index if not exists foodie_claims_reviewer_idx on public.foodie_payment_claims(reviewed_by);
create index if not exists foodie_claims_enrollment_idx on public.foodie_payment_claims(enrollment_id);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'foodie_slots_claim_fk') then
    alter table public.foodie_slots add constraint foodie_slots_claim_fk foreign key (claim_id) references public.foodie_payment_claims(id) on delete restrict;
  end if;
end $$;

alter table public.foodie_enrollments add column if not exists slot_id uuid references public.foodie_slots(id) on delete restrict;
alter table public.foodie_enrollments add column if not exists payment_mode text not null default 'wallet' check (payment_mode in ('wallet', 'transfer'));
create unique index if not exists foodie_enrollments_slot_uq on public.foodie_enrollments(slot_id) where slot_id is not null;

drop trigger if exists foodie_slots_set_updated_at on public.foodie_slots;
create trigger foodie_slots_set_updated_at before update on public.foodie_slots for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------ security
alter table public.foodie_slots enable row level security;
alter table public.foodie_payment_claims enable row level security;
drop policy if exists foodie_slots_read on public.foodie_slots;
create policy foodie_slots_read on public.foodie_slots for select to authenticated using (member_id = (select auth.uid()) or public.is_admin());
drop policy if exists foodie_claims_read on public.foodie_payment_claims;
create policy foodie_claims_read on public.foodie_payment_claims for select to authenticated using (member_id = (select auth.uid()) or public.is_admin());
revoke all on public.foodie_slots from anon, authenticated;
revoke all on public.foodie_payment_claims from anon, authenticated;
grant select on public.foodie_slots to authenticated;
grant select on public.foodie_payment_claims to authenticated;
grant select (slot_id, payment_mode) on public.foodie_enrollments to authenticated;

-- Private bucket for transfer receipts. Path: <member id>/<file>. Members add their own; members and admins read.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('foodie-receipts', 'foodie-receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists foodie_receipts_insert on storage.objects;
create policy foodie_receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'foodie-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists foodie_receipts_select on storage.objects;
create policy foodie_receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'foodie-receipts' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));

-- ------------------------------------------------------------------ payment account details (dynamic, admin-edited)
create or replace function public.get_foodie_payment_info()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select value into v from public.system_settings where key = 'foodie_payment_accounts';
  v := coalesce(v, '{}'::jsonb);
  return jsonb_build_object(
    'slot_fee_kobo', public.rule_int('foodie_slot_fee', '{amount_kobo}', 500000),
    'referral_bonus_kobo', public.rule_int('foodie_referral_bonus', '{amount_kobo}', 200000),
    'registration', coalesce(v -> 'registration', '{}'::jsonb) || jsonb_build_object('configured', coalesce(v #>> '{registration,account_number}', '0000000000') !~ '^0+$'),
    'savings',      coalesce(v -> 'savings', '{}'::jsonb)      || jsonb_build_object('configured', coalesce(v #>> '{savings,account_number}', '0000000000') !~ '^0+$'));
end; $$;
revoke all on function public.get_foodie_payment_info() from public, anon;
grant execute on function public.get_foodie_payment_info() to authenticated;

create or replace function public.admin_set_foodie_payment_account(p_kind text, p_bank_name text, p_account_name text, p_account_number text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_kind not in ('registration', 'savings') then raise exception 'Unknown account'; end if;
  if char_length(trim(coalesce(p_bank_name, ''))) not between 2 and 80 then raise exception 'Enter the bank name'; end if;
  if char_length(trim(coalesce(p_account_name, ''))) not between 2 and 120 then raise exception 'Enter the account name'; end if;
  if coalesce(p_account_number, '') !~ '^[0-9]{10}$' then raise exception 'The account number must be 10 digits'; end if;
  select value into v from public.system_settings where key = 'foodie_payment_accounts';
  v := coalesce(v, '{}'::jsonb) || jsonb_build_object(p_kind, jsonb_build_object(
         'bank_name', trim(p_bank_name), 'account_name', trim(p_account_name), 'account_number', p_account_number, 'note', left(trim(coalesce(p_note, '')), 300)));
  insert into public.system_settings(key, value, updated_by) values ('foodie_payment_accounts', v, auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'foodie_payment_account_changed', 'system_settings', null, jsonb_build_object('account', p_kind, 'bank_name', trim(p_bank_name), 'account_number_last4', right(p_account_number, 4)));
end; $$;
revoke all on function public.admin_set_foodie_payment_account(text, text, text, text, text) from public, anon;
grant execute on function public.admin_set_foodie_payment_account(text, text, text, text, text) to authenticated;

create or replace function public.admin_set_foodie_slot_fee(p_kobo bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_kobo is null or p_kobo < 0 or p_kobo > 10000000 then raise exception 'Enter an amount between 0 and 100,000 naira'; end if;
  insert into public.system_settings(key, value, updated_by) values ('foodie_slot_fee', jsonb_build_object('amount_kobo', p_kobo), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'foodie_slot_fee_changed', 'system_settings', null, jsonb_build_object('amount_kobo', p_kobo));
end; $$;
revoke all on function public.admin_set_foodie_slot_fee(bigint) from public, anon;
grant execute on function public.admin_set_foodie_slot_fee(bigint) to authenticated;

-- ------------------------------------------------------------------ helpers
create or replace function public.foodie_notify_admins(p_title text, p_body text, p_dedupe text)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.profiles where role in ('admin', 'super_admin') loop
    perform public.notify(r.id, 'foodie_admin', p_title, p_body, jsonb_build_object('view', 'admin'), p_dedupe || ':' || r.id);
  end loop;
end; $$;
revoke all on function public.foodie_notify_admins(text, text, text) from public, anon, authenticated;

create or replace function public.foodie_receipt_ok(p_user uuid, p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_path is not null and split_part(p_path, '/', 1) = p_user::text
     and exists (select 1 from storage.objects o where o.bucket_id = 'foodie-receipts' and o.name = p_path)
$$;
revoke all on function public.foodie_receipt_ok(uuid, text) from public, anon, authenticated;

-- ------------------------------------------------------------------ member: claim a slot registration payment
create or replace function public.foodie_submit_registration_claim(p_quantity int, p_receipt_path text, p_reference text default null, p_payer_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_fee bigint; v_acc jsonb; v_id uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not public.feature_enabled('foodie') then raise exception 'Joining Foodie is paused right now. Please try again later.'; end if;
  if not public.profile_complete(v_user) then
    raise exception 'Complete your profile (full name, phone number, address and BVN) before registering for Foodie';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 20 then raise exception 'Choose from 1 to 20 slots'; end if;
  v_fee := public.rule_int('foodie_slot_fee', '{amount_kobo}', 500000);
  if v_fee <= 0 then raise exception 'Slot registration is not open right now'; end if;
  select value -> 'registration' into v_acc from public.system_settings where key = 'foodie_payment_accounts';
  if v_acc is null or coalesce(v_acc ->> 'account_number', '0000000000') ~ '^0+$' then
    raise exception 'Payment is not open yet. The account details have not been set. Please try again later.';
  end if;
  if not public.foodie_receipt_ok(v_user, p_receipt_path) then raise exception 'Upload your payment receipt first'; end if;
  insert into public.foodie_payment_claims(member_id, kind, quantity, amount_kobo, receipt_path, transfer_reference, payer_name, paid_to)
  values (v_user, 'slot_registration', p_quantity, v_fee * p_quantity, p_receipt_path,
          nullif(trim(coalesce(p_reference, '')), ''), nullif(trim(coalesce(p_payer_name, '')), ''), v_acc)
  returning id into v_id;
  perform public.foodie_notify_admins('Foodie payment to review', public.fmt_naira(v_fee * p_quantity) || ' slot registration receipt submitted.', 'foodie-claim:' || v_id);
  return v_id;
exception when unique_violation then
  raise exception 'This receipt or transfer reference has already been submitted';
end; $$;
revoke all on function public.foodie_submit_registration_claim(int, text, text, text) from public, anon;
grant execute on function public.foodie_submit_registration_claim(int, text, text, text) to authenticated;

-- ------------------------------------------------------------------ member: claim a savings payment
create or replace function public.foodie_submit_savings_claim(p_enrollment_id uuid, p_months int, p_receipt_path text, p_reference text default null, p_payer_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); e public.foodie_enrollments%rowtype; v_acc jsonb; v_id uuid; v_owing int;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into e from public.foodie_enrollments where id = p_enrollment_id and member_id = v_user for update;
  if not found then raise exception 'Foodie package not found'; end if;
  if e.payment_mode <> 'transfer' then raise exception 'This package is paid from your wallet'; end if;
  if e.status <> 'active' then raise exception 'This package has nothing left to pay'; end if;
  v_owing := e.cycles_due - e.months_paid;
  if v_owing <= 0 then raise exception 'No month is due yet. You can pay each month once it falls due.'; end if;
  if p_months is null or p_months < 1 or p_months > v_owing then raise exception 'Choose from 1 to % month(s)', v_owing; end if;
  if exists (select 1 from public.foodie_payment_claims where enrollment_id = e.id and kind = 'savings' and status = 'pending') then
    raise exception 'You already have a payment waiting for review for this package';
  end if;
  select value -> 'savings' into v_acc from public.system_settings where key = 'foodie_payment_accounts';
  if v_acc is null or coalesce(v_acc ->> 'account_number', '0000000000') ~ '^0+$' then
    raise exception 'Payment is not open yet. The account details have not been set. Please try again later.';
  end if;
  if not public.foodie_receipt_ok(v_user, p_receipt_path) then raise exception 'Upload your payment receipt first'; end if;
  insert into public.foodie_payment_claims(member_id, kind, quantity, amount_kobo, enrollment_id, receipt_path, transfer_reference, payer_name, paid_to)
  values (v_user, 'savings', p_months, p_months * e.monthly_amount_kobo, e.id, p_receipt_path,
          nullif(trim(coalesce(p_reference, '')), ''), nullif(trim(coalesce(p_payer_name, '')), ''), v_acc)
  returning id into v_id;
  perform public.foodie_notify_admins('Foodie payment to review', public.fmt_naira(p_months * e.monthly_amount_kobo) || ' savings receipt submitted for ' || e.package_name || '.', 'foodie-claim:' || v_id);
  return v_id;
exception when unique_violation then
  raise exception 'This receipt or transfer reference has already been submitted';
end; $$;
revoke all on function public.foodie_submit_savings_claim(uuid, int, text, text, text) from public, anon;
grant execute on function public.foodie_submit_savings_claim(uuid, int, text, text, text) to authenticated;

-- ------------------------------------------------------------------ member: choose a package for a paid slot
create or replace function public.foodie_choose_package(p_slot_id uuid, p_package_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); s public.foodie_slots%rowtype; v_pkg public.foodie_packages%rowtype; v_phone text; v_bvn bytea;
  v_first timestamptz; v_elapsed int; v_id uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not public.profile_complete(v_user) then
    raise exception 'Complete your profile (full name, phone number, address and BVN) before choosing a package';
  end if;
  select * into s from public.foodie_slots where id = p_slot_id and member_id = v_user for update;
  if not found then raise exception 'Slot not found'; end if;
  if s.status <> 'open' then raise exception 'This slot already has a package'; end if;
  select * into v_pkg from public.foodie_packages where id = p_package_id and is_published;
  if not found then raise exception 'This Foodie package is not available'; end if;
  v_first := public.foodie_due_at(v_pkg.start_month, v_pkg.debit_day, 0);
  select count(*) into v_elapsed from generate_series(0, v_pkg.months - 1) k where public.foodie_due_at(v_pkg.start_month, v_pkg.debit_day, k) <= now();
  if v_elapsed > 0 and (not v_pkg.allow_late_join or now() >= (v_pkg.delivery_month::timestamp at time zone 'Africa/Lagos')) then
    raise exception 'Enrolment for this package has closed. Saving began on %', to_char(v_first at time zone 'Africa/Lagos', 'FMDD Mon YYYY');
  end if;
  select phone into v_phone from public.profiles where id = v_user;
  select bvn_hash into v_bvn from public.member_kyc where member_id = v_user;
  insert into public.foodie_enrollments(member_id, package_id, package_name, monthly_amount_kobo, months, registration_fee_kobo,
                                        start_month, debit_day, phone, bvn_hash, next_due_at, cycles_due, slot_id, payment_mode)
  values (v_user, v_pkg.id, v_pkg.name, v_pkg.monthly_amount_kobo, v_pkg.months, s.registration_fee_kobo,
          v_pkg.start_month, v_pkg.debit_day, v_phone, v_bvn,
          case when v_elapsed >= v_pkg.months then null else public.foodie_due_at(v_pkg.start_month, v_pkg.debit_day, v_elapsed) end,
          v_elapsed, s.id, 'transfer')
  returning id into v_id;
  update public.foodie_slots set status = 'active', package_chosen_at = now() where id = s.id;
  return v_id;
end; $$;
revoke all on function public.foodie_choose_package(uuid, uuid) from public, anon;
grant execute on function public.foodie_choose_package(uuid, uuid) to authenticated;

-- ------------------------------------------------------------------ admin: approve or reject a payment claim
create or replace function public.admin_foodie_review_claim(p_claim_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.foodie_payment_claims%rowtype; e public.foodie_enrollments%rowtype; v_fee bigint; v_ref uuid; v_bonus bigint;
  v_wallet uuid; v_slot_ids uuid[]; v_note text := nullif(left(trim(coalesce(p_note, '')), 300), '');
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into c from public.foodie_payment_claims where id = p_claim_id for update;
  if not found then raise exception 'Payment not found'; end if;
  if c.status <> 'pending' then raise exception 'This payment has already been reviewed'; end if;
  if not p_approve and v_note is null then raise exception 'Give a reason for rejecting'; end if;

  if not p_approve then
    update public.foodie_payment_claims set status = 'rejected', review_note = v_note, reviewed_by = auth.uid(), reviewed_at = now() where id = c.id;
    perform public.notify(c.member_id, 'foodie_payment_rejected', 'Foodie payment not confirmed',
      'We could not confirm your ' || public.fmt_naira(c.amount_kobo) || ' payment. Reason: ' || v_note || '. You can submit a new receipt.',
      jsonb_build_object('view', 'foodie'), 'foodie-claim-rej:' || c.id);
  elsif c.kind = 'slot_registration' then
    v_fee := c.amount_kobo / c.quantity;
    with ins as (
      insert into public.foodie_slots(member_id, claim_id, registration_fee_kobo)
      select c.member_id, c.id, v_fee from generate_series(1, c.quantity) returning id)
    select array_agg(id) into v_slot_ids from ins;
    update public.foodie_payment_claims set status = 'approved', review_note = v_note, reviewed_by = auth.uid(), reviewed_at = now() where id = c.id;
    perform public.notify(c.member_id, 'foodie_slot_ready', c.quantity || ' Foodie slot' || case when c.quantity = 1 then '' else 's' end || ' registered',
      'Your payment is confirmed. Open Foodie and choose your package.', jsonb_build_object('view', 'foodie'), 'foodie-claim-ok:' || c.id);
    -- Referral bonus: once per referred member, paid into the referrer's wallet.
    select referred_by into v_ref from public.profiles where id = c.member_id;
    if v_ref is not null and v_ref <> c.member_id then
      v_bonus := public.rule_int('foodie_referral_bonus', '{amount_kobo}', 200000);
      select id into v_wallet from public.wallets where member_id = v_ref;
      if v_wallet is not null and v_bonus > 0 then
        insert into public.foodie_referral_bonuses(referrer_id, referee_id, amount_kobo, status, applied_at)
        values (v_ref, c.member_id, v_bonus, 'applied', now()) on conflict (referee_id) do nothing;
        if found then
          insert into public.wallet_ledger(wallet_id, member_id, kind, direction, amount_kobo, reference, description, metadata)
          values (v_wallet, v_ref, 'foodie_referral_bonus', 'credit', v_bonus, 'foodie-ref-bonus:' || c.member_id::text,
                  'Foodie referral bonus', jsonb_build_object('referee_id', c.member_id, 'claim_id', c.id));
          perform public.notify(v_ref, 'foodie_referral', 'You earned a Foodie referral bonus',
            public.fmt_naira(v_bonus) || ' was added to your wallet because someone you referred registered for Foodie.',
            jsonb_build_object('view', 'wallet'), 'foodie-ref:' || c.member_id);
        end if;
      end if;
    end if;
  else
    select * into e from public.foodie_enrollments where id = c.enrollment_id for update;
    if not found then raise exception 'Foodie package not found'; end if;
    if e.status <> 'active' or e.months_paid + c.quantity > e.cycles_due then
      raise exception 'These months are no longer due on this package. Reject this payment and tell the member.';
    end if;
    update public.foodie_enrollments
       set months_paid = months_paid + c.quantity,
           status = case when cycles_due >= months and months_paid + c.quantity >= months then 'completed' else status end,
           completed_at = case when cycles_due >= months and months_paid + c.quantity >= months then now() else completed_at end
     where id = e.id;
    update public.foodie_payment_claims set status = 'approved', review_note = v_note, reviewed_by = auth.uid(), reviewed_at = now() where id = c.id;
    perform public.notify(c.member_id, 'foodie_payment_confirmed', 'Foodie payment confirmed',
      public.fmt_naira(c.amount_kobo) || ' received for ' || c.quantity || ' month' || case when c.quantity = 1 then '' else 's' end || ' of ' || e.package_name || '.',
      jsonb_build_object('view', 'foodie'), 'foodie-claim-ok:' || c.id);
  end if;

  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), case when p_approve then 'foodie_claim_approved' else 'foodie_claim_rejected' end, 'foodie_payment_claim', c.id,
          jsonb_build_object('member_id', c.member_id, 'kind', c.kind, 'quantity', c.quantity, 'amount_kobo', c.amount_kobo, 'note', v_note));
end; $$;
revoke all on function public.admin_foodie_review_claim(uuid, boolean, text) from public, anon;
grant execute on function public.admin_foodie_review_claim(uuid, boolean, text) to authenticated;

-- ------------------------------------------------------------------ a slot closes when its foodstuff is delivered
create or replace function public.trg_foodie_close_slot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered' and new.slot_id is not null then
    update public.foodie_slots set status = 'closed', closed_at = now() where id = new.slot_id and status <> 'closed';
  end if;
  return null;
end; $$;
drop trigger if exists foodie_enrollments_close_slot on public.foodie_enrollments;
create trigger foodie_enrollments_close_slot after update of status on public.foodie_enrollments for each row execute function public.trg_foodie_close_slot();

-- ------------------------------------------------------------------ monthly job: transfer enrolments only advance the month (no wallet debit)
create or replace function public.run_foodie_collection(p_now timestamp with time zone default now())
returns table(processed integer, charged integer, missed integer, failed integer)
language plpgsql security definer set search_path = '' as $$
declare
  e record; v_wallet public.wallets%rowtype; v_cycle int; v_paid boolean;
  v_processed integer := 0; v_charged integer := 0; v_missed integer := 0; v_failed integer := 0;
begin
  for e in
    select id, member_id, monthly_amount_kobo, months, months_paid, cycles_due, start_month, debit_day, package_name, payment_mode
    from public.foodie_enrollments
    where status = 'active' and next_due_at is not null and next_due_at <= p_now
    order by member_id, created_at, id
    for update skip locked
  loop
    v_processed := v_processed + 1;
    begin
      v_cycle := e.cycles_due + 1;
      v_paid := false;
      if e.payment_mode = 'wallet' then
        select * into v_wallet from public.wallets where member_id = e.member_id for update;
        if found and v_wallet.balance_kobo >= e.monthly_amount_kobo then
          insert into public.wallet_ledger(wallet_id, member_id, kind, direction, amount_kobo, reference, description, metadata)
          values (v_wallet.id, e.member_id, 'foodie_contribution', 'debit', e.monthly_amount_kobo, 'foodie:' || e.id::text || ':' || v_cycle::text,
                  'Foodie monthly contribution: ' || e.package_name, jsonb_build_object('enrollment_id', e.id, 'cycle', v_cycle));
          v_paid := true; v_charged := v_charged + 1;
        else
          v_missed := v_missed + 1;
        end if;
      end if;
      update public.foodie_enrollments
         set cycles_due = v_cycle,
             months_paid = months_paid + case when v_paid then 1 else 0 end,
             next_due_at = case when v_cycle >= e.months then null else public.foodie_due_at(e.start_month, e.debit_day, v_cycle) end,
             status = case when v_cycle >= e.months and e.months_paid + case when v_paid then 1 else 0 end >= e.months then 'completed' else 'active' end,
             completed_at = case when v_cycle >= e.months and e.months_paid + case when v_paid then 1 else 0 end >= e.months then p_now else null end
       where id = e.id;
    exception when others then
      v_failed := v_failed + 1;
      insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
      values (null, 'foodie_collection_failed', 'foodie_enrollment', e.id, jsonb_build_object('error', sqlerrm, 'run_at', p_now));
    end;
  end loop;
  return query select v_processed, v_charged, v_missed, v_failed;
end; $$;
revoke all on function public.run_foodie_collection(timestamptz) from public, anon, authenticated;
grant execute on function public.run_foodie_collection(timestamptz) to service_role;

-- Reminders: wallet low-balance for wallet enrolments; "payment due soon" for transfer enrolments.
create or replace function public.run_foodie_reminders(p_now timestamp with time zone default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select f.id, f.member_id, f.package_name, f.monthly_amount_kobo, f.cycles_due, f.next_due_at, f.payment_mode, coalesce(w.balance_kobo, 0) as balance_kobo
    from public.foodie_enrollments f left join public.wallets w on w.member_id = f.member_id
    where f.status = 'active' and f.next_due_at > p_now and f.next_due_at <= p_now + interval '48 hours'
  loop
    if r.payment_mode = 'transfer' then
      perform public.notify(r.member_id, 'foodie_due_soon', 'Foodie payment due soon',
        public.fmt_naira(r.monthly_amount_kobo) || ' for ' || r.package_name || ' falls due on ' || to_char(r.next_due_at at time zone 'Africa/Lagos', 'FMDD Mon')
        || '. Pay by transfer from the Foodie page and upload your receipt.', jsonb_build_object('view', 'foodie'), 'foodie-due:' || r.id || ':' || r.cycles_due);
      n := n + 1;
    elsif r.balance_kobo < r.monthly_amount_kobo then
      perform public.notify(r.member_id, 'foodie_low_balance', 'Top up for Foodie',
        'Your wallet has ' || public.fmt_naira(r.balance_kobo) || ' but ' || public.fmt_naira(r.monthly_amount_kobo) || ' for ' || r.package_name
        || ' will be taken on ' || to_char(r.next_due_at at time zone 'Africa/Lagos', 'FMDD Mon') || '. Fund your wallet to stay on track.',
        jsonb_build_object('view', 'wallet'), 'foodie-low:' || r.id || ':' || r.cycles_due);
      n := n + 1;
    end if;
  end loop;
  return n;
end; $$;
revoke all on function public.run_foodie_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.run_foodie_reminders(timestamptz) to service_role;

-- Enrolment notifications: wording for a month that falls due depends on how the member pays.
create or replace function public.trg_notify_foodie_enrollment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_delivery date;
begin
  if tg_op = 'INSERT' then
    select delivery_month into v_delivery from public.foodie_packages where id = new.package_id;
    perform public.notify(new.member_id, 'foodie_enrolled', 'You joined ' || new.package_name,
      public.fmt_naira(new.monthly_amount_kobo) || ' a month for ' || new.months || ' months, from ' || public.foodie_month_label(new.start_month)
      || '. Foodstuff is distributed in ' || public.foodie_month_label(v_delivery) || '.',
      jsonb_build_object('view', 'foodie'), 'foodie-enrolled:' || new.id);
    return new;
  end if;
  if new.cycles_due > old.cycles_due and new.months_paid = old.months_paid then
    if new.payment_mode = 'transfer' then
      perform public.notify(new.member_id, 'foodie_due', 'Foodie month due',
        public.fmt_naira(new.monthly_amount_kobo) || ' for ' || new.package_name || ' is due. Pay by transfer from the Foodie page and upload your receipt.',
        jsonb_build_object('view', 'foodie'), 'foodie-missed:' || new.id || ':' || new.cycles_due);
    else
      perform public.notify(new.member_id, 'foodie_missed', 'Foodie month missed',
        'We could not take ' || public.fmt_naira(new.monthly_amount_kobo) || ' for ' || new.package_name
        || ' because your wallet was short. Pay the missed month from the Foodie page.',
        jsonb_build_object('view', 'foodie'), 'foodie-missed:' || new.id || ':' || new.cycles_due);
    end if;
  end if;
  if new.status = 'completed' and old.status is distinct from 'completed' then
    select delivery_month into v_delivery from public.foodie_packages where id = new.package_id;
    perform public.notify(new.member_id, 'foodie_completed', 'All Foodie contributions paid',
      'Well done. Your ' || new.package_name || ' foodstuff will be distributed in ' || public.foodie_month_label(v_delivery) || '.',
      jsonb_build_object('view', 'foodie'), 'foodie-completed:' || new.id);
  elsif new.status = 'delivered' and old.status is distinct from 'delivered' then
    perform public.notify(new.member_id, 'foodie_delivered', 'Foodstuff delivered',
      'Your ' || new.package_name || ' foodstuff has been marked as delivered.', jsonb_build_object('view', 'foodie'), 'foodie-delivered:' || new.id);
  end if;
  return new;
end; $$;

-- The old wallet-based join is switched off for now (kept in the database for when Foodie moves back to the wallet).
revoke execute on function public.foodie_enroll(uuid) from authenticated;

-- ------------------------------------------------------------------ Easter packages (Nov to Mar saving, N50,000 and N100,000)
-- Every other package is switched off (kept as drafts, nothing is deleted).
update public.foodie_packages set is_published = false
 where id <> 'eeb80c10-a687-4495-bc04-16936e4fad1e' and is_published;

update public.foodie_packages
   set name = 'Easter Foodie - ₦100,000', description = 'Save ₦20,000 a month from November to March and receive your Easter foodstuff package.',
       registration_fee_kobo = 0, is_published = true, display_order = 2
 where id = 'eeb80c10-a687-4495-bc04-16936e4fad1e';

insert into public.foodie_packages(name, description, monthly_amount_kobo, months, registration_fee_kobo, start_month, delivery_month, debit_day, is_published, display_order, allow_late_join)
select 'Easter Foodie - ₦50,000', 'Save ₦10,000 a month from November to March and receive your Easter foodstuff package.',
       1000000, 5, 0, date '2026-11-01', date '2027-04-01', 1, true, 1, true
where not exists (select 1 from public.foodie_packages where name = 'Easter Foodie - ₦50,000');
