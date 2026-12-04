-- Hifreety | 22 | Admin announcements (in-app notifications) and bulk email.
-- Apply after 21. Idempotent.
--
-- DESIGN
--  * One audience definition for both channels, resolved on the server: jsonb
--      { "all": bool, "segments": ["in_default", ...], "member_ids": ["uuid", ...] }
--    The result is the UNION of everyone picked. "all" and segments only ever reach members
--    (role = 'member'); people picked by name can be anyone.
--  * In-app announcements are written straight into `notifications` (so they arrive live over
--    Realtime like every other notification), one row per member, de-duplicated per announcement.
--  * Email: a campaign snapshots its recipients (confirmed email addresses only) into
--    `announcement_recipients`; the server sends them in small batches and records each result, so a
--    long send is resumable and a failure for one address never blocks the rest.
--  * SMTP settings live in `email_settings`. The password is encrypted with a Vault key (same
--    pattern as the BVN) and is NEVER returned to the browser: admins see only "password saved".
--    Only a super admin can change the settings; any admin can send.

-- ------------------------------------------------------------------ tables
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('notification', 'email')),
  title text not null check (char_length(title) between 1 and 200),
  body text not null check (char_length(body) between 1 and 20000),
  audience jsonb not null,
  view text,
  recipient_count integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  status text not null default 'done' check (status in ('sending', 'done')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists announcements_created_idx on public.announcements(created_at desc);
create index if not exists announcements_created_by_idx on public.announcements(created_by);

create table if not exists public.announcement_recipients (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  email text not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  error text,
  claimed_at timestamptz,
  sent_at timestamptz,
  primary key (announcement_id, member_id)
);
create index if not exists announcement_recipients_member_idx on public.announcement_recipients(member_id);
create index if not exists announcement_recipients_todo_idx on public.announcement_recipients(announcement_id, status);

create table if not exists public.email_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  host text not null default '',
  port integer not null default 587 check (port between 1 and 65535),
  secure boolean not null default false,       -- true = implicit TLS (port 465); false = STARTTLS (587)
  username text not null default '',
  password_enc bytea,
  from_name text not null default 'Hifreety',
  from_email text not null default '',
  reply_to text not null default '',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists email_settings_updated_by_idx on public.email_settings(updated_by);

alter table public.announcements enable row level security;
alter table public.announcement_recipients enable row level security;
alter table public.email_settings enable row level security;
drop policy if exists announcements_admin_read on public.announcements;
create policy announcements_admin_read on public.announcements for select to authenticated
using (public.is_admin());
revoke all on public.announcements, public.announcement_recipients, public.email_settings from anon, authenticated;
grant select on public.announcements to authenticated;
-- announcement_recipients and email_settings: no client access at all (service role / definer functions only).

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'hifreety_smtp_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'hifreety_smtp_key', 'Encrypts the SMTP password');
  end if;
end $$;
create or replace function public.smtp_key()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'hifreety_smtp_key' $$;
revoke all on function public.smtp_key() from public, anon, authenticated;

-- ------------------------------------------------------------------ audience
create or replace function public.resolve_audience(p_audience jsonb)
returns table(member_id uuid) language plpgsql stable security definer set search_path = '' as $$
declare
  v_all boolean := coalesce((p_audience ->> 'all')::boolean, false);
  v_seg text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p_audience -> 'segments', '[]'::jsonb))), '{}');
  v_ids uuid[] := coalesce(array(select (jsonb_array_elements_text(coalesce(p_audience -> 'member_ids', '[]'::jsonb)))::uuid), '{}');
  v_ok text[] := array['active_investment','no_investment','in_default','due','cleared','wallet_funded','wallet_empty','profile_incomplete','bvn_pending','new_7d','wallet_inactive_60d'];
  s text;
