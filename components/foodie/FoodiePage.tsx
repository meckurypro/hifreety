// components/foodie/FoodiePage.tsx
// Foodie: a self-contained feature page. It loads its own data and only needs a few things from the app shell.
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AlertCircle, ArrowDownLeft, ArrowRight, ArrowUpRight, Gift, Info, Sprout, Truck, Wallet, X } from 'lucide-react';
import PackageCard from './PackageCard';
import { PAUSED_MESSAGE } from '@/lib/features';
import EnrollmentCard from './EnrollmentCard';
import { HERO_ICONS } from './FoodIcons';
import {
  type FoodiePackage, type FoodieEnrollment, type FoodieLedger, type Say, FOODIE_KINDS, FOODIE_KIND_LABEL,
  naira, monthLong, lagosDay, lagosDayLong, dueAt, ordinal, owingMonths, elapsedMonths,
} from './foodie-utils';

type Rules = { max_per_phone: number; max_per_bvn: number };
type Dialog = { type: 'join'; pkg: FoodiePackage } | { type: 'missed'; e: FoodieEnrollment } | null;

const EN_COLS = 'id,package_id,package_name,monthly_amount_kobo,months,registration_fee_kobo,start_month,debit_day,months_paid,cycles_due,status,next_due_at,completed_at,delivered_at,delivery_note,created_at';

