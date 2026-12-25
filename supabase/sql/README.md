# Hifreety Savings — Supabase SQL pack

Apply these files to a **fresh Supabase project** in numeric order using the Supabase SQL Editor or your migration workflow:

1. `00_extensions_and_types.sql` — extensions and enums.
2. `01_schema.sql` — tables, indexes and constraints.
3. `02_security_helpers.sql` — role-check helpers.
4. `03_rls_policies.sql` — member/admin row-level security.
5. `04_triggers.sql` — timestamps, auth-user provisioning, cached wallet balance, immutable ledgers.
6. `05_rpc_financial_operations.sql` — create slot, clear default, clear maturity, withdrawal request, verified Paystack credit RPC.
7. `06_paystack_and_admin_support.sql` — audit helper and Paystack integration requirements.
8. `07_weekly_deduction_and_cron.sql` — weekly job and Saturday midnight Lagos schedule.
9. `08_grants_and_post_install_checks.sql` — explicit grants and verification queries.
10. `09_hardening.sql` — first hardening pass.
11. `10_integrity_and_resilience.sql` — supersedes overlapping parts of 09 (single audit trigger, role guard, constraints), adds withdrawal cancel, no self-review, per-slot error isolation in the weekly run. Apply after 09.
10. `09_hardening.sql` — security/validation fixes found in review (idempotent; safe on an already-installed project). Fixes signup blocking via phone metadata, hides Paystack `raw_response` from members, audits package edits, makes the audit log immutable, adds input validation and tightens privileges.

## Important implementation notes

- Use integer **kobo** for all amounts.
- The browser must never write wallet balances or ledger entries.
- The Paystack webhook route must verify `x-paystack-signature` against the exact raw body using HMAC SHA512, then independently verify successful status, NGN currency, amount and reference with Paystack before calling `record_verified_paystack_topup` using the server-side service role.
- Never expose Supabase service-role or Paystack secret keys in browser code.
- The cron runs at `23:00 UTC Friday`, which corresponds to `00:00 Saturday Africa/Lagos`. Confirm the scheduler's timezone and inspect cron run history after installation.
- `run_weekly_savings_deductions` processes due slots in creation order. If a wallet cannot cover a slot, that slot defaults. Repeated runs do not double-charge the same due cycle because each successful cycle advances `next_due_at` and ledger references are unique.
- The current default-clearance interpretation is **2 × weekly amount total**, and it credits one missed contribution week. This is a provisional interpretation requiring business confirmation.
- The fixed maturity amount is stored and shown as package terms, but its meaning (total payout or bonus in addition to contributions) remains unconfirmed. Withdrawal RPC currently uses that configured amount as the requested payout; do not enable live disbursement until this is confirmed and legal/compliance review is complete.
- Slot creation takes the first weekly contribution immediately from the wallet. Confirm this matches the intended commercial rule.
- The schema deliberately avoids direct client writes to financial tables. Admin package changes use RLS; production admin UI should write an audit entry for every sensitive edit.

## Production cautions

