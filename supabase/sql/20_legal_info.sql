-- Hifreety Savings | 20 | Business details shown in the Terms & Conditions and Help screen
-- Stored as one jsonb row in system_settings (key 'legal_info'). Edited by admins in Admin -> Settings.
-- Anyone (including signed-out visitors reading /terms) may READ it; only admins may WRITE it, and every change is audited.
-- Apply after 19.

create or replace function public.get_legal_info()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select value from public.system_settings where key = 'legal_info'), '{}'::jsonb)
$$;

create or replace function public.admin_set_legal_info(p_info jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_keys text[] := array['entity','rcNumber','address','supportEmail','supportPhone','regulatoryStatus'];
  v_out jsonb := '{}'::jsonb; v_k text; v_v text;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_info is null or jsonb_typeof(p_info) <> 'object' then raise exception 'Invalid details'; end if;
  foreach v_k in array v_keys loop
    v_v := left(trim(coalesce(p_info ->> v_k, '')), case when v_k in ('regulatoryStatus','address') then 600 else 200 end);
    if v_k = 'supportEmail' and v_v <> '' and v_v !~ '^\S+@\S+\.\S+$' then raise exception 'Enter a valid support email address'; end if;
    v_out := v_out || jsonb_build_object(v_k, v_v);
  end loop;
  insert into public.system_settings(key, value, updated_by) values ('legal_info', v_out, auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into public.admin_audit_log(admin_id, action, target_type, details)
  values (auth.uid(), 'legal_info_changed', 'system_settings', jsonb_build_object('fields_filled', (select count(*) from jsonb_each_text(v_out) where value <> '')));
end; $$;

revoke all on function public.get_legal_info() from public;
revoke all on function public.admin_set_legal_info(jsonb) from public, anon;
grant execute on function public.get_legal_info() to anon, authenticated;
grant execute on function public.admin_set_legal_info(jsonb) to authenticated;
