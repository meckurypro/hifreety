-- 36: covering indexes for foreign keys flagged by the Supabase performance advisor. No data or rule changes. Safe to re-run.
create index if not exists foodie_packages_created_by_idx on public.foodie_packages (created_by);
create index if not exists foodie_referral_bonuses_applied_slot_idx on public.foodie_referral_bonuses (applied_slot_id);
create index if not exists foodie_referral_bonuses_enrollment_idx on public.foodie_referral_bonuses (enrollment_id);
create index if not exists merch_purchases_item_idx on public.merch_purchases (item_id);
create index if not exists site_order_items_product_idx on public.site_order_items (product_id);
create index if not exists site_order_items_service_idx on public.site_order_items (service_id);
