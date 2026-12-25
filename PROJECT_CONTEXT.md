# Hifreety Savings — project context and build handoff

Last updated: 3 December 2026  
Project status: Iteration 1 starter scaffold; UI prototype and initial database schema only.

## 1. Product scope

Build a website for **Hifreety's savings business only**. This is not the general Hifreety Empowerment Foundation corporate website. Do not add Health, Tourism, Food & Hospitality, general resources, or unrelated corporate marketing sections unless the client later asks for them.

The product is a member savings platform. Members register, fund an internal wallet, create one or more savings slots, make scheduled weekly contributions from their wallet, resolve defaults, reach maturity, pay a maturity-clearance fee, and request withdrawal of the matured savings amount.

## 2. Confirmed technology direction

- Frontend: TypeScript, React, Next.js (App Router).
- Hosting: Vercel.
- Backend/database/auth: Supabase (Postgres + Supabase Auth + RLS; Edge Functions or server-side Next.js routes where appropriate).
- Payment collection: Paystack.
- Currency: Nigerian naira (NGN). Store monetary amounts as integer kobo, not floating-point naira.
- UX: responsive and mobile-first; many members are likely to use Android phones.
- Visual direction for this first pass: premium, restrained financial product; midnight navy, warm white/soft grey, teal for positive/active states, amber for attention, muted red for defaults; DM Sans/Manrope in this scaffold.

## 3. Confirmed member workflow

1. Member signs up and logs in.
2. Member has a wallet.
3. Member funds the wallet by bank transfer through a Paystack dedicated virtual account (DVA) assigned to that member, subject to Paystack account/product eligibility and approval.
4. Member may fund the wallet with any amount (admin-configurable limits may be introduced later). Funds remain in the wallet until used for a savings contribution, fee, or withdrawal.
5. Member creates one or more savings slots. A slot represents an individual savings plan.
6. Member chooses/accepts a package and pays for its weekly savings from the wallet.
7. Every Saturday at 00:00 Africa/Lagos time, the system attempts to deduct each active slot's weekly amount from the member wallet.
8. If there is not enough wallet balance for a due slot, that slot becomes defaulted/flagged.
9. To clear a default, member pays an amount equal to **two times the weekly amount**. The original instruction described “double the weekly amount”; it has not been clarified whether this total amount includes the missed contribution or is a separate penalty. Current prototype labels it as the total default-clearance amount of 2× weekly amount. Confirm this before production.
10. A defaulted slot cannot be cleared at maturity until its default status is resolved.
11. When the slot completes its configured term, it becomes matured.
12. Member clears the matured slot. The system deducts an additional token/fee configured by admin.
13. After maturity clearance, the member can withdraw the bulk savings.

Members can hold multiple independent slots. The scheduled process must evaluate each slot independently.

## 4. Maturity arrangement — confirmed

The client/user has confirmed: **maturity arrangement is fixed; the admin inputs the terms, and those terms are dynamic and displayed on the UI.**

Interpretation for implementation:
- Admin configures each package's fixed maturity amount/benefit and associated terms.
- The public/member UI renders the currently published package terms from the database; do not hard-code package values in frontend code.
- When a member creates a slot, snapshot the exact package terms into that slot. Later admin edits must not silently change existing slots.
- The initial schema has `fixed_maturity_amount_kobo`, `maturity_fee_kobo`, and `package_snapshot` for this reason.
- Clarify whether fixed maturity amount means total amount paid out (inclusive of contributions) or a fixed bonus/benefit added to contributions. Current schema/UI treats it as the fixed total maturity amount/target, but this is a provisional interpretation.
- Clarify what happens if the sum of actual contributions differs from the configured fixed maturity amount because of defaults, refunds, adjustments, or package edits.

## 5. Admin-configurable settings expected

At minimum:
- Package name and description.
- Weekly contribution amount.
- Number of contribution weeks / term duration.
- Fixed maturity amount/benefit and member-facing explanation.
- Default clearance multiplier (initial intended value: 2× weekly amount).
- Maturity clearance token/fee.
- Package publication/availability state.

Likely later settings:
- Wallet funding minimum/maximum, withdrawal minimum/maximum.
- Grace period or payment cutoff (not yet specified).
- Whether slots can be paused, cancelled, or transferred.
- Member verification/KYC requirements.
- Withdrawal processing rules and fees.
- Admin roles, limits and approval requirements.

Existing slots must preserve their original terms in a snapshot.

## 6. Wallet and accounting requirements

- Wallet is an internal platform ledger, not a bank deposit account. Do not describe it as a regulated bank account.
- Wallet balance should be derived from an append-only ledger or maintained transactionally from the ledger. Never let the browser directly update a balance.
- Every credit/debit must have a unique reference and idempotency protection.
- Corrections should be reversal/adjustment ledger entries; do not edit or delete historical financial ledger rows.
- Use integer kobo for all amounts.
- Wallet top-up is credited only after a valid Paystack webhook is received and verified server-side. A browser redirect/success screen is not proof of payment.
- Verify Paystack webhook signature and process provider references idempotently.
- Keep Paystack secret keys and Supabase service-role key on the server only.
- Consider separate wallet ledger and slot ledger to make each slot's contribution history auditable.

## 7. Scheduled weekly deduction

- Business timezone: Africa/Lagos.
- Intended run: Saturday at 00:00 local time. Lagos is UTC+1; if Supabase Cron is operating in UTC, this corresponds to Friday 23:00 UTC. Confirm the actual scheduler timezone and test daylight/time configuration before go-live.
- Use Supabase Cron/pg_cron or a securely invoked Edge Function. Avoid relying on a browser or an untrusted client schedule.
- Process due slots transactionally and idempotently. Re-running a cycle must never double-deduct.
- For every active due slot: lock relevant wallet/slot rows, check balance, debit weekly amount and increment paid weeks if sufficient; otherwise mark only that slot defaulted according to agreed rules.
- A member with multiple slots may have sufficient funds for some slots and insufficient funds for others. Define deterministic ordering (e.g. slot creation time) or ask member to set priority; not yet decided.
- After the configured number of successful contribution weeks, mark slot matured. Decide whether a defaulted week extends the end date or the plan still matures on the original calendar date; not yet decided.

