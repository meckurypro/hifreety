-- supabase/sql/33_profile_address.sql
-- Address becomes part of a complete profile. Applied to the live project as migration 33_profile_address.
alter table public.member_details add column if not exists address text check (address is null or char_length(trim(address)) between 5 and 300);
-- profile_complete(p_member): full name + phone + BVN submitted/verified + address (member_details.address, at least 5 characters)
-- trg_require_complete_profile(): message now lists address.
-- Re-create both from the live database if this file is replayed on a fresh project.
