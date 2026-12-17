-- 37: Admin -> Website. Lets admins set prices, NAFDAC numbers and visibility for the marketing site's products and services.
-- Admin-only and audited. Safe to re-run. Applied live 17 December 2026.
create or replace function public.admin_site_catalogue() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return jsonb_build_object(
    'products', coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'price_kobo',price_kobo,'nafdac_number',nafdac_number,'is_active',is_active) order by is_active desc, display_order, name) from public.site_products),'[]'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'division',division,'price_kobo',price_kobo,'price_unit',price_unit,'is_active',is_active) order by is_active desc, display_order, name) from public.site_services),'[]'::jsonb));
end $$;

create or replace function public.admin_save_site_product(p_id uuid, p_price_kobo bigint, p_nafdac text, p_active boolean) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_price_kobo is null or p_price_kobo <= 0 then raise exception 'Enter a price above zero'; end if;
  update public.site_products set price_kobo = p_price_kobo, nafdac_number = nullif(left(trim(coalesce(p_nafdac,'')),40),''), is_active = coalesce(p_active, is_active),
    compare_at_kobo = case when compare_at_kobo > p_price_kobo then compare_at_kobo end, updated_at = now() where id = p_id;
  if not found then raise exception 'Product not found'; end if;
  perform public.admin_record_audit('website_product_saved','site_product',p_id,jsonb_build_object('price_kobo',p_price_kobo,'active',p_active));
end $$;

create or replace function public.admin_save_site_service(p_id uuid, p_price_kobo bigint, p_active boolean) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_price_kobo is not null and p_price_kobo <= 0 then raise exception 'Enter a price above zero, or leave it empty for a quote'; end if;
  update public.site_services set price_kobo = p_price_kobo, is_active = coalesce(p_active, is_active), updated_at = now(),
    price_unit = case when p_price_kobo is null then 'quote' when price_unit = 'quote' then 'starting price' else price_unit end where id = p_id;
  if not found then raise exception 'Service not found'; end if;
  perform public.admin_record_audit('website_service_saved','site_service',p_id,jsonb_build_object('price_kobo',p_price_kobo,'active',p_active));
end $$;

revoke all on function public.admin_site_catalogue(), public.admin_save_site_product(uuid,bigint,text,boolean), public.admin_save_site_service(uuid,bigint,boolean) from public, anon;
grant execute on function public.admin_site_catalogue(), public.admin_save_site_product(uuid,bigint,text,boolean), public.admin_save_site_service(uuid,bigint,boolean) to authenticated;