export default function FoodiePage({ supabase, userId, balance, profileComplete, missing, onFund, onProfile, say, onChanged, joinPaused = false }: {
  supabase: SupabaseClient; userId: string; balance: number; profileComplete: boolean; missing: string[]; joinPaused?: boolean;
  onFund: () => void; onProfile: () => void; say: Say; onChanged: () => void;
}) {
  const [pkgs, setPkgs] = useState<FoodiePackage[]>([]);
  const [mine, setMine] = useState<FoodieEnrollment[]>([]);
  const [pkgById, setPkgById] = useState<Record<string, FoodiePackage>>({});
  const [history, setHistory] = useState<FoodieLedger[]>([]);
  const [rules, setRules] = useState<Rules | null>(null);
  const [bonus, setBonus] = useState<{ count: number; total_kobo: number; pending_kobo: number; applied_kobo: number; ready_kobo: number; amount_kobo: number; matured: boolean } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);

  const load = useCallback(async () => {
    const [p, en, h, ru] = await Promise.all([
      supabase.from('foodie_packages').select('*').order('display_order').order('start_month'),
      supabase.from('foodie_enrollments').select(EN_COLS).eq('member_id', userId).order('created_at', { ascending: false }),
      supabase.from('wallet_ledger').select('id,kind,direction,amount_kobo,description,created_at').in('kind', [...FOODIE_KINDS]).order('created_at', { ascending: false }).limit(30),
      supabase.rpc('get_foodie_rules'),
    ]);
    const failed = [p, en, h, ru].find(r => r.error);
    if (failed?.error) { setErr('We could not load Foodie. Check your connection and try again.'); setLoaded(true); return; }
    const all = (p.data ?? []) as FoodiePackage[];
    setErr(''); setPkgs(all.filter(x => x.is_published)); setPkgById(Object.fromEntries(all.map(x => [x.id, x])));
    setMine((en.data ?? []) as FoodieEnrollment[]); setHistory((h.data ?? []) as FoodieLedger[]); setRules(ru.data as Rules); setLoaded(true);
    const bn = await supabase.rpc('get_my_foodie_referral_bonus'); if (!bn.error) setBonus(bn.data as NonNullable<typeof bonus>); // extra information: Foodie works without it
  }, [supabase, userId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { // refresh when the app shell reloads (new balance etc.) and every minute
    const t = setInterval(load, 60000); return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!dialog) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !busy) setDialog(null); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [dialog, busy]);

  const activeIds = useMemo(() => new Set(mine.filter(e => e.status === 'active').map(e => e.package_id)), [mine]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    if (busy) return false;
    setBusy(true);
    try {
      const { error } = await fn();
      if (error) { say(error.message || 'Something went wrong. Please try again.', true); return false; }
      say(ok); await load(); onChanged(); return true;
    } catch { say('Network problem. Please try again.', true); return false; } finally { setBusy(false); }
  }

  const join = (p: FoodiePackage) => run(() => supabase.rpc('foodie_enroll', { p_package_id: p.id }), `You joined ${p.name}.`).then(ok => { if (ok) setDialog(null); });
  const payMissed = (e: FoodieEnrollment, months: number) => run(() => supabase.rpc('foodie_pay_missed', { p_enrollment_id: e.id, p_months: months }), months === 1 ? 'Month paid.' : `${months} months paid.`).then(ok => { if (ok) setDialog(null); });

  if (!loaded) return <div className="fd-loading"><div className="skel" style={{ height: 150 }} /><div className="skel" style={{ height: 260 }} /></div>;

  return <div className="foodie">
    {err && <div className="banner" role="alert"><AlertCircle size={20} />{err}<button className="btn light" onClick={load}>Retry</button></div>}

    <section className="fd-hero" aria-label="Foodie">
      <div className="fd-hero-icons" aria-hidden="true">{HERO_ICONS.map((I, i) => <span key={i} style={{ animationDelay: `${i * 0.35}s` }}><I size={26} /></span>)}</div>
      <h2>Foodie</h2>
      <p>Save a little each month. Collect a full foodstuff package when the time comes.</p>
    </section>

    <section className="fd-steps" aria-label="How Foodie works">
      <div><span><Sprout size={22} /></span><b>Join</b><small>Pick a package and pay the registration fee.</small></div>
      <div><span><Wallet size={22} /></span><b>Save monthly</b><small>Your wallet is charged automatically each saving month.</small></div>
      <div><span><Truck size={22} /></span><b>Collect</b><small>Receive your foodstuff in the delivery month.</small></div>
    </section>

    {mine.length > 0 && <section>
      <div className="sec"><h2>My Foodie</h2></div>
      {mine.map((e, i) => <EnrollmentCard key={e.id} e={e} index={i} deliveryMonth={pkgById[e.package_id]?.delivery_month ?? null} balance={balance}
        onPayMissed={x => setDialog({ type: 'missed', e: x })} onFund={onFund} />)}
    </section>}

    <section>
      <div className="sec"><h2>Packages</h2></div>
      {pkgs.length === 0
        ? <p className="empty">No Foodie packages are open right now. Check back soon.</p>
        : pkgs.map((p, i) => <PackageCard key={p.id} pkg={p} index={i} joined={activeIds.has(p.id)} onJoin={x => setDialog({ type: 'join', pkg: x })} />)}
    </section>

    {bonus && <section className="card fd-rules">
      <h3><Gift size={20} aria-hidden="true" /> Refer and earn</h3>
      <p>Refer a friend with your referral code. When they join Foodie too, you earn {naira(bonus.amount_kobo)}. You must be an active Foodie member. The bonus is added to your next savings payout once your Foodie has matured and you clear that contribution.</p>
      <div className="meta"><span>Referrals {bonus.count}</span><span>Earned {naira(bonus.total_kobo)}</span><span>{bonus.matured ? 'Ready' : 'Waiting'} {naira(bonus.matured ? bonus.ready_kobo : bonus.pending_kobo)}</span><span>Paid out {naira(bonus.applied_kobo)}</span></div>
    </section>}
    <section className="card fd-rules">
      <h3><Info size={20} aria-hidden="true" /> How it works</h3>
      <ul>
        <li>Your wallet is charged automatically on the debit day of each saving month. Keep enough in your wallet before that day.</li>
        <li>If your wallet is short, that month is not lost and there is no penalty. It shows as unpaid, and you pay it from this page, oldest month first. Foodstuff is only released once every month is paid.</li>
        <li>Everyone in a package saves in the same months and receives foodstuff in the same month.</li>
        <li>Enrolment closes on the first debit date of the package.</li>
        <li>Registration is paid once, from your wallet, when you join.</li>
      </ul>
    </section>

    <section>
      <div className="sec"><h2>Foodie activity</h2></div>
      <div className="card">
        {history.length ? history.map(t => <div className="row fd-hist" key={t.id}>
          <div className={`ico ${t.direction === 'credit' ? 'in' : ''}`}>{t.direction === 'credit' ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</div>
          <div className="grow"><b>{FOODIE_KIND_LABEL[t.kind] ?? t.kind}</b><small>{t.description ? `${t.description} · ` : ''}{lagosDay(t.created_at)}</small></div>
          <b className={t.direction === 'credit' ? 'pos' : 'neg'}>{t.direction === 'credit' ? '+' : '−'}{naira(t.amount_kobo)}</b>
        </div>) : <p className="empty">Nothing yet. Your Foodie payments will show here and in your Activity.</p>}
      </div>
    </section>

    {dialog && <div className="backdrop" onClick={() => !busy && setDialog(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={dialog.type === 'join' ? `Join ${dialog.pkg.name}` : 'Pay missed months'} onClick={ev => ev.stopPropagation()}>
        <button className="x show" aria-label="Close" onClick={() => setDialog(null)}><X size={24} /></button>

        {dialog.type === 'join' && (() => {
          const p = dialog.pkg; const fee = p.registration_fee_kobo; const owe = elapsedMonths(p); const first = dueAt(p.start_month, p.debit_day, Math.min(owe, p.months - 1));
          const enough = balance >= fee;
          return <>
            <h2>Join {p.name}</h2>
            <dl className="fd-sum">
              <div><dt>Registration fee</dt><dd>{fee > 0 ? `${naira(fee)}, taken from your wallet now` : 'None'}</dd></div>
              <div><dt>Monthly savings</dt><dd>{naira(p.monthly_amount_kobo)} × {p.months} months = {naira(p.monthly_amount_kobo * p.months)}</dd></div>
              {owe > 0 ? <div><dt>Months to pay</dt><dd>{owe} × {naira(p.monthly_amount_kobo)} = {naira(owe * p.monthly_amount_kobo)}, from {monthLong(p.start_month)}</dd></div> : null}
              <div><dt>{owe > 0 ? 'Next debit' : 'First debit'}</dt><dd>{lagosDayLong(first)} {first.getUTCFullYear() !== new Date().getUTCFullYear() ? new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', year: 'numeric' }).format(first) : ''}, then the {ordinal(p.debit_day)} of each month</dd></div>
              <div><dt>Foodstuff distributed</dt><dd>{monthLong(p.delivery_month)}</dd></div>
              <div><dt>Your wallet</dt><dd>{naira(balance)}</dd></div>
            </dl>
            {joinPaused
              ? <div className="notice"><AlertCircle size={22} /><div><p>{PAUSED_MESSAGE.foodie}</p></div></div>
              : !profileComplete
              ? <><div className="notice"><AlertCircle size={22} /><div><p>Complete your profile first. Still needed: {missing.join(', ')}.</p></div></div>
                  <button className="btn ok wide" onClick={() => { setDialog(null); onProfile(); }}>Complete profile <ArrowRight size={18} /></button></>
              : !enough
                ? <><div className="notice"><AlertCircle size={22} /><div><p>Your wallet needs {naira(fee)} for the registration fee. Fund your wallet, then come back.</p></div></div>
                    <button className="btn ok wide" onClick={() => { setDialog(null); onFund(); }}>Fund wallet <ArrowRight size={18} /></button></>
                : <><p className="fine">{owe > 0 ? `After joining, pay the earlier months from this page. The oldest is paid first.` : `After joining, ${naira(p.monthly_amount_kobo)} is taken from your wallet each saving month starting ${lagosDay(first)}. Enrolment closes then.`}</p>
                    <button className="btn ok wide" disabled={busy} onClick={() => join(p)}>{busy ? 'Joining…' : fee > 0 ? `Pay ${naira(fee)} and join` : 'Join'} <ArrowRight size={18} /></button></>}
          </>;
        })()}

        {dialog.type === 'missed' && (() => {
          const e = dialog.e; const n = owingMonths(e); const can = Math.min(n, Math.floor(balance / e.monthly_amount_kobo)); const total = can * e.monthly_amount_kobo;
          return <>
            <h2>Pay month{n === 1 ? '' : 's'}</h2>
            <dl className="fd-sum">
              <div><dt>Package</dt><dd>{e.package_name}</dd></div>
              <div><dt>Months to pay</dt><dd>{n} × {naira(e.monthly_amount_kobo)} = {naira(n * e.monthly_amount_kobo)}</dd></div>
              <div><dt>Your wallet</dt><dd>{naira(balance)}</dd></div>
            </dl>
            {can >= 1
              ? <button className="btn ok wide" disabled={busy} onClick={() => payMissed(e, can)}>{busy ? 'Paying…' : `Pay ${can} month${can === 1 ? '' : 's'} · ${naira(total)}`} <ArrowRight size={18} /></button>
              : <><div className="notice"><AlertCircle size={22} /><div><p>Your wallet needs {naira(e.monthly_amount_kobo)} for the oldest month. Fund it, then pay.</p></div></div>
                  <button className="btn ok wide" onClick={() => { setDialog(null); onFund(); }}>Fund wallet <ArrowRight size={18} /></button></>}
          </>;
        })()}
      </div>
    </div>}
  </div>;
}