## 8. Paystack integration notes

- Intended funding experience: dedicated virtual bank account per member (Paystack Dedicated Virtual Accounts), where available and approved for Hifreety's business category.
- Need to verify eligibility, required KYC/BVN/customer fields, fees, settlement behavior and live-mode approval with Paystack before committing to DVA as the only funding route.
- Handle DVA assignment success/failure and successful transfer/payment webhooks. Confirm event names and current Paystack documentation during implementation.
- A successful, verified webhook should create one wallet credit ledger entry keyed by Paystack reference. Duplicate webhooks must not duplicate the credit.
- Withdrawal method is not confirmed. Possible approaches include admin-reviewed manual bank transfers or Paystack Transfers after appropriate approval and eligibility. Do not implement automatic transfers until payout workflow, fees, account verification and approval rules are agreed.

## 9. Defaults and maturity clearance — unresolved details

Current working interpretation:
- Default clear amount = 2 × weekly contribution, total.
- Maturity clearance fee = admin-configured fixed fee/token, charged when member clears a matured slot.
- Defaulted slots cannot be matured-cleared until all defaults are resolved.

Must clarify:
- Is the 2× amount inclusive of the missed instalment or is it missed instalment + 2× penalty?
- Can a member clear several missed weeks in one payment? Is it 2× per missed week?
- Does a defaulted slot remain defaulted after one missed week, and can it be resolved immediately?
- Is there a maximum default period, suspension, cancellation or forfeiture rule?
- Does default extend the savings duration or does it reduce the final payout?
- Can the maturity fee be paid from wallet only, or from the slot payout?

Do not invent punitive charges or forfeiture rules. Surface all rules before a member commits.

## 10. Withdrawal workflow — unresolved

User said member can withdraw the bulk savings after maturity clearance. The actual payout workflow is not yet defined:
- member submits withdrawal request with verified bank details;
- admin approves/rejects;
- payment is executed manually or through Paystack Transfer;
- successful payout is reconciled and ledgered.

Need decide whether full or partial withdrawal is allowed, processing SLA, fees, account-name matching, approvals and dispute handling. Do not mark a withdrawal paid until verified payout evidence exists.

## 11. Legal, regulatory and operational caution

This product handles member funds and savings-like arrangements. Before live collection, Hifreety should obtain Nigerian legal/compliance advice on the exact structure, disclosures, custody/settlement, consumer protection, KYC/AML, licensing/registration, and whether any fixed maturity benefit or pooled return creates regulated financial/investment activity. CAC registration or a website alone is not financial-services authorisation. Do not market wallet balances as bank deposits or promise guaranteed investment returns without an approved legal basis.

## 12. UI already scaffolded in this repository

- Member overview dashboard.
- Wallet balance card and funding modal (demo only).
- Savings slot list with contribution progress and default alert.
- Create-slot modal (demo only; production should use admin-published packages rather than member-entered arbitrary terms).
- Wallet & funding page placeholder.
- Transactions and notifications placeholders.
- Admin preview explaining planned admin modules.
- Responsive sidebar/navigation and mobile layout.

All amounts and sample transactions in the UI are illustrative demo data, not real Hifreety records. Current displayed date/sample due dates are placeholders and should become dynamic.

## 13. Database scaffold

`supabase/schema.sql` contains initial tables for:
- profiles and roles;
- wallets and append-only wallet ledger;
- admin-managed savings packages;
- savings slots with immutable package snapshots;
- per-slot ledger;
- Paystack customer/DVA mapping and webhook event records;
- withdrawal requests;
- admin audit logs.

RLS is enabled and member read-own policies are included for core records. Production still needs secure admin policies, role checking, triggers/provisioning, transactional RPCs, functions and tests. Financial writes are intentionally not exposed to clients.

## 14. Suggested implementation sequence

1. Confirm unresolved financial rules in sections 4, 7, 9 and 10.
2. Build Supabase Auth, profile provisioning, role checks and secure RLS.
3. Build admin console for packages and configurable terms.
4. Build member package selection and slot creation with immutable terms snapshot.
5. Implement wallet ledger and Paystack test-mode DVA/webhook flow.
6. Implement atomic weekly deduction job and default state transitions with idempotency.
7. Implement default clearance payment/debit and audit trail.
8. Implement maturity calculation, maturity fee clearance and withdrawal requests.
9. Implement admin reports, reconciliation, notifications, logs and exports.
10. Security review, legal/compliance review, integration tests, load tests and staged launch.

## 15. Non-negotiable engineering rules

- No money movement from client-side code.
- No client-side wallet balance writes.
- No unverified payment credit.
- No duplicate credit/debit when webhooks/jobs retry.
- No mutation of historical ledger entries.
- No silent retroactive package-term changes for existing slots.
- No admin action without role authorization and audit logging.
- No exposure of service-role or Paystack secret keys in client bundles.
- Test all monetary calculations in kobo and use database transactions/row locks.
- Every member-facing financial term must be visible before slot creation/acceptance.

## 16. Immediate next questions for the next iteration

1. Does the configured fixed maturity amount represent the total payout (including contributions), or a bonus added on top of contributions?
2. For default clearance, is the total payment exactly 2× the weekly amount, or the missed instalment plus a 2× penalty?
3. If a member misses a week, does the slot term extend by one week, or does it still mature on the original schedule?
4. Should members submit withdrawal requests for admin approval, or should the platform pay automatically through a transfer provider?
5. What is the legal/business meaning of the wallet funds and fixed maturity amount, and has the proposed model been reviewed for Nigerian regulatory requirements?

---

