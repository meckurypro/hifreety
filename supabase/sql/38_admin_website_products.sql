-- 38: Admin -> Website -> Products. Add, edit and delete shop products, with photos in the public `site-media` bucket (folder products/).
-- Admin-only and audited. Safe to re-run. Applied live 17 December 2026. Replaces admin_save_site_product from 37.
create or replace function public.admin_site_catalogue() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return jsonb_build_object(
    'products', coalesce((select jsonb_agg(to_jsonb(p) order by p.is_active desc, p.display_order, p.name) from public.site_products p),'[]'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'division',division,'price_kobo',price_kobo,'price_unit',price_unit,'is_active',is_active) order by is_active desc, display_order, name) from public.site_services),'[]'::jsonb));
end $$;

-- p_id null = new product. The web address (slug) is made from the name once and never changes, so shared links keep working.
create or replace function public.admin_upsert_site_product(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  v_id uuid; v_name text := trim(coalesce(p->>'name','')); v_price bigint := (p->>'price_kobo')::bigint; v_img text := nullif(p->>'image_url','');
  v_tag text := trim(coalesce(p->>'tagline','')); v_desc text; v_high text[]; v_base text; v_slug text; n int := 1;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if char_length(v_name) not between 2 and 120 then raise exception 'Enter a product name (2 to 120 letters)'; end if;
  if v_price is null or v_price <= 0 then raise exception 'Enter a price above zero'; end if;
  if char_length(v_tag) > 200 then raise exception 'Keep the short line under 200 letters'; end if;
  if nullif(p->>'stock','')::int < 0 then raise exception 'Stock cannot be below zero'; end if;
  -- the shop can only show photos from its own files or our storage; any other address would break the page
  if v_img is not null and v_img !~ '^/products/[a-z0-9-]+\.webp$'
     and v_img !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/site-media/products/[A-Za-z0-9-]+\.(jpg|png|webp)$' then raise exception 'That photo address is not allowed'; end if;
  v_desc := regexp_replace(trim(E' \n\r\t' from replace(coalesce(p->>'description',''), E'\r', '')), E'\n[ \t]*\n\\s*', E'\n\n', 'g');
  select coalesce(array_agg(t order by o), '{}') into v_high from (
    select trim(x) t, min(i) o from jsonb_array_elements_text(coalesce(p->'highlights','[]'::jsonb)) with ordinality as e(x,i) where trim(x) <> '' group by trim(x)) s;

  if p_id is null then
    v_base := coalesce(nullif(trim('-' from left(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), 60)), ''), 'product');
    v_slug := v_base;
    while exists (select 1 from public.site_products where slug = v_slug) loop n := n + 1; v_slug := v_base || '-' || n; end loop;
    insert into public.site_products(slug, name, price_kobo, display_order)
      values (v_slug, v_name, v_price, (select coalesce(max(display_order),0) + 1 from public.site_products)) returning id into v_id;
  else v_id := p_id; end if;

  update public.site_products set
    name = v_name, price_kobo = v_price, tagline = v_tag, description = v_desc, highlights = v_high, image_url = v_img,
    brand = nullif(trim(p->>'brand'),''), size_label = nullif(trim(p->>'size_label'),''), ingredients = nullif(trim(p->>'ingredients'),''),
    usage_notes = nullif(trim(p->>'usage_notes'),''), cautions = nullif(trim(p->>'cautions'),''), nafdac_number = nullif(left(trim(p->>'nafdac_number'),40),''),
    -- stock is only sent when the admin changed it, so a sale made while the form was open is not undone
    stock = case when p ? 'stock' then nullif(p->>'stock','')::int else stock end,
    is_active = coalesce((p->>'is_active')::boolean, true),
    compare_at_kobo = case when compare_at_kobo > v_price then compare_at_kobo end, updated_at = now()
  where id = v_id;
  if not found then raise exception 'Product not found. It may have been deleted.'; end if;
  perform public.admin_record_audit(case when p_id is null then 'website_product_added' else 'website_product_saved' end, 'site_product', v_id,
    jsonb_build_object('name',v_name,'price_kobo',v_price,'active',coalesce((p->>'is_active')::boolean, true)));
  return v_id;
end $$;

-- Past orders keep the product's name and price (site_order_items.name_snapshot, unit_price_kobo).
create or replace function public.admin_delete_site_product(p_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare r public.site_products;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  delete from public.site_products where id = p_id returning * into r;
  if r.id is null then raise exception 'Product not found. It may already be deleted.'; end if;
  perform public.admin_record_audit('website_product_deleted','site_product',p_id,to_jsonb(r));
end $$;

revoke all on function public.admin_upsert_site_product(uuid,jsonb), public.admin_delete_site_product(uuid) from public, anon;
grant execute on function public.admin_upsert_site_product(uuid,jsonb), public.admin_delete_site_product(uuid) to authenticated;

-- Photos: anyone can view them (public bucket); only admins can add, list or remove them.
insert into storage.buckets(id, name, public) values ('site-media','site-media',true) on conflict (id) do nothing;
update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'] where id = 'site-media';
drop policy if exists site_media_admin_select on storage.objects;
drop policy if exists site_media_admin_insert on storage.objects;
drop policy if exists site_media_admin_delete on storage.objects;
create policy site_media_admin_select on storage.objects for select to authenticated using (bucket_id = 'site-media' and (select public.is_admin()));
create policy site_media_admin_insert on storage.objects for insert to authenticated with check (bucket_id = 'site-media' and (select public.is_admin()));
create policy site_media_admin_delete on storage.objects for delete to authenticated using (bucket_id = 'site-media' and (select public.is_admin()));

-- Run after the new admin screen is deployed (the old screen used this).
drop function if exists public.admin_save_site_product(uuid,bigint,text,boolean);
