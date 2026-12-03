-- Hifreety Savings | 01 | Core tables
-- All monetary amounts are integer kobo. Wallet balance is a transactional cache
-- maintained exclusively by the wallet-ledger trigger.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text unique,
  role public.app_role not null default 'member',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.profiles(id) on delete restrict,
  currency text not null default 'NGN' check (currency = 'NGN'),
  balance_kobo bigint not null default 0 check (balance_kobo >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.savings_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  weekly_amount_kobo bigint not null check (weekly_amount_kobo > 0),
  duration_weeks integer not null check (duration_weeks > 0),
  -- This is the fixed amount shown in the maturity terms. Its business meaning
  -- (total payout vs bonus on top of contributions) must be confirmed before payout automation.
  fixed_maturity_amount_kobo bigint not null check (fixed_maturity_amount_kobo >= 0),
  maturity_terms text not null default '',
  default_clearance_multiplier numeric(8,2) not null default 2 check (default_clearance_multiplier > 0),
  maturity_fee_kobo bigint not null default 0 check (maturity_fee_kobo >= 0),
  is_published boolean not null default false,
  display_order integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.savings_slots (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete restrict,
  package_id uuid references public.savings_packages(id) on delete set null,
  name text not null,
  -- Immutable terms snapshot: edits to the package do not change an existing slot.
  package_snapshot jsonb not null,
  weekly_amount_kobo bigint not null check (weekly_amount_kobo > 0),
  duration_weeks integer not null check (duration_weeks > 0),
  fixed_maturity_amount_kobo bigint not null check (fixed_maturity_amount_kobo >= 0),
  maturity_terms text not null default '',
  default_clearance_multiplier numeric(8,2) not null default 2 check (default_clearance_multiplier > 0),
  maturity_fee_kobo bigint not null default 0 check (maturity_fee_kobo >= 0),
  weeks_paid integer not null default 0 check (weeks_paid >= 0 and weeks_paid <= duration_weeks),
  missed_cycles integer not null default 0 check (missed_cycles >= 0),
  status public.slot_status not null default 'active',
  next_due_at timestamptz,
  matured_at timestamptz,
  cleared_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists savings_slots_due_idx on public.savings_slots(status,next_due_at) where status = 'active';
create index if not exists savings_slots_member_idx on public.savings_slots(member_id,created_at desc);

create table if not exists public.wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  member_id uuid not null references public.profiles(id) on delete restrict,
  kind public.wallet_entry_kind not null,
  direction public.entry_direction not null,
  amount_kobo bigint not null check (amount_kobo > 0),
  reference text not null unique,
  description text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists wallet_ledger_member_created_idx on public.wallet_ledger(member_id,created_at desc);
create index if not exists wallet_ledger_wallet_created_idx on public.wallet_ledger(wallet_id,created_at desc);

create table if not exists public.slot_ledger (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.savings_slots(id) on delete restrict,
  member_id uuid not null references public.profiles(id) on delete restrict,
  kind public.slot_entry_kind not null,
  amount_kobo bigint not null check (amount_kobo > 0),
  reference text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists slot_ledger_slot_created_idx on public.slot_ledger(slot_id,created_at);

create table if not exists public.paystack_customers (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.profiles(id) on delete restrict,
  customer_code text,
  dedicated_account_id text,
  account_name text,
  account_number text,
  bank_name text,
  status text not null default 'pending' check (status in ('pending','active','failed','disabled')),
  raw_response jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'paystack',
  provider_reference text not null,
  event_type text not null,
  payload jsonb not null,
  processed_at timestamptz,
  processing_error text,
  created_at timestamptz not null default now(),
  unique(provider,provider_reference,event_type)
);

create table if not exists public.withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete restrict,
  slot_id uuid not null references public.savings_slots(id) on delete restrict,
  amount_kobo bigint not null check (amount_kobo > 0),
  bank_code text,
  account_number text not null,
  account_name text,
  status text not null default 'pending' check (status in ('pending','approved','processing','paid','rejected','cancelled')),
  provider_reference text unique,
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_note text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists withdrawals_member_created_idx on public.withdrawal_requests(member_id,created_at desc);

create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.system_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Avoid accidental multiple payout requests for one slot.
create unique index if not exists one_open_withdrawal_per_slot
  on public.withdrawal_requests(slot_id)
  where status in ('pending','approved','processing','paid');
