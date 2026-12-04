-- supabase/sql/25_paystack_service_functions_and_payout_ownership.sql
-- Apply after 24 (live migration name: 25_paystack_service_functions_and_payout_ownership). Idempotent.
--
-- WHY: in this project `service_role` has NO direct table privileges (only payment_log select/insert and
-- EXECUTE on specific functions). The Next.js routes for the funding account, the Paystack webhook, payment
-- crediting, payout-account saving and admin reconcile all used `db.from('<table>')` with the service client,
-- so on the live database those reads and writes were denied (e.g. a webhook for a real transfer found no
-- member for the customer code and logged it as "unmatched"). This file adds the narrow, server-only
-- functions those routes now call instead, the same pattern as 22_announcements_and_email.sql.
--
-- It also records HOW each payout account's ownership was checked against the member's BVN.

-- 1. Ownership evidence on payout accounts -------------------------------------------------------------
alter table public.payout_accounts
  add column if not exists ownership_check text not null default 'unchecked'
    check (ownership_check in ('bvn_matched', 'name_only', 'unchecked')),
  add column if not exists ownership_checked_at timestamptz;
grant select (ownership_check, ownership_checked_at) on public.payout_accounts to authenticated;
-- Accounts saved before this change were never matched against a BVN; they stay 'unchecked' (visible to admins).

-- 2. Server-only functions ------------------------------------------------------------------------------
create or replace function public.svc_get_profile(p_member uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('full_name', full_name, 'phone', phone) from public.profiles where id = p_member
$$;

create or replace function public.svc_paystack_customer_get(p_member uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', status, 'customer_code', customer_code)
    from public.paystack_customers where member_id = p_member
$$;

-- Never downgrades an account that is already active, so a retry cannot wipe live account details.
create or replace function public.svc_paystack_customer_set(p_member uuid, p_code text, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('pending', 'active', 'failed', 'disabled') then raise exception 'Invalid status'; end if;
  insert into public.paystack_customers(member_id, customer_code, status)
  values (p_member, p_code, p_status)
  on conflict (member_id) do update
    set customer_code = coalesce(excluded.customer_code, public.paystack_customers.customer_code),
        status = case when public.paystack_customers.status = 'active' then 'active' else excluded.status end,
        updated_at = now();
end; $$;

-- Webhook: dedicatedaccount.assign.success / .failed. Matches on Paystack's customer code only.
create or replace function public.svc_paystack_assign_result(
  p_code text, p_status text, p_dedicated_id text, p_account_name text, p_account_number text, p_bank_name text, p_raw jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if p_status not in ('active', 'failed') then raise exception 'Invalid status'; end if;
  if p_status = 'active' then
    update public.paystack_customers
       set status = 'active', dedicated_account_id = p_dedicated_id, account_name = p_account_name,
           account_number = p_account_number, bank_name = p_bank_name, raw_response = coalesce(p_raw, '{}'::jsonb), updated_at = now()
     where customer_code = p_code;
  else
    update public.paystack_customers
       set status = 'failed', raw_response = coalesce(p_raw, '{}'::jsonb), updated_at = now()
     where customer_code = p_code and status <> 'active';
  end if;
  get diagnostics v_n = row_count;
  return v_n > 0;
end; $$;

create or replace function public.svc_paystack_member_for_customer(p_code text)
returns uuid language sql stable security definer set search_path = '' as $$
  select member_id from public.paystack_customers where customer_code = p_code
$$;

create or replace function public.svc_record_unmatched_event(p_reference text, p_event_type text, p_payload jsonb, p_error text)
returns void language sql security definer set search_path = '' as $$
  insert into public.payment_events(provider, provider_reference, event_type, payload, processing_error)
  values ('paystack', p_reference, p_event_type, coalesce(p_payload, '{}'::jsonb), p_error)
  on conflict (provider, provider_reference, event_type) do nothing
$$;

create or replace function public.svc_credited_references(p_references text[])
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(reference), '{}') from public.wallet_ledger where reference = any(p_references)
$$;

-- The member's own BVN, for the server to check a payout account against. Returned to the Next.js route only
-- (service_role), held in memory for one request, never logged and never sent to the browser.
-- Rejected BVNs are not usable. Nothing is returned if the member has no BVN on file.
create or replace function public.svc_member_bvn(p_member uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_enc bytea; v_status text;
begin
  select bvn_encrypted, status into v_enc, v_status from public.member_kyc where member_id = p_member;
  if not found or v_status = 'rejected' then return null; end if;
  return extensions.pgp_sym_decrypt(v_enc, public.bvn_key());
end; $$;

create or replace function public.svc_payout_account_count(p_member uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.payout_accounts where member_id = p_member
$$;

-- Saves a payout account. The first account becomes the default atomically (the partial unique index on
-- is_default means two racing inserts cannot both be default). 23505 = already saved; the 5-account cap is a trigger.
create or replace function public.svc_payout_account_add(
  p_member uuid, p_bank_code text, p_bank_name text, p_account_number text, p_account_name text,
  p_recipient_code text, p_name_matches boolean, p_ownership text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row public.payout_accounts%rowtype; v_default boolean;
begin
  if p_ownership not in ('bvn_matched', 'name_only') then raise exception 'A payout account must pass an ownership check'; end if;
  perform 1 from public.profiles where id = p_member for update;   -- serialises one member's saves
  v_default := not exists (select 1 from public.payout_accounts where member_id = p_member);
  insert into public.payout_accounts(member_id, bank_code, bank_name, account_number, account_name,
                                     paystack_recipient_code, name_matches_profile, is_default, ownership_check, ownership_checked_at)
  values (p_member, p_bank_code, p_bank_name, p_account_number, p_account_name,
          p_recipient_code, p_name_matches, v_default, p_ownership, now())
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'bank_code', v_row.bank_code, 'bank_name', v_row.bank_name,
    'account_number', v_row.account_number, 'account_name', v_row.account_name,
    'name_matches_profile', v_row.name_matches_profile, 'is_default', v_row.is_default,
    'ownership_check', v_row.ownership_check, 'created_at', v_row.created_at);
end; $$;

-- 3. Privileges: server only -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'svc_get_profile(uuid)', 'svc_paystack_customer_get(uuid)', 'svc_paystack_customer_set(uuid,text,text)',
    'svc_paystack_assign_result(text,text,text,text,text,text,jsonb)', 'svc_paystack_member_for_customer(text)',
    'svc_record_unmatched_event(text,text,jsonb,text)', 'svc_credited_references(text[])', 'svc_member_bvn(uuid)',
    'svc_payout_account_count(uuid)', 'svc_payout_account_add(uuid,text,text,text,text,text,boolean,text)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- 4. Phone sign-in (app/api/auth/login): resolve a normalized phone to a profile id, server only.
-- Applied live as migration 25b_svc_profile_id_by_phone.
create or replace function public.svc_profile_id_by_phone(p_phone text)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.profiles where phone = p_phone
$$;
revoke all on function public.svc_profile_id_by_phone(text) from public, anon, authenticated;
grant execute on function public.svc_profile_id_by_phone(text) to service_role;
