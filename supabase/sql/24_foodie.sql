-- Hifreety | 24 | Foodie: members save monthly and receive a foodstuff package in a set month.
-- Apply after 23. Safe to re-run (idempotent).
--
-- RULES ENCODED HERE
--  * A package has a start month, a number of months, a monthly amount, a registration fee and a delivery month.
--    Everyone in a package saves in the same calendar months and receives foodstuff in the same month.
--  * The registration fee is paid from the wallet when the member enrols. Monthly contributions are collected
--    automatically from the wallet on the package's debit day (default the 1st, 00:00 Lagos) in each saving month.
--  * Enrolment closes at the first debit date. A wallet that is short on a debit date does NOT get a part payment:
--    that month becomes "owing" and the member pays it from the Foodie page (no penalty, no clearance fee).
--  * Foodstuff is marked delivered by an admin, and only once every month is paid.
--  * Limits (admin-editable, Admin > Settings): ongoing Foodie packages per phone number (default 1) and per BVN
--    (default 2). "Ongoing" = still saving (status 'active').
--  * Foodie payments count as wallet activity for the 90-day inactivity rule.
--  * Foodie needs no chain, referral or good standing for clearance.

-- ------------------------------------------------------------------ settings
insert into public.system_settings(key, value) values
  ('foodie_max_active_per_phone', '1'::jsonb),
  ('foodie_max_active_per_bvn',   '2'::jsonb)
on conflict (key) do nothing;

create or replace function public.foodie_limit(p_key text, p_default int)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::int from public.system_settings where key = p_key), p_default)
$$;
revoke all on function public.foodie_limit(text, int) from public, anon, authenticated;
grant execute on function public.foodie_limit(text, int) to service_role;

create or replace function public.get_foodie_rules()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return jsonb_build_object('max_per_phone', public.foodie_limit('foodie_max_active_per_phone', 1),
                            'max_per_bvn', public.foodie_limit('foodie_max_active_per_bvn', 2));
end; $$;
revoke all on function public.get_foodie_rules() from public, anon;
grant execute on function public.get_foodie_rules() to authenticated;

