-- Hifreety Savings | 04 | Triggers and automatic provisioning

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
drop trigger if exists wallets_set_updated_at on public.wallets;
create trigger wallets_set_updated_at before update on public.wallets
for each row execute function public.set_updated_at();
drop trigger if exists packages_set_updated_at on public.savings_packages;
create trigger packages_set_updated_at before update on public.savings_packages
for each row execute function public.set_updated_at();
drop trigger if exists slots_set_updated_at on public.savings_slots;
create trigger slots_set_updated_at before update on public.savings_slots
for each row execute function public.set_updated_at();
drop trigger if exists paystack_customers_set_updated_at on public.paystack_customers;
create trigger paystack_customers_set_updated_at before update on public.paystack_customers
for each row execute function public.set_updated_at();
drop trigger if exists withdrawals_set_updated_at on public.withdrawal_requests;
create trigger withdrawals_set_updated_at before update on public.withdrawal_requests
for each row execute function public.set_updated_at();

-- Create profile + empty wallet after Supabase Auth signup.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, full_name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name',''),
    nullif(new.raw_user_meta_data ->> 'phone','')
  ) on conflict (id) do nothing;
  insert into public.wallets(member_id) values (new.id) on conflict (member_id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Update wallet cached balance when ledger row is inserted. Lock wallet to serialize writes.
create or replace function public.apply_wallet_ledger_balance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_balance bigint;
begin
  select balance_kobo into v_balance from public.wallets where id = new.wallet_id for update;
  if not found then raise exception 'Wallet not found'; end if;
  if new.direction = 'debit' and v_balance < new.amount_kobo then
    raise exception 'Insufficient wallet balance';
  end if;
  update public.wallets
  set balance_kobo = case when new.direction = 'credit'
      then balance_kobo + new.amount_kobo else balance_kobo - new.amount_kobo end
  where id = new.wallet_id;
  return new;
end; $$;
drop trigger if exists wallet_ledger_apply_balance on public.wallet_ledger;
create trigger wallet_ledger_apply_balance before insert on public.wallet_ledger
for each row execute function public.apply_wallet_ledger_balance();

-- Financial ledgers are append-only. Correct with compensating entries, never edits/deletes.
create or replace function public.prevent_ledger_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Financial ledger rows are immutable; post a reversal instead'; end; $$;
drop trigger if exists wallet_ledger_immutable on public.wallet_ledger;
create trigger wallet_ledger_immutable before update or delete on public.wallet_ledger
for each row execute function public.prevent_ledger_mutation();
drop trigger if exists slot_ledger_immutable on public.slot_ledger;
create trigger slot_ledger_immutable before update or delete on public.slot_ledger
for each row execute function public.prevent_ledger_mutation();