begin
  foreach s in array v_seg loop
    if not (s = any(v_ok)) then raise exception 'Unknown audience group: %', s; end if;
  end loop;
  if coalesce(array_length(v_ids, 1), 0) > 5000 then raise exception 'Too many people selected by name (limit 5000)'; end if;
  return query
  select p.id from public.profiles p
  where p.id = any(v_ids)
     or (p.role = 'member' and (v_all
       or ('active_investment' = any(v_seg) and exists (select 1 from public.savings_slots x where x.member_id = p.id and x.status = 'active'))
       or ('no_investment' = any(v_seg) and not exists (select 1 from public.savings_slots x where x.member_id = p.id))
       or ('in_default' = any(v_seg) and exists (select 1 from public.savings_slots x where x.member_id = p.id and x.status = 'defaulted'))
       or ('due' = any(v_seg) and exists (select 1 from public.savings_slots x where x.member_id = p.id and x.status = 'matured'))
       or ('cleared' = any(v_seg) and exists (select 1 from public.savings_slots x where x.member_id = p.id and x.status = 'cleared'))
       or ('wallet_funded' = any(v_seg) and exists (select 1 from public.wallets w where w.member_id = p.id and w.balance_kobo > 0))
       or ('wallet_empty' = any(v_seg) and exists (select 1 from public.wallets w where w.member_id = p.id and w.balance_kobo = 0))
       or ('profile_incomplete' = any(v_seg) and (coalesce(trim(p.full_name), '') = '' or p.phone is null
            or not exists (select 1 from public.member_kyc k where k.member_id = p.id and k.status <> 'rejected')))
       or ('bvn_pending' = any(v_seg) and exists (select 1 from public.member_kyc k where k.member_id = p.id and k.status = 'submitted'))
       or ('new_7d' = any(v_seg) and p.created_at > now() - interval '7 days')
       or ('wallet_inactive_60d' = any(v_seg) and coalesce(public.wallet_last_activity(p.id), p.created_at) < now() - interval '60 days')
     ));
end; $$;
revoke all on function public.resolve_audience(jsonb) from public, anon, authenticated;
grant execute on function public.resolve_audience(jsonb) to service_role;

-- Counts for the picker: one number per group, plus everyone.
create or replace function public.admin_segment_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s text; v jsonb := '{}'::jsonb;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  v := jsonb_build_object('all', (select count(*) from public.resolve_audience('{"all":true}'::jsonb)));
  foreach s in array array['active_investment','no_investment','in_default','due','cleared','wallet_funded','wallet_empty','profile_incomplete','bvn_pending','new_7d','wallet_inactive_60d'] loop
    v := v || jsonb_build_object(s, (select count(*) from public.resolve_audience(jsonb_build_object('segments', jsonb_build_array(s)))));
  end loop;
  return v;
end; $$;
revoke all on function public.admin_segment_counts() from public, anon;
grant execute on function public.admin_segment_counts() to authenticated;

-- How many people an audience reaches, and how many of them can get an email.
create or replace function public.admin_audience_count(p_audience jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.resolve_audience(p_audience)),
    'with_email', (select count(*) from public.resolve_audience(p_audience) r
                    join auth.users u on u.id = r.member_id
                    where u.email is not null and u.email_confirmed_at is not null));
end; $$;
revoke all on function public.admin_audience_count(jsonb) from public, anon;
grant execute on function public.admin_audience_count(jsonb) to authenticated;

-- Find people by name, phone or email.
create or replace function public.admin_search_members(p_q text, p_limit integer default 20)
returns table(id uuid, full_name text, phone text, email text, role text)
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := trim(coalesce(p_q, '')); v_like text;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if char_length(v_q) < 2 then return; end if;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
  select p.id, p.full_name, p.phone, u.email::text, p.role::text
  from public.profiles p join auth.users u on u.id = p.id
  where p.full_name ilike v_like or coalesce(p.phone, '') ilike v_like or coalesce(u.email, '') ilike v_like
  order by p.full_name
  limit greatest(1, least(coalesce(p_limit, 20), 50));
end; $$;
revoke all on function public.admin_search_members(text, integer) from public, anon;
grant execute on function public.admin_search_members(text, integer) to authenticated;

