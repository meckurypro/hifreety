// Public page: readable before sign-up (middleware allows /privacy without a session).
// The text describes what this app actually does. If the app starts collecting or sharing anything new
// (analytics, a new provider), update the sections below and the date.
import type { Metadata } from 'next';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal, BRAND } from '@/lib/legal';

export const metadata: Metadata = { title: 'Privacy Policy · Hifreety Empowerment' };
export const dynamic = 'force-dynamic';

const EFFECTIVE = '5 December 2026';
type Sec = { id: string; title: string; p: string[] };
const SECTIONS: Sec[] = [
  { id: 'who', title: 'Who we are', p: [
    'Hifreety Empowerment Foundation (“Hifreety”, “we”) runs this platform. We decide why and how your personal information is used, which makes us the data controller under the Nigeria Data Protection Act 2023.',
    'The contact details at the end of this page are how to reach us about your information.'] },
  { id: 'collect', title: 'What we collect', p: [
    'Details you give us: your full name, phone number, email address and password when you sign up; your profile photo if you add one; your home address; your gender and date of birth if you choose to add them; your Bank Verification Number (BVN); the bank accounts you save for payouts; and your next of kin’s name, relationship, phone number and address. Please make sure your next of kin agrees to you giving us their details.',
    'Details created by using the platform: your wallet records, contributions, Foodie enrolments, payments, withdrawals, notifications, referral code and who referred you, and the version of the Terms you accepted and when.',
    'Technical details: basic information your browser sends when you use the platform, such as your IP address, kept in security and payment logs.',
    'We do not collect your card details. Payments and transfers are handled by Paystack.'] },
  { id: 'use', title: 'Why we use it', p: [
    'To create and run your account, hold your wallet records, take your Weekly Thrift and Foodie contributions, and pay you out. This is needed to carry out our agreement with you.',
    'To confirm who you are. Your BVN is checked with Paystack against the name on your profile, and a payout account is checked before it is saved. This protects you and us from fraud, and supports our legal duties.',
    'To keep the platform safe and to investigate payment problems. Every payment signal is logged so a glitch can be traced and verified.',
    'To send you notices about your account, and announcements from Hifreety. You will see them in the app and, where we choose, by email.'] },
  { id: 'bvn', title: 'Your BVN', p: [
    'Your BVN is stored encrypted. It is only read by our server to run the identity check, and it is never shown in full again, including to you. Our administrators see only the last four digits, and only when a check could not be completed automatically.',
    'One BVN can be used on a limited number of accounts. This limit is set by us and is there to prevent abuse.'] },
  { id: 'share', title: 'Who we share it with', p: [
    'Paystack: to give you a funding account number, verify your BVN and bank accounts, process payments and send payouts.',
    'Supabase: our database and sign-in provider, where your information is stored.',
    'Vercel: our hosting provider.',
    'An email provider, when we send you an email.',
    'These providers act for us and may handle your information outside Nigeria. We share only what each one needs. We may also disclose information when the law, a court or a regulator requires it. We do not sell your information.'] },
  { id: 'keep', title: 'How long we keep it', p: [
    'We keep your account information while your account is open. Financial records, including payments and wallet entries, are kept for as long as the law requires us to keep them, even after an account is closed, and they are never edited or deleted from history.'] },
  { id: 'secure', title: 'How we protect it', p: [
    'Access to records is limited by who you are: you can see your own records, and administrators can see what their role needs. Sensitive actions by administrators are logged. Passwords are handled by our sign-in provider and are not readable by us. Your profile photo is stored privately and shown through short-lived links.',
    'No system is perfectly secure. Keep your password private and tell us at once if you think someone else has used your account.'] },
  { id: 'cookies', title: 'Cookies', p: [
    'We use only the cookies and storage needed to keep you signed in and the app working. We do not use advertising cookies or sell your browsing activity.'] },
  { id: 'rights', title: 'Your rights', p: [
    'You can ask to see the information we hold about you, to correct it, to object to how it is used, and to ask for it to be deleted. Some records, such as financial ones, we must keep by law, and we will tell you when that applies.',
    'You can update your name, phone number and photo in the app. If you are unhappy with how we handle your information, you may also complain to the Nigeria Data Protection Commission.'] },
  { id: 'children', title: 'Young people', p: [
    'Anyone with a bank account in their own name can use the platform. If a parent or guardian has a concern about information we hold about a young person, tell us and we will look into it.'] },
  { id: 'changes', title: 'Changes to this policy', p: [
    'When we change this policy we will update the date above. For significant changes we will tell members in the app before they take effect.'] },
];

export default async function PrivacyPage() {
  const { data } = await (await userClient()).rpc('get_legal_info');
  const info = normalizeLegal(data);
  const hasContact = !!(info.entity || info.address || info.supportEmail || info.supportPhone || info.rcNumber);
  return <div className="legal-page">
    <header className="legal-top"><a href="/"><img src="/logo.png" alt="Hifreety Empowerment" /></a><a className="link" href="/login">Sign in</a></header>
    <main className="legal-wrap">
      <article className="legal">
        <h1 className="legal-title">Privacy Policy</h1>
        <p className="fine legal-meta">{info.entity || BRAND} · Effective {EFFECTIVE}</p>
        <nav className="legal-toc" aria-label="Sections">{SECTIONS.map(s => <a key={s.id} href={`#${s.id}`}>{s.title}</a>)}</nav>
        {SECTIONS.map((s, si) => <section key={s.id} id={s.id} className="legal-sec">
          <h2>{s.title}</h2>
          {s.p.map((t, ci) => <p key={ci} className="legal-clause"><span className="legal-n">{si + 1}.{ci + 1}</span><span>{t}</span></p>)}
        </section>)}
        {hasContact && <section className="legal-sec">
          <h2>Contact</h2>
          {info.entity && <p className="legal-clause"><span>{info.entity}{info.rcNumber ? ` · RC ${info.rcNumber}` : ''}</span></p>}
          {info.address && <p className="legal-clause"><span>{info.address}</span></p>}
          {info.supportEmail && <p className="legal-clause"><span>{info.supportEmail}</span></p>}
          {info.supportPhone && <p className="legal-clause"><span>{info.supportPhone}{info.supportHours ? ` · ${info.supportHours}` : ''}</span></p>}
        </section>}
        <p className="fine legal-end">Read together with our <a href="/terms">Terms &amp; Conditions</a>.</p>
      </article>
    </main>
  </div>;
}
