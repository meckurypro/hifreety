-- Hifreety | 45 | Easter Foodie is shared in March 2027 (Easter is 28 March 2027)
-- The delivery month may now be the same as the last saving month (the payment is due early in it); it still cannot be
-- before it. Joining late closes at the start of the delivery month, so Easter now closes on 1 March. Run after 44.
create or replace function public.foodie_packages_validate()
returns trigger language plpgsql set search_path = '' as $$
declare v_last date;
begin
  new.start_month := date_trunc('month', new.start_month)::date;
  new.delivery_month := date_trunc('month', new.delivery_month)::date;
  v_last := (new.start_month + make_interval(months => new.months - 1))::date;
  if new.delivery_month < v_last then
    raise exception 'The delivery month cannot be before the last saving month (%)', to_char(v_last, 'FMMonth YYYY');
  end if;
  if tg_op = 'UPDATE' and exists (select 1 from public.foodie_enrollments where package_id = old.id) then
    if new.monthly_amount_kobo is distinct from old.monthly_amount_kobo or new.months is distinct from old.months
       or new.start_month is distinct from old.start_month or new.debit_day is distinct from old.debit_day then
      raise exception 'This package already has members, so its monthly amount, number of months, start month and debit day can no longer be changed. You can still change the delivery month, name, description, registration fee for new members, and whether it is published.';
    end if;
  end if;
  return new;
end; $$;

update public.foodie_packages set delivery_month = date '2027-03-01'
 where name in ('Easter Foodie - ₦50,000', 'Easter Foodie - ₦100,000') and start_month = date '2026-11-01';
