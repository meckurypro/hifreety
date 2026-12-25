// lib/legal.ts
// Hifreety Terms & Conditions. One place, so the public page, the in-app screen and the sign-up
// checkbox always show the same text. Terms state the rules and how to use the Service. Who Hifreety is
// and what it does lives on the About page (lib/about.ts), not here.
//
// RULES FOR EDITING
//  - Figures (fees, weeks, bonus, payout, prices) are NEVER written here. Plan figures come from `savings_packages`.
//    Operating numbers (termination days, activation window, suspension weeks) come from the database through
//    `PublicRules` (lib/rules.ts), so admins can change them without a code change.
//  - Words come from lib/terms.ts so the Terms and the app screens use the same vocabulary.
//  - Sections refer to each other by name, never by number, so reordering never breaks a reference.
//  - When a rule changes in the database functions, change it here and bump TERMS_VERSION.
//  - Items marked CONFIRM are business decisions the owners have not yet confirmed explicitly.
import { TERMS, PAYOUT_DAYS } from './terms';
import { DEFAULT_RULES, type PublicRules } from './rules';

export const TERMS_VERSION = '2026-12-25-5';
export const TERMS_EFFECTIVE = '24 December 2026';

// Business details are NOT written here. Admins fill them in under Admin -> Settings
// (stored by SQL 20, read through get_legal_info()). Empty values are simply left out of the page.
export type LegalInfo = {
  entity: string;            // registered name
  rcNumber: string;          // registration number
  address: string;
  supportEmail: string;
  supportPhone: string;      // phone / WhatsApp
  supportHours: string;      // for example: Monday to Sunday, 9am to 6pm
  regulatoryStatus: string;  // one plain sentence on registration/licence, added to the Risks section
};
export const EMPTY_LEGAL: LegalInfo = { entity: '', rcNumber: '', address: '', supportEmail: '', supportPhone: '', supportHours: '', regulatoryStatus: '' };
export const BRAND = 'Hifreety';
const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
export function normalizeLegal(raw: unknown): LegalInfo {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...EMPTY_LEGAL };
  (Object.keys(out) as (keyof LegalInfo)[]).forEach(k => { const v = r[k]; if (typeof v === 'string') out[k] = v.trim(); });
  return out;
}

export type Clause = { h?: string; t: string };
export type Section = { id: string; title: string; clauses: Clause[] };

export function buildSummary(r: PublicRules = DEFAULT_RULES): string[] {
  return [
    `Anyone with a bank account in their own name can join. You fund your wallet by bank transfer. Your wallet is a record kept by Hifreety. It is not a bank account and it earns no interest.`,
    `To activate your account, complete your profile, add a payout bank account and your next of kin, then open your first contribution by paying the ${TERMS.activation}. Within ${r.activation_window_hours} hours, pay your first ${r.activation_advance_weeks} weeks of ${TERMS.thrift} together. If you do not, your activation is reversed and nothing is refunded.`,
    `After that, your ${TERMS.thrift} is due each week. You can add money to your wallet on any day. It is collected from your wallet at system maintenance, Saturday at 12:00 am (Lagos time). If your wallet is short at that time, the contribution goes into default. Every other payment (${TERMS.activation}, clearing a default, ${TERMS.clearance}) is paid by you, yourself, in the app.`,
    `If your wallet cannot cover a ${TERMS.thrift}, that contribution goes into default. You clear a default by paying double the missed ${TERMS.thrift}. If you stay in default for ${r.suspension_weeks} weeks in a row, your account is suspended.`,
    `When all weeks are paid, your contribution reaches ${TERMS.maturity}. You pay the ${TERMS.clearance} to unlock your payout. Before your first clearance, you must buy a Hifreety T-shirt or cap in the app. You pay for it once.`,
    `The ${TERMS.bonus} is only added if at least one contribution chained under yours is in good standing on the day you clear. If not, you receive the total ${TERMS.thrift} you paid, without the bonus.`,
    `Incentives are non-cash appreciation from Hifreety. Wear your Hifreety T-shirt or cap when you collect them in person.`,
    `Payouts go straight to your own bank account, never to your wallet. Allow up to ${PAYOUT_DAYS} working days. If you end your account while you have active savings, processing takes ${r.termination_min_days} to ${r.termination_max_days} working days.`,
  ];
}
// Kept for callers that only need the default wording.
export const SUMMARY: string[] = buildSummary();