-- ------------------------------------------------------------------ in-app announcement
create or replace function public.admin_send_announcement(p_title text, p_body text, p_audience jsonb, p_view text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_title text := trim(coalesce(p_title, '')); v_body text := trim(coalesce(p_body, '')); v_view text := nullif(trim(coalesce(p_view, '')), '');
        v_id uuid; v_n integer;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if char_length(v_title) not between 1 and 160 then raise exception 'The title must be 1 to 160 characters'; end if;
  if char_length(v_body) not between 1 and 600 then raise exception 'The message must be 1 to 600 characters'; end if;
  if v_view is not null and v_view not in ('home','savings','wallet','activity','packages','terms','chain') then raise exception 'Unknown screen'; end if;
  insert into public.announcements(kind, title, body, audience, view, created_by)
  values ('notification', v_title, v_body, coalesce(p_audience, '{}'::jsonb), v_view, auth.uid()) returning id into v_id;
  insert into public.notifications(member_id, kind, title, body, data, dedupe_key)
  select r.member_id, 'announcement', v_title, v_body,
         jsonb_build_object('announcement_id', v_id) || case when v_view is null then '{}'::jsonb else jsonb_build_object('view', v_view) end,
         'announce:' || v_id
  from public.resolve_audience(p_audience) r
  on conflict (member_id, dedupe_key) where dedupe_key is not null do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'No one matches this audience'; end if;
  update public.announcements set recipient_count = v_n, sent_count = v_n where id = v_id;
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'announcement_sent', 'announcement', v_id, jsonb_build_object('kind', 'notification', 'recipients', v_n, 'title', v_title));
  return jsonb_build_object('id', v_id, 'recipients', v_n);
end; $$;
revoke all on function public.admin_send_announcement(text, text, jsonb, text) from public, anon;
grant execute on function public.admin_send_announcement(text, text, jsonb, text) to authenticated;

-- ------------------------------------------------------------------ email campaign
create or replace function public.admin_create_email_campaign(p_subject text, p_body text, p_audience jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sub text := trim(coalesce(p_subject, '')); v_body text := trim(coalesce(p_body, '')); v_id uuid; v_n integer; v_cfg public.email_settings%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_cfg from public.email_settings where id;
  if not found or not v_cfg.enabled or v_cfg.host = '' or v_cfg.from_email = '' then
    raise exception 'Email is not set up yet. A super admin must save and enable the email settings first';
  end if;
  if char_length(v_sub) not between 1 and 200 then raise exception 'The subject must be 1 to 200 characters'; end if;
  if char_length(v_body) not between 1 and 20000 then raise exception 'The message must be 1 to 20,000 characters'; end if;
  insert into public.announcements(kind, title, body, audience, created_by, status)
  values ('email', v_sub, v_body, coalesce(p_audience, '{}'::jsonb), auth.uid(), 'sending') returning id into v_id;
  insert into public.announcement_recipients(announcement_id, member_id, email)
  select v_id, r.member_id, lower(u.email)
  from public.resolve_audience(p_audience) r join auth.users u on u.id = r.member_id
  where u.email is not null and u.email_confirmed_at is not null;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'No one in this audience has a confirmed email address'; end if;
  update public.announcements set recipient_count = v_n where id = v_id;
  insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'announcement_sent', 'announcement', v_id, jsonb_build_object('kind', 'email', 'recipients', v_n, 'subject', v_sub));
  return jsonb_build_object('id', v_id, 'recipients', v_n);
end; $$;
revoke all on function public.admin_create_email_campaign(text, text, jsonb) from public, anon;
grant execute on function public.admin_create_email_campaign(text, text, jsonb) to authenticated;

