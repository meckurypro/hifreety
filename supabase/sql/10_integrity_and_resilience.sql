-- Hifreety Savings | 10 | Integrity, audit and resilience (idempotent; apply after 00-09)
-- Already applied to the live project as migrations:
--   security_hardening_grants_and_integrity, financial_rpc_validation_and_resilient_weekly_run
-- This file supersedes overlapping parts of 09: it removes 09's duplicate triggers and
-- keeps one audit trigger, one role guard and one set of constraints.

-- 0. Remove objects from 09 that this file replaces
drop trigger if exists savings_packages_audit on public.savings_packages;
drop trigger if exists profiles_guard_changes on public.profiles;
drop trigger if exists admin_audit_log_immutable on public.admin_audit_log;
drop trigger if exists savings_packages_creator on public.savings_packages;
alter table public.profiles drop constraint if exists profiles_phone_format;

-- 1. Privileges
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;

-- 2. Profiles: members edit only name and phone; role is immutable from client sessions
grant update (full_name, phone) on public.profiles to authenticated;
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create or replace function public.guard_profile_role()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.role is distinct from old.role and current_user not in ('postgres','supabase_admin','service_role') then
    raise exception 'Role changes are not permitted from this context';
  end if;
  return new;
end; $$;
drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role before update on public.profiles
for each row execute function public.guard_profile_role();

-- 3. Members never see the raw Paystack payload
revoke select on public.paystack_customers from authenticated;
grant select (id, member_id, account_name, account_number, bank_name, status, created_at, updated_at)
  on public.paystack_customers to authenticated;

-- 4. Payment events readable by admins (reconciliation)
grant select on public.payment_events to authenticated;
drop policy if exists payment_events_admin_read on public.payment_events;
create policy payment_events_admin_read on public.payment_events for select to authenticated
using (public.is_admin());

-- 5. system_settings: separate write policies
drop policy if exists settings_super_admin_write on public.system_settings;
drop policy if exists settings_super_admin_insert on public.system_settings;
drop policy if exists settings_super_admin_update on public.system_settings;
drop policy if exists settings_super_admin_delete on public.system_settings;
create policy settings_super_admin_insert on public.system_settings for insert to authenticated
with check (public.is_super_admin());
create policy settings_super_admin_update on public.system_settings for update to authenticated
using (public.is_super_admin()) with check (public.is_super_admin());
create policy settings_super_admin_delete on public.system_settings for delete to authenticated
using (public.is_super_admin());

-- 6. Input constraints
alter table public.profiles drop constraint if exists profiles_full_name_len;
alter table public.profiles add constraint profiles_full_name_len check (char_length(full_name) <= 120);
alter table public.profiles drop constraint if exists profiles_phone_fmt;
alter table public.profiles add constraint profiles_phone_fmt check (phone is null or phone ~ '^\+?[0-9]{10,15}$');
alter table public.savings_slots drop constraint if exists savings_slots_name_len;
alter table public.savings_slots add constraint savings_slots_name_len check (char_length(name) between 1 and 60);
alter table public.savings_packages drop constraint if exists savings_packages_text_len;
alter table public.savings_packages add constraint savings_packages_text_len check (
  char_length(name) between 1 and 80 and char_length(description) <= 1000 and char_length(maturity_terms) <= 4000);
alter table public.withdrawal_requests drop constraint if exists withdrawal_account_number_fmt;
alter table public.withdrawal_requests drop constraint if exists withdrawal_account_number_format;
alter table public.withdrawal_requests add constraint withdrawal_account_number_fmt check (account_number ~ '^[0-9]{10}$');
alter table public.withdrawal_requests alter column bank_code set not null;
alter table public.savings_packages alter column created_by set default auth.uid();

-- 7. Immutability: ledgers cannot be truncated; audit log is append-only
drop trigger if exists wallet_ledger_no_truncate on public.wallet_ledger;
create trigger wallet_ledger_no_truncate before truncate on public.wallet_ledger
for each statement execute function public.prevent_ledger_mutation();
drop trigger if exists slot_ledger_no_truncate on public.slot_ledger;
create trigger slot_ledger_no_truncate before truncate on public.slot_ledger
for each statement execute function public.prevent_ledger_mutation();

create or replace function public.prevent_log_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- allow only the FK "set null" when an admin account is deleted
    if new.admin_id is null and old.admin_id is not null
       and (to_jsonb(new) - 'admin_id') = (to_jsonb(old) - 'admin_id') then
      return new;
    end if;
  end if;
  raise exception 'Audit log rows are immutable';