export function buildSections(info: LegalInfo, r: PublicRules = DEFAULT_RULES): Section[] {
  const list: Section[] = [
  {
    id: 'about',
    title: 'How these Terms work',
    clauses: [
      { t: `These Terms are the rules for using the Hifreety app and website (the “Service”). “Hifreety”, “we” and “us” mean ${info.entity || BRAND}. By creating an account, or by opening a contribution, you confirm that you have read and accepted these Terms.` },
      { t: `If you do not agree with any part of these Terms, please do not create an account or open a contribution.` },
      { h: 'Plan terms are part of this agreement.', t: `Every plan has its own figures and rules, shown to you before you start. If a plan’s own terms differ from these Terms for that plan, the plan’s terms apply to that plan.` },
      { h: 'Your contribution’s terms are locked.', t: `When you open a contribution, the plan’s terms at that moment are saved with it. If we later change a plan, your existing contribution keeps the terms it started with.` },
      { h: 'Changes to these Terms.', t: `We may update these Terms, for example to follow the law or to improve the Service. For a significant change we will tell you in the app at least 14 days before it starts. Changes do not reduce the amounts or rights already locked into a contribution you have started. If you keep using the Service after a change starts, you accept it.` },
    ],
  },
  {
    id: 'words',
    title: 'Words we use',
    clauses: [
      { h: 'Wallet', t: `Your balance with Hifreety, used to pay fees, your ${TERMS.thrift} and other payments in the app.` },
      { h: 'Contribution', t: `One plan you have opened. You may hold several, and each is handled on its own.` },
      { h: 'Activation', t: `Setting up your account so it can start saving: your profile, payout bank account and next of kin, your first contribution, and the advance ${TERMS.thrift} that follows. Each later contribution is also activated before you save in it.` },
      { h: TERMS.activation, t: `A one-time fee paid when you open a contribution.` },
      { h: TERMS.thrift, t: `The fixed amount of your plan for each week, collected from your wallet at system maintenance.` },
      { h: 'System maintenance', t: `The weekly run, every Saturday at 12:00 am Lagos time, that collects the ${TERMS.thrift} due for that week.` },
      { h: TERMS.bonus, t: `A fixed cash amount added to your payout when the conditions in the ${TERMS.maturity} section are met.` },
      { h: TERMS.maturity, t: `The point when every week of your plan has been paid.` },
      { h: TERMS.clearance, t: `The fee you pay, once your contribution has reached ${TERMS.maturity}, to unlock your payout.` },
      { h: TERMS.incentives, t: `Non-cash appreciation from Hifreety that some plans offer.` },
      { h: TERMS.total, t: `${TERMS.thrift} × number of weeks, plus the ${TERMS.bonus}.` },
      { h: 'Default', t: `When your wallet cannot cover the ${TERMS.thrift} at system maintenance.` },
      { h: 'Next of kin', t: `The person you name to receive the money in your account if you die.` },
    ],
  },
  {
    id: 'account',
    title: 'Your account',
    clauses: [
      { h: 'Who can join.', t: `Anyone with a bank account in their own name can join, and you need the Bank Verification Number (BVN) linked to it.` },
      { h: 'True details.', t: `Your full name, phone number, email address and BVN must be your own and must be correct. You are responsible for any problem caused by wrong details you give us.` },
      { h: 'Complete your profile first.', t: `You can fund your wallet at any time. You cannot open a contribution or request a withdrawal until your full name, phone number, address and BVN have been provided and your BVN has not been rejected.` },
      { h: 'BVN.', t: `We use your BVN to confirm who you are and to prevent misuse and fraud. For security, your BVN will never be exposed. We may reject a BVN we cannot confirm.` },
      { h: 'One person, one account holder.', t: `Your account is personal. You must not sell, rent, transfer or share it, or use another person’s details. The phone number on your account must be yours.` },
      { h: 'Your PIN and the app lock.', t: `You set a 4-digit transaction PIN. It confirms withdrawals and changes to your payout bank accounts, and it unlocks the app. Keep it private. Hifreety will never ask you for it. Wrong tries lock the PIN for a while. The app locks by itself after you have been away from it or inactive for a few minutes, and asks for your PIN.` },
      { h: 'Keep your login safe.', t: `Keep your password private. Anything done through your account is treated as done by you, unless you told us promptly that your login was stolen or lost. Tell us as soon as you suspect a problem.` },
    ],
  },
  {
    id: 'activation',
    title: 'Activating your account',
    clauses: [
      { h: 'What activation needs.', t: `Your account is activated when you have completed your profile, added at least one payout bank account and your next of kin, opened your first contribution by paying its ${TERMS.activation}, and paid the advance ${TERMS.thrift} described below.` },
      { h: 'Next of kin.', t: `We collect your next of kin’s name, relationship to you, phone number and address during activation. Keep them up to date. See the section on death of a member for how they are used.` },
      { h: `Advance ${TERMS.thrift}.`, t: `After you pay the ${TERMS.activation} for your first contribution, you must pay your first ${r.activation_advance_weeks} weeks of ${TERMS.thrift} together within ${r.activation_window_hours} hours. If you started more than one contribution together, this covers all of them, in one payment. It is taken from your wallet when you choose to pay it in the app. Make sure your wallet holds enough.` },
      { h: 'If you do not pay in time.', t: `Your activation is reversed and every contribution you started with it is cancelled. Nothing you paid is refunded. You can activate again by opening a new contribution.` },
      { h: 'While you are activating.', t: `Your ${TERMS.thrift} is not collected at system maintenance during the ${r.activation_window_hours}-hour window, and you cannot open another contribution until the advance payment is made.` },
      { h: 'More contributions.', t: `After activation you may open more contributions. You activate each one by paying its ${TERMS.activation} and first ${TERMS.thrift} before you save in it.` },
    ],
  },
  {
    id: 'wallet',
    title: 'Your wallet and funding',
    clauses: [
      { h: 'What the wallet is.', t: `Your wallet is a record kept by Hifreety of the money you have paid in and spent on the Service. It is not a bank account, does not earn interest, and is not a deposit covered by the Nigeria Deposit Insurance Corporation.` },
      { h: 'How to fund.', t: `You fund your wallet by bank transfer to the dedicated account number shown in the app, which is provided through our payment partner, Paystack. You can send any amount. Only send from a bank account in your own name.` },
      { h: 'When money shows in your wallet.', t: `Your wallet is credited only after Paystack confirms the payment to us. The “success” message on your bank app is not proof that we have received it. Most transfers show quickly, but banks can delay.` },
      { h: 'Wallet money is spent inside the Service.', t: `Wallet money pays the ${TERMS.activation}, your ${TERMS.thrift}, default clearances, the ${TERMS.clearance} and any Hifreety T-shirt or cap you buy. It is not paid out to your bank. Payouts only come from cleared contributions or an approved account termination. Please fund only what you intend to use.` },
      { h: 'Bank and transfer charges.', t: `Your bank or payment partner may charge fees for a transfer. We do not control them.` },
      { h: 'Funded by mistake.', t: `If you sent money to the wrong place or the wrong amount, contact support quickly with the transfer details. We will look into it, but we cannot promise a refund in every case.` }, // CONFIRM refund policy
    ],
  },
  {
    id: 'plans',
    title: 'Plans, fees and opening a contribution',
    clauses: [
      { h: 'See everything first.', t: `Before you start, the app shows the plan’s ${TERMS.activation}, ${TERMS.thrift}, number of weeks, ${TERMS.bonus}, ${TERMS.clearance}, any ${TERMS.incentives} and the ${TERMS.total}. Read them. Opening a contribution means you accept them.` },
      { h: 'What is paid on day one.', t: `You open a contribution yourself, in the app. Your first contribution takes only the ${TERMS.activation} on day one; the advance ${TERMS.thrift} follows as described in the activation section. Each later contribution takes its ${TERMS.activation} and first ${TERMS.thrift} from your wallet together. Your wallet must hold the full amount or the contribution will not open. The ${TERMS.activation} is never taken automatically.` },
      { h: `${TERMS.activation} is not refunded.`, t: `Once a contribution has opened, its ${TERMS.activation} is not refunded, except where we made an error or the law requires it.` }, // CONFIRM
      { h: 'More than one contribution.', t: `You may start several contributions at the same time, or add more after your account is activated, up to 50 in total. Each is separate: it has its own weeks, its own default status and its own payout.` },
      { h: 'Plans can change.', t: `We may add, change or stop offering a plan. This never changes a contribution you have already started.` },
    ],
  },
  {
    id: 'thrift',
    title: `Weekly ${TERMS.thrift}`,
    clauses: [
      { h: 'Add money on any day.', t: `You do not have to pay on a particular day. You can add money to your wallet at any time during the week, all at once or bit by bit.` },
      { h: 'When it is collected.', t: `Your ${TERMS.thrift} for the week is collected from your wallet at system maintenance, which runs every Saturday at 12:00 am Lagos time. Make sure your wallet holds enough before then. That means by midnight on Friday night.` },
      { h: `Only the ${TERMS.thrift} is automatic.`, t: `The weekly ${TERMS.thrift} (and only that) is collected automatically, at system maintenance. Every other payment is made by you, in the app, when you choose to: the ${TERMS.activation} when you open a contribution, the advance ${TERMS.thrift}, the payment that clears a default, the ${TERMS.clearance} and any T-shirt or cap. We never take those automatically.` },
      { h: 'Oldest contribution first.', t: `If you hold several contributions, each is a separate ${TERMS.thrift}. When your wallet cannot cover all of them, we take them in the order you opened them: the oldest contribution is collected first, then the next, and so on.` },
      { h: 'No part payments.', t: `We take the full ${TERMS.thrift} of a contribution or nothing at all. We never take part of it. As soon as your wallet cannot cover the full ${TERMS.thrift} of a contribution, we stop: that contribution and every newer contribution due at that system maintenance are left uncollected and go into default. Money left in your wallet stays there.` },
      { h: 'Warnings.', t: `The app may warn you when your wallet looks too low for the next system maintenance. These warnings are a help, not a promise. You remain responsible for keeping your wallet funded.` },
    ],
  },
  {
    id: 'default',
    title: 'Defaults and suspension',
    clauses: [
      { h: 'What a default is.', t: `If your wallet cannot cover the full ${TERMS.thrift} of a contribution at system maintenance, that contribution is marked Default (shown in red). Every newer contribution of yours that was due at the same time is also marked Default. Contributions that were collected in full are not affected.` },
      { h: 'While in default.', t: `Nothing more is taken from that contribution while it stays in default, and no other penalty builds up. A defaulted contribution cannot be cleared when it reaches ${TERMS.maturity}, and it is not in good standing.` },
      { h: 'How to clear a default.', t: `You clear a default yourself, in the app, by paying double the missed ${TERMS.thrift}. It is never taken automatically. This double amount is the whole payment: it also counts as that week paid. You will not be charged the missed ${TERMS.thrift} on top of it. Your plan then carries on from the next system maintenance.` },
      { h: 'Clear one or clear all.', t: `You can clear defaults one at a time, or all at once. “Clear all” is all or nothing: your wallet must hold the full total for every defaulted contribution, or none will be cleared.` },
      { h: 'Paid weeks, not calendar weeks.', t: `Your plan is counted in paid weeks. A plan of 50 weeks means 50 paid ${TERMS.thrift} payments. It does not end after 50 calendar weeks. A week you missed and cleared is paid late, so your contribution reaches ${TERMS.maturity} later than it would have.` },
      { h: 'No other default charge.', t: `The double payment is the only charge for a default.` }, // CONFIRM
      { h: `Suspension after ${r.suspension_weeks} weeks.`, t: `If you stay in default for ${r.suspension_weeks} weeks in a row, your account is suspended. While suspended you cannot open or clear contributions or request withdrawals. You can still fund your wallet and clear your defaults. Contact support to have your suspension reviewed. Hifreety decides when a suspension is lifted.` }, // CONFIRM: how a suspension is lifted
      { h: 'No deadline, but no progress.', t: `Until you clear a default, that contribution waits: it does not move forward, cannot reach ${TERMS.maturity}, and cannot be cleared or paid out. Contributions that are not in default carry on as normal.` },
    ],
  },
  {
    id: 'clearance',
    title: `${TERMS.maturity}, ${TERMS.clearance} and the ${TERMS.bonus}`,
    clauses: [
      { h: `When it reaches ${TERMS.maturity}.`, t: `Your contribution reaches ${TERMS.maturity} after the last week is paid. It must have no unresolved default.` },
      { h: `Clearing.`, t: `To unlock your payout, you pay the ${TERMS.clearance} from your wallet yourself, in the app. It is never taken automatically. It is shown on your plan and is not refunded. After clearing, the contribution is Cleared and you can request your withdrawal.` },
      { h: 'T-shirt or cap before your first clearance.', t: `Before you clear a contribution for the first time, you must buy one Hifreety T-shirt or cap in the app, from your wallet, at the price shown there. You pay for it once, not for each contribution. You collect it at the Hifreety office.` },
      { h: `The ${TERMS.bonus} has a condition.`, t: `Your payout is decided at the moment you clear. If at least one contribution chained under yours is in good standing at that moment, you receive the full ${TERMS.total}. If none is, you receive only the total ${TERMS.thrift} you paid across the plan’s weeks, without the ${TERMS.bonus}.` },
      { h: 'The chain.', t: `Your contributions are linked in order. Each new contribution you open is placed under your most recent one, up to 50 in total. Your own chained contributions use the same plan, and therefore the same amount, as your first contribution. The first contribution of a person you referred can be on any plan. When a person joins using your referral link or code, their first contribution is placed under your most recent contribution at that time. If you have no contribution yet, or your most recent one was cancelled or cleared, theirs is placed under your most recent one as soon as you open one. When you open another contribution of your own, it is placed under your most recent one, and the people you referred move under the new one, so they are always last in your chain. The contribution they were under then depends on your new contribution for the condition above. A referred person does not move from a contribution whose ${TERMS.bonus} has already been awarded. Nothing new is placed under a cleared contribution: if your most recent one is cleared, your next contribution starts a new chain with nothing above it. A referral link or code is for new members only. A contribution under yours, whether your own next one or someone you referred, counts for this condition.` },
      { h: 'Referrals.', t: `Your referral link and code are a way to introduce Hifreety to people you know. They are a marketing feature. They are not a job or a business opportunity. Hifreety pays no commission for them, except the Foodie referral bonus described in the Foodie section. Apart from that bonus, the only effect of a referral is the chain described above.` },
      { h: 'Good standing.', t: `A contribution is in good standing when it is not in default and more than half of its weeks have been paid. The app works this out and shows it. You can see your chain and each contribution’s standing under Chain & referrals.` },
      { h: 'You can wait.', t: `Before you clear, the app tells you whether the bonus would be awarded. If it would not, you may wait and clear later. Once you clear, the result is final and is not recalculated.` },
      { h: 'Understand this condition.', t: `Whether you receive the ${TERMS.bonus} depends partly on the contributions under yours, some of which may belong to other people. You do not control them.` },
      { h: 'What is not included.', t: `The ${TERMS.activation}, ${TERMS.clearance}, default payments and any T-shirt or cap are costs of the Service. They are not part of the total ${TERMS.thrift} or the ${TERMS.total}.` },
    ],
  },
  {
    id: 'foodie',
    title: 'Foodie packages',
    clauses: [
      { h: 'What it is.', t: `Foodie is a separate way to save towards foodstuff for a celebration. Each package shows its monthly amount, number of months, registration fee, start month and delivery month. Read them before you join.` },
      { h: 'Registration fee.', t: `A one-time registration fee, shown in the app, is charged for each Foodie slot. It is not refunded. The slot opens after we confirm your payment, and you then choose your package.` }, // CONFIRM
      { h: 'Monthly payments.', t: `Your monthly amount is due on the debit day of each saving month. If it is not paid by then, that month is not lost and there is no penalty. It shows as unpaid until you pay it.` },
      { h: 'Payment methods.', t: `Foodie is paid by bank transfer to the Foodie accounts shown in the app. Upload your receipt after each transfer; a payment counts once we confirm it. Payment methods are subject to review, and any change will be announced in the app before it takes effect.` },
      { h: 'Joining late.', t: `Where a package allows it, you can join after saving has started. The months already passed are owed on joining.` },
      { h: 'Payments fill the oldest month first.', t: `Any payment you make towards Foodie covers your oldest unpaid month first, then the next.` },
      { h: 'Foodstuff release.', t: `Foodstuff is released only once every month is paid, and it is delivered or collected as announced for the package.` },
      { h: 'Foodie referral bonus.', t: `If someone you referred registers for Foodie, you earn ${naira(r.foodie_referral_bonus_kobo)}. It is added to your wallet when we confirm the payment for their first slot. You earn it once for each person you referred, however many slots they register. Like other wallet money, it is spent inside the Service.` },
    ],
  },
  {
    id: 'incentives',
    title: 'Incentives and the Hifreety T-shirt or cap',
    clauses: [
      { h: 'What an incentive is.', t: `An Incentive is a non-cash appreciation from Hifreety, given at the end, after your contribution is cleared, on plans that offer one. It is not cash and it is not interest.` },
      { h: 'Same condition as the bonus.', t: `Where your plan offers ${TERMS.incentives}, they follow the same condition as the ${TERMS.bonus}.` }, // CONFIRM: incentives tied to the bonus condition
      { h: 'The T-shirt or cap.', t: `Every member buys one Hifreety T-shirt or cap before their first clearance, on any plan. You buy it in the app, from your wallet, at the price shown there, and collect it at the Hifreety office.` },
      { h: 'Collected in person.', t: `Incentives are collected in person at the venue Hifreety announces. You must wear your Hifreety T-shirt or cap to the venue.` },
      { h: 'Buy once.', t: `You buy the T-shirt or cap only once and may wear it to later meetings. If you want to buy another one, you must visit the Hifreety office to get it.` },
      { h: 'No refund.', t: `A T-shirt or cap you have bought is not refunded.` }, // CONFIRM
    ],
  },
  {
    id: 'payouts',
    title: 'Withdrawals and payouts',
    clauses: [
      { h: 'No early withdrawal.', t: `Money paid into a contribution is paid out only after the contribution has reached ${TERMS.maturity} and is cleared. The one exception is ending your account (see the next section).` },
      { h: 'Requesting a payout.', t: `After clearing, you request your withdrawal in the app. The amount is the payout that was fixed when you cleared. The money goes to your bank account, not to your wallet.` },
      { h: 'Your payout account.', t: `You pick a bank account saved under Payout accounts, or add a new one. We check the account name with Paystack. You confirm it is right. We aim to pay only to an account in your own name, and may hold or refuse a payout to an account whose name does not match your profile until we have checked.` },
      { h: 'Our review.', t: `We review each withdrawal request before paying. We may approve it, or reject it with a reason that we show you. We may ask for more information. A payout is marked paid only after the transfer has been made.` },
      { h: 'How we pay.', t: `We pay by bank transfer through Paystack. Payments are processed automatically once approved, but your bank may still take up to ${PAYOUT_DAYS} working days to show the money. If a transfer fails, we will retry it or contact you.` },
      { h: 'Check your details.', t: `Hifreety is not responsible for a payout sent to a bank account you confirmed that turns out to be wrong or does not belong to you. Check the details carefully before you submit.` },
    ],
  },
  {
    id: 'termination',
    title: 'Ending your account',
    clauses: [
      { h: 'How to end it.', t: `You may ask to end your account at any time by contacting support.` },
      { h: 'If you have active savings.', t: `If you have active contributions and want to end your account and get your money back, we process the termination within ${r.termination_min_days} to ${r.termination_max_days} working days of your request. The time depends on the checks we need to make.` },
      { h: 'What you get back.', t: `The savings you have paid into your active contributions are paid to your payout bank account once the termination is approved. Fees already paid for the Service (the ${TERMS.activation}, the ${TERMS.clearance} if paid, default payments and any T-shirt or cap) are not refunded. The ${TERMS.bonus} and ${TERMS.incentives} are only for contributions that reach ${TERMS.maturity} and are cleared.` }, // CONFIRM: what is refunded on termination
      { h: 'After it ends.', t: `Once your account is ended, your contributions stop and Weekly Thrift is no longer collected. We keep the records the law requires.` },
    ],
  },
  {
    id: 'records',
    title: 'Payment records and problems',
    clauses: [
      { h: 'Everything is recorded.', t: `Every payment signal we receive and every wallet credit or debit is recorded, with a reference. You can see these references under Activity.` },
      { h: 'Something went wrong?', t: `If a transfer left your bank but did not show in your wallet, or a debit looks wrong, contact support with the amount, date and your bank’s reference. We will trace it using our records and Paystack’s, and fix it if we find an error. We may ask for a bank statement or other proof.` },
      { h: 'Fixing errors.', t: `If we find that an amount was credited or debited by mistake, we may correct it. Corrections are shown as new entries in your records. We do not erase history.` },
      { h: 'Fake proof.', t: `Do not send altered or fake payment proof. See the Fair use section.` },
    ],
  },
  {
    id: 'data',
    title: 'Your information',
    clauses: [
      { h: 'What we collect.', t: `Your name, phone number, email, BVN, your address, optional gender and date of birth, next of kin details, bank account details for payouts, an optional profile photo, and records of your payments and use of the Service.` },
      { h: 'Why.', t: `To run your account and payments, to confirm who you are, to prevent fraud, to pay your next of kin if you die, to keep records the law requires, and to contact you about your account.` },
      { h: 'Who sees it.', t: `Our team sees what is needed to run the Service. We share information with Paystack and other service providers who help us run it, and with authorities where the law requires. We do not sell your personal information.` },
      { h: 'Your next of kin’s details.', t: `You must have your next of kin’s agreement to give us their details. We use them only for the purposes in these Terms.` },
      { h: 'Your rights.', t: `We handle personal data in line with the Nigeria Data Protection Act 2023. You may ask to see, correct or delete your information, subject to the records we must keep by law. Contact support to do so.` },
    ],
  },
  {
    id: 'conduct',
    title: 'Fair use',
    clauses: [
      { t: `You agree not to: give false details; use another person’s name, BVN or bank account; upload fake or altered payment proof; use the Service for money laundering, fraud or any unlawful purpose; try to break into, overload or misuse the app; or try to get around the rules of the Service.` },
      { h: 'What we may do.', t: `If we have reason to believe you broke these rules, we may suspend your account, pause or hold payouts while we investigate, and report to the authorities. If fake payment proof or fraud is confirmed, we may close the account. Where we close an account, we will deal with the money in it as the law requires.` },
    ],
  },
  {
    id: 'risks',
    title: 'Risks and what we do not promise',
    clauses: [
      { h: 'Read this carefully.', t: `The figures on a plan are fixed terms published by Hifreety. They are not a bank deposit and are not insured by the Nigeria Deposit Insurance Corporation. Your ${TERMS.thrift} is money you commit for the whole plan. It is only returned early if your account is ended as described in these Terms. Only commit what you can leave in the plan until it reaches ${TERMS.maturity}.` },
      { h: `The ${TERMS.bonus} is not guaranteed.`, t: `It is paid only if the condition in the ${TERMS.maturity} section is met.` },
      { h: 'Your responsibility.', t: `Keep enough in your wallet before each system maintenance. Being short at that time costs you double the missed ${TERMS.thrift}, and ${r.suspension_weeks} weeks in a row in default suspends your account.` },
      ...(info.regulatoryStatus ? [{ h: 'Our status.', t: info.regulatoryStatus }] : []),
    ],
  },
  {
    id: 'liability',
    title: 'Our responsibility',
    clauses: [
      { t: `We work to keep the Service accurate and available, but we cannot promise it will always run without interruption or error.` },
      { t: `We are not responsible for: delays or failures at your bank, Paystack or your network; mistakes in details you gave us; loss caused by someone using your login because you did not keep it safe; or events outside our control.` },
      { t: `Where we are at fault, our responsibility to you is limited to the amounts you actually paid into the affected contribution, to the extent the law allows. Nothing in these Terms removes any right you have under Nigerian consumer-protection law that cannot be removed.` },
    ],
  },
  {
    id: 'death',
    title: 'If a member dies',
    clauses: [
      { h: 'Money goes to your next of kin.', t: `If you die, the money in your account goes to the next of kin you gave us. Your next of kin (or legal representative) must contact support and give proof, such as a death certificate and identification.` },
      { h: 'Our checks.', t: `We verify the proof and the person’s identity before paying. We pay to a bank account in the next of kin’s own name. We cannot pay anyone until we have verified their right to the money.` },
      { h: 'Keep your details current.', t: `Please keep your next of kin’s details up to date in your profile. If they are wrong or missing, payment may be delayed, and we will deal with the money in line with Nigerian law.` }, // CONFIRM
    ],
  },
  {
    id: 'law',
    title: 'Notices, contact and the law',
    clauses: [
      { h: 'How we reach you.', t: `We will contact you through in-app notifications, your email address and your phone number. We may send notices and announcements about the Service this way, for example about plans, payments, these Terms or changes to the app. Keep your details up to date.` },
      { h: 'How to reach us.', t: `Use Help & support in the app.` },
      { h: 'Complaints.', t: `If you are unhappy, tell support first and give us a fair chance to put it right.` },
      { h: 'Governing law.', t: `These Terms are governed by the laws of the Federal Republic of Nigeria. If a dispute cannot be settled by talking, the courts of Lagos State, Nigeria may hear it.` }, // CONFIRM jurisdiction
      { h: 'General.', t: `If any part of these Terms is found invalid, the rest still applies. If we delay in enforcing a right, we have not given it up. These Terms, with your plan’s terms, are the whole agreement between you and us about the Service.` },
    ],
  },
  ];
  return list.map((s, i) => ({ ...s, title: `${i + 1}. ${s.title}` }));
}
