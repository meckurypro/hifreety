-- Hifreety Savings | 03 | Row-level security
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.savings_packages enable row level security;
alter table public.savings_slots enable row level security;
alter table public.wallet_ledger enable row level security;
alter table public.slot_ledger enable row level security;
alter table public.paystack_customers enable row level security;
alter table public.payment_events enable row level security;
alter table public.withdrawal_requests enable row level security;
alter table public.admin_audit_log enable row level security;
alter table public.system_settings enable row level security;

-- Profiles: members can read/update their own non-privileged profile fields.
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin on public.profiles for select to authenticated
using (id = (select auth.uid()) or public.is_admin());
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()) and role = 'member');

-- Admins can view all wallets/ledgers. Members can view their own.
drop policy if exists wallets_read_own_or_admin on public.wallets;
create policy wallets_read_own_or_admin on public.wallets for select to authenticated
using (member_id = (select auth.uid()) or public.is_admin());
drop policy if exists wallet_ledger_read_own_or_admin on public.wallet_ledger;
create policy wallet_ledger_read_own_or_admin on public.wallet_ledger for select to authenticated
using (member_id = (select auth.uid()) or public.is_admin());

drop policy if exists packages_read_published_or_admin on public.savings_packages;
create policy packages_read_published_or_admin on public.savings_packages for select to authenticated
using (is_published or public.is_admin());
drop policy if exists packages_admin_insert on public.savings_packages;
create policy packages_admin_insert on public.savings_packages for insert to authenticated
with check (public.is_admin());
drop policy if exists packages_admin_update on public.savings_packages;
create policy packages_admin_update on public.savings_packages for update to authenticated
using (public.is_admin()) with check (public.is_admin());
drop policy if exists packages_admin_delete on public.savings_packages;
create policy packages_admin_delete on public.savings_packages for delete to authenticated
using (public.is_super_admin());

drop policy if exists slots_read_own_or_admin on public.savings_slots;
create policy slots_read_own_or_admin on public.savings_slots for select to authenticated
using (member_id = (select auth.uid()) or public.is_admin());
drop policy if exists slot_ledger_read_own_or_admin on public.slot_ledger;
create policy slot_ledger_read_own_or_admin on public.slot_ledger for select to authenticated
using (member_id = (select auth.uid()) or public.is_admin());

drop policy if exists paystack_customer_read_own_or_admin on public.paystack_customers;
create policy paystack_customer_read_own_or_admin on public.paystack_customers for select to authenticated
using (member_id = (select auth.uid()) or public.is_admin());
drop policy if exists withdrawals_read_own_or_admin on public.withdrawal_requests;
create policy withdrawals_read_own_or_admin on public.withdrawal_requests for select to authenticated
using (member_id = (select auth.uid()) or public.is_admin());
-- Withdrawal status changes are performed through an audited RPC, not direct table updates.
drop policy if exists audit_admin_read on public.admin_audit_log;
create policy audit_admin_read on public.admin_audit_log for select to authenticated
using (public.is_admin());
drop policy if exists settings_admin_read on public.system_settings;
create policy settings_admin_read on public.system_settings for select to authenticated
using (public.is_admin());
drop policy if exists settings_super_admin_write on public.system_settings;
create policy settings_super_admin_write on public.system_settings for all to authenticated
using (public.is_super_admin()) with check (public.is_super_admin());

-- Deliberately NO client INSERT/UPDATE/DELETE policies for wallet/slot ledgers,
-- wallets, savings slots, Paystack events, or profile roles. Money movement goes via RPC.
