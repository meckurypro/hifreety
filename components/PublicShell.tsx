// components/PublicShell.tsx
// Header, footer and price cards shared by the public pages (landing, How it works). No hooks, no fetching.
import type { ReactNode } from 'react';
import type { LegalInfo } from '@/lib/legal';
import { BONUS_RULE, TERMS } from '@/lib/terms';
import { startCost, type PublicFoodie, type PublicPlan } from '@/lib/publicPlans';
import { enrolmentOpen, lastSavingMonth, monthLong, monthYearShort, naira } from '@/components/foodie/foodie-utils';

export default function PublicShell({ info, children }: { info: LegalInfo; children: ReactNode }) {
  return <div className="lp">
    <header className="lp-nav"><div className="lp-wrap">
      <a href="/" className="lp-brand" aria-label="Hifreety Empowerment"><img src="/logo-mark.png" alt="" /><span><b>Hifreety</b><small>Empowerment</small></span></a>
      <nav aria-label="Main"><a className="lp-navlink" href="/how-it-works">How it works</a><a className="btn ghost" href="/login">Sign in</a></nav>
    </div></header>
    <main>{children}</main>
    <footer className="lp-foot"><div className="lp-wrap">
      <div>
        <b>{info.entity || 'Hifreety Empowerment Foundation'}{info.rcNumber ? `, RC ${info.rcNumber}` : ''}</b>
        {info.address && <p>{info.address}</p>}
        {info.supportEmail && <p><a href={`mailto:${info.supportEmail}`}>{info.supportEmail}</a></p>}
        {info.supportHours && <p>{info.supportHours}</p>}
        <p>© {new Date().getFullYear()} Hifreety</p>
      </div>
      <nav aria-label="Legal"><a href="/how-it-works">How it works</a><a href="/about">About us</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a></nav>
    </div></footer>
  </div>;
}

const Rows = ({ rows }: { rows: [string, string][] }) => <dl className="lp-rows">{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>;

/** Landing page: weekly amount, how long, the total saved, and what you receive. Fees and the full bonus rule are in the guide. */
export function PlanSummary({ plans, href }: { plans: PublicPlan[]; href: string }) {
  const bonus = plans.some(p => p.bonus_kobo > 0 || p.incentive_title);
  return <>
    <div className="lp-prices">{plans.map(p => { const extra = p.bonus_kobo > 0 ? 'bonus' : p.incentive_title ? 'incentive' : ''; const saved = naira(p.weekly_amount_kobo * p.duration_weeks); return <article key={p.id} className="lp-price">
      <h3>{p.name}</h3>
      <p className="lp-amt"><b>{naira(p.weekly_amount_kobo)}</b> a week for {p.duration_weeks} weeks</p>
      <Rows rows={[...(extra ? [['You save in total', saved]] as [string, string][] : []), [extra ? `Receive with ${extra}*` : 'You receive', extra ? `${naira(p.fixed_maturity_amount_kobo)}${p.incentive_title ? ` + ${p.incentive_title.toLowerCase()}` : ''}` : saved]]} />
      <a className="btn ok" href={href}>Start saving</a>
    </article>; })}</div>
    <div className="lp-more">
      {bonus && <p className="lp-note">*Includes a bonus. To receive it, you need another active contribution linked to yours: either your own, or that of a friend you invited. The guide explains the full condition.</p>}
      <a className="btn ghost" href="/how-it-works">Read the full guide</a>
    </div>
  </>;
}

export function PlanCards({ plans, advanceWeeks, href }: { plans: PublicPlan[]; advanceWeeks: number; href: string }) {
  return <>
    <div className="lp-prices">{plans.map(p => { const c = startCost(p, advanceWeeks); return <article key={p.id} className="lp-price">
      <h3>{p.name}</h3>
      <p className="lp-amt"><b>{naira(p.weekly_amount_kobo)}</b> a week for {p.duration_weeks} weeks</p>
      <Rows rows={[
        ['You save in total', naira(c.saved)],
        ...(p.bonus_kobo > 0 ? [[`${TERMS.bonus}*`, naira(p.bonus_kobo)]] as [string, string][] : []),
        ...(p.incentive_title ? [[`${TERMS.incentives}*`, p.incentive_title]] as [string, string][] : []),
        [p.bonus_kobo > 0 ? `${TERMS.total} with bonus*` : TERMS.total, naira(p.fixed_maturity_amount_kobo)],
        [`${TERMS.activation}, once`, naira(p.registration_fee_kobo)],
        [`${TERMS.clearance}, at the end`, naira(p.maturity_fee_kobo)],
      ]} />
      <a className="btn ok" href={href}>Start saving</a>
    </article>; })}</div>
    {plans.some(p => p.bonus_kobo > 0 || p.incentive_title) && <p className="lp-note"><b>*The {TERMS.bonus} has a condition.</b> {BONUS_RULE} If not, you receive only the weekly amounts you saved. {TERMS.incentives} follow the same condition.</p>}
  </>;
}

export const openFoodie = (list: PublicFoodie[]) => list.filter(f => enrolmentOpen(f));

export function FoodieCards({ list, slotFee, href, brief }: { list: PublicFoodie[]; slotFee: number; href: string; brief?: boolean }) {
  return <div className="lp-prices">{list.map(f => <article key={f.id} className="lp-price">
    <h3>{f.name}</h3>
    <p className="lp-amt"><b>{naira(f.monthly_amount_kobo)}</b> a month for {f.months} {f.months === 1 ? 'month' : 'months'}</p>
    <Rows rows={[
      ...(brief ? [] : [
        ['You save in total', naira(f.monthly_amount_kobo * f.months)],
        ['Saving months', f.months === 1 ? monthLong(f.start_month) : `${monthYearShort(f.start_month)} to ${monthYearShort(lastSavingMonth(f))}`],
      ] as [string, string][]),
      ['Foodstuff shared', monthLong(f.delivery_month)],
      ...(slotFee > 0 ? [['Registration, once per slot', naira(slotFee)]] as [string, string][] : []),
    ]} />
    {!brief && f.foodstuff_details && <p className="lp-food-list">{f.foodstuff_details}</p>}
    <a className="btn ok" href={href}>Start saving</a>
  </article>)}</div>;
}
