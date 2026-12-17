-- 39: Admin -> Website -> Photos. One photo per line of work on the marketing site, stored in site_settings (key service_photos, {slug: url}).
-- Admin-only and audited. Safe to re-run. Applied live 17 December 2026.
create or replace function public.admin_set_service_photo(p_slug text, p_url text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9-]{2,40}$' then raise exception 'Unknown service'; end if;
  if p_url is not null and p_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/site-media/services/[A-Za-z0-9-]+\.(jpg|png|webp)$' then raise exception 'That photo address is not allowed'; end if;
  insert into public.site_settings(key, value, is_public) values ('service_photos', '{}'::jsonb, true) on conflict (key) do nothing;
  update public.site_settings set value = case when p_url is null then value - p_slug else value || jsonb_build_object(p_slug, p_url) end, updated_at = now()
    where key = 'service_photos' returning value into v;
  perform public.admin_record_audit('website_photo_saved','site_settings',null,jsonb_build_object('service',p_slug,'url',p_url));
  return v;
end $$;
revoke all on function public.admin_set_service_photo(text,text) from public, anon;
grant execute on function public.admin_set_service_photo(text,text) to authenticated;