create or replace function public.admin_set_foodie_limits(p_per_phone int, p_per_bvn int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_per_phone is null or p_per_phone < 1 or p_per_phone > 20 or p_per_bvn is null or p_per_bvn < 1 or p_per_bvn > 20 then
    raise exception 'Enter whole numbers from 1 to 20';
  end if;
  insert into public.system_settings(key, value, updated_by) values
    ('foodie_max_active_per_phone', to_jsonb(p_per_phone), auth.uid()),
    ('foodie_max_active_per_bvn', to_jsonb(p_per_bvn), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end; $$;
revoke all on function public.admin_set_foodie_limits(int, int) from public, anon;
grant execute on function public.admin_set_foodie_limits(int, int) to authenticated;

-- ------------------------------------------------------------------ schedule helper
-- Debit date for cycle k (0 = the start month), at 00:00 Lagos time.
create or replace function public.foodie_due_at(p_start date, p_day int, p_k int)
returns timestamptz language sql stable set search_path = '' as $$
  select ((date_trunc('month', p_start::timestamp) + make_interval(months => p_k) + make_interval(days => p_day - 1))::timestamp)
         at time zone 'Africa/Lagos'
$$;

-- ------------------------------------------------------------------ packages
create table if not exists public.foodie_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 600),
  foodstuff_details text not null default '' check (char_length(foodstuff_details) <= 1200),
  monthly_amount_kobo bigint not null check (monthly_amount_kobo > 0),
  months int not null check (months between 1 and 36),
  registration_fee_kobo bigint not null default 0 check (registration_fee_kobo >= 0),
  start_month date not null,
  delivery_month date not null,
  debit_day int not null default 1 check (debit_day between 1 and 28),
  is_published boolean not null default false,
  display_order int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.foodie_enrollments (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete restrict,
  package_id uuid not null references public.foodie_packages(id) on delete restrict,
  package_name text not null,
  monthly_amount_kobo bigint not null check (monthly_amount_kobo > 0),
  months int not null check (months >= 1),
  registration_fee_kobo bigint not null default 0 check (registration_fee_kobo >= 0),
  start_month date not null,
  debit_day int not null check (debit_day between 1 and 28),
  phone text not null,
  bvn_hash bytea not null,
  months_paid int not null default 0 check (months_paid >= 0),
  cycles_due int not null default 0 check (cycles_due >= 0),
  status text not null default 'active' check (status in ('active', 'completed', 'delivered', 'cancelled')),
  next_due_at timestamptz,
  completed_at timestamptz,
  delivered_at timestamptz,
  delivery_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (months_paid <= cycles_due and cycles_due <= months)
);
create index if not exists foodie_enrollments_member_idx on public.foodie_enrollments(member_id, created_at desc);
create index if not exists foodie_enrollments_package_idx on public.foodie_enrollments(package_id);
create index if not exists foodie_enrollments_due_idx on public.foodie_enrollments(next_due_at) where status = 'active';
create index if not exists foodie_enrollments_phone_idx on public.foodie_enrollments(phone) where status = 'active';
create index if not exists foodie_enrollments_bvn_idx on public.foodie_enrollments(bvn_hash) where status = 'active';

drop trigger if exists foodie_packages_set_updated_at on public.foodie_packages;
create trigger foodie_packages_set_updated_at before update on public.foodie_packages for each row execute function public.set_updated_at();
drop trigger if exists foodie_enrollments_set_updated_at on public.foodie_enrollments;
create trigger foodie_enrollments_set_updated_at before update on public.foodie_enrollments for each row execute function public.set_updated_at();
drop trigger if exists foodie_packages_audit on public.foodie_packages;
create trigger foodie_packages_audit after insert or update or delete on public.foodie_packages for each row execute function public.audit_admin_table_change();

-- Validation: months normalised to the 1st; delivery after the last saving month; terms frozen once members exist.
create or replace function public.foodie_packages_validate()
returns trigger language plpgsql set search_path = '' as $$
declare v_last date;
begin
  new.start_month := date_trunc('month', new.start_month)::date;
  new.delivery_month := date_trunc('month', new.delivery_month)::date;
  v_last := (new.start_month + make_interval(months => new.months - 1))::date;
  if new.delivery_month <= v_last then
    raise exception 'The delivery month must come after the last saving month (%)', to_char(v_last, 'FMMonth YYYY');
  end if;
  if tg_op = 'UPDATE' and exists (select 1 from public.foodie_enrollments where package_id = old.id) then
    if new.monthly_amount_kobo is distinct from old.monthly_amount_kobo or new.months is distinct from old.months
       or new.start_month is distinct from old.start_month or new.debit_day is distinct from old.debit_day then
      raise exception 'This package already has members, so its monthly amount, number of months, start month and debit day can no longer be changed. You can still change the delivery month, name, description, registration fee for new members, and whether it is published.';
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists foodie_packages_validate_trg on public.foodie_packages;
create trigger foodie_packages_validate_trg before insert or update on public.foodie_packages for each row execute function public.foodie_packages_validate();

-- ------------------------------------------------------------------ security
alter table public.foodie_packages enable row level security;
alter table public.foodie_enrollments enable row level security;
drop policy if exists foodie_packages_read on public.foodie_packages;
-- A member can always read a package they joined, even if an admin later unpublishes it.
create policy foodie_packages_read on public.foodie_packages for select to authenticated
using (is_published or public.is_admin()
       or exists (select 1 from public.foodie_enrollments e where e.package_id = foodie_packages.id and e.member_id = (select auth.uid())));
drop policy if exists foodie_packages_admin_insert on public.foodie_packages;
create policy foodie_packages_admin_insert on public.foodie_packages for insert to authenticated with check (public.is_admin());
drop policy if exists foodie_packages_admin_update on public.foodie_packages;
create policy foodie_packages_admin_update on public.foodie_packages for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists foodie_packages_admin_delete on public.foodie_packages;
create policy foodie_packages_admin_delete on public.foodie_packages for delete to authenticated using (public.is_super_admin());
drop policy if exists foodie_enrollments_read on public.foodie_enrollments;
create policy foodie_enrollments_read on public.foodie_enrollments for select to authenticated using (member_id = (select auth.uid()) or public.is_admin());

revoke all on public.foodie_packages from anon, authenticated;
grant select, insert, update, delete on public.foodie_packages to authenticated;
revoke all on public.foodie_enrollments from anon, authenticated;
grant select (id, member_id, package_id, package_name, monthly_amount_kobo, months, registration_fee_kobo, start_month, debit_day,
              months_paid, cycles_due, status, next_due_at, completed_at, delivered_at, delivery_note, created_at)
  on public.foodie_enrollments to authenticated;

-- ------------------------------------------------------------------ enrol
create or replace function public.foodie_enroll(p_package_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_pkg public.foodie_packages%rowtype; v_phone text; v_bvn bytea;
  v_wallet public.wallets%rowtype; v_id uuid; v_first timestamptz; v_n int; v_max int;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not public.profile_complete(v_user) then
    raise exception 'Complete your profile (full name, phone number and BVN) before joining Foodie';
  end if;
  select * into v_pkg from public.foodie_packages where id = p_package_id and is_published;
  if not found then raise exception 'This Foodie package is not available'; end if;
  v_first := public.foodie_due_at(v_pkg.start_month, v_pkg.debit_day, 0);
  if now() >= v_first then raise exception 'Enrolment for this package has closed. Saving began on %', to_char(v_first at time zone 'Africa/Lagos', 'FMDD Mon YYYY'); end if;

  select phone into v_phone from public.profiles where id = v_user;
  select bvn_hash into v_bvn from public.member_kyc where member_id = v_user;
  -- Serialise concurrent enrolments for the same phone / BVN so the limits cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('foodie-phone:' || v_phone, 0));
  perform pg_advisory_xact_lock(hashtextextended('foodie-bvn:' || encode(v_bvn, 'hex'), 0));

  if exists (select 1 from public.foodie_enrollments where member_id = v_user and package_id = p_package_id and status = 'active') then
    raise exception 'You are already enrolled in this package';
  end if;
  v_max := public.foodie_limit('foodie_max_active_per_phone', 1);
  select count(*) into v_n from public.foodie_enrollments where phone = v_phone and status = 'active';
  if v_n >= v_max then
    raise exception 'Only % ongoing Foodie package% allowed per phone number. Finish your current package first.', v_max, case when v_max = 1 then ' is' else 's are' end;
  end if;
  v_max := public.foodie_limit('foodie_max_active_per_bvn', 2);
  select count(*) into v_n from public.foodie_enrollments where bvn_hash = v_bvn and status = 'active';
  if v_n >= v_max then
    raise exception 'This BVN already has the maximum of % ongoing Foodie package% allowed.', v_max, case when v_max = 1 then '' else 's' end;
  end if;

  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_wallet.balance_kobo < v_pkg.registration_fee_kobo then
    raise exception 'Your wallet needs % for the registration fee. Fund your wallet first.', public.fmt_naira(v_pkg.registration_fee_kobo);
  end if;

  insert into public.foodie_enrollments(member_id, package_id, package_name, monthly_amount_kobo, months, registration_fee_kobo,
                                        start_month, debit_day, phone, bvn_hash, next_due_at)
  values (v_user, v_pkg.id, v_pkg.name, v_pkg.monthly_amount_kobo, v_pkg.months, v_pkg.registration_fee_kobo,
          v_pkg.start_month, v_pkg.debit_day, v_phone, v_bvn, v_first)
  returning id into v_id;

  if v_pkg.registration_fee_kobo > 0 then
    insert into public.wallet_ledger(wallet_id, member_id, kind, direction, amount_kobo, reference, description, metadata)
    values (v_wallet.id, v_user, 'foodie_registration_fee', 'debit', v_pkg.registration_fee_kobo, 'foodie-reg:' || v_id::text,
            'Foodie registration fee: ' || v_pkg.name, jsonb_build_object('enrollment_id', v_id, 'package_id', v_pkg.id));
  end if;
  return v_id;
end; $$;
revoke all on function public.foodie_enroll(uuid) from public, anon;
grant execute on function public.foodie_enroll(uuid) to authenticated;

-- ------------------------------------------------------------------ pay missed months
create or replace function public.foodie_pay_missed(p_enrollment_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); e public.foodie_enrollments%rowtype; v_wallet public.wallets%rowtype; v_owing int; v_total bigint;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into e from public.foodie_enrollments where id = p_enrollment_id and member_id = v_user for update;
  if not found then raise exception 'Foodie enrolment not found'; end if;
  if e.status <> 'active' then raise exception 'This enrolment has nothing left to pay'; end if;
  v_owing := e.cycles_due - e.months_paid;
  if v_owing <= 0 then raise exception 'You have no missed months to pay'; end if;
  v_total := v_owing * e.monthly_amount_kobo;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_wallet.balance_kobo < v_total then
    raise exception 'Your wallet needs % to pay % missed month%. Fund your wallet first.', public.fmt_naira(v_total), v_owing, case when v_owing = 1 then '' else 's' end;
  end if;
  insert into public.wallet_ledger(wallet_id, member_id, kind, direction, amount_kobo, reference, description, metadata)
  values (v_wallet.id, v_user, 'foodie_contribution', 'debit', v_total, 'foodie-catchup:' || e.id::text || ':' || (e.months_paid + v_owing)::text,
          'Foodie missed month' || case when v_owing = 1 then '' else 's' end || ' paid: ' || e.package_name,
          jsonb_build_object('enrollment_id', e.id, 'months', v_owing, 'catch_up', true));
  update public.foodie_enrollments
     set months_paid = months_paid + v_owing,
         status = case when cycles_due >= months and months_paid + v_owing >= months then 'completed' else status end,
         completed_at = case when cycles_due >= months and months_paid + v_owing >= months then now() else completed_at end
   where id = e.id;
  return v_owing;
end; $$;
revoke all on function public.foodie_pay_missed(uuid) from public, anon;
grant execute on function public.foodie_pay_missed(uuid) to authenticated;

-- ------------------------------------------------------------------ monthly collection (daily cron)
create or replace function public.run_foodie_collection(p_now timestamptz default now())
returns table(processed integer, charged integer, missed integer, failed integer)
language plpgsql security definer set search_path = '' as $$
declare
  e record; v_wallet public.wallets%rowtype; v_cycle int; v_paid boolean;
  v_processed integer := 0; v_charged integer := 0; v_missed integer := 0; v_failed integer := 0;
begin
  for e in
    select id, member_id, monthly_amount_kobo, months, months_paid, cycles_due, start_month, debit_day, package_name
    from public.foodie_enrollments
    where status = 'active' and next_due_at is not null and next_due_at <= p_now
    order by member_id, created_at, id
    for update skip locked
  loop
    v_processed := v_processed + 1;
    begin
      v_cycle := e.cycles_due + 1;
      v_paid := false;
      select * into v_wallet from public.wallets where member_id = e.member_id for update;
      if found and v_wallet.balance_kobo >= e.monthly_amount_kobo then
        insert into public.wallet_ledger(wallet_id, member_id, kind, direction, amount_kobo, reference, description, metadata)
        values (v_wallet.id, e.member_id, 'foodie_contribution', 'debit', e.monthly_amount_kobo, 'foodie:' || e.id::text || ':' || v_cycle::text,
                'Foodie monthly contribution: ' || e.package_name, jsonb_build_object('enrollment_id', e.id, 'cycle', v_cycle));
        v_paid := true; v_charged := v_charged + 1;
      else
        v_missed := v_missed + 1;      -- full amount or nothing; the month becomes "owing"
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

-- ------------------------------------------------------------------ admin: mark delivered
create or replace function public.admin_foodie_mark_delivered(p_enrollment_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.foodie_enrollments%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into e from public.foodie_enrollments where id = p_enrollment_id for update;
  if not found then raise exception 'Foodie enrolment not found'; end if;
  if e.status <> 'completed' then raise exception 'Foodstuff can only be marked delivered once every month has been paid'; end if;
  update public.foodie_enrollments set status = 'delivered', delivered_at = now(), delivery_note = nullif(left(trim(coalesce(p_note, '')), 300), '') where id = e.id;
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'foodie_delivered', 'foodie_enrollment', e.id, jsonb_build_object('member_id', e.member_id, 'package', e.package_name, 'note', p_note));
end; $$;
revoke all on function public.admin_foodie_mark_delivered(uuid, text) from public, anon;
grant execute on function public.admin_foodie_mark_delivered(uuid, text) to authenticated;

-- ------------------------------------------------------------------ wallet activity (90-day rule) includes Foodie
create or replace function public.wallet_last_activity(p_member uuid)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare v timestamptz;
begin
  select max(created_at) into v from public.wallet_ledger
   where member_id = p_member
     and kind in ('top_up','slot_registration_fee','slot_opening_contribution','weekly_contribution','default_clearance','maturity_fee',
                  'foodie_registration_fee','foodie_contribution');
  return v;
end; $$;
revoke all on function public.wallet_last_activity(uuid) from public, anon, authenticated;
grant execute on function public.wallet_last_activity(uuid) to service_role;

-- ------------------------------------------------------------------ notifications
create or replace function public.foodie_month_label(p date)
returns text language sql immutable set search_path = '' as $$ select to_char(p, 'FMMonth YYYY') $$;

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
    perform public.notify(new.member_id, 'foodie_missed', 'Foodie month missed',
      'We could not take ' || public.fmt_naira(new.monthly_amount_kobo) || ' for ' || new.package_name
      || ' because your wallet was short. Pay the missed month from the Foodie page.',
      jsonb_build_object('view', 'foodie'), 'foodie-missed:' || new.id || ':' || new.cycles_due);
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
drop trigger if exists foodie_enrollments_notify on public.foodie_enrollments;
create trigger foodie_enrollments_notify after insert or update on public.foodie_enrollments for each row execute function public.trg_notify_foodie_enrollment();

create or replace function public.trg_notify_foodie_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  select package_name into v_name from public.foodie_enrollments where id = nullif(new.metadata ->> 'enrollment_id', '')::uuid;
  perform public.notify(new.member_id, 'foodie_contribution', 'Foodie contribution taken',
    public.fmt_naira(new.amount_kobo) || ' was taken from your wallet for ' || coalesce(v_name, 'your Foodie package') || '.',
    jsonb_build_object('view', 'foodie'), 'ledger:' || new.id);
  return new;
end; $$;
drop trigger if exists wallet_ledger_notify_foodie on public.wallet_ledger;
create trigger wallet_ledger_notify_foodie after insert on public.wallet_ledger
for each row when (new.kind = 'foodie_contribution') execute function public.trg_notify_foodie_ledger();

-- Reminder: wallet will not cover a Foodie debit due within 48 hours.
create or replace function public.run_foodie_reminders(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select f.id, f.member_id, f.package_name, f.monthly_amount_kobo, f.cycles_due, f.next_due_at, w.balance_kobo
    from public.foodie_enrollments f join public.wallets w on w.member_id = f.member_id
    where f.status = 'active' and f.next_due_at > p_now and f.next_due_at <= p_now + interval '48 hours'
  loop
    if r.balance_kobo < r.monthly_amount_kobo then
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

-- Collection daily at 23:05 UTC (00:05 Lagos); reminders daily at 08:00 UTC (09:00 Lagos).
do $$
declare v bigint;
begin
  select jobid into v from cron.job where jobname = 'hifreety-foodie-collection';
  if v is not null then perform cron.unschedule(v); end if;
  perform cron.schedule('hifreety-foodie-collection', '5 23 * * *', $job$select public.run_foodie_collection(now());$job$);
  select jobid into v from cron.job where jobname = 'hifreety-foodie-reminders';
  if v is not null then perform cron.unschedule(v); end if;
  perform cron.schedule('hifreety-foodie-reminders', '0 8 * * *', $job$select public.run_foodie_reminders(now());$job$);
end $$;

-- ------------------------------------------------------------------ the two launch packages (admin can edit everything)
-- Years: the next occurrence of each start month after 4 December 2026.
insert into public.foodie_packages(name, monthly_amount_kobo, months, registration_fee_kobo, start_month, delivery_month, debit_day, is_published, display_order)
select 'Foodie Package 1', 2000000, 5, 300000, date '2027-11-01', date '2028-04-01', 1, true, 1
where not exists (select 1 from public.foodie_packages where name = 'Foodie Package 1');
insert into public.foodie_packages(name, monthly_amount_kobo, months, registration_fee_kobo, start_month, delivery_month, debit_day, is_published, display_order)
select 'Foodie Package 2', 1500000, 10, 300000, date '2027-02-01', date '2027-12-01', 1, true, 2
where not exists (select 1 from public.foodie_packages where name = 'Foodie Package 2');