This file is the current source of truth for the product requirements as understood from the client discussion. Update it whenever the user confirms a decision or changes scope. If a later conversation conflicts with this document, the latest explicit user instruction takes precedence and this file should be updated.

## 17. Supabase SQL implementation pack (added 3 December 2026)

The `supabase/sql/` directory now contains independently organized SQL scripts. Apply in order using `supabase/sql/README.md`:
- `00_extensions_and_types.sql`
- `01_schema.sql`
- `02_security_helpers.sql`
- `03_rls_policies.sql`
- `04_triggers.sql`
- `05_rpc_financial_operations.sql`
- `06_paystack_and_admin_support.sql`
- `07_weekly_deduction_and_cron.sql`
- `08_grants_and_post_install_checks.sql`

Implementation decisions currently encoded (all provisional where noted):
- Auth signup provisions a profile and an empty wallet.
- Wallet balances are cached from an append-only wallet ledger; the insert trigger applies each debit/credit transactionally.
- Members cannot directly write wallet balances, wallet ledger, slot ledger, slots, or Paystack events.
- Creating a slot charges the first weekly contribution immediately; subsequent automatic deductions run every Saturday at 00:00 Africa/Lagos.
- Due slots are processed in creation order for a member. A slot with insufficient wallet funds becomes defaulted.
- Default clearance currently charges 2x weekly amount total and counts one missed week as paid. Confirm this commercial interpretation.
- Fixed maturity amount is snapshotted and shown in terms, but its payout meaning is not confirmed. Withdrawal request currently uses this amount as the requested payout; do not enable actual payout until confirmed.
- Maturity clearance charges the snapshotted admin-configured fee from the wallet.
- Withdrawal status changes use an audited admin RPC; the request is not considered paid until a transaction reference is supplied and verified operationally.
- Paystack webhook signature and payment verification must happen in the server route before the service-role-only top-up RPC is called.

The SQL pack is a first implementation draft. It has not been executed against the client's Supabase project or independently penetration-tested. Run on a disposable Supabase project first, inspect the cron timezone/run history, and test concurrency, duplicate webhooks, ledger immutability and all failure paths before production.

## Vocabulary and plan figures (December 2026)

Member-facing words live in `lib/terms.ts`: Activation Fee (registration), Weekly Thrift, Cash Bonus, Due (maturity), Clearance Fee, Incentives, Total Payout. Say "investment", not "savings", in the UI. Figures are never hard-coded: they come from `savings_packages`.

- Total Payout = weekly thrift x weeks + cash bonus, computed by a database trigger (`derive_package_payout`), so it can never disagree with its parts.
- 6 Months Plan: 25 weeks, thrift 2,600, activation 3,500, clearance 3,000, cash bonus 35,000, Total Payout 100,000. No incentives.
- 1 Year Plan: 50 weeks, thrift 1,800, activation 3,500, clearance 3,000, cash bonus 50,000, incentives (never name the item publicly: it is not fixed). Stored as a draft: 50 x 1,800 + 50,000 = 140,000, but the brief said 150,000. Confirm which figure is wrong before publishing.
- Opening an investment debits the activation fee and the first weekly thrift together.

## Payment trace, default clearing, payout notice (4 December 2026)

- **Default rule confirmed by the owner:** a default is cleared by paying double the missed Weekly Thrift (2x total, counts as that week paid). This resolves the open question in section 9. Members can clear defaults one at a time or all at once (`clear_all_savings_defaults`, all-or-nothing, needs the full total in the wallet).
- **Payout notice:** wherever a member clears an investment or requests a withdrawal, the UI states money is expected in their bank within 7 working days even though Paystack processes automatically. Text lives in `lib/terms.ts` (`PAYOUT_NOTICE`, `PAYOUT_DAYS`).
- **Payment traceability:** every Paystack signal is written to the append-only `payment_log` (SQL 15) by `lib/payments.ts`: received, credited, duplicate, unmatched, ignored, verify_failed, error, bad_signature. A wallet credit is always `wallet_ledger.reference = 'paystack:<reference>'` (unique), so "was it credited?" has one answer. Members see the reference on top-ups under Activity. Admin console > Payments shows the log, flags problems, verifies one reference, and scans the last 3 days of Paystack transfers to credit any that were missed (`/api/admin/payments/reconcile`, admin only, idempotent).

## Payouts, BVN limit, profile gate, notifications (4 December 2026)

- **Money flow is one-way.** Bank to wallet (Paystack virtual account) to app payments. Payouts go from the app straight to the member's bank account through Paystack Transfers and never touch the wallet. `request_savings_withdrawal` does not write to `wallet_ledger`.
- **Payout accounts** (`payout_accounts`, More → Payout accounts). Member picks a bank and types the 10-digit number; the server asks Paystack to resolve the name (`/api/payout/resolve`); the member confirms; `/api/payout/accounts` re-resolves (never trusts the client), registers a Paystack transfer recipient and saves it. Up to 5 per member. `name_matches_profile` is stored and shown to admins. At withdrawal the member can pick any saved account or add a different one on the spot.
- **Listing a member's accounts from their BVN is NOT built.** Paystack has no endpoint for it. It needs a separate provider (Dojah returns only masked numbers, which cannot be paid; QoreID, Prembly and Lendsqr return full numbers but require the customer's consent by SMS OTP and paid API keys). The `source` column on `payout_accounts` already allows `bvn_listed` for when a provider is chosen.
- **Sending a payout** (Admin → Withdrawals, approved requests): `/api/admin/payout` moves the request to `processing` with a fresh reference `hf-wd-<id>-<attempt>`, calls Paystack `POST /transfer`, and the `transfer.success|failed|reversed` webhook (re-verified with Paystack) settles it. Failure returns the request to `approved` with the reason so it can be retried. Events for an older attempt are ignored. A network failure leaves it in `processing`; use "Check status" and never resend blindly. Paystack setup needed: enable the three `transfer.*` events on the webhook, add balance, and turn off transfer OTP (or approve each in the dashboard). Check whether your Paystack account requires IP whitelisting for transfers: Vercel's outbound IPs are not fixed.
- **BVN reuse limit.** One BVN may be used on up to `max_accounts_per_bvn` accounts (default 3, admin-editable, 1 to 20). Rejected BVNs do not count. Lowering it does not touch existing accounts. Admin → Members shows how many accounts share a BVN.
- **Profile gate.** No investment can start until full name, phone and a non-rejected BVN exist. Enforced in the database (trigger on `savings_slots`) and mirrored in the UI. Funding the wallet is always allowed.
- **Notifications** are server-generated rows in `notifications` (RLS: own rows only), pushed live over Realtime, marked read through `mark_notifications_read`. Admins receive new BVN, new withdrawal and failed payout notices. Not built: email or push notifications (they need a provider).

