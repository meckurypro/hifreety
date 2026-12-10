-- supabase/sql/30_foodie_late_join.sql
-- Foodie: a package can allow joining after saving has started. Months already due are owed on joining and are
-- paid oldest-first (any number of months at a time). Foodie Package 1 (5 x N20,000 = N100,000) now starts
-- November 2026, delivery April 2027, and allows late joining.
alter table public.foodie_packages add column if not exists allow_late_join boolean not null default false;

update public.foodie_packages
   set start_month = '2026-11-01', delivery_month = '2027-04-01', allow_late_join = true
 where id = 'eeb80c10-a687-4495-bc04-16936e4fad1e'
   and not exists (select 1 from public.foodie_enrollments where package_id = 'eeb80c10-a687-4495-bc04-16936e4fad1e');

-- foodie_enroll: patched in place (see the migration applied on the project):
--   * counts v_elapsed = saving months whose debit date has passed
--   * closes enrolment only if v_elapsed > 0 and (package does not allow late joining, or the delivery month has begun)
--   * inserts the enrolment with cycles_due = v_elapsed and next_due_at = the next future month (null if none left)
-- foodie_pay_missed(p_enrollment_id, p_months default null): pays the oldest p_months unpaid months (all if null).
-- Re-create both from the live database if this file is ever replayed on a fresh project.
drop function if exists public.foodie_pay_missed(uuid);
create or replace function public.foodie_pay_missed(p_enrollment_id uuid, p_months integer default null)
returns integer language plpgsql security definer set search_path = '' as $function$
declare v_user uuid := auth.uid(); e public.foodie_enrollments%rowtype; v_wallet public.wallets%rowtype; v_owing int; v_pay int; v_total bigint;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into e from public.foodie_enrollments where id = p_enrollment_id and member_id = v_user for update;
  if not found then raise exception 'Foodie enrolment not found'; end if;
  if e.status <> 'active' then raise exception 'This enrolment has nothing left to pay'; end if;
  v_owing := e.cycles_due - e.months_paid;
  if v_owing <= 0 then raise exception 'You have no months to pay'; end if;
  v_pay := case when p_months is null then v_owing else least(greatest(p_months, 1), v_owing) end;
  v_total := v_pay * e.monthly_amount_kobo;
  select * into v_wallet from public.wallets where member_id = v_user for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_wallet.balance_kobo < v_total then
    raise exception 'Your wallet needs % to pay % month%. Fund your wallet first.', public.fmt_naira(v_total), v_pay, case when v_pay = 1 then '' else 's' end;
  end if;
  insert into public.wallet_ledger(wallet_id, member_id, kind, direction, amount_kobo, reference, description, metadata)
  values (v_wallet.id, v_user, 'foodie_contribution', 'debit', v_total, 'foodie-catchup:' || e.id::text || ':' || (e.months_paid + v_pay)::text,
          'Foodie months paid: ' || e.package_name, jsonb_build_object('enrollment_id', e.id, 'months', v_pay, 'catch_up', true));
  update public.foodie_enrollments
     set months_paid = months_paid + v_pay,
         status = case when cycles_due >= months and months_paid + v_pay >= months then 'completed' else status end,
         completed_at = case when cycles_due >= months and months_paid + v_pay >= months then now() else completed_at end
   where id = e.id;
  return v_pay;
end; $function$;
revoke all on function public.foodie_pay_missed(uuid, integer) from public, anon;
grant execute on function public.foodie_pay_missed(uuid, integer) to authenticated;
