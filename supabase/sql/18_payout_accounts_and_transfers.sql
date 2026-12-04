-- supabase/sql/15_payout_accounts_and_transfers.sql
-- Applied to the live project as migration "15_payout_accounts_and_transfers".
-- Payout accounts + direct-to-bank payouts via Paystack Transfers.
-- Money paid out NEVER passes through the member's wallet: wallet is bank -> app only.

create table if not exists public.payout_accounts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  bank_code text not null check (char_length(bank_code) between 2 and 10),
  bank_name text not null,
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name text not null check (char_length(account_name) between 2 and 160),
  paystack_recipient_code text,
  name_matches_profile boolean not null default false,
  source text not null default 'resolved' check (source in ('resolved', 'bvn_listed')),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id, bank_code, account_number)
);
create unique index if not exists payout_accounts_one_default on public.payout_accounts(member_id) where is_default;
create index if not exists payout_accounts_member_idx on public.payout_accounts(member_id, created_at);

drop trigger if exists payout_accounts_set_updated_at on public.payout_accounts;
create trigger payout_accounts_set_updated_at before update on public.payout_accounts
for each row execute function public.set_updated_at();

create or replace function public.payout_accounts_limit()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.payout_accounts where member_id = new.member_id) >= 5 then
    raise exception 'You can save up to 5 payout accounts. Remove one first.';
  end if;
  return new;
end; $$;
drop trigger if exists payout_accounts_limit_trg on public.payout_accounts;
create trigger payout_accounts_limit_trg before insert on public.payout_accounts
for each row execute function public.payout_accounts_limit();

alter table public.payout_accounts enable row level security;
drop policy if exists payout_accounts_read_own on public.payout_accounts;
create policy payout_accounts_read_own on public.payout_accounts for select to authenticated
using (member_id = (select auth.uid()) or public.is_admin());
revoke all on public.payout_accounts from anon, authenticated;
grant select (id, member_id, bank_code, bank_name, account_number, account_name, name_matches_profile, source, is_default, created_at)
  on public.payout_accounts to authenticated;

create or replace function public.set_default_payout_account(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.payout_accounts where id = p_id and member_id = auth.uid()) then
    raise exception 'Payout account not found';
  end if;
  update public.payout_accounts set is_default = false where member_id = auth.uid() and is_default;
  update public.payout_accounts set is_default = true where id = p_id and member_id = auth.uid();
end; $$;

