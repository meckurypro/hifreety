-- supabase/sql/29a_merch_enum_value.sql
-- Run BEFORE 29_activation_merch_suspension.sql (a new enum value cannot be used in the same transaction that adds it).
alter type public.wallet_entry_kind add value if not exists 'merch_purchase';
