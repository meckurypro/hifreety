-- supabase/sql/13_bvn_limit_and_profile_gate.sql
-- 1) A BVN may be reused across accounts up to an admin-configurable maximum.
-- 2) Members must complete their profile (name, phone, BVN submitted) before starting an investment.
-- Applied to the live project as migration "13_bvn_limit_and_profile_gate" (+ trigger added afterwards).

alter table public.member_kyc drop constraint if exists member_kyc_bvn_hash_key;
drop index if exists public.member_kyc_bvn_hash_key;
create index if not exists member_kyc_bvn_hash_idx on public.member_kyc(bvn_hash);

insert into public.system_settings(key, value) values ('max_accounts_per_bvn', '3'::jsonb)
on conflict (key) do nothing;

create or replace function public.max_accounts_per_bvn()
returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::int from public.system_settings where key = 'max_accounts_per_bvn'), 3)
$$;
revoke all on function public.max_accounts_per_bvn() from public, anon;
grant execute on function public.max_accounts_per_bvn() to authenticated, service_role;

create or replace function public.submit_bvn(p_bvn text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_bvn text := trim(coalesce(p_bvn, '')); v_key text; v_status text;
        v_hash bytea; v_max int; v_used int;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if v_bvn !~ '^[0-9]{11}$' then raise exception 'A BVN is exactly 11 digits'; end if;
  select status into v_status from public.member_kyc where member_id = v_user for update;
  if found and v_status <> 'rejected' then raise exception 'Your BVN has already been submitted'; end if;
  v_key := public.bvn_key();
  if v_key is null then raise exception 'BVN storage is not configured'; end if;
  v_hash := extensions.hmac(v_bvn, v_key, 'sha256');
  -- Serialise concurrent submissions of the same BVN so the limit cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended(encode(v_hash, 'hex'), 0));
  v_max := public.max_accounts_per_bvn();
  select count(*) into v_used from public.member_kyc
   where bvn_hash = v_hash and member_id <> v_user and status <> 'rejected';
  if v_used >= v_max then
    raise exception 'This BVN has reached the maximum number of accounts allowed. Check that you entered your own BVN, or contact support.';
  end if;
  insert into public.member_kyc(member_id, bvn_encrypted, bvn_hash, bvn_last4)
  values (v_user, extensions.pgp_sym_encrypt(v_bvn, v_key), v_hash, right(v_bvn, 4))
  on conflict (member_id) do update set
    bvn_encrypted = excluded.bvn_encrypted, bvn_hash = excluded.bvn_hash, bvn_last4 = excluded.bvn_last4,
    status = 'submitted', review_note = null, submitted_at = now(), reviewed_at = null, reviewed_by = null;
end; $$;

create or replace function public.admin_set_max_accounts_per_bvn(p_max int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_max is null or p_max < 1 or p_max > 20 then raise exception 'Enter a whole number from 1 to 20'; end if;
  insert into public.system_settings(key, value, updated_by)
  values ('max_accounts_per_bvn', to_jsonb(p_max), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end; $$;
revoke all on function public.admin_set_max_accounts_per_bvn(int) from public, anon;
grant execute on function public.admin_set_max_accounts_per_bvn(int) to authenticated;

-- How many (non-rejected) accounts share each member's BVN. Admin only.
create or replace function public.admin_bvn_share_counts()
returns table(member_id uuid, shared_count int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return query select k.member_id, (count(*) over (partition by k.bvn_hash))::int
               from public.member_kyc k where k.status <> 'rejected';
end; $$;
revoke all on function public.admin_bvn_share_counts() from public, anon;
grant execute on function public.admin_bvn_share_counts() to authenticated;

-- Profile completeness: full name, phone, and a BVN that has not been rejected.
create or replace function public.profile_complete(p_member uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join public.member_kyc k on k.member_id = p.id
    where p.id = p_member and char_length(trim(p.full_name)) >= 2 and p.phone is not null
      and k.status in ('submitted', 'verified'))
$$;
revoke all on function public.profile_complete(uuid) from public, anon, authenticated;

-- Enforced by a trigger (not inside create_savings_slot) so it survives any future rewrite of that function.
create or replace function public.trg_require_complete_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.profile_complete(new.member_id) then
    raise exception 'Complete your profile (full name, phone number and BVN) before starting an investment';
  end if;
  return new;
end; $$;
drop trigger if exists savings_slots_require_profile on public.savings_slots;
create trigger savings_slots_require_profile before insert on public.savings_slots
for each row execute function public.trg_require_complete_profile();
