-- supabase/sql/40a_foodie_referral_enum_value.sql
-- Adds the wallet ledger kind used when a Foodie referral bonus is paid into the referrer's wallet.
-- Run on its own, before 40b (a new enum value cannot be used in the transaction that adds it).
alter type public.wallet_entry_kind add value if not exists 'foodie_referral_bonus';
