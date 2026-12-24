-- Hifreety | 44 | Let visitors see plan and Foodie prices before they sign up
-- Read-only. Returns only what is already published to every member: no member data, no bank accounts, no drafts.
-- The tables themselves stay closed to visitors. Run after 43.
create or replace function public.get_public_plans()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plans', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'description', p.description,
        'weekly_amount_kobo', p.weekly_amount_kobo, 'duration_weeks', p.duration_weeks,
        'registration_fee_kobo', p.registration_fee_kobo, 'maturity_fee_kobo', p.maturity_fee_kobo,
        'bonus_kobo', p.bonus_kobo, 'fixed_maturity_amount_kobo', p.fixed_maturity_amount_kobo,
        'default_clearance_multiplier', p.default_clearance_multiplier,
        'incentive_title', p.incentive_title, 'incentive_details', p.incentive_details)
        order by p.display_order, p.weekly_amount_kobo)
      from public.savings_packages p where p.is_published), '[]'::jsonb),
    'foodie', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'name', f.name, 'description', f.description, 'foodstuff_details', f.foodstuff_details,
        'monthly_amount_kobo', f.monthly_amount_kobo, 'months', f.months, 'start_month', f.start_month,
        'delivery_month', f.delivery_month, 'debit_day', f.debit_day, 'allow_late_join', f.allow_late_join)
        order by f.display_order, f.monthly_amount_kobo)
      from public.foodie_packages f where f.is_published), '[]'::jsonb),
    'foodie_slot_fee_kobo', public.rule_int('foodie_slot_fee', '{amount_kobo}', 500000))
$$;
revoke all on function public.get_public_plans() from public;
grant execute on function public.get_public_plans() to anon, authenticated;
