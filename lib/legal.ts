// Hifreety Terms & Conditions. One place, so the public page, the in-app screen and the sign-up
// checkbox always show the same text.
//
// RULES FOR EDITING
//  - Figures (fees, weeks, bonus, payout) are NEVER written here. They come from `savings_packages`
//    and are shown live by <TermsDocument plans=... />. Write rules, not numbers.
//  - Words come from lib/terms.ts so the Terms and the app screens use the same vocabulary.
//  - When a rule changes in the database functions, change it here and bump TERMS_VERSION.
//  - Items marked CONFIRM are business decisions the owner has not yet made explicitly.
import { TERMS, PAYOUT_DAYS, WALLET_INACTIVITY_DAYS } from './terms';

export const TERMS_VERSION = '2026-12-04-5';
export const TERMS_EFFECTIVE = '4 December 2026';

// Business details are NOT written here. Admins fill them in under Admin -> Settings
// (stored by SQL 20, read through get_legal_info()). Empty values are simply left out of the page.
export type LegalInfo = {
  entity: string;            // registered business name
  rcNumber: string;          // CAC registration number
  address: string;
  supportEmail: string;
  supportPhone: string;      // phone / WhatsApp
  regulatoryStatus: string;  // one plain sentence on licence/registration, added to the Risks section
};
export const EMPTY_LEGAL: LegalInfo = { entity: '', rcNumber: '', address: '', supportEmail: '', supportPhone: '', regulatoryStatus: '' };
export const BRAND = 'Hifreety';
export function normalizeLegal(raw: unknown): LegalInfo {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...EMPTY_LEGAL };
  (Object.keys(out) as (keyof LegalInfo)[]).forEach(k => { const v = r[k]; if (typeof v === 'string') out[k] = v.trim(); });
  return out;
}

export type Clause = { h?: string; t: string };
export type Section = { id: string; title: string; clauses: Clause[] };

export const SUMMARY: string[] = [
  `Hifreety invests in agriculture. The amounts on each plan are fixed in advance and do not change with how any farm performs.`,
  `You fund your wallet by bank transfer. Your wallet is a record kept by Hifreety. It is not a bank account and it earns no interest.`,
  `You open an investment by paying the ${TERMS.activation} and your first ${TERMS.thrift}. After that, your ${TERMS.thrift} is taken from your wallet every Saturday at 12:00 am (Lagos time).`,
  `Only the ${TERMS.thrift} is taken automatically. Every other payment (${TERMS.activation}, clearing a default, ${TERMS.clearance}) is paid by you, yourself, in the app.`,
  `If your wallet cannot cover every ${TERMS.thrift} on a Saturday, we take them in full, oldest investment first, and never in part. The investment that cannot be covered in full, and any newer ones, go into default. You clear a default by paying double the missed ${TERMS.thrift}.`,
  `If your wallet has no funding and no payment for ${WALLET_INACTIVITY_DAYS} days, the balance in it is cleared.`,
  `When all weeks are paid, your investment is ${TERMS.due}. You pay the ${TERMS.clearance} to unlock your payout.`,
  `The ${TERMS.bonus} is only added if at least one investment chained under yours is in good standing on the day you clear. If not, you receive the total ${TERMS.thrift} you paid, without the bonus.`,
  `Payouts go straight to your own bank account, never to your wallet. Allow up to ${PAYOUT_DAYS} working days.`,
  `There is no early withdrawal. Read the Risks section before you invest.`,
];

