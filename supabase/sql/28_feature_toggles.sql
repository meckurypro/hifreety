-- Hifreety | 28 | Feature toggles (Admin -> Features)
-- Apply after 27. Safe to re-run (idempotent). Everything defaults to ON, so applying this changes nothing until an admin switches something off.
--
-- RULES ENCODED HERE
--  * One jsonb row in system_settings (key 'feature_flags'): { new_signups, new_investments, foodie, withdrawals }.
--    A missing key counts as ON, so a half-written row can never lock members out by accident.
--  * new_signups      OFF -> no new accounts can be created (enforced in handle_new_user, so it holds for any client).
--  * new_investments  OFF -> members cannot start a new investment. Existing investments keep running and keep being collected.
--  * foodie           OFF -> members cannot join a new Foodie package. Existing enrolments, payments and collection continue.
--  * withdrawals      OFF -> members cannot submit a NEW withdrawal request. Requests already made are still processed and can be cancelled.
--  * The gates are BEFORE INSERT triggers on purpose (like the profile gate in 16): they survive any future rewrite of the RPCs.
--  * Anyone, including signed-out visitors, may READ the flags (the sign-up page needs new_signups). Only admins may change them, and every change is audited.
--  * Note: because the gate is inside handle_new_user, accounts created from the Supabase dashboard are refused while sign-ups are off. Switch sign-ups on first.

-- ------------------------------------------------------------------ the setting
insert into public.system_settings(key, value)
values ('feature_flags', jsonb_build_object('new_signups', true, 'new_investments', true, 'foodie', true, 'withdrawals', true))
on conflict (key) do nothing;

create or replace function public.feature_enabled(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select (value ->> p_key)::boolean from public.system_settings where key = 'feature_flags'), true)
$$;
revoke all on function public.feature_enabled(text) from public, anon, authenticated;

create or replace function public.get_feature_flags()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'new_signups',     public.feature_enabled('new_signups'),
    'new_investments', public.feature_enabled('new_investments'),
    'foodie',          public.feature_enabled('foodie'),
    'withdrawals',     public.feature_enabled('withdrawals'))
$$;
revoke all on function public.get_feature_flags() from public;
grant execute on function public.get_feature_flags() to anon, authenticated;

create or replace function public.admin_set_feature(p_key text, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_key is null or p_key not in ('new_signups', 'new_investments', 'foodie', 'withdrawals') then raise exception 'Unknown feature'; end if;
  if p_enabled is null then raise exception 'Choose on or off'; end if;
  insert into public.system_settings as s(key, value, updated_by)
  values ('feature_flags', jsonb_build_object(p_key, p_enabled), auth.uid())
  on conflict (key) do update set value = s.value || jsonb_build_object(p_key, p_enabled), updated_by = auth.uid(), updated_at = now();
  insert into public.admin_audit_log(admin_id, action, target_type, details)
  values (auth.uid(), 'feature_toggled', 'system_settings', jsonb_build_object('feature', p_key, 'enabled', p_enabled));
  return public.get_feature_flags();
end; $$;
revoke all on function public.admin_set_feature(text, boolean) from public, anon;
grant execute on function public.admin_set_feature(text, boolean) to authenticated;

-- ------------------------------------------------------------------ gate: new sign-ups
-- Same body as the live handle_new_user (19), with the sign-up gate added at the top.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text; v_phone text; v_ref text; v_referrer uuid;
begin
  if not public.feature_enabled('new_signups') then
    raise exception 'New sign-ups are closed right now';
  end if;
  v_name := left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120);
  v_phone := public.normalize_phone(new.raw_user_meta_data ->> 'phone');
  if v_phone is not null and exists (select 1 from public.profiles where phone = v_phone) then
    raise exception 'This phone number is already registered';
  end if;
  v_ref := upper(trim(coalesce(new.raw_user_meta_data ->> 'referral_code', '')));
  if v_ref <> '' then select id into v_referrer from public.profiles where referral_code = v_ref; end if;
  insert into public.profiles(id, full_name, phone, referred_by) values (new.id, v_name, v_phone, v_referrer)
  on conflict (id) do nothing;
  insert into public.wallets(member_id) values (new.id) on conflict (member_id) do nothing;
  return new;
end; $$;

-- ------------------------------------------------------------------ gates: investments, Foodie, withdrawals
create or replace function public.enforce_feature_gate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.feature_enabled(tg_argv[0]) then raise exception '%', tg_argv[1]; end if;
  return new;
end; $$;
revoke all on function public.enforce_feature_gate() from public, anon, authenticated;

drop trigger if exists savings_slots_feature_gate on public.savings_slots;
create trigger savings_slots_feature_gate before insert on public.savings_slots
for each row execute function public.enforce_feature_gate('new_investments', 'New investments are paused right now. Please try again later.');

drop trigger if exists foodie_enrollments_feature_gate on public.foodie_enrollments;
create trigger foodie_enrollments_feature_gate before insert on public.foodie_enrollments
for each row execute function public.enforce_feature_gate('foodie', 'Joining Foodie is paused right now. Please try again later.');

drop trigger if exists withdrawal_requests_feature_gate on public.withdrawal_requests;
create trigger withdrawal_requests_feature_gate before insert on public.withdrawal_requests
for each row execute function public.enforce_feature_gate('withdrawals', 'New withdrawal requests are paused right now. Please try again later.');