create or replace function public.delete_payout_account(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_was_default boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  delete from public.payout_accounts where id = p_id and member_id = auth.uid() returning is_default into v_was_default;
  if not found then raise exception 'Payout account not found'; end if;
  if v_was_default then
    update public.payout_accounts set is_default = true
     where id = (select id from public.payout_accounts where member_id = auth.uid() order by created_at desc limit 1);
  end if;
end; $$;
revoke all on function public.set_default_payout_account(uuid) from public, anon;
revoke all on function public.delete_payout_account(uuid) from public, anon;
grant execute on function public.set_default_payout_account(uuid) to authenticated;
grant execute on function public.delete_payout_account(uuid) to authenticated;

-- Withdrawals now reference a saved payout account and carry payout tracking.
alter table public.withdrawal_requests
  add column if not exists payout_account_id uuid references public.payout_accounts(id) on delete set null,
  add column if not exists bank_name text,
  add column if not exists recipient_code text,
  add column if not exists transfer_code text,
  add column if not exists payout_attempts int not null default 0,
  add column if not exists payout_failure_reason text,
  add column if not exists account_name_matches boolean;
create index if not exists withdrawal_requests_payout_account_idx on public.withdrawal_requests(payout_account_id);

-- The old signature let a member type any account details; replace it with the saved-account version.
drop function if exists public.request_savings_withdrawal(uuid, text, text, text);
create or replace function public.request_savings_withdrawal(p_slot_id uuid, p_payout_account_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_slot public.savings_slots%rowtype; v_acct public.payout_accounts%rowtype; v_request uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not public.profile_complete(v_user) then raise exception 'Complete your profile before requesting a withdrawal'; end if;
  select * into v_slot from public.savings_slots where id = p_slot_id and member_id = v_user for update;
  if not found then raise exception 'Savings slot not found'; end if;
  if v_slot.status <> 'cleared' then raise exception 'Clear the matured slot before requesting withdrawal'; end if;
  select * into v_acct from public.payout_accounts where id = p_payout_account_id and member_id = v_user;
  if not found then raise exception 'Choose a payout account'; end if;
  if v_acct.paystack_recipient_code is null then raise exception 'This payout account is not ready. Remove it and add it again.'; end if;
  if v_slot.fixed_maturity_amount_kobo <= 0 then raise exception 'This package has no configured fixed payout amount'; end if;
  insert into public.withdrawal_requests(member_id, slot_id, amount_kobo, account_number, account_name, bank_code, bank_name,
                                         payout_account_id, recipient_code, account_name_matches)
  values (v_user, p_slot_id, v_slot.fixed_maturity_amount_kobo, v_acct.account_number, v_acct.account_name, v_acct.bank_code,
          v_acct.bank_name, v_acct.id, v_acct.paystack_recipient_code, v_acct.name_matches_profile)
  returning id into v_request;
  return v_request;
end; $$;
revoke all on function public.request_savings_withdrawal(uuid, uuid) from public, anon;
grant execute on function public.request_savings_withdrawal(uuid, uuid) to authenticated;

-- ---- Payout state machine (service role only; called by the server routes / Paystack webhook) ----
-- approved -> processing (attempt n gets a fresh unique Paystack reference)
create or replace function public.payout_mark_processing(p_withdrawal_id uuid, p_admin uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.withdrawal_requests%rowtype; v_ref text;
begin
  select * into w from public.withdrawal_requests where id = p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal request not found'; end if;
  if w.status <> 'approved' then raise exception 'Only approved requests can be paid out'; end if;
  if w.member_id = p_admin then raise exception 'You cannot pay out your own withdrawal request'; end if;
  if w.recipient_code is null then raise exception 'This request has no payout recipient'; end if;
  v_ref := 'hf-wd-' || w.id::text || '-' || (w.payout_attempts + 1)::text;
  update public.withdrawal_requests
     set status = 'processing', payout_attempts = w.payout_attempts + 1, provider_reference = v_ref,
         payout_failure_reason = null, reviewed_by = p_admin
   where id = w.id;
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (p_admin, 'payout_initiated', 'withdrawal_request', w.id,
          jsonb_build_object('reference', v_ref, 'amount_kobo', w.amount_kobo, 'attempt', w.payout_attempts + 1));
  return jsonb_build_object('reference', v_ref, 'recipient_code', w.recipient_code, 'amount_kobo', w.amount_kobo, 'member_id', w.member_id);
end; $$;

-- Apply a Paystack transfer outcome. Idempotent; events for superseded attempts are ignored.
create or replace function public.payout_mark_result(p_reference text, p_outcome text, p_transfer_code text default null, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare w public.withdrawal_requests%rowtype;
begin
  if p_outcome not in ('success', 'failed', 'reversed') then raise exception 'Unknown outcome'; end if;
  select * into w from public.withdrawal_requests where provider_reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if p_outcome = 'success' then
    if w.status = 'paid' then return 'paid'; end if;
    if w.status in ('processing', 'approved') then
      update public.withdrawal_requests set status = 'paid', paid_at = now(),
             transfer_code = coalesce(p_transfer_code, transfer_code), payout_failure_reason = null
       where id = w.id;
      insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
      values (null, 'payout_succeeded', 'withdrawal_request', w.id, jsonb_build_object('reference', p_reference, 'transfer_code', p_transfer_code));
      return 'paid';
    end if;
    return w.status;
  end if;
  if w.status in ('processing', 'paid') then
    update public.withdrawal_requests set status = 'approved', paid_at = null,
           transfer_code = coalesce(p_transfer_code, transfer_code),
           payout_failure_reason = left(coalesce(nullif(trim(p_reason), ''), 'Transfer ' || p_outcome), 300)
     where id = w.id;
    insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
    values (null, 'payout_' || p_outcome, 'withdrawal_request', w.id, jsonb_build_object('reference', p_reference, 'reason', p_reason));
    return 'approved';
  end if;
  return w.status;
end; $$;
revoke all on function public.payout_mark_processing(uuid, uuid) from public, anon, authenticated;
revoke all on function public.payout_mark_result(text, text, text, text) from public, anon, authenticated;
grant execute on function public.payout_mark_processing(uuid, uuid) to service_role;
grant execute on function public.payout_mark_result(text, text, text, text) to service_role;

-- ---- Withdrawal notifications ----
create or replace function public.trg_notify_withdrawal()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_amt text := public.fmt_naira(new.amount_kobo); v_key text; v_who text;
begin
  if tg_op = 'INSERT' then
    perform public.notify(new.member_id, 'withdrawal_requested', 'Withdrawal requested',
      'Your ' || v_amt || ' withdrawal request is waiting for approval.', jsonb_build_object('view', 'savings'), 'wd:' || new.id || ':pending');
    select coalesce(nullif(trim(full_name), ''), 'A member') into v_who from public.profiles where id = new.member_id;
    perform public.notify_admins('admin_withdrawal', 'New withdrawal request', v_who || ' requested ' || v_amt || '.',
      jsonb_build_object('admin', 'withdrawals'), 'wd-admin:' || new.id);
    return new;
  end if;
  if new.status is not distinct from old.status then return new; end if;
  v_key := 'wd:' || new.id || ':' || new.status || ':' || new.payout_attempts;
  if new.status = 'approved' and new.payout_failure_reason is not null and old.status in ('processing', 'paid') then
    perform public.notify(new.member_id, 'payout_failed', 'Payout delayed',
      'We could not complete your ' || v_amt || ' payout. Our team will retry it.', jsonb_build_object('view', 'savings'), v_key || ':failed');
    perform public.notify_admins('admin_payout_failed', 'Payout failed', v_amt || ' payout failed: ' || new.payout_failure_reason,
      jsonb_build_object('admin', 'withdrawals'), v_key || ':admin');
  elsif new.status = 'approved' then
    perform public.notify(new.member_id, 'withdrawal_approved', 'Withdrawal approved',
      'Your ' || v_amt || ' withdrawal was approved. It will be sent to your bank account.', jsonb_build_object('view', 'savings'), v_key);
  elsif new.status = 'processing' then
    perform public.notify(new.member_id, 'payout_processing', 'Payout on its way',
      v_amt || ' is being sent to your ' || coalesce(new.bank_name, 'bank') || ' account ending ' || right(new.account_number, 4) || '.',
      jsonb_build_object('view', 'savings'), v_key);
  elsif new.status = 'paid' then
    perform public.notify(new.member_id, 'payout_paid', 'Payout sent',
      v_amt || ' was sent to your ' || coalesce(new.bank_name, 'bank') || ' account ending ' || right(new.account_number, 4) || '.',
      jsonb_build_object('view', 'savings'), v_key);
  elsif new.status = 'rejected' then
    perform public.notify(new.member_id, 'withdrawal_rejected', 'Withdrawal rejected',
      coalesce(nullif(new.review_note, ''), 'Your withdrawal request was not approved.'), jsonb_build_object('view', 'savings'), v_key);
  end if;
  return new;
end; $$;
drop trigger if exists withdrawal_requests_notify on public.withdrawal_requests;
create trigger withdrawal_requests_notify after insert or update of status on public.withdrawal_requests
for each row execute function public.trg_notify_withdrawal();
