// Public guide: how Hifreety works, start to finish, with the real prices. Readable without an account (middleware).
// Every figure comes from the database: plans and Foodie from get_public_plans(), rules from get_public_rules().
import type { Metadata } from 'next';
import { Phone } from 'lucide-react';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal } from '@/lib/legal';
import { normalizeFlags } from '@/lib/features';
import { merchPrice, normalizeRules } from '@/lib/rules';
import { getPublicPlans, startCost } from '@/lib/publicPlans';
import { BONUS_RULE, MAINTENANCE, PAYOUT_DAYS, TERMS } from '@/lib/terms';
import PublicShell, { FoodieCards, PlanCards, openFoodie } from '@/components/PublicShell';
import { naira } from '@/components/foodie/foodie-utils';
import '../landing.css';

export const metadata: Metadata = {
  title: 'How it works · Hifreety Empowerment',
  description: 'What you pay to start, what you save each week, what you receive at the end, and what happens if you miss a week.',
};
export const dynamic = 'force-dynamic';

export default async function HowItWorks() {
  const supa = await userClient();
  const [lg, fl, rl, pub] = await Promise.all([supa.rpc('get_legal_info'), supa.rpc('get_feature_flags'), supa.rpc('get_public_rules'), getPublicPlans(supa)]);
  const info = normalizeLegal(lg.data); const flags = normalizeFlags(fl.data); const r = normalizeRules(rl.data);
  const plans = flags.new_investments ? pub?.plans ?? [] : []; const foodie = flags.foodie ? openFoodie(pub?.foodie ?? []) : [];
  const href = flags.new_signups ? '/login?mode=signup' : '/login';
  const ex = plans[0]; const c = ex && startCost(ex, r.activation_advance_weeks); // the worked example
  const missed = ex && Math.round(ex.weekly_amount_kobo * ex.default_clearance_multiplier);
  const merch = merchPrice(r.merch, naira); const minMerch = r.merch.length ? Math.min(...r.merch.map(m => m.price_kobo)) : 0;

  const steps: [string, string][] = [
    ['Create your account', 'Add your name, phone number, address, BVN, your own bank account and your next of kin.'],
    ['Add money to your wallet', 'You get your own account number. Transfer to it from any bank app, on any day, all at once or bit by bit.'],
    ['Start your first contribution', `Pay the ${TERMS.activation}. Then pay your first ${r.activation_advance_weeks} weeks together within ${r.activation_window_hours} hours. If you do not, your activation is reversed and nothing is refunded.`],
    ['Save every week', `Keep your weekly amount in your wallet. It is collected at ${MAINTENANCE}, which is midnight on Friday night, and the week is marked on your card.`],
    ['Clear and withdraw', `After your last week, pay the ${TERMS.clearance} and ask for your payout.${merch ? ` Before your first clearance, buy a Hifreety T-shirt or cap in the app (${merch}). You pay for it once.` : ''} Your payout is expected in your bank account within ${PAYOUT_DAYS} working days.`],
  ];
  const faqs: [string, string][] = [
    ['Must I pay on Saturday?', `No. Add money on any day of the week. Just have your weekly amount in your wallet before ${MAINTENANCE}.`],
    ['Can I pay everything at once?', `Yes, you can put the full amount in your wallet at once.${ex ? ` On the ${ex.name}, you save ${naira(c!.saved)} in total. With the ${TERMS.activation}, ${TERMS.clearance}${minMerch ? ' and your one-time T-shirt or cap' : ''}, the full amount is ${naira(c!.saved + ex.registration_fee_kobo + ex.maturity_fee_kobo + minMerch)}.` : ''} After your first ${r.activation_advance_weeks} weeks, your weekly amount is still collected one week at a time, so your payout date does not change. Money in your wallet is not sent back to your bank.`],
    ['What if I miss a week?', `If your wallet is short at system maintenance, that week goes into default. You pay ${missed ? `${naira(missed)} instead of ${naira(ex.weekly_amount_kobo)} on the ${ex.name}, which is double,` : 'double that week’s amount'} to continue, and it counts as that week paid. After ${r.suspension_weeks} weeks in a row in default, your account is suspended.`],
    [`How do I get the ${TERMS.bonus}?`, `${BONUS_RULE} You do not have to refer anyone: you can open another contribution of your own.`],
    ['How are contributions linked?', 'In order. If you have three, the second is linked to the first and the third to the second. The last one has nothing linked to it until you open another, or a friend who joined with your invite code starts theirs. If you open another after that, it joins your chain and your friend moves to the end, under the new one. A friend counts for one bonus only. Once you clear a contribution with its bonus, the friends under it stay there. If your last contribution is cleared, your next one starts a new chain and needs another of your own, or another friend, under it.'],
    ['Can I have more than one contribution?', `Yes. You can start several at the same time, and have up to 50 on one account. Each one has its own ${TERMS.activation}, weekly amount, ${TERMS.clearance} and payout, and all of them use the same plan. When you activate your account, pay the ${TERMS.activation} for each one, then the first ${r.activation_advance_weeks} weeks of all of them together within ${r.activation_window_hours} hours. To add more later, pay the ${TERMS.activation} and first week of each new one together.`],
    ...(plans.some(p => p.incentive_title) ? [['How do I collect my incentive?', `In person, after your contribution is cleared. Wear your Hifreety T-shirt or cap. Incentives follow the same condition as the ${TERMS.bonus}.`]] as [string, string][] : []),
    ...(merch ? [['Must I buy a T-shirt or cap?', `Yes, one of them, once. Every member buys a Hifreety T-shirt or cap before their first clearance. It costs ${merch} and is paid from your wallet. You collect it at the Hifreety office. You do not pay for it again on later contributions.`]] as [string, string][] : []),
    ['Which money is not refunded?', `The ${TERMS.activation}, the ${TERMS.clearance}, your T-shirt or cap and any payment for a missed week are costs. They are not part of what you save. Money in your wallet is for paying inside Hifreety and is not sent back to your bank.`],
    ['Is Hifreety a bank?', `${info.regulatoryStatus || 'Hifreety Empowerment Foundation is a non-governmental organisation. It is not a bank.'} Your wallet earns no interest.`],
  ];

  return <PublicShell info={info}>
    <section className="lp-page-top"><div className="lp-wrap">
      <h1>How Hifreety works</h1>
      <p>What you pay to start, what you save, what you receive, and what happens if you miss a week. Read it before you create an account.</p>
      <nav className="lp-jump" aria-label="On this page">{plans.length > 0 && <a href="#plans">Plans and prices</a>}{ex && <a href="#example">Worked example</a>}<a href="#steps">Step by step</a>{foodie.length > 0 && <a href="#foodie">Foodie</a>}<a href="#questions">Questions</a></nav>
    </div></section>

    {plans.length > 0 && <section className="lp-sec" id="plans"><div className="lp-wrap">
      <h2>Weekly savings plans</h2>
      <PlanCards plans={plans} advanceWeeks={r.activation_advance_weeks} href={href} />
    </div></section>}

    {ex && c && <section className="lp-sec tint" id="example"><div className="lp-wrap lp-split">
      <div><h2>Your money, from start to finish</h2><p>An example with one contribution on the {ex.name}.</p></div>
      <ol className="lp-ledger">
        <li><b>On the day you start</b><p>{TERMS.activation}</p><strong>{naira(c.dayOne)}</strong></li>
        {c.advance > 0 && <li><b>Within {r.activation_window_hours} hours</b><p>Your first {c.advance} {c.advance === 1 ? 'week' : 'weeks'} together. You need {naira(c.total)} in all to get going.</p><strong>{naira(c.next)}</strong></li>}
        <li><b>Each week after that</b><p>For the {c.weeksLeft} weeks left</p><strong>{naira(ex.weekly_amount_kobo)}</strong></li>
        {minMerch > 0 && <li><b>Before your first clearance</b><p>A Hifreety T-shirt or cap. You pay for it once, not on every contribution.</p><strong>{naira(minMerch)}</strong></li>}
        <li><b>At the end</b><p>{TERMS.clearance}, to unlock your payout</p><strong>{naira(ex.maturity_fee_kobo)}</strong></li>
        {ex.bonus_kobo > 0 && <li className="get"><b>You receive, with the {TERMS.bonus}</b><p>Your {naira(c.saved)} savings + {naira(ex.bonus_kobo)} bonus{ex.incentive_title ? `, plus ${TERMS.incentives.toLowerCase()}` : ''}. {BONUS_RULE}</p><strong>{naira(ex.fixed_maturity_amount_kobo)}</strong></li>}
        <li className="get"><b>You receive{ex.bonus_kobo > 0 ? `, without the ${TERMS.bonus}` : ''}</b><p>The weekly amounts you saved</p><strong>{naira(c.saved)}</strong></li>
      </ol>
    </div></section>}

    <section className="lp-sec" id="steps"><div className="lp-wrap lp-split">
      <div><h2>Step by step</h2></div>
      <ol className="lp-steps">{steps.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}</ol>
    </div></section>

    {foodie.length > 0 && <section className="lp-sec earth" id="foodie"><div className="lp-wrap">
      <h2>Foodie: save for foodstuff</h2>
      <p className="lp-lead">Register a slot, choose a package and pay each month by bank transfer. When every month is paid, you receive your foodstuff. You can join after saving has started where the package allows it, and pay the earlier months.</p>
      <FoodieCards list={foodie} slotFee={pub?.foodie_slot_fee_kobo ?? 0} href={href} />
      <p className="lp-note">Refer a friend to Foodie and earn {naira(r.foodie_referral_bonus_kobo)} in your wallet when their first registration is confirmed.</p>
    </div></section>}

    <section className="lp-know" id="questions"><div className="lp-wrap">
      <div><h2>Questions people ask</h2></div>
      <dl>{faqs.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
    </div></section>

    <section className="lp-end"><div className="lp-wrap">
      <h2>Ready to start?</h2>
      <p>Read the <a href="/terms">full Terms</a> any time. If something is not clear, talk to us first.</p>
      <div className="lp-cta">{info.supportPhone && <a className="btn ghost" href={`tel:${info.supportPhone.replace(/[^+\d]/g, '')}`}><Phone size={20} aria-hidden="true" /> Call {info.supportPhone}</a>}{flags.new_signups ? <a className="btn ok" href={href}>Create an account</a> : <p className="lp-closed">New sign-ups are closed right now.</p>}</div>
    </div></section>
  </PublicShell>;
}
