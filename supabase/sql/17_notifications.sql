-- supabase/sql/14_notifications.sql
-- Applied to the live project as migration "14_notifications" (wording later aligned to lib/terms.ts).
-- Server-generated, persisted notifications delivered live via Supabase Realtime.
-- Every row is created by database triggers/jobs, so it works no matter which client or job caused the event.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null check (char_length(title) between 1 and 160),
  body text not null default '' check (char_length(body) <= 600),
  data jsonb not null default '{}'::jsonb,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists notifications_dedupe_idx on public.notifications(member_id, dedupe_key) where dedupe_key is not null;
create index if not exists notifications_member_created_idx on public.notifications(member_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications(member_id) where read_at is null;

alter table public.notifications enable row level security;
drop policy if exists notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications for select to authenticated
using (member_id = (select auth.uid()));
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

create or replace function public.fmt_naira(p_kobo bigint)
returns text language sql immutable set search_path = '' as $$
  select '₦' || case when p_kobo % 100 = 0 then to_char(p_kobo / 100, 'FM999,999,999,990')
                     else to_char(p_kobo / 100.0, 'FM999,999,999,990.00') end
$$;

-- Internal. A notification failure must never block a financial operation.
create or replace function public.notify(p_member uuid, p_kind text, p_title text, p_body text,
  p_data jsonb default '{}'::jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications(member_id, kind, title, body, data, dedupe_key)
  values (p_member, p_kind, left(p_title, 160), left(coalesce(p_body, ''), 600), coalesce(p_data, '{}'::jsonb), p_dedupe)
  on conflict (member_id, dedupe_key) where dedupe_key is not null do nothing;
exception when others then null;
end; $$;

create or replace function public.notify_admins(p_kind text, p_title text, p_body text,
  p_data jsonb default '{}'::jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.profiles where role in ('admin', 'super_admin') loop
    perform public.notify(r.id, p_kind, p_title, p_body, p_data, p_dedupe);
  end loop;
end; $$;
revoke all on function public.notify(uuid, text, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.notify_admins(text, text, text, jsonb, text) from public, anon, authenticated;

-- Member marks their own notifications read (all, or a list).
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.notifications set read_at = now()
   where member_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end; $$;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- Wallet money in / weekly deduction.
create or replace function public.trg_notify_wallet_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_slot text;
begin
  if new.kind = 'top_up' then
    perform public.notify(new.member_id, 'top_up', 'Wallet funded',
      public.fmt_naira(new.amount_kobo) || ' has been added to your wallet.',
      jsonb_build_object('view', 'wallet'), 'ledger:' || new.id);
  elsif new.kind = 'weekly_contribution' then
    select name into v_slot from public.savings_slots where id = nullif(new.metadata ->> 'slot_id', '')::uuid;
    perform public.notify(new.member_id, 'weekly_contribution', 'Weekly Thrift taken',
      public.fmt_naira(new.amount_kobo) || ' was taken from your wallet for ' || coalesce(v_slot, 'your savings slot') || '.',
      jsonb_build_object('view', 'savings'), 'ledger:' || new.id);
  end if;
  return new;
end; $$;
drop trigger if exists wallet_ledger_notify on public.wallet_ledger;
create trigger wallet_ledger_notify after insert on public.wallet_ledger
for each row execute function public.trg_notify_wallet_ledger();

-- Slot defaulted / matured.
create or replace function public.trg_notify_slot_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if new.status = 'defaulted' then
    perform public.notify(new.member_id, 'default', 'Weekly Thrift missed on ' || new.name,
      'We could not take ' || public.fmt_naira(new.weekly_amount_kobo) || ' because your wallet was short. Clear the default by paying double ('
      || public.fmt_naira(round(new.weekly_amount_kobo * new.default_clearance_multiplier)::bigint) || ') to continue.',
      jsonb_build_object('view', 'savings', 'slot_id', new.id), 'default:' || new.id || ':' || new.missed_cycles);
  elsif new.status = 'matured' then
    perform public.notify(new.member_id, 'matured', new.name || ' is now due',
      'Pay the Clearance Fee to unlock your Total Payout, then request your withdrawal.',
      jsonb_build_object('view', 'savings', 'slot_id', new.id), 'matured:' || new.id);
  end if;
  return new;
end; $$;
drop trigger if exists savings_slots_notify on public.savings_slots;
create trigger savings_slots_notify after insert or update of status on public.savings_slots
for each row execute function public.trg_notify_slot_status();

-- BVN review.
create or replace function public.trg_notify_kyc()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if new.status = 'submitted' then
    select coalesce(nullif(trim(full_name), ''), 'A member') into v_name from public.profiles where id = new.member_id;
    perform public.notify(new.member_id, 'bvn_received', 'BVN received',
      'Your BVN is awaiting review. You can already start an investment.', jsonb_build_object('view', 'profile'),
      'kyc-received:' || new.member_id || ':' || extract(epoch from new.submitted_at)::bigint);
    perform public.notify_admins('admin_bvn', 'BVN to review', v_name || ' submitted a BVN for review.',
      jsonb_build_object('admin', 'members'), 'kyc-admin:' || new.member_id || ':' || extract(epoch from new.submitted_at)::bigint);
  elsif new.status = 'verified' then
    perform public.notify(new.member_id, 'bvn_verified', 'BVN verified', 'Your BVN has been verified.',
      jsonb_build_object('view', 'profile'), 'kyc-verified:' || new.member_id || ':' || extract(epoch from coalesce(new.reviewed_at, now()))::bigint);
  elsif new.status = 'rejected' then
    perform public.notify(new.member_id, 'bvn_rejected', 'BVN rejected',
      coalesce(nullif(new.review_note, ''), 'Your BVN could not be verified.') || ' Please enter it again.',
      jsonb_build_object('view', 'profile'), 'kyc-rejected:' || new.member_id || ':' || extract(epoch from coalesce(new.reviewed_at, now()))::bigint);
  end if;
  return new;
end; $$;
drop trigger if exists member_kyc_notify on public.member_kyc;
create trigger member_kyc_notify after insert or update of status on public.member_kyc
for each row execute function public.trg_notify_kyc();

-- Funding account ready.
create or replace function public.trg_notify_dva()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    perform public.notify(new.member_id, 'dva_ready', 'Funding account ready',
      'You can now fund your wallet by bank transfer.', jsonb_build_object('view', 'wallet'), 'dva:' || new.member_id);
  end if;
  return new;
end; $$;
drop trigger if exists paystack_customers_notify on public.paystack_customers;
create trigger paystack_customers_notify after insert or update of status on public.paystack_customers
for each row execute function public.trg_notify_dva();

-- Welcome.
create or replace function public.trg_notify_welcome()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.notify(new.id, 'welcome', 'Welcome to Hifreety',
    'Add your phone number and BVN to start an investment. You can fund your wallet at any time.',
    jsonb_build_object('view', 'profile'), 'welcome');
  return new;
end; $$;
drop trigger if exists profiles_notify_welcome on public.profiles;
create trigger profiles_notify_welcome after insert on public.profiles
for each row execute function public.trg_notify_welcome();

-- Friday reminder for members whose wallet will not cover the Saturday deduction.
create or replace function public.run_deduction_reminders(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0; v_day text;
begin
  for r in
    select s.member_id, w.balance_kobo, sum(s.weekly_amount_kobo)::bigint as due, min(s.next_due_at) as due_at
    from public.savings_slots s join public.wallets w on w.member_id = s.member_id
    where s.status = 'active' and s.next_due_at > p_now and s.next_due_at <= p_now + interval '36 hours'
    group by s.member_id, w.balance_kobo
  loop
    if r.balance_kobo < r.due then
      v_day := trim(to_char(r.due_at at time zone 'Africa/Lagos', 'Day'));
      perform public.notify(r.member_id, 'low_balance', 'Top up your wallet',
        'Your wallet has ' || public.fmt_naira(r.balance_kobo) || ' but ' || public.fmt_naira(r.due)
        || ' will be taken at 12:00 am on ' || v_day || '. Fund your wallet to avoid a default.',
        jsonb_build_object('view', 'wallet'), 'low:' || r.member_id || ':' || to_char(r.due_at at time zone 'Africa/Lagos', 'YYYYMMDD'));
      n := n + 1;
    end if;
  end loop;
  return n;
end; $$;
revoke all on function public.run_deduction_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.run_deduction_reminders(timestamptz) to service_role;

-- Fridays 08:00 UTC = 09:00 Lagos (about 15 hours before the Saturday 00:00 deduction).
do $$
declare v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'hifreety-deduction-reminders';
  if v_job is not null then perform cron.unschedule(v_job); end if;
  perform cron.schedule('hifreety-deduction-reminders', '0 8 * * 5', $job$select public.run_deduction_reminders(now());$job$);
end $$;
