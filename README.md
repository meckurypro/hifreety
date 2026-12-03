# Hifreety Savings — starter project

A mobile-first Next.js + TypeScript starter for Hifreety's member savings platform.

## What's included
- Responsive member dashboard UI with wallet summary, savings slots, progress, activity and alerts.
- Demo interactions for funding, creating a slot and resolving a default. These are UI prototypes only; no real money moves.
- Initial Supabase/Postgres schema in `supabase/schema.sql`.
- Supabase client bootstrap in `lib/supabase.ts`.
- `.env.example` for Supabase and Paystack credentials.
- Detailed project handoff notes in `PROJECT_CONTEXT.md`.

## Run locally
1. Install Node.js 20+.
2. Copy `.env.example` to `.env.local` and fill the Supabase values when ready.
3. Run `npm install`.
4. Run `npm run dev` and open `http://localhost:3000`.

The dashboard currently runs in demo mode and does not require environment variables. Demo values are hard-coded and must not be mistaken for member account data.

## Supabase setup
1. Create a Supabase project.
2. Review `supabase/schema.sql` with the implementation team and run it in the SQL editor.
3. Configure Auth providers and email/phone verification.
4. Add server-side functions for profile and wallet provisioning, package creation, slot creation, deductions, defaults, maturity and withdrawals.
5. Add RLS policies for admin access after implementing a secure role-checking function. Never expose the service-role key to the browser.

## Deploy to Vercel
Import the repository into Vercel, select Next.js, and add environment variables from `.env.example`. Deploy only after replacing demo interactions and testing all money-moving flows in Paystack test mode.

## Important
This is an initial UI and data-model foundation, not a production financial application. Paystack webhooks, real wallet accounting, authentication, admin console, automated deductions, withdrawal processing, audit trails, compliance checks and full RLS are not yet implemented. Do not collect member funds using this starter until those systems have been implemented and independently tested.


## Supabase database setup

The ordered database implementation is in `supabase/sql/`. Read `supabase/sql/README.md` and apply scripts `00` through `08` in order to a fresh Supabase project. The old `supabase/schema.sql` is now marked deprecated. Do not apply both.

## Environment and Paystack
Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only) and `PAYSTACK_SECRET_KEY` in Vercel. Point the Paystack webhook to `/api/paystack/webhook`. Apply `supabase/sql/09_hardening.sql` after 00-08. To make an admin, set `profiles.role` in the Supabase SQL editor (client sessions cannot change roles).


## First admin
Admins are promoted in SQL only (the app cannot change roles): `update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'ADMIN_EMAIL');`. Then open `/admin` to create and publish packages and to review withdrawals.
