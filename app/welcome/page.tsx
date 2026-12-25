// Public landing page. Visitors without a session see this at "/" (middleware rewrites "/" here);
// signed-in members still get the app at "/". Plan and Foodie prices are shown before sign-up (owner decision, December
// 2026) but never written here: they come from the database through get_public_plans(). The costs and conditions are stated here on purpose, before sign-up.
import type { Metadata } from 'next';
import { ArrowRight, Banknote, Landmark, Phone, Stamp, UserRoundPlus, type LucideIcon } from 'lucide-react';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal } from '@/lib/legal';
import { normalizeFlags } from '@/lib/features';
import { merchPrice, normalizeRules } from '@/lib/rules';
import { BONUS_RULE, MAINTENANCE, PAYOUT_DAYS, TERMS } from '@/lib/terms';
import { getPublicPlans } from '@/lib/publicPlans';
import PublicShell, { FoodieCards, PlanSummary, openFoodie } from '@/components/PublicShell';
import DreamHero from '@/components/DreamHero';
import { naira } from '@/components/foodie/foodie-utils';
import SignedInRedirect from '@/components/SignedInRedirect';
import '../landing.css';

export const metadata: Metadata = {
  title: 'Hifreety Empowerment: weekly thrift, on your own days',
  description: 'Choose a plan, add money by bank transfer on any day, and save a fixed amount each week. Hifreety Empowerment Foundation is an NGO, not a bank.',
};
export const dynamic = 'force-dynamic';

export default async function Welcome() {
  // Business details are filled in by admins. If they cannot be read, the page simply leaves them out.
  const supa = await userClient();
  const [{ data }, fl, rl, pub] = await Promise.all([supa.rpc('get_legal_info'), supa.rpc('get_feature_flags'), supa.rpc('get_public_rules'), getPublicPlans(supa)]);
  const rules = normalizeRules(rl.data);
  const info = normalizeLegal(data);
  const flags = normalizeFlags(fl.data); const open = flags.new_signups; // admins can close new sign-ups (Admin -> Features)
  const plans = flags.new_investments ? pub?.plans ?? [] : []; const foodie = flags.foodie ? openFoodie(pub?.foodie ?? []) : [];
  const least = plans.length ? Math.min(...plans.map(p => p.weekly_amount_kobo)) : 0;
  const merch = merchPrice(rules.merch, naira);
  const start = open ? '/login?mode=signup' : '/login';

  const steps: [string, string, LucideIcon][] = [
    ['Create your account', 'Add your name, phone number, BVN, bank account and next of kin.', UserRoundPlus],
    ['Add money', 'We give you your own account number. Transfer to it from any bank app, on any day you like.', Landmark],
    ['Fill your card', `At ${MAINTENANCE}, your weekly amount is collected from your wallet and the week is marked on your card.`, Stamp],
    ['Withdraw', `After the last week, pay the ${TERMS.clearance} and request your payout. The first time, buy your Hifreety T-shirt or cap before you clear. Your payout is expected in your bank within ${PAYOUT_DAYS} working days.`, Banknote],
  ];
  const facts: [string, string][] = [
    ['What you pay besides your savings', `An ${TERMS.activation} when you start and a ${TERMS.clearance} at the end of each contribution.${merch ? ` Before your first clearance, you also buy a Hifreety T-shirt or cap (${merch}), once.` : ''} You see every amount before you agree to anything.`],
    ['Starting is a commitment', `After you pay the Activation Fee, pay your first ${rules.activation_advance_weeks} weeks together within ${rules.activation_window_hours} hours. If you do not, your activation is reversed and nothing is refunded.`],
    ['A missed week costs double', `You have all week to add money. If your wallet is still short at ${MAINTENANCE}, that week goes into default. You pay twice the weekly amount to continue.`],
    [`The ${TERMS.bonus} has a condition`, `${BONUS_RULE} If not, you receive only the weekly amounts you paid in.`],
  ];
  const cta = open ? <a className="btn ok" href="/login?mode=signup">Create an account</a> : <p className="lp-closed">New sign-ups are closed right now.</p>;

  return <PublicShell info={info}>
    <SignedInRedirect />
      <section className="lp-hero"><div className="lp-wrap">
        <div>
          <h1>Start small. Finish something big.</h1>
          <p>School fees, stock for the shop, a December to remember. Put aside {least ? `from ${naira(least)}` : 'a little'} every week and watch your plan come together.</p>
          <div className="lp-cta">{cta}<a className="lp-more-link" href="/how-it-works">See how it works <ArrowRight size={20} aria-hidden="true" /></a></div>
        </div>
        <DreamHero plan={plans[0] ? { name: plans[0].name, weekly_amount_kobo: plans[0].weekly_amount_kobo, duration_weeks: plans[0].duration_weeks } : null} />
      </div></section>

      {plans.length > 0 && <section className="lp-sec" id="plans"><div className="lp-wrap">
        <h2>Weekly savings plans</h2>
        <PlanSummary plans={plans} href={start} />
      </div></section>}

      <section className="lp-how" id="how"><div className="lp-wrap">
        <h2>How it works</h2>
        <ol>{steps.map(([t, d, Icon], i) => <li key={t}><Icon size={40} strokeWidth={1.5} aria-hidden="true" /><h3>{i + 1}. {t}</h3><p>{d}</p></li>)}</ol>
        {!plans.length && <div className="lp-cta mid"><a className="btn ghost" href="/how-it-works">Read the full guide</a></div>}
      </div></section>

      {flags.foodie && <section className="lp-food"><div className="lp-wrap">
        <div><h2>Save for foodstuff too</h2><p>With Foodie, you pay a fixed amount each month and receive a foodstuff package in the delivery month.{foodie.length ? '' : ' See the packages after you sign in.'}</p>
          {!foodie.length && <div className="lp-cta"><a className="btn ok" href={start}>Start saving</a></div>}</div>
        {foodie.length > 0 && <FoodieCards list={foodie} slotFee={pub?.foodie_slot_fee_kobo ?? 0} href={start} brief />}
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
  </PublicShell>;
}
