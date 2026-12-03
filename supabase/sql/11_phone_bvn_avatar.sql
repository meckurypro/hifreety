-- Hifreety Savings | 11 | Unique normalized phone, encrypted BVN, profile photos (idempotent; apply after 10)
-- Applied live as migrations: phone_unique_normalized_and_avatar, member_kyc_bvn_encrypted

-- 1. Canonical phone: +<country code><number>. Nigerian local 0XXXXXXXXXX becomes +234XXXXXXXXXX.
create or replace function public.normalize_phone(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare s text := regexp_replace(coalesce(p, ''), '[\s\-().]', '', 'g');
begin
  if s = '' then return null; end if;
  if s ~ '^0[0-9]{10}$' then return '+234' || substr(s, 2); end if;
  if s ~ '^234[0-9]{10}$' then return '+' || s; end if;
  if s ~ '^\+2340[0-9]{10}$' then return '+234' || substr(s, 6); end if;
  if s ~ '^\+[0-9]{10,15}$' then return s; end if;
  raise exception 'Enter a valid phone number, for example 08012345678';
end; $$;

update public.profiles set phone = public.normalize_phone(phone) where phone is not null;
alter table public.profiles drop constraint if exists profiles_phone_fmt;
alter table public.profiles drop constraint if exists profiles_phone_format;
alter table public.profiles add constraint profiles_phone_fmt check (phone is null or phone ~ '^\+[0-9]{10,15}$');

create or replace function public.profiles_normalize_phone()
returns trigger language plpgsql set search_path = '' as $$
begin new.phone := public.normalize_phone(new.phone); return new; end; $$;
drop trigger if exists profiles_normalize_phone on public.profiles;
create trigger profiles_normalize_phone before insert or update of phone on public.profiles
for each row execute function public.profiles_normalize_phone();
-- profiles.phone is already UNIQUE (01_schema.sql); normalization makes 0803..., +234803... and 234803... collide.

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text; v_phone text;
begin
  v_name := left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120);
  v_phone := public.normalize_phone(new.raw_user_meta_data ->> 'phone');
  if v_phone is not null and exists (select 1 from public.profiles where phone = v_phone) then
    raise exception 'This phone number is already registered';
  end if;
  insert into public.profiles(id, full_name, phone) values (new.id, v_name, v_phone)
  on conflict (id) do nothing;
  insert into public.wallets(member_id) values (new.id) on conflict (member_id) do nothing;
  return new;
end; $$;

create or replace function public.phone_in_use(p_phone text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  begin v := public.normalize_phone(p_phone); exception when others then return false; end;
  return v is not null and exists (select 1 from public.profiles where phone = v);
end; $$;
revoke all on function public.phone_in_use(text) from public;
grant execute on function public.phone_in_use(text) to anon, authenticated;

-- 2. Profile photo: private bucket, one folder per member
alter table public.profiles add column if not exists avatar_path text;
alter table public.profiles drop constraint if exists profiles_avatar_path_owner;
alter table public.profiles add constraint profiles_avatar_path_owner
  check (avatar_path is null or (avatar_path like id::text || '/%' and char_length(avatar_path) <= 200));
grant update (full_name, phone, avatar_path) on public.profiles to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists avatars_select on storage.objects;
create policy avatars_select on storage.objects for select to authenticated
using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));
drop policy if exists avatars_insert on storage.objects;
create policy avatars_insert on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects for delete to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 3. BVN: encrypted with a Vault key; the encrypted value and hash are never selectable by clients
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'hifreety_bvn_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'hifreety_bvn_key', 'Encrypts BVNs and keys the duplicate-BVN index');
  end if;
end $$;
create or replace function public.bvn_key()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'hifreety_bvn_key' $$;
revoke all on function public.bvn_key() from public, anon, authenticated;

create table if not exists public.member_kyc (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  bvn_encrypted bytea not null,
  bvn_hash bytea not null unique,
  bvn_last4 text not null check (bvn_last4 ~ '^[0-9]{4}$'),
  status text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  review_note text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null
);
create index if not exists member_kyc_reviewed_by_idx on public.member_kyc(reviewed_by);
alter table public.member_kyc enable row level security;
drop policy if exists member_kyc_read on public.member_kyc;
create policy member_kyc_read on public.member_kyc for select to authenticated
using (member_id = (select auth.uid()) or public.is_admin());
revoke all on public.member_kyc from anon, authenticated;
grant select (member_id, bvn_last4, status, review_note, submitted_at, reviewed_at) on public.member_kyc to authenticated;

create or replace function public.submit_bvn(p_bvn text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_bvn text := trim(coalesce(p_bvn, '')); v_key text; v_status text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if v_bvn !~ '^[0-9]{11}$' then raise exception 'A BVN is exactly 11 digits'; end if;
  select status into v_status from public.member_kyc where member_id = v_user for update;
  if found and v_status <> 'rejected' then raise exception 'Your BVN has already been submitted'; end if;
  v_key := public.bvn_key();
  if v_key is null then raise exception 'BVN storage is not configured'; end if;
  begin
    insert into public.member_kyc(member_id, bvn_encrypted, bvn_hash, bvn_last4)
    values (v_user, extensions.pgp_sym_encrypt(v_bvn, v_key), extensions.hmac(v_bvn, v_key, 'sha256'), right(v_bvn, 4))
    on conflict (member_id) do update set
      bvn_encrypted = excluded.bvn_encrypted, bvn_hash = excluded.bvn_hash, bvn_last4 = excluded.bvn_last4,
      status = 'submitted', review_note = null, submitted_at = now(), reviewed_at = null, reviewed_by = null;
  exception when unique_violation then
    raise exception 'This BVN is already linked to another account';
  end;
end; $$;
revoke all on function public.submit_bvn(text) from public, anon;
grant execute on function public.submit_bvn(text) to authenticated;

create or replace function public.admin_set_bvn_status(p_member_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_member_id = auth.uid() then raise exception 'You cannot review your own BVN'; end if;
  if p_status not in ('verified','rejected') then raise exception 'Invalid status'; end if;
  if p_status = 'rejected' and nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'A reason is required when rejecting'; end if;
  select status into v_old from public.member_kyc where member_id = p_member_id for update;
  if not found then raise exception 'No BVN submitted by this member'; end if;
  update public.member_kyc set status = p_status, review_note = nullif(trim(p_note), ''),
    reviewed_at = now(), reviewed_by = auth.uid() where member_id = p_member_id;
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'bvn_status_changed', 'member', p_member_id, jsonb_build_object('from', v_old, 'to', p_status, 'note', p_note));
end; $$;
revoke all on function public.admin_set_bvn_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_bvn_status(uuid, text, text) to authenticated;

create or replace function public.admin_reveal_bvn(p_member_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_enc bytea;
begin
  if not public.is_super_admin() then raise exception 'Super admin access required'; end if;
  select bvn_encrypted into v_enc from public.member_kyc where member_id = p_member_id;
  if not found then raise exception 'No BVN submitted by this member'; end if;
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'bvn_revealed', 'member', p_member_id, '{}'::jsonb);
  return extensions.pgp_sym_decrypt(v_enc, public.bvn_key());
end; $$;
revoke all on function public.admin_reveal_bvn(uuid) from public, anon;
grant execute on function public.admin_reveal_bvn(uuid) to authenticated;
