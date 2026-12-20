-- supabase/sql/41_pin_four_digits.sql
-- The transaction PIN / app-lock PIN is now 4 digits (was 6). Applied live 19 December 2026 as 41_pin_four_digits.
--  * pin_is_weak(): 4 digits, not all the same, not a simple run or common pattern.
--  * set_pin / svc_set_pin: new wording (they still call pin_is_weak, so the rule lives in one place).
--  * verify_pin: only 4-digit input is checked.
--  * Attempt limits are unchanged (5 wrong tries -> locked 15 min, doubling each time, max 24 h), which is what keeps 4 digits safe.
--  * PINs set before the cut-off below were 6 digits and cannot be typed into the 4-digit box, so they are cleared once and
--    each member is notified to create a new one (the app shows "Create your PIN" when none exists). Re-running this file
--    never touches a PIN set after the cut-off.
create or replace function public.pin_is_weak(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p !~ '^[0-9]{4}$' or p ~ '^(\d)\1{3}$'
      or p in ('0123','1234','2345','3456','4567','5678','6789','9876','8765','7654','6543','5432','4321','3210','1212','2121','1122','1010','2580','6969')
$$;

create or replace function public.set_pin(p_new text, p_current text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v jsonb;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if public.pin_is_weak(coalesce(p_new, '')) then raise exception 'Choose 4 digits that are not all the same or in a simple run like 1234'; end if;
  if exists (select 1 from public.member_pins where member_id = v_user) then
    if p_current is null then raise exception 'Enter your current PIN'; end if;
    v := public._pin_attempt(v_user, p_current);
    if not (v ->> 'ok')::boolean then return v; end if;
  end if;
  insert into public.member_pins(member_id, pin_hash, grant_until) values (v_user, extensions.crypt(p_new, extensions.gen_salt('bf', 10)), now() + interval '5 minutes')
  on conflict (member_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, lock_count = 0, locked_until = null, grant_until = excluded.grant_until, set_at = now(), updated_at = now();
  perform public.notify(v_user, 'security', 'Your transaction PIN was set', 'If this was not you, contact Hifreety support now.', jsonb_build_object('view', 'profile'), 'pin:' || v_user || ':' || to_char(now(), 'YYYYMMDDHH24MISS'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.svc_set_pin(p_member uuid, p_pin text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.pin_is_weak(coalesce(p_pin, '')) then raise exception 'Choose 4 digits that are not all the same or in a simple run like 1234'; end if;
  insert into public.member_pins(member_id, pin_hash) values (p_member, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
  on conflict (member_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, lock_count = 0, locked_until = null, grant_until = null, set_at = now(), updated_at = now();
  perform public.notify(p_member, 'security', 'Your transaction PIN was reset', 'If this was not you, contact Hifreety support now.', jsonb_build_object('view', 'profile'), 'pinreset:' || p_member || ':' || to_char(now(), 'YYYYMMDDHH24MISS'));
end $$;

create or replace function public.verify_pin(p_pin text, p_grant boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v jsonb;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then return jsonb_build_object('ok', false, 'reason', 'wrong'); end if;
  v := public._pin_attempt(v_user, p_pin);
  if (v ->> 'ok')::boolean and p_grant then
    update public.member_pins set grant_until = now() + interval '5 minutes' where member_id = v_user;
  end if;
  return v;
end $$;

-- One-time: clear PINs set while the PIN was 6 digits, and ask those members for a new 4-digit PIN.
with gone as (delete from public.member_pins where set_at < timestamptz '2026-12-19 13:20:00+00' returning member_id)
select public.notify(member_id, 'security', 'Create your new 4-digit PIN',
  'Your PIN is now 4 digits. Open Profile and create your new PIN. You need it to withdraw and to unlock the app.',
  jsonb_build_object('view', 'profile'), 'pin-four-digits:' || member_id)
from gone;
