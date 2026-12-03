-- Hifreety Savings | 00 | Extensions and enums
-- Run against a fresh Supabase project, in numerical order.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

do $$ begin
  create type public.app_role as enum ('member','admin','super_admin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.slot_status as enum ('active','defaulted','matured','cleared','cancelled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.wallet_entry_kind as enum ('top_up','slot_opening_contribution','weekly_contribution','default_clearance','maturity_fee','withdrawal_reservation','withdrawal_reversal','admin_adjustment','reversal');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.entry_direction as enum ('credit','debit');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.slot_entry_kind as enum ('contribution','default_clearance','maturity_fee','maturity_release','reversal');
exception when duplicate_object then null; end $$;