end; $$;
drop trigger if exists audit_log_immutable on public.admin_audit_log;
create trigger audit_log_immutable before update or delete on public.admin_audit_log
for each row execute function public.prevent_log_mutation();
drop trigger if exists audit_log_no_truncate on public.admin_audit_log;
create trigger audit_log_no_truncate before truncate on public.admin_audit_log
for each statement execute function public.prevent_log_mutation();

-- 8. Audit every admin edit of packages and settings
create or replace function public.audit_admin_table_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_ref jsonb;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  v_ref := coalesce(v_new, v_old);
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), lower(tg_table_name || '_' || tg_op), tg_table_name,
          (v_ref ->> 'id')::uuid,
          jsonb_build_object('key', v_ref ->> 'key', 'old', v_old, 'new', v_new));
  return null;
end; $$;
revoke all on function public.audit_admin_table_change() from public, anon, authenticated;
drop trigger if exists packages_audit on public.savings_packages;
create trigger packages_audit after insert or update or delete on public.savings_packages
for each row execute function public.audit_admin_table_change();
drop trigger if exists settings_audit on public.system_settings;
create trigger settings_audit after insert or update or delete on public.system_settings
for each row execute function public.audit_admin_table_change();

-- 9. Ledger rows must belong to the wallet owner
create or replace function public.apply_wallet_ledger_balance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_balance bigint; v_member uuid;
begin
  select balance_kobo, member_id into v_balance, v_member from public.wallets where id = new.wallet_id for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_member <> new.member_id then raise exception 'Ledger entry does not match wallet owner'; end if;
  if new.direction = 'debit' and v_balance < new.amount_kobo then
    raise exception 'Insufficient wallet balance';
  end if;
  update public.wallets
  set balance_kobo = case when new.direction = 'credit'
      then balance_kobo + new.amount_kobo else balance_kobo - new.amount_kobo end
  where id = new.wallet_id;
  return new;
end; $$;

-- 10. Signup never fails and never reveals whether a phone number is registered
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text; v_raw text; v_phone text;
begin
  v_name := left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120);
  v_raw := trim(coalesce(new.raw_user_meta_data ->> 'phone', ''));
  v_phone := regexp_replace(v_raw, '[^0-9]', '', 'g');
  if left(v_raw, 1) = '+' then v_phone := '+' || v_phone; end if;
  if v_phone !~ '^\+?[0-9]{10,15}$' or exists (select 1 from public.profiles where phone = v_phone) then
    v_phone := null;
  end if;
  begin
    insert into public.profiles(id, full_name, phone) values (new.id, v_name, v_phone)
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles(id, full_name, phone) values (new.id, v_name, null)
    on conflict (id) do nothing;
  end;
  insert into public.wallets(member_id) values (new.id) on conflict (member_id) do nothing;
  return new;
end; $$;

-- 11. Foreign-key indexes
create index if not exists admin_audit_log_admin_idx on public.admin_audit_log(admin_id);
create index if not exists admin_audit_log_created_idx on public.admin_audit_log(created_at desc);
create index if not exists savings_packages_created_by_idx on public.savings_packages(created_by);
create index if not exists savings_slots_package_idx on public.savings_slots(package_id);
create index if not exists slot_ledger_member_idx on public.slot_ledger(member_id, created_at desc);
create index if not exists system_settings_updated_by_idx on public.system_settings(updated_by);
create index if not exists withdrawal_requests_reviewed_by_idx on public.withdrawal_requests(reviewed_by);
create index if not exists withdrawal_requests_status_idx on public.withdrawal_requests(status, created_at);

-- 12. RPC changes: bounded slot name, strict withdrawal input, member cancel,
--     no self-review, rejection reason, publish requires terms, resilient weekly run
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
    v_user, v_package.id, v_name,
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