This is a starting migration pack, not a substitute for security review, accounting review, integration tests or Nigerian regulatory/legal advice. Test on a non-production Supabase project first. The auth trigger assumes Supabase Auth is enabled. `pg_cron` availability depends on the Supabase project/plan and extension support. Review and test every function with representative members, multiple slots, duplicate webhooks, insufficient balances, retries and concurrent requests before collecting real funds.
12. `11_phone_bvn_avatar.sql` — normalized unique phone numbers, encrypted BVN (key in Supabase Vault), private `avatars` bucket. Apply last.
13. `12_fix_normalize_phone_execute_grant.sql` — grants EXECUTE on `normalize_phone` so profile saves no longer fail with "permission denied". Apply after 11.
14. `13_plan_terms_and_incentives.sql` — adds activation fee, cash bonus and incentives to packages and slots; Total Payout (`fixed_maturity_amount_kobo`) is now derived by trigger as weekly thrift x weeks + cash bonus; slot creation charges the activation fee; seeds the 6 Months and 1 Year plans. Apply after 12.
15. `14_plain_terms_and_trim.sql` — plain wording (Activation Fee, Weekly Thrift, Cash Bonus, Due, Clearance Fee, Incentives, Total Payout) and removes the unrequested incentive-delivery tracking added in 13. Apply after 13.
16. `15_payment_log_and_default_clearance.sql` — append-only `payment_log` (every webhook, admin verification, bad signature and failure, traceable by Paystack reference), `admin_payment_credit_status`, and default clearance refactored into one core used by `clear_savings_default` (one) and `clear_all_savings_defaults` (all, all-or-nothing). Apply after 14.
17. `16_bvn_limit_and_profile_gate.sql` — a BVN can be reused up to an admin-set maximum (`system_settings.max_accounts_per_bvn`, default 3, set in Admin → Settings); a trigger on `savings_slots` refuses new investments until the profile is complete (full name, phone, BVN submitted). The gate is a trigger on purpose: it survives any future rewrite of `create_savings_slot`. Apply after 15.
18. `17_notifications.sql` — persisted notifications written by database triggers (wallet funding, Weekly Thrift taken, default, due, BVN review, funding account ready, withdrawal and payout status), delivered live through Supabase Realtime, plus the Friday low-balance reminder job. Apply after 16.
19. `18_payout_accounts_and_transfers.sql` — saved payout accounts, withdrawals pay into a saved account, and the Paystack payout state functions. Replaces the old 4-argument `request_savings_withdrawal`. Apply after 17.

