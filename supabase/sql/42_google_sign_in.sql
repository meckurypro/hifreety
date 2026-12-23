-- supabase/sql/42_google_sign_in.sql
-- Google sign-in support. Accounts themselves are made by the existing handle_new_user trigger (Google sends full_name).
-- An email sign-up carries the invite code in its metadata; a Google sign-up cannot, so /auth/callback claims it here.
--  * Only for the signed-in member, only in the first hour of the account, only once, and only before any contribution
--    or Foodie slot exists: the same moment an email sign-up would have set it. It can never change an existing referrer.
--  * Returns true when the code was applied, false otherwise (a bad code must never block a sign-in).
create or replace function public.claim_referral_code(p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_code text := upper(trim(coalesce(p_code, ''))); v_referrer uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if v_code !~ '^[A-Z0-9]{4,12}$' then return false; end if;
  select id into v_referrer from public.profiles where referral_code = v_code;
  if v_referrer is null or v_referrer = v_user then return false; end if;
  if exists (select 1 from public.savings_slots where member_id = v_user)
     or exists (select 1 from public.foodie_slots where member_id = v_user) then return false; end if;
  update public.profiles set referred_by = v_referrer
   where id = v_user and referred_by is null and created_at > now() - interval '1 hour';
  return found;
end $$;
revoke all on function public.claim_referral_code(text) from public, anon;
grant execute on function public.claim_referral_code(text) to authenticated;
