-- Hifreety | 21 | Oldest-first whole-slot collection, and 90-day wallet inactivity expiry.
-- Apply after 20. Safe to re-run (idempotent). NOT yet applied to the live project: run it in the
-- Supabase SQL Editor, then check `select * from cron.job;` for the new job.
--
-- RULES ENCODED HERE (owner decisions, 4 December 2026)
--
-- A. Automatic collection is for recurring Weekly Thrift only (Saturday, cron).
--    Everything else (Activation Fee, default clearing, Clearance Fee) is paid manually by the member.
--    That was already true and is unchanged.
--
-- B. When a member's wallet cannot cover every due investment on a Saturday:
--      * investments are collected oldest first (the investment opened first has first claim);
--      * each one is collected IN FULL or not at all (never a part payment);
--      * as soon as one investment cannot be covered in full, that investment and every NEWER
--        due investment of that member are left uncollected and go into default as before.
--    The old function checked each investment on its own, so a cheaper newer investment could be
--    collected after an older, dearer one had been skipped. That no longer happens.
--
-- C. If a wallet has no activity for 90 days, its balance is cleared.
--      * Activity = a wallet funding (credit), or ANY payment out of the wallet, manual or
--        automatic (Activation Fee, first Thrift, Weekly Thrift, default clearing, Clearance Fee).
--      * Admin adjustments, reversals and the expiry entry itself do not count as activity.
--      * The clearing is an append-only ledger debit (kind 'inactivity_expiry'), never an edit.
--      * Members are warned in-app 14 days before.
--      * A wallet that has never had activity counts from the day it was created.
--      * Funding the wallet again starts a fresh 90 days.

alter type public.wallet_entry_kind add value if not exists 'inactivity_expiry';

-- ---------------------------------------------------------------- B. Saturday run
drop function if exists public.run_weekly_savings_deductions(timestamptz);
create or replace function public.run_weekly_savings_deductions(p_run_at timestamptz default now())
returns table(processed_slots integer, charged_slots integer, defaulted_slots integer, failed_slots integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_slot record; v_wallet public.wallets%rowtype; v_ref text;
  v_processed integer := 0; v_charged integer := 0; v_defaulted integer := 0; v_failed integer := 0;
  v_stopped_member uuid := null;   -- member whose wallet ran out partway through this run
begin
  for v_slot in
    select s.id,s.member_id,s.weekly_amount_kobo,s.duration_weeks,s.weeks_paid,s.next_due_at
    from public.savings_slots s
    where s.status='active' and s.next_due_at <= p_run_at
    order by s.member_id, s.created_at, s.id          -- oldest investment first, per member
    for update skip locked
  loop
    v_processed := v_processed + 1;
    begin
      -- Wallet already ran short for an older investment of this member: leave the newer ones.
      if v_stopped_member is not distinct from v_slot.member_id then
        update public.savings_slots set status='defaulted',missed_cycles=missed_cycles+1 where id=v_slot.id;
        v_defaulted := v_defaulted + 1;
        continue;
      end if;

      select * into v_wallet from public.wallets where member_id=v_slot.member_id for update;
      if not found or v_wallet.balance_kobo < v_slot.weekly_amount_kobo then
        -- Full amount or nothing: no part payment. Stop collecting for this member.
        v_stopped_member := v_slot.member_id;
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
      -- An unexpected error on one investment must not let a NEWER one jump the queue.
      v_stopped_member := v_slot.member_id;
      insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
      values(null,'weekly_deduction_failed','savings_slot',v_slot.id,
        jsonb_build_object('error',sqlerrm,'run_at',p_run_at));
    end;
  end loop;
  return query select v_processed,v_charged,v_defaulted,v_failed;
end; $$;
revoke all on function public.run_weekly_savings_deductions(timestamptz) from public,anon,authenticated;
grant execute on function public.run_weekly_savings_deductions(timestamptz) to service_role;

-- ---------------------------------------------------------------- C. 90-day inactivity
insert into public.system_settings(key, value)
values ('wallet_inactivity_days', '90'::jsonb)
on conflict (key) do nothing;

-- Last real wallet activity for a member (null if none yet).
create or replace function public.wallet_last_activity(p_member uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select max(created_at) from public.wallet_ledger
   where member_id = p_member
     and kind in ('top_up','slot_registration_fee','slot_opening_contribution','weekly_contribution','default_clearance','maturity_fee');
$$;
revoke all on function public.wallet_last_activity(uuid) from public, anon, authenticated;
grant execute on function public.wallet_last_activity(uuid) to service_role;

create or replace function public.wallet_inactivity_days()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::integer from public.system_settings where key = 'wallet_inactivity_days'), 90);
$$;
revoke all on function public.wallet_inactivity_days() from public, anon, authenticated;
grant execute on function public.wallet_inactivity_days() to service_role;