export function buildSections(info: LegalInfo): Section[] { return [
  {
    id: 'about',
    title: '1. About these Terms',
    clauses: [
      { t: `These Terms are the agreement between you and ${info.entity || BRAND} (“Hifreety”, “we”, “us”) for the use of the Hifreety app and website (the “Service”). By creating an account, or by starting an investment, you confirm that you have read and accepted these Terms.` },
      { t: `If you do not agree with any part of these Terms, please do not create an account or start an investment.` },
      { h: 'What Hifreety does.', t: `Hifreety invests in agriculture. The amounts on a plan are fixed in advance by Hifreety. They do not go up or down with how any farm or crop performs. Taking part in a plan does not make you an owner of any farm, land, produce or other asset.` }, // CONFIRM
      { h: 'Plan terms are part of this agreement.', t: `Every plan has its own figures and rules, shown to you before you start. If a plan’s own terms differ from these Terms for that plan, the plan’s terms apply to that plan.` },
      { h: 'Your investment’s terms are locked.', t: `When you start an investment, the plan’s terms at that moment are saved with it. If we later change a plan, your existing investment keeps the terms it started with.` },
      { h: 'Changes to these Terms.', t: `We may update these Terms, for example to follow the law or to improve the Service. For a significant change we will tell you in the app at least 14 days before it starts. Changes do not reduce the amounts or rights already locked into an investment you have started. If you keep using the Service after a change starts, you accept it.` },
    ],
  },
  {
    id: 'words',
    title: '2. Words we use',
    clauses: [
      { h: 'Wallet', t: `Your balance with Hifreety, used to pay fees and your ${TERMS.thrift}.` },
      { h: 'Investment', t: `One plan you have opened. You may hold several, and each is handled on its own.` },
      { h: TERMS.activation, t: `A one-time fee paid when you open an investment.` },
      { h: TERMS.thrift, t: `The fixed amount of your plan, taken from your wallet every Saturday.` },
      { h: TERMS.bonus, t: `A fixed cash amount added to your payout when the conditions in Section 8 are met.` },
      { h: TERMS.due, t: `The point when every week of your plan has been paid.` },
      { h: TERMS.clearance, t: `The fee you pay, once your investment is ${TERMS.due}, to unlock your payout.` },
      { h: TERMS.incentives, t: `Non-cash extras (such as foodstuff or farm produce) that some plans offer.` },
      { h: TERMS.total, t: `${TERMS.thrift} × number of weeks, plus the ${TERMS.bonus}.` },
      { h: 'Default', t: `When your wallet cannot cover the ${TERMS.thrift} on a Saturday.` },
    ],
  },
  {
    id: 'account',
    title: '3. Your account',
    clauses: [
      { h: 'Who can join.', t: `You must be at least 18 years old, living in Nigeria, with a Nigerian bank account in your own name and a Bank Verification Number (BVN).` },
      { h: 'True details.', t: `Your full name, phone number, email address and BVN must be your own and must be correct. You are responsible for any problem caused by wrong details you give us.` },
      { h: 'Complete your profile first.', t: `You can fund your wallet at any time. You cannot start an investment or request a withdrawal until your full name, phone number and BVN have been provided and your BVN has not been rejected.` },
      { h: 'BVN.', t: `We use your BVN to confirm who you are and to prevent misuse and fraud. It is stored in encrypted form. One BVN may be used on a limited number of accounts. We set that limit and may change it. A change does not affect accounts that already exist. We may reject a BVN we cannot confirm, or that has been used beyond the limit.` },
      { h: 'One person, one account holder.', t: `Your account is personal. You must not sell, rent, transfer or share it, or use another person’s details. The phone number on your account must be yours and can only be on one account.` },
      { h: 'Keep your login safe.', t: `Keep your password private. Anything done through your account is treated as done by you, unless you told us promptly that your login was stolen or lost. Tell us as soon as you suspect a problem.` },
    ],
  },
  {
    id: 'wallet',
    title: '4. Your wallet and funding',
    clauses: [
      { h: 'What the wallet is.', t: `Your wallet is a record kept by Hifreety of the money you have paid in and spent on the Service. It is not a bank account, does not earn interest, and is not a deposit covered by the Nigeria Deposit Insurance Corporation.` },
      { h: 'How to fund.', t: `You fund your wallet by bank transfer to the dedicated account number shown in the app, which is provided through our payment partner, Paystack. You can send any amount. Only send from a bank account in your own name.` },
      { h: 'When money shows in your wallet.', t: `Your wallet is credited only after Paystack confirms the payment to us. The “success” message on your bank app is not proof that we have received it. Most transfers show quickly, but banks can delay.` },
      { h: 'Wallet money is spent inside the Service.', t: `Wallet money pays the ${TERMS.activation}, your ${TERMS.thrift}, default clearances and the ${TERMS.clearance}. It is not paid out to your bank. Payouts only come from cleared investments (Section 9). Please fund only what you intend to use.` },
      { h: `Inactive wallets (${WALLET_INACTIVITY_DAYS} days).`, t: `If your wallet has no activity for ${WALLET_INACTIVITY_DAYS} days in a row, the balance in it is cleared and cannot be recovered through the app. Activity means you fund your wallet, or any payment leaves your wallet, whether you made it yourself or we took it automatically (the ${TERMS.activation}, a ${TERMS.thrift}, a default clearance or the ${TERMS.clearance}). Adjustments or corrections made by us do not count as activity. We show a warning in the app 14 days before the balance is cleared. Funding your wallet or making any payment starts a fresh ${WALLET_INACTIVITY_DAYS} days. The date is shown on your Wallet screen.` },
      { h: 'Bank and transfer charges.', t: `Your bank or payment partner may charge fees for a transfer. We do not control them.` },
      { h: 'Funded by mistake.', t: `If you sent money to the wrong place or the wrong amount, contact support quickly with the transfer details. We will look into it, but we cannot promise a refund in every case.` }, // CONFIRM refund policy
    ],
  },
  {
    id: 'plans',
    title: '5. Plans, fees and opening an investment',
    clauses: [
      { h: 'See everything first.', t: `Before you start, the app shows the plan’s ${TERMS.activation}, ${TERMS.thrift}, number of weeks, ${TERMS.bonus}, ${TERMS.clearance}, any ${TERMS.incentives} and the ${TERMS.total}. Read them. Starting an investment means you accept them.` },
      { h: 'What is paid on day one.', t: `You open an investment yourself, in the app. It takes the ${TERMS.activation} and your first ${TERMS.thrift} from your wallet together. Your wallet must hold the full amount or the investment will not open. The ${TERMS.activation} is never taken automatically.` },
      { h: `${TERMS.activation} is not refunded.`, t: `Once an investment has opened, its ${TERMS.activation} is not refunded, except where we made an error or the law requires it.` }, // CONFIRM
      { h: 'More than one investment.', t: `You may hold more than one investment, up to 50 in total. Each is separate: it has its own weeks, its own default status and its own payout.` },
      { h: 'Plans can change.', t: `We may add, change or stop offering a plan. This never changes an investment you have already started (Section 1).` },
    ],
  },
  {
    id: 'thrift',
    title: `6. Weekly ${TERMS.thrift}`,
    clauses: [
      { h: 'Every Saturday.', t: `Your ${TERMS.thrift} is taken from your wallet every Saturday at 12:00 am Lagos time. Make sure your wallet holds enough before then. That means by midnight on Friday.` },
      { h: `Only the ${TERMS.thrift} is automatic.`, t: `The weekly ${TERMS.thrift} (and only that) is taken automatically every Saturday. Every other payment is made by you, in the app, when you choose to: the ${TERMS.activation} when you open an investment, the payment that clears a default, and the ${TERMS.clearance}. We never take those automatically.` },
      { h: 'Oldest investment first.', t: `If you hold several investments, each is a separate ${TERMS.thrift}. When your wallet cannot cover all of them, we take them in the order you opened them: the oldest investment is collected first, then the next, and so on.` },
      { h: 'No part payments.', t: `We take the full ${TERMS.thrift} of an investment or nothing at all. We never take part of it. As soon as your wallet cannot cover the full ${TERMS.thrift} of an investment, we stop: that investment and every newer investment due that Saturday are left uncollected and go into default (Section 7). Money left in your wallet stays there.` },
      { h: 'Warnings.', t: `The app may warn you when your wallet looks too low for the next Saturday. These warnings are a help, not a promise. You remain responsible for keeping your wallet funded.` },
    ],
  },
  {
    id: 'default',
    title: '7. Defaults',
    clauses: [
      { h: 'What a default is.', t: `If your wallet cannot cover the full ${TERMS.thrift} of an investment on a Saturday, that investment is marked Default (shown in red). As Section 6 explains, every newer investment of yours that was due the same Saturday is also marked Default. Investments that were collected in full are not affected.` },
      { h: 'While in default.', t: `Nothing more is taken from that investment while it stays in default, and no other penalty builds up. A defaulted investment cannot be cleared when it is ${TERMS.due}, and it is not in good standing (Section 8).` },
      { h: 'How to clear a default.', t: `You clear a default yourself, in the app, by paying double the missed ${TERMS.thrift}. It is never taken automatically. This double amount is the whole payment: it also counts as that week paid. You will not be charged the missed ${TERMS.thrift} on top of it. Your plan then carries on from the next Saturday.` },
      { h: 'Clear one or clear all.', t: `You can clear defaults one at a time, or all at once. “Clear all” is all or nothing: your wallet must hold the full total for every defaulted investment, or none will be cleared.` },
      { h: 'Paid weeks, not calendar weeks.', t: `Your plan is counted in paid weeks. A plan of 50 weeks means 50 paid ${TERMS.thrift} payments. It does not end after 50 calendar weeks. A week you missed and cleared is paid late, so your investment becomes ${TERMS.due} later than it would have.` },
      { h: 'No other default charge.', t: `The double payment is the only charge for a default.` }, // CONFIRM
      { h: 'No deadline, but no progress.', t: `We do not set a deadline for clearing a default. Until you clear it, that investment waits: it does not move forward, cannot reach ${TERMS.due}, and cannot be cleared or paid out. Investments that are not in default carry on as normal. Your account is still subject to Section 12.` },
    ],
  },
  {
    id: 'clearance',
    title: `8. ${TERMS.due}, ${TERMS.clearance} and the ${TERMS.bonus}`,
    clauses: [
      { h: `When it is ${TERMS.due}.`, t: `Your investment becomes ${TERMS.due} after the last week is paid. It must have no unresolved default.` },
      { h: `Clearing.`, t: `To unlock your payout, you pay the ${TERMS.clearance} from your wallet yourself, in the app. It is never taken automatically. It is shown on your plan and is not refunded. After clearing, the investment is Cleared and you can request your withdrawal.` },
      { h: `The ${TERMS.bonus} has a condition.`, t: `Your payout is decided at the moment you clear. If at least one investment chained under yours is in good standing at that moment, you receive the full ${TERMS.total}. If none is, you receive only the total ${TERMS.thrift} you paid across the plan’s weeks, without the ${TERMS.bonus}.` },
      { h: 'The chain.', t: `Your investments are linked in order. Each new investment you open is placed under your most recent one, up to 50 in total. Your own chained investments use the same plan, and therefore the same amount, as your first investment. The first investment of a person you referred can be on any plan. When a person joins using your referral link or code, their first investment is placed under your most recent investment at that time. An investment under yours, whether your own next one or someone you referred, counts for this condition.` },
      { h: 'Referrals.', t: `Your referral link and code are a way to introduce Hifreety to people you know. They are a marketing feature. They are not a job or a business opportunity, and Hifreety pays no commission or cash reward for them. The only effect of a referral is the chain described above.` },
      { h: 'Good standing.', t: `An investment is in good standing when it is not in default and more than half of its weeks have been paid. The app works this out and shows it. You can see your chain and each investment’s standing under Chain & referrals.` },
      { h: 'You can wait.', t: `Before you clear, the app tells you whether the bonus would be awarded. If it would not, you may wait and clear later. Once you clear, the result is final and is not recalculated.` },
      { h: 'Understand this condition.', t: `Whether you receive the ${TERMS.bonus} depends partly on the investments under yours, some of which may belong to other people. You do not control them.` },
      { h: TERMS.incentives, t: `Where your plan offers ${TERMS.incentives}, they are not paid in cash. We arrange them with you after your investment is cleared, as described on your plan. They follow the same condition as the ${TERMS.bonus}.` }, // CONFIRM: incentives tied to the bonus condition
      { h: 'What is not included.', t: `The ${TERMS.activation}, ${TERMS.clearance} and default payments are costs of the Service. They are not part of the total ${TERMS.thrift} or the ${TERMS.total}.` },
    ],
  },
  {
    id: 'payouts',
    title: '9. Withdrawals and payouts',
    clauses: [
      { h: 'No early withdrawal.', t: `Money paid into an investment is paid out only after the investment is ${TERMS.due} and cleared. We do not offer cancellation or early withdrawal.` }, // CONFIRM
      { h: 'Requesting a payout.', t: `After clearing, you request your withdrawal in the app. The amount is the payout that was fixed when you cleared. The money goes to your bank account, not to your wallet.` },
      { h: 'Your payout account.', t: `You pick a bank account saved under Payout accounts, or add a new one. We check the account name with Paystack. You confirm it is right. We aim to pay only to an account in your own name, and may hold or refuse a payout to an account whose name does not match your profile until we have checked.` },
      { h: 'Our review.', t: `We review each withdrawal request before paying. We may approve it, or reject it with a reason that we show you. We may ask for more information. A payout is marked paid only after the transfer has been made.` },
      { h: 'How we pay.', t: `We pay by bank transfer through Paystack. Payments are processed automatically once approved, but your bank may still take up to ${PAYOUT_DAYS} working days to show the money. If a transfer fails, we will retry it or contact you.` },
      { h: 'Check your details.', t: `Hifreety is not responsible for a payout sent to a bank account you confirmed that turns out to be wrong or does not belong to you. Check the details carefully before you submit.` },
    ],
  },
  {
    id: 'records',
    title: '10. Payment records and problems',
    clauses: [
      { h: 'Everything is recorded.', t: `Every payment signal we receive and every wallet credit or debit is recorded, with a reference. You can see these references under Activity.` },
      { h: 'Something went wrong?', t: `If a transfer left your bank but did not show in your wallet, or a debit looks wrong, contact support with the amount, date and your bank’s reference. We will trace it using our records and Paystack’s, and fix it if we find an error. We may ask for a bank statement or other proof.` },
      { h: 'Fixing errors.', t: `If we find that an amount was credited or debited by mistake, we may correct it. Corrections are shown as new entries in your records. We do not erase history.` },
      { h: 'Fake proof.', t: `Do not send altered or fake payment proof. See Section 12.` },
    ],
  },
  {
    id: 'data',
    title: '11. Your information',
    clauses: [
      { h: 'What we collect.', t: `Your name, phone number, email, BVN, bank account details for payouts, an optional profile photo, and records of your payments and use of the Service.` },
      { h: 'Why.', t: `To run your account and payments, to confirm who you are, to prevent fraud, to keep records the law requires, and to contact you about your account.` },
      { h: 'Who sees it.', t: `Our team sees what is needed to run the Service. We share information with Paystack and other service providers who help us run it, and with authorities where the law requires. We do not sell your personal information.` },
      { h: 'Your rights.', t: `We handle personal data in line with the Nigeria Data Protection Act 2023. You may ask to see, correct or delete your information, subject to the records we must keep by law. Contact support to do so.` },
    ],
  },
  {
    id: 'conduct',
    title: '12. Fair use',
    clauses: [
      { t: `You agree not to: give false details; use another person’s name, BVN or bank account; upload fake or altered payment proof; use the Service for money laundering, fraud or any unlawful purpose; try to break into, overload or misuse the app; or open accounts in a way meant to get around our limits.` },
      { h: 'What we may do.', t: `If we have reason to believe you broke these rules, we may suspend your account, pause or hold payouts while we investigate, and report to the authorities. If fake payment proof or fraud is confirmed, we may close the account. Where we close an account, we will deal with the money in it as the law requires.` },
    ],
  },
  {
    id: 'risks',
    title: '13. Risks and what we do not promise',
    clauses: [
      { h: 'Read this carefully.', t: `The figures on a plan are fixed terms published by Hifreety. They are not a bank deposit and are not insured by the Nigeria Deposit Insurance Corporation. Your ${TERMS.thrift} is money you commit for the whole plan and cannot take back early. Only commit what you can leave in the plan until it is ${TERMS.due}.` },
      { h: `The ${TERMS.bonus} is not guaranteed.`, t: `It is paid only if the condition in Section 8 is met.` },
      { h: 'Your responsibility.', t: `Keep your wallet funded on Saturdays. Missing a Saturday costs you double the missed ${TERMS.thrift}. Keep your wallet active too: after ${WALLET_INACTIVITY_DAYS} days without any funding or payment, the balance in it is cleared.` },
      ...(info.regulatoryStatus ? [{ h: 'Our status.', t: info.regulatoryStatus }] : []),
    ],
  },
  {
    id: 'liability',
    title: '14. Our responsibility',
    clauses: [
      { t: `We work to keep the Service accurate and available, but we cannot promise it will always run without interruption or error.` },
      { t: `We are not responsible for: delays or failures at your bank, Paystack or your network; mistakes in details you gave us; loss caused by someone using your login because you did not keep it safe; or events outside our control.` },
      { t: `Where we are at fault, our responsibility to you is limited to the amounts you actually paid into the affected investment, to the extent the law allows. Nothing in these Terms removes any right you have under Nigerian consumer-protection law that cannot be removed.` },
    ],
  },
  {
    id: 'death',
    title: '15. If a member dies or cannot manage their account',
    clauses: [
      { t: `If a member dies or becomes unable to manage their account, a next of kin or legal representative may contact support. We will ask for proof (such as a death certificate and identification) and will handle the account in line with Nigerian law. We cannot pay out to anyone until we have verified their right to the money.` }, // CONFIRM
    ],
  },
  {
    id: 'law',
    title: '16. Notices, contact and the law',
    clauses: [
      { h: 'How we reach you.', t: `We will contact you through in-app notifications, your email address and your phone number. We may send notices and announcements about the Service this way, for example about plans, payments, these Terms or changes to the app. Keep your details up to date.` },
      { h: 'How to reach us.', t: `Use Help & support in the app.` },
      { h: 'Complaints.', t: `If you are unhappy, tell support first and give us a fair chance to put it right.` },
      { h: 'Governing law.', t: `These Terms are governed by the laws of the Federal Republic of Nigeria. If a dispute cannot be settled by talking, the courts of Lagos State, Nigeria may hear it.` }, // CONFIRM jurisdiction
      { h: 'General.', t: `If any part of these Terms is found invalid, the rest still applies. If we delay in enforcing a right, we have not given it up. These Terms, with your plan’s terms, are the whole agreement between you and us about the Service.` },
    ],
  },
]; }
