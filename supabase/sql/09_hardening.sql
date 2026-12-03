-- Hifreety Savings | 09 | Security hardening (idempotent; apply after 00-08)
-- Fixes found during review/testing of the original pack:
--  1. Signup could be blocked by anyone pre-claiming a phone number in auth metadata.
--  2. Members could read Paystack raw_response (internal provider payload).
--  3. Package edits by admins were not audited (PROJECT_CONTEXT rule: no admin action without audit).
--  4. admin_audit_log was not tamper-resistant.
--  5. Profile / slot-name / bank-detail inputs had no validation or length limits.
--  6. Role changes relied on an RLS check that also blocked legitimate admin self-edits.
--  7. Over-broad default table/function privileges for anon and authenticated.

-- ---------------------------------------------------------------------------
-- 1. Signup provisioning: never let unverified metadata break or block signup
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_name  text := left(trim(coalesce(new.raw_user_meta_data ->> 'full_name','')), 120);
  v_phone text := nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'phone',''), '[\s\-()]', '', 'g'), '');
begin
  if v_phone is not null and v_phone !~ '^\+?[0-9]{7,15}$' then v_phone := null; end if;
  begin
    insert into public.profiles(id, full_name, phone) values (new.id, v_name, v_phone)
    on conflict (id) do nothing;
  exception when unique_violation then
    -- Phone already claimed by another account (unverified metadata): sign up without it.
    insert into public.profiles(id, full_name, phone) values (new.id, v_name, null)
    on conflict (id) do nothing;
  end;
  insert into public.wallets(member_id) values (new.id) on conflict (member_id) do nothing;
  return new;
end; $$;

-- ---------------------------------------------------------------------------
-- 2. Profiles: column-level writes, role immutability from client sessions
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_full_name_len') then
    alter table public.profiles add constraint profiles_full_name_len check (char_length(full_name) <= 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_phone_format') then
    alter table public.profiles add constraint profiles_phone_format
      check (phone is null or phone ~ '^\+?[0-9]{7,15}$');
  end if;
end $$;

create or replace function public.guard_profile_changes()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- auth.uid() is null for service-role / SQL-editor sessions, which may manage roles.
  if auth.uid() is not null and new.role is distinct from old.role then
    raise exception 'Role changes are not permitted from client sessions';
  end if;
  if new.id is distinct from old.id then
    raise exception 'Profile id cannot be changed';
  end if;
  return new;
end; $$;
drop trigger if exists profiles_guard_changes on public.profiles;
create trigger profiles_guard_changes before update on public.profiles
for each row execute function public.guard_profile_changes();

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));

revoke insert, update, delete, truncate on public.profiles from anon, authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Paystack customer: hide provider payload from members
-- ---------------------------------------------------------------------------
revoke select on public.paystack_customers from anon, authenticated;
grant select (id, member_id, customer_code, dedicated_account_id, account_name,
              account_number, bank_name, status, created_at, updated_at)
  on public.paystack_customers to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Audit: package changes are logged automatically; audit log is append-only
-- ---------------------------------------------------------------------------
create or replace function public.audit_package_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'package_' || lower(tg_op), 'savings_package', coalesce(new.id, old.id),
    jsonb_build_object(
      'old', case when tg_op <> 'INSERT' then to_jsonb(old) end,
      'new', case when tg_op <> 'DELETE' then to_jsonb(new) end)
  );
  return coalesce(new, old);
end; $$;
drop trigger if exists savings_packages_audit on public.savings_packages;
create trigger savings_packages_audit after insert or update or delete on public.savings_packages
for each row execute function public.audit_package_changes();

create or replace function public.set_package_creator()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_by := coalesce(auth.uid(), new.created_by);
  return new;
end; $$;
drop trigger if exists savings_packages_creator on public.savings_packages;
create trigger savings_packages_creator before insert on public.savings_packages
for each row execute function public.set_package_creator();

create or replace function public.prevent_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Audit log rows are immutable'; end; $$;
drop trigger if exists admin_audit_log_immutable on public.admin_audit_log;
create trigger admin_audit_log_immutable before update or delete on public.admin_audit_log
for each row execute function public.prevent_audit_mutation();

-- ---------------------------------------------------------------------------
-- 5. Input validation
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'savings_slots_name_len') then
    alter table public.savings_slots add constraint savings_slots_name_len
      check (char_length(name) between 1 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'withdrawal_account_number_format') then
    alter table public.withdrawal_requests add constraint withdrawal_account_number_format
      check (account_number ~ '^[0-9]{10}$') not valid;
  end if;
end $$;

create or replace function public.request_savings_withdrawal(
  p_slot_id uuid, p_account_number text, p_account_name text, p_bank_code text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_request uuid;
  v_acct text := trim(coalesce(p_account_number,'')); v_name text := trim(coalesce(p_account_name,''));
  v_bank text := trim(coalesce(p_bank_code,''));
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_slot from public.savings_slots where id = p_slot_id and member_id = v_user for update;
  if not found then raise exception 'Savings slot not found'; end if;
  if v_slot.status <> 'cleared' then raise exception 'Clear the matured slot before requesting withdrawal'; end if;
  if v_acct !~ '^[0-9]{10}$' then raise exception 'Enter a valid 10-digit bank account number'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Enter the account name'; end if;
  if v_bank !~ '^[0-9A-Za-z\-]{2,20}$' then raise exception 'Select a valid bank'; end if;
  -- Provisional: fixed maturity amount is the requested payout (see PROJECT_CONTEXT section 10).
  if v_slot.fixed_maturity_amount_kobo <= 0 then raise exception 'This package has no configured fixed payout amount'; end if;
  begin
    insert into public.withdrawal_requests(member_id, slot_id, amount_kobo, account_number, account_name, bank_code)
    values (v_user, p_slot_id, v_slot.fixed_maturity_amount_kobo, v_acct, v_name, v_bank)
    returning id into v_request;
  exception when unique_violation then
    raise exception 'A withdrawal request already exists for this slot';
  end;
  return v_request;
end; $$;

-- ---------------------------------------------------------------------------
-- 6. Privilege tightening
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on
  public.withdrawal_requests, public.admin_audit_log, public.payment_events,
  public.wallets, public.wallet_ledger, public.slot_ledger, public.savings_slots,
  public.paystack_customers from authenticated;

revoke execute on function public.is_admin(), public.is_super_admin() from anon;
revoke all on function public.handle_new_user(), public.apply_wallet_ledger_balance(),
  public.set_updated_at(), public.prevent_ledger_mutation(), public.guard_profile_changes(),
  public.audit_package_changes(), public.set_package_creator(), public.prevent_audit_mutation()
  from public, anon, authenticated;
revoke all on function public.admin_record_audit(text,text,uuid,jsonb) from anon;
revoke all on function public.admin_set_withdrawal_status(uuid,text,text,text) from anon;
revoke all on function public.admin_set_package_published(uuid,boolean) from anon;
revoke all on function public.request_savings_withdrawal(uuid,text,text,text) from anon;
revoke all on function public.create_savings_slot(uuid,text) from anon;
revoke all on function public.clear_savings_default(uuid) from anon;
revoke all on function public.clear_savings_maturity(uuid) from anon;
