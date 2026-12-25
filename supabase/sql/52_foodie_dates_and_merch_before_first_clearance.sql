-- Owner decisions, 25 December 2026.
-- 1. Easter Foodie saves October to February (shared in March). Christmas Foodie saves January to October (shared in December).
-- 2. A Hifreety T-shirt or cap (₦7,000 each, one per member) must be bought before a member's first clearance. Collected at the office.
do $mig$
declare v text; a text; n int;
begin
  update public.foodie_packages set start_month = date '2026-10-01', description = replace(description, 'from November to March', 'from October to February')
   where name in ('Easter Foodie - ₦50,000', 'Easter Foodie - ₦100,000');
  get diagnostics n = row_count; if n <> 2 then raise exception 'Easter packages not found'; end if;
  update public.foodie_packages set start_month = date '2027-01-01', description = replace(description, 'from February to November', 'from January to October')
   where name = 'Christmas Foodie - ₦150,000';
  get diagnostics n = row_count; if n <> 1 then raise exception 'Christmas package not found'; end if;
  update public.merch_items set price_kobo = 700000 where kind in ('tshirt', 'cap');
  update public.savings_packages set maturity_terms = replace(replace(maturity_terms, ' A Hifreety T-shirt or cap is required.', ''),
    'When the contribution reaches maturity, pay the clearance fee', 'Before your first clearance, buy a Hifreety T-shirt or cap, once per member. When the contribution reaches maturity, pay the clearance fee');
  v := pg_get_functiondef('public.clear_savings_maturity(uuid)'::regprocedure);
  a := '  v_fee := v_slot.maturity_fee_kobo;';
  if (length(v) - length(replace(v, a, ''))) <> length(a) then raise exception 'clear_savings_maturity has changed'; end if;
  execute replace(v, a, '  -- Once per member, before the first clearance. Not enforced while nothing is on sale, so nobody can be locked out.
  if not exists (select 1 from public.merch_purchases where member_id = v_user)
     and exists (select 1 from public.merch_items where is_published and price_kobo > 0) then
    raise exception ''Buy your Hifreety T-shirt or cap before your first clearance. You pay for it once.'';
  end if;
' || a);
end $mig$;
