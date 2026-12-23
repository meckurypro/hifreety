-- Hifreety | 43 | Wording only: members add money on any day; the week's thrift is collected at system maintenance
-- (Saturday 12:00 am Lagos time). No amounts, dates or rules change. Applied live as 43_any_day_funding_wording.
create or replace function public.run_deduction_reminders(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path to '' as $function$
declare r record; n integer := 0; v_day text;
begin
  for r in
    select s.member_id, w.balance_kobo, sum(s.weekly_amount_kobo)::bigint as due, min(s.next_due_at) as due_at
    from public.savings_slots s join public.wallets w on w.member_id = s.member_id
    where s.status = 'active' and s.next_due_at > p_now and s.next_due_at <= p_now + interval '36 hours'
    group by s.member_id, w.balance_kobo
  loop
    if r.balance_kobo < r.due then
      v_day := trim(to_char(r.due_at at time zone 'Africa/Lagos', 'Day'));
      perform public.notify(r.member_id, 'low_balance', 'Top up your wallet',
        'You need ' || public.fmt_naira(r.due) || ' for this week and your wallet has ' || public.fmt_naira(r.balance_kobo)
        || '. Add money before system maintenance (' || v_day || ', 12:00 am) to avoid a default.',
        jsonb_build_object('view', 'wallet'), 'low:' || r.member_id || ':' || to_char(r.due_at at time zone 'Africa/Lagos', 'YYYYMMDD'));
      n := n + 1;
    end if;
  end loop;
  return n;
end; $function$;

update public.savings_packages
set maturity_terms = replace(maturity_terms, 'Your weekly thrift is debited from your wallet every Saturday.',
  'Add money to your wallet on any day of the week. Your weekly thrift is collected from it at system maintenance (Saturday, 12:00 am).')
where maturity_terms like '%debited from your wallet every Saturday.%';