create or replace function public.request_savings_withdrawal(
  p_slot_id uuid, p_account_number text, p_account_name text, p_bank_code text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_request uuid;
        v_acct text := trim(coalesce(p_account_number,'')); v_bank text := nullif(trim(coalesce(p_bank_code,'')),'');
        v_name text := trim(coalesce(p_account_name,''));
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_slot from public.savings_slots where id=p_slot_id and member_id=v_user for update;
  if not found then raise exception 'Savings slot not found'; end if;
  if v_slot.status <> 'cleared' then raise exception 'Clear the matured slot before requesting withdrawal'; end if;
  if v_acct !~ '^[0-9]{10}$' then raise exception 'Enter a valid 10-digit account number'; end if;
  if v_bank is null then raise exception 'Select your bank'; end if;
  if char_length(v_name) < 3 or char_length(v_name) > 120 then raise exception 'Enter the account name exactly as the bank shows it'; end if;
  if v_slot.fixed_maturity_amount_kobo <= 0 then raise exception 'This package has no configured fixed payout amount'; end if;
  insert into public.withdrawal_requests(member_id,slot_id,amount_kobo,account_number,account_name,bank_code)
  values(v_user,p_slot_id,v_slot.fixed_maturity_amount_kobo,v_acct,v_name,v_bank)
  returning id into v_request;
  return v_request;
end; $$;

create or replace function public.cancel_withdrawal_request(p_withdrawal_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.withdrawal_requests set status = 'cancelled'
  where id = p_withdrawal_id and member_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Only pending requests can be cancelled'; end if;
end; $$;
revoke all on function public.cancel_withdrawal_request(uuid) from public, anon;
grant execute on function public.cancel_withdrawal_request(uuid) to authenticated;

create or replace function public.admin_set_withdrawal_status(
  p_withdrawal_id uuid, p_new_status text, p_review_note text default null, p_provider_reference text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v_old_status text; v_member uuid;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select status,member_id into v_old_status,v_member from public.withdrawal_requests
    where id=p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal request not found'; end if;
  if v_member = auth.uid() then raise exception 'You cannot review your own withdrawal request'; end if;
  if not ((v_old_status='pending' and p_new_status in ('approved','rejected'))
       or (v_old_status='approved' and p_new_status in ('processing','rejected'))
       or (v_old_status='processing' and p_new_status in ('paid','rejected'))) then
    raise exception 'Invalid withdrawal status transition: % -> %',v_old_status,p_new_status;
  end if;
  if p_new_status='rejected' and nullif(trim(coalesce(p_review_note,'')),'') is null then
    raise exception 'A reason is required when rejecting a request';
  end if;
  if p_new_status='paid' and nullif(trim(coalesce(p_provider_reference,'')),'') is null then
    raise exception 'A verified bank/provider transaction reference is required before marking paid';
  end if;
  update public.withdrawal_requests set status=p_new_status,reviewed_by=auth.uid(),
    review_note=coalesce(nullif(trim(p_review_note),''),review_note),
    provider_reference=coalesce(nullif(trim(p_provider_reference),''),provider_reference),
    paid_at=case when p_new_status='paid' then now() else paid_at end
  where id=p_withdrawal_id;
  insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
  values(auth.uid(),'withdrawal_status_changed','withdrawal_request',p_withdrawal_id,
    jsonb_build_object('member_id',v_member,'from',v_old_status,'to',p_new_status,'provider_reference',p_provider_reference,'note',p_review_note));
end; $$;

drop function if exists public.run_weekly_savings_deductions(timestamptz);
create or replace function public.run_weekly_savings_deductions(p_run_at timestamptz default now())
returns table(processed_slots integer, charged_slots integer, defaulted_slots integer, failed_slots integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_slot record; v_wallet public.wallets%rowtype; v_ref text;
  v_processed integer := 0; v_charged integer := 0; v_defaulted integer := 0; v_failed integer := 0;
begin
  for v_slot in
    select s.id,s.member_id,s.weekly_amount_kobo,s.duration_weeks,s.weeks_paid,s.next_due_at
    from public.savings_slots s
    where s.status='active' and s.next_due_at <= p_run_at
    order by s.member_id,s.created_at,s.id
    for update skip locked
  loop
    v_processed := v_processed + 1;
    begin
      select * into v_wallet from public.wallets where member_id=v_slot.member_id for update;
      if not found or v_wallet.balance_kobo < v_slot.weekly_amount_kobo then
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
      insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
      values(null,'weekly_deduction_failed','savings_slot',v_slot.id,
        jsonb_build_object('error',sqlerrm,'run_at',p_run_at));
    end;
  end loop;
  return query select v_processed,v_charged,v_defaulted,v_failed;
end; $$;
revoke all on function public.run_weekly_savings_deductions(timestamptz) from public,anon,authenticated;
grant execute on function public.run_weekly_savings_deductions(timestamptz) to service_role;

create or replace function public.admin_set_package_published(p_package_id uuid,p_published boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pkg public.savings_packages%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_pkg from public.savings_packages where id=p_package_id for update;
  if not found then raise exception 'Package not found'; end if;
  if p_published and nullif(trim(v_pkg.maturity_terms),'') is null then
    raise exception 'Add the maturity terms before publishing; members must see them before joining';
  end if;
  update public.savings_packages set is_published=p_published where id=p_package_id;
end; $$;