-- What the member sees on the Wallet screen: when their balance would clear if nothing happens.
create or replace function public.get_my_wallet_expiry()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_bal bigint; v_created timestamptz; v_last timestamptz; v_days integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select balance_kobo, created_at into v_bal, v_created from public.wallets where member_id = v_uid;
  if not found then return jsonb_build_object('days', public.wallet_inactivity_days(), 'expires_at', null, 'balance_kobo', 0); end if;
  v_days := public.wallet_inactivity_days();
  v_last := coalesce(public.wallet_last_activity(v_uid), v_created);
  return jsonb_build_object('days', v_days, 'last_activity_at', v_last,
    'expires_at', case when v_bal > 0 then v_last + make_interval(days => v_days) else null end,
    'balance_kobo', v_bal);
end; $$;
revoke all on function public.get_my_wallet_expiry() from public, anon;
grant execute on function public.get_my_wallet_expiry() to authenticated;

-- Daily job: warn 14 days before, clear after the limit. Idempotent.
create or replace function public.run_wallet_inactivity(p_now timestamptz default now())
returns table(warned integer, cleared integer, failed integer)
language plpgsql security definer set search_path = '' as $$
declare
  r record; v_days integer := public.wallet_inactivity_days();
  v_warn integer := 0; v_clear integer := 0; v_fail integer := 0; v_last timestamptz; v_bal bigint; v_exp timestamptz;
begin
  for r in
    select w.id as wallet_id, w.member_id, w.created_at
    from public.wallets w
    where w.balance_kobo > 0
    order by w.member_id
  loop
    begin
      v_last := coalesce(public.wallet_last_activity(r.member_id), r.created_at);
      v_exp := v_last + make_interval(days => v_days);

      if p_now >= v_exp then
        -- Lock, re-read the balance, then clear exactly what is there.
        select balance_kobo into v_bal from public.wallets where id = r.wallet_id for update;
        if v_bal > 0 then
          insert into public.wallet_ledger(wallet_id, member_id, kind, direction, amount_kobo, reference, description, metadata)
          values (r.wallet_id, r.member_id, 'inactivity_expiry', 'debit', v_bal,
            'expiry:' || r.wallet_id::text || ':' || to_char(v_last at time zone 'UTC', 'YYYYMMDDHH24MISS'),
            'Wallet balance cleared after ' || v_days || ' days without activity',
            jsonb_build_object('last_activity_at', v_last, 'cleared_at', p_now, 'days', v_days));
          insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
          values (null, 'wallet_inactivity_expiry', 'wallet', r.wallet_id,
            jsonb_build_object('member_id', r.member_id, 'amount_kobo', v_bal, 'last_activity_at', v_last, 'days', v_days));
          perform public.notify(r.member_id, 'wallet_expired', 'Wallet balance cleared',
            'Your wallet had no activity for ' || v_days || ' days, so the ' || public.fmt_naira(v_bal)
            || ' balance was cleared, as set out in the Terms & conditions.',
            jsonb_build_object('view', 'wallet'), 'expired:' || r.wallet_id || ':' || to_char(v_last at time zone 'UTC', 'YYYYMMDDHH24MISS'));
          v_clear := v_clear + 1;
        end if;
      elsif p_now >= v_exp - interval '14 days' then
        select balance_kobo into v_bal from public.wallets where id = r.wallet_id;
        perform public.notify(r.member_id, 'wallet_expiry_warning', 'Your wallet balance will expire soon',
          'No activity for a long time. ' || public.fmt_naira(v_bal) || ' will be cleared on '
          || to_char(v_exp at time zone 'Africa/Lagos', 'FMDD Mon YYYY') || ' unless you fund your wallet or make a payment before then.',
          jsonb_build_object('view', 'wallet'), 'expiry-warn:' || r.wallet_id || ':' || to_char(v_last at time zone 'UTC', 'YYYYMMDDHH24MISS'));
        v_warn := v_warn + 1;
      end if;
    exception when others then
      v_fail := v_fail + 1;
      insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
      values (null, 'wallet_inactivity_failed', 'wallet', r.wallet_id, jsonb_build_object('error', sqlerrm, 'run_at', p_now));
    end;
  end loop;
  return query select v_warn, v_clear, v_fail;
end; $$;
revoke all on function public.run_wallet_inactivity(timestamptz) from public, anon, authenticated;
grant execute on function public.run_wallet_inactivity(timestamptz) to service_role;

-- Every day at 00:30 UTC (01:30 Lagos).
do $$
declare v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'hifreety-wallet-inactivity';
  if v_job is not null then perform cron.unschedule(v_job); end if;
  perform cron.schedule('hifreety-wallet-inactivity', '30 0 * * *', $job$select public.run_wallet_inactivity(now());$job$);
end $$;
