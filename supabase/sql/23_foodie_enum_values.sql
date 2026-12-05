-- Hifreety | 23 | Foodie: new wallet ledger kinds. Run this FIRST and on its own (a new enum value cannot be
-- used in the same transaction that adds it). Safe to re-run.
alter type public.wallet_entry_kind add value if not exists 'foodie_registration_fee';
alter type public.wallet_entry_kind add value if not exists 'foodie_contribution';
