// Public landing page. Visitors without a session see this at "/" (middleware rewrites "/" here);
// signed-in members still get the app at "/". No plan amounts are written here: they live in the database and
// are shown inside the app, after sign-in. The costs and conditions are stated here on purpose, before sign-up.
import type { Metadata } from 'next';
import { Banknote, Check, Landmark, Phone, Stamp, UserRoundPlus, type LucideIcon } from 'lucide-react';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal } from '@/lib/legal';
import { normalizeFlags } from '@/lib/features';
import { normalizeRules } from '@/lib/rules';
import { BONUS_RULE, MAINTENANCE, PAYOUT_DAYS, TERMS } from '@/lib/terms';
import '../landing.css';

export const metadata: Metadata = {
  title: 'Hifreety Empowerment: weekly thrift, on your own days',
  description: 'Choose a plan, add money by bank transfer on any day, and save a fixed amount each week. Hifreety Empowerment Foundation is an NGO, not a bank.',
};
export const dynamic = 'force-dynamic';

const PAID = 14; const WEEKS = 25; // an example card, not a member's figures

export default async function Welcome() {
  // Business details are filled in by admins. If they cannot be read, the page simply leaves them out.
  const supa = await userClient();
  const [{ data }, fl, rl] = await Promise.all([supa.rpc('get_legal_info'), supa.rpc('get_feature_flags'), supa.rpc('get_public_rules')]);
  const rules = normalizeRules(rl.data);
  const info = normalizeLegal(data);
  const flags = normalizeFlags(fl.data); const open = flags.new_signups; // admins can close new sign-ups (Admin -> Features)
  const year = new Date().getFullYear();

  const steps: [string, string, LucideIcon][] = [
    ['Create your account', 'Add your name, phone number, BVN, bank account and next of kin.', UserRoundPlus],
    ['Add money', 'We give you your own account number. Transfer to it from any bank app, on any day you like.', Landmark],
    ['Fill your card', `At ${MAINTENANCE}, your weekly amount is collected from your wallet and the week is marked on your card.`, Stamp],
    ['Withdraw', `After the last week, pay the ${TERMS.clearance} and request your payout. It is expected in your bank within ${PAYOUT_DAYS} working days.`, Banknote],
  ];
  const facts: [string, string][] = [
    ['There are two fees', `An ${TERMS.activation} when you start and a ${TERMS.clearance} at the end. You see both amounts before you agree to anything.`],
    ['Starting is a commitment', `After you start your first plan, you pay the next ${rules.activation_advance_weeks} weeks together within ${rules.activation_window_hours} hours. If you do not, it is reversed and nothing is refunded.`],
    ['A missed week costs double', `You have all week to add money. If your wallet is still short at ${MAINTENANCE}, that week goes into default. You pay twice the weekly amount to continue.`],
    [`The ${TERMS.bonus} has a condition`, `${BONUS_RULE} Otherwise you receive only the weekly amounts you paid in.`],
  ];
  const cta = open ? <a className="btn ok" href="/login?mode=signup">Create an account</a> : <p className="lp-closed">New sign-ups are closed right now.</p>;

  return <div className="lp">
    <header className="lp-nav"><div className="lp-wrap">
      <a href="/" className="lp-brand" aria-label="Hifreety Empowerment"><img src="/logo-mark.png" alt="" /><span><b>Hifreety</b><small>Empowerment</small></span></a>
      <a className="btn ghost" href="/login">Sign in</a>
    </div></header>

    <main>
      <section className="lp-hero"><div className="lp-wrap">
        <div>
          <h1>Save every week, on the days that suit you</h1>
          <p>Choose a plan and add money from your bank app on any day. Each week, your fixed amount is collected and your card is marked.</p>
          <div className="lp-cta">{cta}<a className="link" href="#how">See how it works</a></div>
        </div>
        <figure className="lp-card" aria-label="Example of a thrift card with 14 of 25 weeks paid">
          <div className="lp-card-top"><b>Thrift card</b><span>Example</span></div>
          <div className="lp-boxes" aria-hidden="true">{Array.from({ length: WEEKS }, (_, i) => <i key={i} className={i < PAID ? 'paid' : i === PAID ? 'now' : ''} style={{ ['--i' as string]: i }}><span>{i + 1}</span>{i < PAID && <Check />}</i>)}</div>
          <figcaption>{PAID} of {WEEKS} weeks paid</figcaption>
        </figure>
      </div></section>

      <section className="lp-how" id="how"><div className="lp-wrap">
        <h2>How it works</h2>
        <ol>{steps.map(([t, d, Icon], i) => <li key={t}><Icon size={40} strokeWidth={1.5} aria-hidden="true" /><h3>{i + 1}. {t}</h3><p>{d}</p></li>)}</ol>
      </div></section>

      {flags.foodie && <section className="lp-food"><div className="lp-wrap">
        <div><h2>Save for foodstuff too</h2><p>With Foodie, you pay a fixed amount each month and receive a foodstuff package in the delivery month. See the packages after you sign in.</p>
          <div className="lp-cta"><a className="btn ok" href={open ? '/login?mode=signup' : '/login'}>Start saving</a></div></div>
      </div></section>}

      <section className="lp-know"><div className="lp-wrap">
        <div><h2>Know this before you start</h2><p>No surprises later. Read these four points, then decide.</p></div>
        <dl>{facts.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
      </div></section>

      <section className="lp-end"><div className="lp-wrap">
        <h2>Questions? Talk to a person</h2>
        <p>{info.regulatoryStatus || `${info.entity || 'Hifreety Empowerment Foundation'} is a non-governmental organisation. It is not a bank.`} Read our <a href="/about">About page</a> and <a href="/terms">full Terms</a> any time.</p>
        <div className="lp-cta">{info.supportPhone && <a className="btn ghost" href={`tel:${info.supportPhone.replace(/[^+\d]/g, '')}`}><Phone size={20} aria-hidden="true" /> Call {info.supportPhone}</a>}{cta}</div>
      </div></section>
    </main>

    <footer className="lp-foot"><div className="lp-wrap">
      <div>
        <b>{info.entity || 'Hifreety Empowerment Foundation'}{info.rcNumber ? `, RC ${info.rcNumber}` : ''}</b>
        {info.address && <p>{info.address}</p>}
        {info.supportEmail && <p><a href={`mailto:${info.supportEmail}`}>{info.supportEmail}</a></p>}
        {info.supportHours && <p>{info.supportHours}</p>}
        <p>© {year} Hifreety</p>
      </div>
      <nav aria-label="Legal"><a href="/about">About us</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a></nav>
    </div></footer>
  </div>;
}
