-- Hifreety Savings | 08 | Grants and sanity checks
-- Supabase normally grants table access through default privileges; these are explicit safe grants.
grant usage on schema public to authenticated;
grant select on public.profiles, public.wallets, public.savings_packages, public.savings_slots,
  public.wallet_ledger, public.slot_ledger, public.paystack_customers, public.withdrawal_requests,
  public.system_settings to authenticated;
grant select on public.admin_audit_log to authenticated;
-- No direct grants on payment_events. Do not grant ledger writes to authenticated clients.
revoke insert, update, delete on public.wallets, public.wallet_ledger, public.slot_ledger,
  public.savings_slots, public.payment_events, public.paystack_customers from anon, authenticated;

-- Quick checks after running all files:
-- select table_name from information_schema.tables where table_schema='public' order by table_name;
-- select * from cron.job where jobname='hifreety-weekly-savings-deduction';
-- select routine_name, security_type from information_schema.routines
--  where specific_schema='public' and routine_name in
--  ('create_savings_slot','clear_savings_default','clear_savings_maturity','request_savings_withdrawal','run_weekly_savings_deductions');