create or replace function public.admin_retry_failed_emails(p_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  update public.announcement_recipients set status = 'pending', error = null, claimed_at = null
   where announcement_id = p_id and status = 'failed';
  get diagnostics v_n = row_count;
  update public.announcements set status = 'sending', failed_count = 0 where id = p_id and v_n > 0;
  return v_n;
end; $$;
revoke all on function public.admin_retry_failed_emails(uuid) from public, anon;
grant execute on function public.admin_retry_failed_emails(uuid) to authenticated;

-- Server only: claim the next batch (rows stuck in 'sending' for 5 minutes are reclaimed).
create or replace function public.email_campaign_next_batch(p_id uuid, p_limit integer default 25)
returns table(member_id uuid, email text, full_name text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with pick as (
    select r.member_id as mid from public.announcement_recipients r
    where r.announcement_id = p_id
      and (r.status = 'pending' or (r.status = 'sending' and r.claimed_at < now() - interval '5 minutes'))
    order by r.member_id
    limit greatest(1, least(coalesce(p_limit, 25), 100))
    for update skip locked),
  upd as (
    update public.announcement_recipients r set status = 'sending', claimed_at = now()
    from pick where r.announcement_id = p_id and r.member_id = pick.mid
    returning r.member_id as mid, r.email as em)
  select upd.mid, upd.em, coalesce(p.full_name, '')::text from upd left join public.profiles p on p.id = upd.mid;
end; $$;
revoke all on function public.email_campaign_next_batch(uuid, integer) from public, anon, authenticated;
grant execute on function public.email_campaign_next_batch(uuid, integer) to service_role;

create or replace function public.email_campaign_record(p_id uuid, p_results jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sent integer; v_failed integer; v_left integer;
begin
  update public.announcement_recipients r
     set status = case when (x ->> 'ok')::boolean then 'sent' else 'failed' end,
         error = case when (x ->> 'ok')::boolean then null else left(coalesce(x ->> 'error', 'Unknown error'), 300) end,
         sent_at = case when (x ->> 'ok')::boolean then now() else null end
    from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) x
   where r.announcement_id = p_id and r.member_id = (x ->> 'member_id')::uuid and r.status = 'sending';
  select count(*) filter (where status = 'sent'), count(*) filter (where status = 'failed'), count(*) filter (where status in ('pending', 'sending'))
    into v_sent, v_failed, v_left from public.announcement_recipients where announcement_id = p_id;
  update public.announcements set sent_count = v_sent, failed_count = v_failed,
         status = case when v_left = 0 then 'done' else 'sending' end where id = p_id;
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'remaining', v_left);
end; $$;
revoke all on function public.email_campaign_record(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.email_campaign_record(uuid, jsonb) to service_role;

-- Failures of one campaign, for the admin to read.
create or replace function public.admin_email_failures(p_id uuid)
returns table(email text, error text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return query select r.email, coalesce(r.error, '') from public.announcement_recipients r
   where r.announcement_id = p_id and r.status = 'failed' order by r.email limit 100;
end; $$;
revoke all on function public.admin_email_failures(uuid) from public, anon;
grant execute on function public.admin_email_failures(uuid) to authenticated;

-- ------------------------------------------------------------------ SMTP settings
create or replace function public.admin_get_email_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.email_settings%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into s from public.email_settings where id;
  if not found then
    return jsonb_build_object('configured', false, 'enabled', false, 'host', '', 'port', 587, 'secure', false, 'username', '',
      'has_password', false, 'from_name', 'Hifreety', 'from_email', '', 'reply_to', '');
  end if;
  return jsonb_build_object('configured', s.host <> '' and s.from_email <> '', 'enabled', s.enabled, 'host', s.host, 'port', s.port, 'secure', s.secure,
    'username', s.username, 'has_password', s.password_enc is not null, 'from_name', s.from_name, 'from_email', s.from_email,
    'reply_to', s.reply_to, 'updated_at', s.updated_at);
end; $$;
revoke all on function public.admin_get_email_settings() from public, anon;
grant execute on function public.admin_get_email_settings() to authenticated;

-- p_password: null or empty keeps the saved password. It is never returned.
create or replace function public.admin_set_email_settings(p_enabled boolean, p_host text, p_port integer, p_secure boolean, p_username text,
  p_password text, p_from_name text, p_from_email text, p_reply_to text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_host text := lower(trim(coalesce(p_host, ''))); v_from text := lower(trim(coalesce(p_from_email, ''))); v_reply text := lower(trim(coalesce(p_reply_to, '')));
        v_user text := trim(coalesce(p_username, '')); v_key text; v_old bytea; v_enc bytea;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can change the email settings'; end if;
  if v_host <> '' and v_host !~ '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$' then raise exception 'Enter the SMTP server name only, for example smtp.example.com'; end if;
  if p_port is null or p_port not between 1 and 65535 then raise exception 'Enter a valid port (587 or 465 are the usual ones)'; end if;
  if v_from <> '' and v_from !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid From email address'; end if;
  if v_reply <> '' and v_reply !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid Reply-to email address'; end if;
  if char_length(coalesce(p_from_name, '')) > 80 or char_length(v_user) > 200 then raise exception 'A value is too long'; end if;
  select password_enc into v_old from public.email_settings where id;
  v_enc := v_old;
  if nullif(p_password, '') is not null then
    v_key := public.smtp_key();
    if v_key is null then raise exception 'Secure storage is not configured'; end if;
    v_enc := extensions.pgp_sym_encrypt(p_password, v_key);
  end if;
  if v_user = '' then v_enc := null; end if;                              -- no login = no password kept
  if coalesce(p_enabled, false) and (v_host = '' or v_from = '') then raise exception 'Add the SMTP server and the From address before turning email on'; end if;
  if coalesce(p_enabled, false) and v_user <> '' and v_enc is null then raise exception 'Add the SMTP password before turning email on'; end if;
  insert into public.email_settings(id, enabled, host, port, secure, username, password_enc, from_name, from_email, reply_to, updated_by, updated_at)
  values (true, coalesce(p_enabled, false), v_host, p_port, coalesce(p_secure, false), v_user, v_enc,
          coalesce(nullif(trim(p_from_name), ''), 'Hifreety'), v_from, v_reply, auth.uid(), now())
  on conflict (id) do update set enabled = excluded.enabled, host = excluded.host, port = excluded.port, secure = excluded.secure,
    username = excluded.username, password_enc = excluded.password_enc, from_name = excluded.from_name, from_email = excluded.from_email,
    reply_to = excluded.reply_to, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into public.admin_audit_log(admin_id, action, target_type, details)
  values (auth.uid(), 'email_settings_changed', 'email_settings',
    jsonb_build_object('host', v_host, 'port', p_port, 'enabled', coalesce(p_enabled, false), 'from_email', v_from, 'password_changed', nullif(p_password, '') is not null));
end; $$;
revoke all on function public.admin_set_email_settings(boolean, text, integer, boolean, text, text, text, text, text) from public, anon;
grant execute on function public.admin_set_email_settings(boolean, text, integer, boolean, text, text, text, text, text) to authenticated;

-- Server only: the full settings including the decrypted password.
create or replace function public.email_settings_secret()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.email_settings%rowtype;
begin
  select * into s from public.email_settings where id;
  if not found then return null; end if;
  return jsonb_build_object('enabled', s.enabled, 'host', s.host, 'port', s.port, 'secure', s.secure, 'username', s.username,
    'password', case when s.password_enc is null then null else extensions.pgp_sym_decrypt(s.password_enc, public.smtp_key()) end,
    'from_name', s.from_name, 'from_email', s.from_email, 'reply_to', s.reply_to);
end; $$;
revoke all on function public.email_settings_secret() from public, anon, authenticated;
grant execute on function public.email_settings_secret() to service_role;

-- Server only: the campaign's content. (service_role has no direct table access in this project; it uses functions.)
create or replace function public.email_campaign_get(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(a) from (select id, kind, title, body from public.announcements where id = p_id and kind = 'email') a;
$$;
revoke all on function public.email_campaign_get(uuid) from public, anon, authenticated;
grant execute on function public.email_campaign_get(uuid) to service_role;
