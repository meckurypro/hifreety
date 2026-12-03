-- Hifreety Savings | 07 | Saturday deductions and Supabase Cron
-- Lagos Saturday 00:00 is Friday 23:00 UTC (Nigeria currently uses UTC+1).
-- Verify the pg_cron timezone in the target Supabase project before enabling schedule.

create or replace function public.run_weekly_savings_deductions(p_run_at timestamptz default now())
returns table(processed_slots integer, charged_slots integer, defaulted_slots integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_slot record; v_wallet public.wallets%rowtype; v_ref text;
  v_processed integer := 0; v_charged integer := 0; v_defaulted integer := 0;
begin
  -- Deterministic ordering ensures a member's earliest-created due slot gets first claim
  -- on available funds. Each slot is processed in its own exception-safe subtransaction.
  for v_slot in
    select s.id,s.member_id,s.weekly_amount_kobo,s.duration_weeks,s.weeks_paid,s.next_due_at
    from public.savings_slots s
    where s.status='active' and s.next_due_at <= p_run_at
    order by s.member_id,s.created_at,s.id
    for update skip locked
  loop
    v_processed := v_processed + 1;
    select * into v_wallet from public.wallets where member_id=v_slot.member_id for update;
    if not found then
      update public.savings_slots set status='defaulted',missed_cycles=missed_cycles+1 where id=v_slot.id;
      v_defaulted := v_defaulted + 1;
      continue;
    end if;
    if v_wallet.balance_kobo >= v_slot.weekly_amount_kobo then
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
    else
      update public.savings_slots set status='defaulted',missed_cycles=missed_cycles+1 where id=v_slot.id;
      v_defaulted := v_defaulted + 1;
    end if;
  end loop;
  return query select v_processed,v_charged,v_defaulted;
end; $$;

revoke all on function public.run_weekly_savings_deductions(timestamptz) from public,anon,authenticated;
grant execute on function public.run_weekly_savings_deductions(timestamptz) to service_role;

-- Schedule only after applying all migrations and testing the function manually.
-- Supabase Dashboard > SQL Editor can run this once. It replaces a prior job of same name.
do $$
declare v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname='hifreety-weekly-savings-deduction';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule(
    'hifreety-weekly-savings-deduction',
    '0 23 * * 5',
    $job$select public.run_weekly_savings_deductions(now());$job$
  );
end $$;

-- Inspect job status with:
-- select jobid, jobname, schedule, command, active from cron.job;
-- select * from cron.job_run_details order by start_time desc limit 20;
