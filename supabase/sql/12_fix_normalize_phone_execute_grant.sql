-- supabase/sql/12_fix_normalize_phone_execute_grant.sql
-- Fixes "permission denied for function normalize_phone" when a member saves their profile.
-- normalize_phone() is a pure string helper (no table access). The profiles_normalize_phone
-- trigger runs as the signed-in member, so that role needs EXECUTE. Pack 09/10 had removed
-- the default EXECUTE-for-public on new functions, so pack 11 left it postgres-only.
-- Already applied to the live Hifreety project as migration 12_fix_normalize_phone_execute_grant.
grant execute on function public.normalize_phone(text) to anon, authenticated, service_role;