Note: on the live Hifreety project these three were applied as migrations named `13_bvn_limit_and_profile_gate`, `14_notifications` and `15_payout_accounts_and_transfers` (plus `16_profile_gate_trigger_and_investment_wording`) before the plan-terms packs were renumbered 13-15 in this folder. The repo files above are the final state; apply them in file-number order on a fresh project.
20. `19_referral_chain.sql` — investment chaining and referrals. Adds `profiles.referral_code` / `referred_by`, `savings_slots.parent_slot_id` / `chain_index` / `payout_kobo` / `bonus_awarded`; `slot_standing()`; `get_my_chain()`, `referral_code_valid()`; replaces `create_savings_slot` (chains each investment, max 50 per member, master of a referred member goes under the referrer's latest), `clear_savings_maturity` (now returns jsonb and decides the cash bonus at clearance) and `request_savings_withdrawal` (pays the locked-in `payout_kobo`, same signature and checks as 18); lets a referrer read their referrals' profile photos. Does not touch your notification, profile-gate or payout functions. Applied live as `referral_chain_and_bonus_gate`. Apply after 18.

21. `20_legal_info.sql` — business details for the Terms & Conditions and Help screen (entity, CAC number, address, support email/phone, regulatory status). `get_legal_info()` is readable by anyone (the public /terms page needs it); `admin_set_legal_info()` is admin-only and audited. Edited in Admin → Settings. Applied live as `legal_info`. Apply after 19.

22. `21_oldest_first_collection_and_wallet_expiry.sql` — (a) the Saturday run now collects each member's Weekly Thrift oldest investment first, in full or not at all; the first investment the wallet cannot cover in full, and every newer one due that Saturday, go into default (no skipping ahead to a cheaper newer one); (b) wallets with no funding and no payment (manual or automatic) for 90 days have their balance cleared by a daily job (`run_wallet_inactivity`, ledger kind `inactivity_expiry`, audited, 14-day in-app warning, setting `wallet_inactivity_days`); (c) `get_my_wallet_expiry()` for the Wallet screen. Applied live (4 December 2026) as migrations `21a_wallet_inactivity_enum_value` and `21b_oldest_first_collection_and_wallet_expiry` (the enum value is added in its own migration so it is committed before use). On a fresh project, apply the whole file after 20.

23. `22_announcements_and_email.sql` — Admin announcements. One audience (everyone / groups / people picked by name) feeds two channels: in-app notifications (written into `notifications`, live over Realtime) and bulk email. Email recipients are snapshotted per campaign (`announcement_recipients`, confirmed addresses only) and sent in batches by `/api/admin/email/send`, so a send is resumable and one bad address never blocks the rest. SMTP settings (`email_settings`) are entered by a super admin under Admin -> Announcements -> Email settings; the password is encrypted with a Vault key (`hifreety_smtp_key`) and is never returned to the browser. In this project `service_role` has no direct table access, so the server uses functions only (`email_settings_secret`, `email_campaign_get/next_batch/record`). Applied live 4 December 2026 as `22_announcements_and_email` and `22b_email_campaign_get`.

24. `25_paystack_service_functions_and_payout_ownership.sql` — server-only `svc_*` functions (service_role cannot read or write tables in this project), `payout_accounts.ownership_check` / `ownership_checked_at`, and `svc_profile_id_by_phone` for phone sign-in. Applied live 4 December 2026 as `25_paystack_service_functions_and_payout_ownership` and `25b_svc_profile_id_by_phone`. Apply after the foodie migrations (live 23/24).

25. `26_bvn_auto_verification.sql` — automatic BVN review: the submit notification no longer pings admins; `svc_kyc_auto_result()` (server only) verifies a still-submitted BVN after the Paystack name check, or notifies admins with the reason. Applied live 4 December 2026 as `26_bvn_auto_verification`. Apply after 25.

23. `27_chain_same_plan.sql` — a member's own chained investments must use the same plan (and so the same amount) as their first investment; the first investment of a referred member can be any plan. Replaces `create_savings_slot` only (otherwise identical to 19). Applied live as `chain_same_plan`. Note: live migrations 23/24 (`foodie`) are not in this folder yet. Apply after 26.

26. `23_foodie_enum_values.sql` — adds the `foodie_registration_fee` and `foodie_contribution` wallet ledger kinds. Run on its own, before 24 (a new enum value cannot be used in the transaction that adds it). Applied live as `23_foodie_enum_values`.

27. `24_foodie.sql` — Foodie: `foodie_packages` and `foodie_enrollments`, enrolment and missed-month payment functions, the daily collection job, reminders, notifications, the two launch packages, and Foodie payments counted as wallet activity for the 90-day rule. Applied live as `24_foodie` (+ `24b_foodie_members_can_read_joined_package`). On a fresh project apply 23 then 24 after 22; it does not depend on 25–27.

28. `28_feature_toggles.sql` — Admin -> Features: on/off switches for new sign-ups, new investments, Foodie enrolment and new withdrawal requests, stored as one jsonb row in `system_settings` (key `feature_flags`, everything defaults to ON, a missing key counts as ON). `get_feature_flags()` is readable by anyone (the sign-up page and landing page need it); `admin_set_feature()` is admin-only and audited. The sign-up gate lives in `handle_new_user` (so it holds for any client; accounts made from the Supabase dashboard are also refused while sign-ups are off); the other three are BEFORE INSERT triggers (`savings_slots`, `foodie_enrollments`, `withdrawal_requests`) so they survive any rewrite of the RPCs. Switching a feature off never stops work already under way: running investments and Foodie enrolments keep being collected, and existing withdrawal requests are still processed. Applied live 5 December 2026 as `28_feature_toggles`. Apply after 27.

29. `40a_foodie_referral_enum_value.sql` — adds the `foodie_referral_bonus` wallet ledger kind. Run on its own, before 40b. Applied live 19 December 2026 as `40a_foodie_referral_enum_value`.

30. `40b_foodie_slots_and_transfer_payments.sql` — Foodie v2: `foodie_slots`, `foodie_payment_claims` (receipts in the private `foodie-receipts` bucket), slot registration and savings payments by bank transfer with admin approval, package choice per slot, N2,000 wallet referral bonus, dynamic payment accounts and slot fee, transfer-aware monthly job and reminders, slot closing on delivery, wallet join (`foodie_enroll`) switched off, Easter N50,000 and N100,000 packages (all others disabled). Applied live 19 December 2026 as `40b_foodie_slots_and_transfer_payments`. The real bank accounts were then entered in Admin data (the file seeds placeholders). Apply after 39.

31. `41_pin_four_digits.sql` — the transaction PIN / app-lock PIN is now 4 digits (was 6): new `pin_is_weak`, `set_pin`, `svc_set_pin`, `verify_pin`; PINs set before the cut-off are cleared once and those members are notified to create a new one. Attempt limits are unchanged (5 wrong tries lock for 15 min, doubling, max 24 h). Applied live 19 December 2026 as `41_pin_four_digits`. App side: `PIN_LENGTH` and `isWeakPin` in `lib/security.ts`.

32. `42_google_sign_in.sql` — `claim_referral_code()`: lets a brand-new Google sign-up keep the invite code it arrived with (first hour, once, before any contribution or Foodie slot). Additive only. Applied live as `42_google_sign_in`. Apply after 41.

33. `43_any_day_funding_wording.sql` — wording only: the low-balance reminder and plan terms say money can be added on any day and the week's thrift is collected at system maintenance. Applied live as `43_any_day_funding_wording`. Apply after 42.

34. `44_public_plans.sql` — `get_public_plans()`: lets visitors read published plan and Foodie prices (no member data, no bank accounts, no drafts). Additive only. Applied live 24 December 2026 as `44_public_plans`. Apply after 43.

35. `45_easter_delivery_march.sql` — both Easter Foodie packages are shared in March 2027 (was April; Easter is 28 March). A package's delivery month may now equal its last saving month, but not come before it. Joining Easter late now closes on 1 March 2027. Applied live 24 December 2026 as `45_easter_delivery_march`. Apply after 44.

36. `46_activation_fee_then_two_weeks.sql` — the first contribution takes only the Activation Fee (week 0); weeks 1 and 2 are then paid together within 48 hours. Patches `create_savings_slot` in place; later contributions are unchanged. Applied live 24 December 2026 as `46_activation_fee_then_two_weeks`. Apply after 45.

37. `47_incentives_not_named.sql` — the 1 Year Plan incentive is "Non-cash appreciation", no longer "Foodstuff", because the item is not fixed. Applied live 24 December 2026.

38. `48_many_slots_at_once.sql` — `create_savings_slots(package, name, count)` starts up to 50 contributions in one go; the activation advance and reversal cover all of them; cancelled contributions free their chain number; Clearance Fee is 3,000 on both plans; Christmas Foodie is published.

39. `49_no_orphans_in_the_chain.sql` — an invited friend's first contribution always ends up under a live contribution of the inviter, even if the friend starts first or the inviter's activation was reversed; no invitation loops; cancelled contributions are left out of the chain screen. Applied live 25 December 2026. Apply after 48.

40. `50_friend_stays_last_in_the_chain.sql` — when a member opens another contribution, invited friends move under it, so they are always last in the chain; they stay where a bonus was already awarded. Applied live 25 December 2026. Apply after 49.

41. `51_cleared_slot_is_never_a_parent.sql` — nothing new goes under a cleared contribution; the next one starts a fresh chain with no parent. Applied live 25 December 2026. Apply after 50.

42. `52_foodie_dates_and_merch_before_first_clearance.sql` — Easter Foodie saves October to February, Christmas Foodie January to October; T-shirt and cap cost 7,000 and one must be bought before a member's first clearance. Applied live 25 December 2026. Apply after 51.

43. `53_christmas_foodie_late_join.sql` — Christmas Foodie can be joined late, like Easter. Applied live 25 December 2026. Apply after 52.
