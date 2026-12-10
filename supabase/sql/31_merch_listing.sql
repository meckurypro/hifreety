-- supabase/sql/31_merch_listing.sql
-- Hifreety shop: product photos and descriptions for the T-shirt and cap, a size for T-shirts, publishing without a
-- price ("Price coming soon") while buying stays blocked until a price is set.
alter table public.merch_items add column if not exists image_url text, add column if not exists description text;
alter table public.merch_purchases add column if not exists size text;
update public.merch_items set image_url = '/merch/tshirt.webp', description = 'White Hifreety Empowerment Foundation T-shirt with the full-colour logo.', is_published = true where kind = 'tshirt';
update public.merch_items set image_url = '/merch/cap.webp', description = 'White and green Hifreety face cap with embroidered logo.', is_published = true where kind = 'cap';
-- buy_merch(p_item_id uuid, p_size text default null): T-shirts need a size S/M/L/XL/XXL; one purchase per member.
-- admin_save_merch_item: may publish with price 0. admin_merch_purchases(): now also returns size.
-- The three functions were re-created on the live project (migration 31_merch_listing); copy their definitions from there if replaying.