## Investment chain, referrals and the cash bonus (December 2026)

- **Good standing** (per investment): not in default AND more than 50% of its weeks paid. Computed by `slot_standing()`; the UI never recomputes it.
- **Chain**: each member's investments are chained in order (`chain_index` 1..50: the master plus up to 49 child investments). Each new one gets `parent_slot_id` = the member's latest.
- **Referral**: every profile has a `referral_code`; the link is `/login?ref=CODE` (the field also accepts typing the code). A referred member's master investment becomes a child of the referrer's latest investment at that moment. If the referrer has no live investment (none yet, or activation reversed), it is adopted by the referrer's latest one as soon as they open one (SQL 49), so no referral stays an orphan. Friends are always last (owner, 25 December 2026, SQL 50): when the referrer opens slot 4, it goes under slot 3 and the friend moves from slot 3 to slot 4. Slot 3's bonus then depends on slot 4, so the New contribution screen warns first. A friend stays under a slot that was cleared with the bonus, so one friend cannot earn it twice. A cleared slot never becomes a parent (SQL 51): if the latest slot is cleared, the next one has no parent and starts a fresh chain; only a member's very first slot can go under a referrer; existing members cannot use an invite code. Referral loops are refused; cancelled investments are left out of `get_my_chain`.
- **Cash bonus**: decided when `clear_savings_maturity` runs. If at least one child investment (own next investment or a referral's) is in good standing at that moment, `payout_kobo` = Total Payout; otherwise it is weekly thrift x weeks (total thrift only). `bonus_awarded` and `payout_kobo` are stored and withdrawals pay `payout_kobo`.
- **T-shirt or cap (owner, 25 December 2026, SQL 52)**: every member buys one (₦7,000 either item, once) before their **first clearance**, on any plan; collected at the office. `clear_savings_maturity` refuses without it, unless nothing is on sale. Prices: Admin -> Settings.
- The clearance confirmation warns the member before they forfeit the bonus; they can wait and clear later.
- Status colours: Active green, Due amber, Cleared blue, Default red (`globals.css`, `s-*` classes on slot cards).
- Assumptions to confirm with the business: "without default" means not currently in default (a cleared default counts as clean); incentives are treated as part of the reward that needs a child in good standing (no incentive tracking is built).

## Terms & Conditions (4 December 2026)

- **Where**: text lives in `lib/legal.ts` (`SECTIONS`, `SUMMARY`, `TERMS_VERSION`, `LEGAL`). Rendered by `components/TermsDocument.tsx` on the public page `/terms` (allowed without a session in `middleware.ts`) and in the app under More → Terms & conditions (this one also shows every published plan's live figures). Linked from Plans & rules and the create-investment modal.
- **Consent**: sign-up has a required checkbox; `terms_version` and `terms_accepted_at` are saved in the user's auth metadata (no database change). Not enforced for accounts created before this change.
- **No figures in the text.** Rules only. Fees, weeks, bonus and payout come from `savings_packages`. When a rule in the database functions changes, update `lib/legal.ts` and bump `TERMS_VERSION`.
- **Business details are dynamic**: entity name, CAC number, address, support email/phone and a one-sentence regulatory status are edited in Admin → Settings → Business details (SQL 20: `get_legal_info()` public read, `admin_set_legal_info()` admin-only and audited). They appear in the Terms and on the Help screen. Empty values are left out. Still to be filled in by the owner.
- **Rules written as business decisions that the owner has not yet explicitly confirmed** (each marked `CONFIRM` in `lib/legal.ts`): Activation Fee not refunded; no other charge for a default; no early withdrawal or cancellation; incentives follow the same condition as the Cash Bonus; funded-by-mistake handling; death/next-of-kin handling; Lagos courts. Also not built: a maximum default period, and any suspension or termination fee (deliberately not invented).

- **Owner decisions recorded (4 December 2026)**: (1) No maximum default period. A defaulted investment waits; plans are counted in *paid* weeks, not calendar weeks, so a 50-week plan does not end after 50 calendar weeks. While an investment is in default the Saturday deduction is paused for that investment (only `active` investments are charged); it is not charged for the missed Saturdays. (2) Referrals are a marketing tool; Hifreety invests in agriculture. The Terms say so, state that no commission is paid for referrals, and still disclose plainly that the Cash Bonus depends on a child investment being in good standing at clearance.


## Collection order, manual payments, wallet inactivity, branding (4 December 2026)

- **Brand**: the product is "Hifreety Empowerment" (was "Hifreety Investments") in the sidebar, page titles, PWA manifest, share text and logo alt text.
- **Only Weekly Thrift is automatic** (Saturday cron). Activation Fee, default clearing, Clearance Fee are always paid manually by the member in the app. Unchanged in code, now stated in the Terms and Plans & rules.
- **Oldest first, whole slots only** (SQL 21, `run_weekly_savings_deductions`; mirrored by `lib/forecast.ts`): per member, due investments are collected in the order opened. Never a part payment. The first investment the wallet cannot cover in full, and every newer one due in that run, are left uncollected and go into default. Assumption to confirm: a cheaper newer investment is NOT collected after an older dearer one failed (strict reading of "oldest first, leaving the newest").
- **(REMOVED in SQL 29 — the 90-day wallet inactivity rule no longer exists; the job, functions and all wording are gone.)** Former rule (SQL 21): activity = wallet funding, or any payment out of the wallet (manual or automatic). Admin adjustments, reversals and the expiry entry do not count. After 90 days the whole balance is cleared by an append-only debit (`inactivity_expiry`), audited, with a notification; 14 days earlier the member is warned. A wallet never used counts from creation. Daily cron `hifreety-wallet-inactivity` (00:30 UTC). Limit is `system_settings.wallet_inactivity_days` (default 90); the wording constant is `WALLET_INACTIVITY_DAYS` in `lib/terms.ts` and must match.
- **Terms**: `lib/legal.ts` updated (summary, sections 4, 5, 6, 7, 8, 13), `TERMS_VERSION` 2026-12-04-3. Section 1.6 promises 14 days' notice for significant changes: before real members join, the rules above are in place from day one; for any later change, give that notice. Owner confirmed (4 Dec 2026): only test accounts exist so far, strict oldest-first (no skipping ahead) stays.
- **Profile photo**: members see their own photo on Profile (large, tap to view full size), in the top bar and in the sidebar. If the signed link fails, the file is downloaded directly as a fallback.
- **UI**: sidebar text and icons reduced and the chrome refined (appended block at the end of `globals.css`). Main-window text sizes deliberately untouched.

- **Terms 2026-12-04-4**: Section 7 corrected after the oldest-first change (a default can also hit newer investments due the same Saturday, not only the one that could not be covered); Section 16 mentions notices and announcements. Announcements support a `view` of `terms`, so a future change to the Terms can be announced with a link straight to the Terms screen.

- **Announcements and email (SQL 22, Admin -> Announcements)**: tabs Notification / Email / History / Email settings. Audience = union of "everyone", groups (active investment, no investment, in default, due, cleared, wallet funded/empty, profile incomplete, BVN awaiting review, joined in 7 days, wallet inactive 60+ days) and people found by name/phone/email. Groups only ever reach `member` role; people picked by name can be anyone. Notifications: title max 160, message max 600, optional "open screen" (home, savings, wallet, activity, packages, chain, terms; the member app routes the tap). Email: plain text, `{{name}}` = first name, https links clickable, HTML is escaped; sent through nodemailer (`lib/email.ts`) from the SMTP settings in the database. Any admin can send; only a super admin can change the SMTP settings. Every send and every settings change is in the audit log. No unsubscribe link yet: fine for service notices, add one before any marketing email.
- **Upstream merge (4 Dec 2026)**: the owner's Terms 2026-12-04-4 edit was merged untouched (`lib/legal.ts`). Live database checked: no migrations or edge functions beyond ours.

## Funding account, payout-account BVN check, server-only DB access (4 December 2026)

- **Found and fixed: `service_role` has no table access on the live database** (only `payment_log` select/insert and EXECUTE on listed functions). Routes that used `db.from(<table>)` with the service client were being denied: DVA setup (read `profiles`/`paystack_customers`), the `dedicatedaccount.assign.*` webhook, `processCharge` (member lookup, so a real transfer would have been logged "unmatched"), payout-account saving, admin reconcile, and phone sign-in. SQL 25 adds narrow `svc_*` functions (service_role only; browser roles cannot execute them) and every one of those routes now calls them. **Rule for new server code: never `db.from(<table>)` with the service client; add a `svc_*` function.** Admin routes may read with the admin's own session (RLS).
- **Funding account (`/api/paystack/dva`)**: creates/reuses the Paystack customer, records the customer-code mapping *before* requesting the account, requests a dedicated account (`PAYSTACK_PREFERRED_BANK`, default `titan-paystack`), is idempotent (active/pending reused), and when pending it asks Paystack for the account so a missed webhook self-heals. Webhook also records `customeridentification.success|failed`.
- **Payout-account ownership check (`/api/payout/accounts`)**: Paystack resolves the account name; the member's stored BVN (decrypted server-side by `svc_member_bvn`, never logged or returned) is checked against the account with Paystack's `POST /bvn/match` (falls back to legacy `GET /bank/match_bvn` only if the new route is absent). Result: `matched` saves as `ownership_check = 'bvn_matched'`; `mismatch` rejects; Paystack/network failure rejects with "try again" (nothing assumed); if the check is **not enabled** for the Paystack account/mode, an account is accepted only when the bank-resolved name matches the profile name and is stored as `name_only` (never reported as BVN-verified). Accounts saved before this are `unchecked`. No third-party provider added; BVN collection, storage, review and the per-BVN limit are untouched.
- **Not verified here** (needs a Paystack key/dashboard): that BVN match is enabled and billable on the account, its exact response shape (code reads `data.account_number === true`, `is_blacklisted`), and that Titan DVAs are approved for this business category. Paystack test mode usually cannot run BVN match, so expect `name_only` there.

- **Automatic BVN review (SQL 26, `/api/kyc/verify`)**: after a member submits a BVN the app calls the route; the server decrypts the BVN (`svc_member_bvn`), resolves it with Paystack (`GET /bank/resolve_bvn/:bvn`) and, when the name on the BVN matches the profile name (`namesMatch`), sets it `verified` through `svc_kyc_auto_result` (audited as `bvn_auto_verified`, member gets "BVN verified"). A mismatch, an unreachable Paystack, or BVN lookup not enabled on the Paystack account never auto-rejects: the BVN stays `submitted` and admins get "BVN to review" with the reason. Admins are no longer notified for every submission. Admin → Members has "Check automatically" (re-runs the check for a waiting BVN) next to the manual Verify/Reject. The response carries only a status; BVN and Paystack identity data stay on the server. Phone number is not required to match (BVN phones are often old). Needs Paystack BVN resolution enabled (it may be paid per call); until then everything falls back to manual review.

## Chained investments use the master's plan (4 December 2026)

- A member's **own** chained (child) investments must use the same plan, hence the same amount, as their first (master) investment. Enforced in `create_savings_slot` (SQL 27) and in the New investment screen, which then offers only that plan.
- A **cross-account** child (the first investment of someone the member referred) can be any plan. That person's own later investments then repeat *their* first plan.
- Rule changed, so `TERMS_VERSION` is now `2026-12-04-5` and Section 8 ("The chain") states it.
- Edge case: the rule compares plans (`package_id`), not frozen amounts. If an admin edits a plan's figures, later chained investments on that plan take the new figures. If a member's plan is unpublished, they cannot add chained investments until it is published again.

## Foodie (4 December 2026)

Members save monthly and receive a foodstuff package in a set month. It is a self-contained module: `components/foodie/*`, opened from More → Foodie (side nav / hamburger).

- **Everything is admin-editable** (Admin → Foodie): name, text, monthly amount, number of months, registration fee, start month, delivery month, debit day, published, order. Once a package has members, its monthly amount, months, start month and debit day are locked by a database trigger (members' enrolments snapshot those terms). The **delivery month stays editable** and is read live, so a slipped distribution date reaches everyone. Limits live in Admin → Settings: ongoing Foodie packages per phone (default 1) and per BVN (default 2), stored in `system_settings` as `foodie_max_active_per_phone` / `foodie_max_active_per_bvn`.
- **Launch packages** (seeded, published): Foodie Package 1 = ₦20,000 × 5 months, ₦3,000 registration, saving Nov 2027 to Mar 2028, foodstuff Apr 2028. Foodie Package 2 = ₦15,000 × 10 months, ₦3,000 registration, saving Feb 2027 to Nov 2027, foodstuff Dec 2027. Years are the next occurrence of each month after 4 Dec 2026; edit them if you meant different years.
- **Money.** Registration fee is taken from the wallet when the member joins. Monthly contributions are taken from the wallet automatically on the debit day (default the 1st, 00:00 Lagos) by a daily job (`run_foodie_collection`, 23:05 UTC). All Foodie money goes through `wallet_ledger` (`foodie_registration_fee`, `foodie_contribution`), so it appears in Activity, Transactions and the CSV export, and counts as wallet activity for the 90-day inactivity rule.
- **Enrolment** closes at the package's first debit date (everyone starts together). Ongoing = status `active` (still saving). The limits are enforced with advisory locks so concurrent joins cannot beat them. Foodie requires a complete profile (name, phone, BVN).
- **Short wallet on a debit date**: all-or-nothing. That month becomes *owing* (no penalty, no clearance fee), the member is notified, and pays it from the Foodie page (`foodie_pay_missed`). A reminder goes out 48 hours before a debit if the wallet is short. Owing months are **not** retried automatically.
- **Delivery.** When every month is paid the enrolment becomes `completed`; an admin marks it `delivered` (only from `completed`) with an optional note. Admin can export the member list as CSV for distribution.
- **No chaining, referrals, or good-standing rules** apply to Foodie.
- **Assumptions to confirm with the business**: no refund rule for the registration fee is stated anywhere; "ongoing" excludes packages that are fully paid but not yet delivered; a member cannot join the same package twice; no member-side cancellation exists. **Terms & Conditions (`lib/legal.ts`) say nothing about Foodie yet**; that wording should come from your lawyer.


### PIN is 4 digits (19 December 2026)

The transaction / app-lock PIN is 4 digits (migration `41_pin_four_digits`). Weak PINs (all the same, simple runs, a few common patterns) are refused in both the database (`pin_is_weak`) and the browser (`isWeakPin`). Lockout is unchanged (5 wrong tries -> 15 min, doubling, max 24 h), which is what protects a short PIN. Existing 6-digit PINs were cleared once and members asked to create a new one. `lib/legal.ts` section on the PIN now says 4-digit; `TERMS_VERSION` was not bumped (a bump forces everyone to re-accept).

### Foodie v2: slots and bank-transfer payments (19 December 2026)

Supersedes the wallet-based money rules above for new joins. Migrations `40a` and `40b`, applied live as `40a_foodie_referral_enum_value` and `40b_foodie_slots_and_transfer_payments`.

- **Flow.** (1) Member registers a **slot** by paying the slot fee (default ₦5,000, setting `foodie_slot_fee`) by bank transfer to the *registration* account and uploading the receipt. (2) An admin confirms it in Admin → **Foodie payments** and the slot opens (`foodie_slots`, status `open`). (3) The member **chooses a package** for the slot (`foodie_choose_package`): Easter ₦50,000 (₦10,000 × 5) or Easter ₦100,000 (₦20,000 × 5), saving Nov to Mar. No further fee. (4) Each saving month the member pays by transfer to the *savings* account and uploads a receipt for the months paid (`foodie_submit_savings_claim`); an admin confirms and `months_paid` advances (`admin_foodie_review_claim`). Only months that have fallen due can be claimed. (5) When foodstuff is marked delivered the slot **closes** (trigger `trg_foodie_close_slot`); closed slots, enrolments and claims stay visible as history.
- **Many slots.** A member can hold any number of slots; the old per-phone / per-BVN limits are not applied to slots. Registering up to 20 slots in one payment is supported (`foodie_payment_claims.quantity`).
- **Claims** (`foodie_payment_claims`): one row per receipt. Private bucket `foodie-receipts`, path `<member id>/<file>`; members can add and read their own, admins read all. Duplicate receipts and duplicate transfer references (unless rejected) are refused. One pending savings claim per enrolment. Rejection needs a reason, which the member sees.
- **Payment accounts are dynamic.** `system_settings.foodie_payment_accounts` = `{registration:{bank_name,account_name,account_number,note}, savings:{...}}`, edited in Admin → Foodie payments (`admin_set_foodie_payment_account`, audited). Members read them through `get_foodie_payment_info()`. While an account number is all zeros members are told payment is not open. Current: registration = Moniepoint 5356459002 (HiFREETY RESOURCES LTD); savings = Providus Bank 1311597214 (Hifreety resources Ltd). Bank logos: `public/banks/moniepoint.png`, `providus.png`, matched by bank name in `bankLogo()` (`components/foodie/foodie-utils.ts`); add new banks there.
- **Referral.** When a referred member's **first** slot registration is confirmed, the referrer's wallet is credited the Foodie referral bonus (₦2,000, `foodie_referral_bonus`, ledger kind `foodie_referral_bonus`), once per referred member (unique on `foodie_referral_bonuses.referee_id`), no cap on how many members a referrer can refer.
- **Packages.** The two Easter packages and the Christmas package (₦15,000 x 10, Jan to Oct 2027, shared Dec 2027; late joining is on, SQL 53, so it can be joined until 30 November 2027 by paying the earlier months) are published; the older packages (3, 4) are disabled, not deleted. Admin → Foodie has Enable / Disable on each package. Package `registration_fee_kobo` is 0: the slot fee replaces it.
- **Wallet mode is parked.** `foodie_enroll` (wallet join) is revoked from members. Enrolments created from slots have `payment_mode = 'transfer'`; the daily `run_foodie_collection` only advances their month (it never touches the wallet) and notifies the member the month is due. To move to wallet collection later, create enrolments with `payment_mode = 'wallet'` and re-grant a wallet join.
- **Open items to confirm.** Easter saves October 2026 to February 2027 (SQL 52); delivery March 2027 (SQL 45); joining closes on 1 March 2027. The referral bonus is once per referred member, not per slot. Transfer payments are not written to the wallet ledger (the money never touches the wallet); they appear in Foodie activity and the audit log.

## Back button (25 December 2026)

`lib/backStack.ts` gives every open screen, menu and pop-up its own browser history entry. Back closes what is on top first (menu, pop-up, PIN or payment screen), then goes to the previous screen, then Home. At Home it never returns to the sign-in or Google pages; if there was no sign-in in that tab, pressing Back twice leaves the app. **Any new pop-up or full-screen step must call `useBackLayer(open, close)`**, or Back will skip past it. After sign-in and sign-out use `location.replace`, not `assign`.

## Landing page and Privacy Policy (5 December 2026)

- **Landing page** at `/` for visitors without a session. `app/welcome/page.tsx` holds it; `middleware.ts` rewrites `/` to `/welcome` when there is no user (the URL stays `/`), and redirects a signed-in member who opens `/welcome` back to `/`. Styles are scoped under `.lp` in `app/landing.css`; scroll behaviour is `components/landing/LandingFx.tsx`. The display font (Fraunces) loads from Google Fonts via a `<link>` in the page.
- **Prices are public** (owner decision, 24 December 2026; earlier they were hidden until sign-in). See "Public prices and How it works" below. Business name, RC number, address and support contacts in the footer come from `get_legal_info()` and are left out when empty.
- **Create account** links to `/login?mode=signup` (the login page now opens in sign-up mode for that parameter; `?ref=CODE` still wins).
- **Privacy Policy** at `/privacy` (public; allowed in middleware). Text is in `app/privacy/page.tsx`, written from what the app actually collects and shares (name, phone, email, encrypted BVN, payout accounts, ledger and payment records; Paystack, Supabase, Vercel, email provider). It is a draft to be reviewed by a lawyer, like the Terms. If a new provider, analytics or a new kind of data is added, update it. Not yet linked from the sign-up checkbox.

## Confirmation policy ("are you sure?")

Rule: an action gets an explicit confirm step when it (a) moves or commits money, (b) deletes or replaces data, (c) changes what money or identity is tied to (payout account, phone, name, BVN), or (d) affects other people (publishing a plan, mass messages). Reversible, low-impact actions do not (marking notifications read, choosing a default payout account, signing out, picking a photo file).

How: the member app uses its confirm modal (`setConfirm` + `modal === 'confirm'` in `app/page.tsx`; money actions also show wallet before/after on the full-screen `PayScreen`). Admin screens use the shared `components/ConfirmDialog.tsx`. Confirm text must say exactly what will happen, name the amount and the account, and offer a Cancel button.

Confirmed today (member): start investment, clear default(s), clear investment, request withdrawal, cancel withdrawal, remove payout account, remove profile photo, change saved name/phone, submit BVN, join Foodie, pay missed Foodie months. Add-payout-account has its own check step (the member confirms the account name Paystack returns).
Confirmed today (admin): send/retry Paystack payout, approve/reject/mark paid/processing, verify and credit a payment, scan and credit last 3 days, publish/unpublish a plan, save changes to a live plan, view a full BVN, verify/reject BVN, send announcement/email, mark Foodie delivered, turn a feature off.

When adding a new action that matches the rule above, add its confirm in the same change.


## Interface redesign (16 December 2026)

Audience: people who are not technical, mostly on Android phones. Rules to keep when adding screens:

- **One next step.** Home shows a single prompt at a time, in this order: suspended, set-up list, start first contribution, finish activation, create PIN. Do not stack prompts. One solid button per card; everything else is an outline button or a link.
- **The thrift card** (`components/ThriftCard.tsx`) is how progress is shown: one box a week, ten to a row, stamped when paid. Use it instead of percentages.
- **Set-up list** (`components/SetupList.tsx`) is the only description of what a new member still has to do. It is used on Home and in the "finish setting up" dialog.
- **Profile** is a list of topics that open one at a time (`sec` state, `openProfile('bvn')` opens a given one).
- **Words on screen**: "missed week" (the Terms and the database say "default"), "bank account" (payout account), "add money" (fund wallet), "invite friends" and "linked contribution" (referral, chain, child contribution). `TERMS` labels are unchanged.
- **The Cash Bonus condition is always shown** next to a bonus figure before someone commits. Wording: `BONUS_RULE` in `lib/terms.ts`. The landing page also states the fees, the activation deadline and the double payment before sign-up. Keep these.
- **Style**: tokens at the top of `app/globals.css` (green = Hifreety/paid, honey = needs you soon, red = missed). Typeface is Inter, self-hosted (was Lexend until 23 December 2026). Any new typeface must contain the naira sign.
- Sign-up no longer asks for gender (optional, in Profile). The invite code field opens on request or from an invite link.
- SQL 36 adds indexes only.
- Admin -> Website (`AdminWebsite.tsx`, `ProductEditor.tsx`, SQL 37 and 38) adds, edits, hides and deletes marketing-site products and sets service prices (`site_products`, `site_services`). Photos go to the public `site-media` bucket under `products/`; photos starting with `/products/` are files in the hifreetie repo. Service photos (`ServicePhotos.tsx`, SQL 39) go to `site-media/services/` with their addresses in `site_settings.service_photos`.
- Look (23 December 2026): Inter everywhere in the app; Cormorant Garamond (`app/fonts`) is for headings on the public pages only. Artwork is in `public/art` (must stay in the `middleware.ts` matcher exclusions so signed-out pages can load it). Each contribution has its own colour from `lib/tones.ts`, by chain position; red and honey are reserved for missed and needs-attention.

### Google sign-in and bank-style money screens (23 December 2026)

**Sign-in.** Google is the main way in; email or phone with a password is the second option on the same screen.
- `/login` asks Supabase whether the Google provider is on (`lib/googleEnabled.ts`, cached 60 s). While it is off, only the email form shows, so there is never a dead button. Turning it on in Supabase needs no deploy.
- Flow: `lib/google.ts` -> Supabase -> `/auth/callback`. The callback also records which Terms version was accepted, and links a referral code with `claim_referral_code` (migration `42_google_sign_in`: first hour of the account only, once only, never after a contribution exists).
- A Google member has no password, so they reset a forgotten PIN by confirming with Google again. `/api/pin/reset` accepts that only when the session's own `amr` claim shows a Google sign-in in the last 10 minutes.
- Setup in the dashboards: a Google OAuth web client with redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`; client ID and secret in Supabase -> Authentication -> Providers -> Google; the app's `/auth/callback` address in the redirect allow list.

**Money screens.** Modelled on Nigerian bank apps:
- `components/money/PayScreen.tsx` is the confirm step for anything with an amount: figures, words, payee, breakdown, where it is paid from, and a fixed button that repeats the amount. Success ends on the "done" screen.
- `components/money/WithdrawPage.tsx`: choose the contribution, choose the bank account, continue.
- Adding a bank account starts from the number. `suggestBanks` (`lib/money.ts`) offers likely banks from the NUBAN check digit and phone-number wallets. It is only a hint: Paystack still returns the account name and the member confirms it.
- The PIN has its own keypad (`components/PinInput.tsx`); a physical keyboard also works.
- The eye on the balance card hides the balance on that device only.

**Colour.** The green and honey were softened on purpose. Use the tokens in `globals.css`; do not bring the old bright values back. White text needs at least 4.5:1 on any background. The logo keeps its own colours.

### Wording: add money any day, collected at system maintenance (24 December 2026)

Owner decision. Never tell members to "pay every Saturday". They can add money on any day of the week; the week's thrift is collected from the wallet at **system maintenance (Saturday, 12:00 am Lagos time)**. If the wallet is short at that moment, it is a default. Use `MAINTENANCE` and `FUND_ANYTIME` in `lib/terms.ts`. The job and its rules did not change; Terms are version 2026-12-24-1. The landing page Foodie section has a "Start saving" button that opens sign-up.

### Public prices and How it works (24 December 2026)

- People want to see the amounts before they sign up, so the landing page and `/how-it-works` (public, allowed in `middleware.ts`) show every published plan and every Foodie package still open to join.
- Figures come from `get_public_plans()` (SQL 44) through `lib/publicPlans.ts`; never type one into a page. If it fails, the price sections are left out and the rest of the page still works. Turning off new contributions or Foodie in Admin hides those prices too.
- **Landing page = summary only** (owner decision): weekly amount, how long, and what you receive with the bonus/incentive. No "without bonus" row here (it is in the guide), so the short line saying the amount includes a conditional bonus must stay. Fees and the full rule are on `/how-it-works`. Keep it that short.
- `components/PublicShell.tsx` holds the shared header, footer and price cards. The Cash Bonus is always shown with its condition, and the worked example shows the payout both with and without it.

**Foodie payment (owner decision, 24 December 2026).** The wallet is the main way to pay; Foodie uses bank transfer with a receipt until it moves to the wallet. Public wording: say Foodie is paid by bank transfer and that payment methods are subject to review, with changes announced before they take effect. Never write "for now", "temporary" or "coming soon". When Foodie moves to the wallet: announce it in the app first, update the "Payment methods" clause in `lib/legal.ts` and the Foodie text on `/how-it-works`, and bump `TERMS_VERSION`. The Foodie referral bonus goes to the referrer's wallet when the referred person's first slot is confirmed.

**Landing page hero (owner decision, 24 December 2026).** The top of the page sells the dream: what the member is saving towards, not the process. Explaining belongs in "How it works". Keep it honest: no guaranteed returns, no "invest".

**Activation payment (owner rule, 24 December 2026, SQL 46).** The first contribution takes only the Activation Fee and starts at week 0. The member then pays weeks 1 and 2 together within 48 hours; those cover the next two Saturdays, so weekly collection starts on the third. If they do not, activation is reversed with no refund. Later contributions still take the fee and first week together. This replaces the older "fee + first week, then two more weeks". `startCost()` in `lib/publicPlans.ts` and `startNow()` in `app/page.tsx` mirror it.
