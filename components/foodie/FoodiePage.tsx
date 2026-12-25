// components/foodie/FoodiePage.tsx
// Foodie: a self-contained feature page. It loads its own data and only needs a few things from the app shell.
//
// Flow: (1) register a slot by bank transfer + receipt -> admin confirms -> (2) choose a package for the slot (Easter 50k / 100k)
// -> (3) pay each month by bank transfer + receipt -> admin confirms -> (4) foodstuff delivered, slot closes (kept in history).
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock, Gift, Hourglass, Info, Minus, Plus, X, XCircle } from 'lucide-react';
import { useBackLayer } from '@/lib/backStack';
import PackageCard from './PackageCard';
import EnrollmentCard from './EnrollmentCard';
import TransferPayment, { uploadReceipt, type TransferInput } from './TransferPayment';
import { PAUSED_MESSAGE } from '@/lib/features';
import {
  type FoodiePackage, type FoodieEnrollment, type FoodieLedger, type FoodieSlot, type FoodieClaim, type PaymentInfo, type Say,
  FOODIE_KINDS, FOODIE_KIND_LABEL, naira, monthLong, monthYearShort, lastSavingMonth, lagosDay, owingMonths, elapsedMonths, enrolmentOpen,
} from './foodie-utils';

type Dialog =
  | { type: 'register' }
  | { type: 'choose'; slot: FoodieSlot; no: number }
  | { type: 'pay'; e: FoodieEnrollment }
  | { type: 'missed'; e: FoodieEnrollment }
  | null;

const EN_COLS = 'id,package_id,package_name,monthly_amount_kobo,months,registration_fee_kobo,start_month,debit_day,months_paid,cycles_due,status,next_due_at,completed_at,delivered_at,delivery_note,created_at,slot_id,payment_mode';
const CLAIM_COLS = 'id,kind,quantity,amount_kobo,enrollment_id,status,review_note,created_at,reviewed_at';

export default function FoodiePage({ supabase, userId, balance, profileComplete, missing, onFund, onProfile, say, onChanged, joinPaused = false }: {
  supabase: SupabaseClient; userId: string; balance: number; profileComplete: boolean; missing: string[]; joinPaused?: boolean;
  onFund: () => void; onProfile: () => void; say: Say; onChanged: () => void;
}) {
  const [pkgs, setPkgs] = useState<FoodiePackage[]>([]);
  const [slots, setSlots] = useState<FoodieSlot[]>([]);
  const [mine, setMine] = useState<FoodieEnrollment[]>([]);
  const [claims, setClaims] = useState<FoodieClaim[]>([]);
  const [pkgById, setPkgById] = useState<Record<string, FoodiePackage>>({});
  const [history, setHistory] = useState<FoodieLedger[]>([]);
  const [info, setInfo] = useState<PaymentInfo | null>(null);
  const [bonus, setBonus] = useState<{ count: number; total_kobo: number; amount_kobo: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [qty, setQty] = useState(1);
  const [months, setMonths] = useState(1);
  const [pick, setPick] = useState<string>('');
  useBackLayer(!!dialog, () => { if (!busy) setDialog(null); });

  const load = useCallback(async () => {
    const [p, sl, en, cl, h, pi] = await Promise.all([
      supabase.from('foodie_packages').select('*').order('display_order').order('start_month'),
      supabase.from('foodie_slots').select('id,status,registration_fee_kobo,created_at,closed_at').eq('member_id', userId).order('created_at').order('id'),
      supabase.from('foodie_enrollments').select(EN_COLS).eq('member_id', userId).order('created_at', { ascending: false }),
      supabase.from('foodie_payment_claims').select(CLAIM_COLS).eq('member_id', userId).order('created_at', { ascending: false }).limit(60),
      supabase.from('wallet_ledger').select('id,kind,direction,amount_kobo,description,created_at').in('kind', [...FOODIE_KINDS]).order('created_at', { ascending: false }).limit(30),
      supabase.rpc('get_foodie_payment_info'),
    ]);
    const failed = [p, sl, en, cl, h, pi].find(r => r.error);
    if (failed?.error) { setErr('We could not load Foodie. Check your connection and try again.'); setLoaded(true); return; }
    const all = (p.data ?? []) as FoodiePackage[];
    setErr(''); setPkgs(all.filter(x => x.is_published)); setPkgById(Object.fromEntries(all.map(x => [x.id, x])));
    setSlots((sl.data ?? []) as FoodieSlot[]); setMine((en.data ?? []) as FoodieEnrollment[]); setClaims((cl.data ?? []) as FoodieClaim[]);
    setHistory((h.data ?? []) as FoodieLedger[]); setInfo(pi.data as PaymentInfo); setLoaded(true);
    const bn = await supabase.rpc('get_my_foodie_referral_bonus'); if (!bn.error) setBonus(bn.data as NonNullable<typeof bonus>); // extra information: Foodie works without it
  }, [supabase, userId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    if (!dialog) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !busy) setDialog(null); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [dialog, busy]);

  const slotNo = useMemo(() => Object.fromEntries(slots.map((s, i) => [s.id, i + 1])) as Record<string, number>, [slots]);
  const enrBySlot = useMemo(() => Object.fromEntries(mine.filter(e => e.slot_id).map(e => [e.slot_id as string, e])) as Record<string, FoodieEnrollment>, [mine]);
  const pendingByEnr = useMemo(() => { const m: Record<string, FoodieClaim> = {}; claims.forEach(c => { if (c.enrollment_id && c.status === 'pending') m[c.enrollment_id] = c; }); return m; }, [claims]);
  const openSlots = slots.filter(s => s.status === 'open');
  const closedSlots = slots.filter(s => s.status === 'closed');
  const loose = mine.filter(e => !e.slot_id); // wallet-era enrolments (none are created any more)
  const pendingReg = claims.filter(c => c.kind === 'slot_registration' && c.status === 'pending');
  const fee = info?.slot_fee_kobo ?? 0;

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    if (busy) return false;
    setBusy(true);
    try {
      const { error } = await fn();
      if (error) { say(error.message || 'Something went wrong. Please try again.', true); return false; }
      say(ok); await load(); onChanged(); return true;
    } catch { say('Network problem. Please try again.', true); return false; } finally { setBusy(false); }
  }
  /** Upload the receipt first, then record the claim. */
  async function submitClaim(input: TransferInput, call: (path: string) => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    if (busy) return;
    setBusy(true);
    try {
      const path = await uploadReceipt(supabase, userId, input.file);
      const { error } = await call(path);
      if (error) { say(error.message || 'Something went wrong. Please try again.', true); return; }
      say(ok); setDialog(null); await load(); onChanged();
    } catch (x) { say(x instanceof Error ? x.message : 'Network problem. Please try again.', true); } finally { setBusy(false); }
  }

  const openRegister = () => { setQty(1); setDialog({ type: 'register' }); };
  const openChoose = (slot: FoodieSlot) => { setPick(pkgs.find(p => enrolmentOpen(p))?.id ?? ''); setDialog({ type: 'choose', slot, no: slotNo[slot.id] }); };
  const openPay = (e: FoodieEnrollment) => { setMonths(Math.max(1, owingMonths(e))); setDialog({ type: 'pay', e }); };

  const choose = (slot: FoodieSlot, p: FoodiePackage) =>
    run(() => supabase.rpc('foodie_choose_package', { p_slot_id: slot.id, p_package_id: p.id }), `Slot ${slotNo[slot.id]} is now on ${p.name}.`).then(ok => { if (ok) setDialog(null); });
  const payMissed = (e: FoodieEnrollment, n: number) => run(() => supabase.rpc('foodie_pay_missed', { p_enrollment_id: e.id, p_months: n }), n === 1 ? 'Month paid.' : `${n} months paid.`).then(ok => { if (ok) setDialog(null); });

  if (!loaded) return <div className="fd-loading"><div className="skel" style={{ height: 150 }} /><div className="skel" style={{ height: 260 }} /></div>;

  const gate = (body: React.ReactNode) => joinPaused
    ? <div className="notice"><AlertCircle size={22} /><div><p>{PAUSED_MESSAGE.foodie}</p></div></div>
    : !profileComplete
      ? <><div className="notice"><AlertCircle size={22} /><div><p>Complete your profile first. Still needed: {missing.join(', ')}.</p></div></div>
          <button className="btn ok wide" onClick={() => { setDialog(null); onProfile(); }}>Complete profile</button></>
      : body;

  const claimLabel = (c: FoodieClaim) => c.kind === 'slot_registration'
    ? `Slot registration · ${c.quantity} slot${c.quantity === 1 ? '' : 's'}`
    : `${mine.find(e => e.id === c.enrollment_id)?.package_name ?? 'Foodie'} · ${c.quantity} month${c.quantity === 1 ? '' : 's'}`;
  type Hist = { id: string; at: string; title: string; sub: string; amount: number; dir: 'credit' | 'debit' | 'transfer'; state?: FoodieClaim['status'] };
  const rows: Hist[] = [
    ...claims.map(c => ({ id: `c${c.id}`, at: c.created_at, title: claimLabel(c), sub: c.status === 'rejected' && c.review_note ? `Not confirmed: ${c.review_note}` : c.status === 'pending' ? 'Waiting for review' : 'Confirmed', amount: c.amount_kobo, dir: 'transfer' as const, state: c.status })),
    ...history.map(t => ({ id: `l${t.id}`, at: t.created_at, title: FOODIE_KIND_LABEL[t.kind] ?? t.kind, sub: t.description, amount: t.amount_kobo, dir: t.direction })),
    ...closedSlots.map(s => ({ id: `s${s.id}`, at: s.closed_at ?? s.created_at, title: `Slot ${slotNo[s.id]} closed`, sub: 'Foodstuff delivered', amount: 0, dir: 'transfer' as const })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return <div className="foodie">
    {err && <div className="banner" role="alert"><AlertCircle size={20} />{err}<button className="btn light" onClick={load}>Retry</button></div>}

    <section className="fd-hero" aria-label="Foodie">
      <h2>Foodie</h2>
      <p>Register a slot, choose your package, and save monthly towards your foodstuff.</p>
    </section>

    <section className="card fd-reg">
      <h3>Register a slot</h3>
      <p>A slot costs <b>{naira(fee)}</b> once. After your payment is confirmed you choose a package for it. You can register as many slots as you like.</p>
      <button className="btn ok wide" onClick={openRegister} disabled={joinPaused}>Register a slot</button>
      {joinPaused && <small className="fd-hint">{PAUSED_MESSAGE.foodie}</small>}
      {pendingReg.length > 0 && <div className="fd-owing soft" role="status">
        <Hourglass size={22} aria-hidden="true" />
        <div className="grow"><b>{pendingReg.reduce((s, c) => s + c.quantity, 0)} slot{pendingReg.reduce((s, c) => s + c.quantity, 0) === 1 ? '' : 's'} waiting for review</b><small>{naira(pendingReg.reduce((s, c) => s + c.amount_kobo, 0))} in receipts submitted. You will be notified once confirmed.</small></div>
      </div>}
    </section>

    {openSlots.length > 0 && <section>
      <div className="sec"><h2>Slots ready for a package</h2></div>
      {openSlots.map(s => <article className="card fd-slot" key={s.id}>
        <div className="fd-pkg-head"><span className="fd-badge"><CheckCircle2 size={26} aria-hidden="true" /></span>
          <div className="grow"><h3>Slot {slotNo[s.id]}</h3><small>Registered {lagosDay(s.created_at)} · {naira(s.registration_fee_kobo)} paid</small></div></div>
        <button className="btn ok wide" onClick={() => openChoose(s)} disabled={joinPaused}>Choose your package</button>
      </article>)}
    </section>}

    {(mine.length - closedSlots.length > 0 || loose.length > 0) && <section>
      <div className="sec"><h2>My Foodie</h2></div>
      {mine.filter(e => !(e.slot_id && slots.find(s => s.id === e.slot_id)?.status === 'closed')).map((e, i) => <EnrollmentCard key={e.id} e={e} index={i}
        slotNo={e.slot_id ? slotNo[e.slot_id] : undefined} deliveryMonth={pkgById[e.package_id]?.delivery_month ?? null} balance={balance} pending={pendingByEnr[e.id]}
        onPay={openPay} onPayMissed={x => setDialog({ type: 'missed', e: x })} onFund={onFund} />)}
    </section>}

    <section>
      <div className="sec"><h2>Packages</h2></div>
      {pkgs.length === 0
        ? <p className="empty">No Foodie packages are open right now. Check back soon.</p>
        : pkgs.map((p, i) => <PackageCard key={p.id} pkg={p} index={i} slotFeeKobo={info ? fee : null} />)}
    </section>

    {bonus && info && <section className="card fd-rules">
      <h3><Gift size={20} aria-hidden="true" /> Invite a friend to Foodie</h3>
      <p>When a friend you invited registers a Foodie slot and their payment is confirmed, you earn <b>{naira(info.referral_bonus_kobo)}</b>, added straight to your wallet.</p>
      {[['Friends who registered', String(bonus.count)], ['Earned so far', naira(bonus.total_kobo)]].map(([a, c]) => <div className="meta" key={a}><span>{a}</span><b>{c}</b></div>)}
    </section>}

    <section className="card fd-rules">
      <h3><Info size={20} aria-hidden="true" /> How it works</h3>
      <ol className="steps">
        <li>Pay the slot fee by bank transfer and upload your receipt. An admin confirms it, and your slot opens.</li>
        <li>Choose one of the open packages for your slot.</li>
        <li>Each saving month, pay the monthly amount by bank transfer and upload your receipt. Each month can be paid once it falls due, oldest first.</li>
        <li>Your payment shows as paid once an admin confirms it. Foodstuff is released only when every month is paid.</li>
        <li>When your foodstuff is delivered the slot closes. It stays in your history.</li>
      </ol>
    </section>

    <section>
      <div className="sec"><h2>Foodie activity</h2></div>
      <div className="card">
        {rows.length ? rows.map(t => <div className="row fd-hist" key={t.id}>
          <div className={`ico ${t.dir === 'credit' ? 'in' : ''}`}>{t.state === 'pending' ? <Clock size={20} /> : t.state === 'rejected' ? <XCircle size={20} /> : t.dir === 'credit' ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</div>
          <div className="grow"><b>{t.title}</b><small>{t.sub ? `${t.sub} · ` : ''}{lagosDay(t.at)}</small></div>
          {t.amount > 0 && <b className={t.dir === 'credit' ? 'pos' : t.state === 'rejected' ? '' : 'neg'}>{t.dir === 'credit' ? '+' : t.state === 'rejected' ? '' : '−'}{naira(t.amount)}</b>}
        </div>) : <p className="empty">Nothing yet. Your Foodie payments will show here.</p>}
      </div>
    </section>

    {dialog && <div className="backdrop" onClick={() => !busy && setDialog(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={dialog.type === 'register' ? 'Register a slot' : dialog.type === 'choose' ? 'Choose a package' : 'Pay for Foodie'} onClick={ev => ev.stopPropagation()}>
        <button className="x show" aria-label="Close" onClick={() => setDialog(null)}><X size={24} /></button>

        {dialog.type === 'register' && <>
          <h2>Register {qty === 1 ? 'a slot' : `${qty} slots`}</h2>
          {gate(<>
            <div className="fd-qty" role="group" aria-label="Number of slots">
              <button className="btn ghost" aria-label="One fewer slot" disabled={qty <= 1 || busy} onClick={() => setQty(q => Math.max(1, q - 1))}><Minus size={18} /></button>
              <b>{qty} slot{qty === 1 ? '' : 's'}</b>
              <button className="btn ghost" aria-label="One more slot" disabled={qty >= 10 || busy} onClick={() => setQty(q => Math.min(10, q + 1))}><Plus size={18} /></button>
            </div>
            <dl className="fd-sum"><div><dt>Slot fee</dt><dd>{naira(fee)} × {qty} = {naira(fee * qty)}</dd></div></dl>
            <TransferPayment account={info?.registration} amountKobo={fee * qty} busy={busy} say={say} label={`I have paid ${naira(fee * qty)}`}
              onSubmit={v => submitClaim(v, path => supabase.rpc('foodie_submit_registration_claim', { p_quantity: qty, p_receipt_path: path, p_reference: v.reference || null, p_payer_name: v.payerName || null }), 'Receipt sent. We will confirm your payment soon.')} />
          </>)}
        </>}

        {dialog.type === 'choose' && (() => {
          const s = dialog.slot; const options = pkgs.filter(p => enrolmentOpen(p)); const sel = options.find(p => p.id === pick) ?? null;
          const owe = sel ? elapsedMonths(sel) : 0;
          return <>
            <h2>Slot {dialog.no}: choose your package</h2>
            {gate(options.length === 0 ? <p className="empty">No package is open right now.</p> : <>
              <div className="fd-choices" role="radiogroup" aria-label="Packages">
                {options.map(p => <label key={p.id} className={`fd-choice ${pick === p.id ? 'on' : ''}`}>
                  <input type="radio" name="fd-pkg" checked={pick === p.id} onChange={() => setPick(p.id)} />
                  <span><b>{naira(p.monthly_amount_kobo * p.months)}</b><small>{naira(p.monthly_amount_kobo)} a month × {p.months} months</small></span>
                </label>)}
              </div>
              {sel && <dl className="fd-sum">
                <div><dt>Package</dt><dd>{sel.name}</dd></div>
                <div><dt>Saving period</dt><dd>{monthYearShort(sel.start_month)} to {monthYearShort(lastSavingMonth(sel))}</dd></div>
                {owe > 0 && <div><dt>Due right away</dt><dd>{owe} month{owe === 1 ? '' : 's'} × {naira(sel.monthly_amount_kobo)} = {naira(owe * sel.monthly_amount_kobo)}</dd></div>}
                <div><dt>Foodstuff distributed</dt><dd>{monthLong(sel.delivery_month)}</dd></div>
              </dl>}
              <p className="fine">No extra fee: your {naira(s.registration_fee_kobo)} slot fee is already paid. You cannot change the package after choosing it.</p>
              <button className="btn ok wide" disabled={busy || !sel} onClick={() => sel && choose(s, sel)}>{busy ? 'Saving…' : 'Choose this package'}</button>
            </>)}
          </>;
        })()}

        {dialog.type === 'pay' && (() => {
          const e = dialog.e; const maxM = Math.max(1, owingMonths(e) - (pendingByEnr[e.id]?.quantity ?? 0)); const n = Math.min(months, maxM);
          return <>
            <h2>Pay for {e.package_name}</h2>
            <dl className="fd-sum">
              <div><dt>Monthly amount</dt><dd>{naira(e.monthly_amount_kobo)}</dd></div>
              <div><dt>Months due</dt><dd>{maxM}</dd></div>
            </dl>
            <div className="fd-qty" role="group" aria-label="Months to pay">
              <button className="btn ghost" aria-label="One fewer month" disabled={n <= 1 || busy} onClick={() => setMonths(Math.max(1, n - 1))}><Minus size={18} /></button>
              <b>{n} month{n === 1 ? '' : 's'}</b>
              <button className="btn ghost" aria-label="One more month" disabled={n >= maxM || busy} onClick={() => setMonths(Math.min(maxM, n + 1))}><Plus size={18} /></button>
            </div>
            <TransferPayment account={info?.savings} amountKobo={n * e.monthly_amount_kobo} busy={busy} say={say} label={`I have paid ${naira(n * e.monthly_amount_kobo)}`}
              onSubmit={v => submitClaim(v, path => supabase.rpc('foodie_submit_savings_claim', { p_enrollment_id: e.id, p_months: n, p_receipt_path: path, p_reference: v.reference || null, p_payer_name: v.payerName || null }), 'Receipt sent. We will confirm your payment soon.')} />
          </>;
        })()}

        {dialog.type === 'missed' && (() => {
          const e = dialog.e; const n = owingMonths(e); const can = Math.min(n, Math.floor(balance / e.monthly_amount_kobo)); const total = can * e.monthly_amount_kobo;
          return <>
            <h2>Pay month{n === 1 ? '' : 's'} from your wallet</h2>
            <dl className="fd-sum">
              <div><dt>Package</dt><dd>{e.package_name}</dd></div>
              <div><dt>Months to pay</dt><dd>{n} × {naira(e.monthly_amount_kobo)} = {naira(n * e.monthly_amount_kobo)}</dd></div>
              <div><dt>Your wallet</dt><dd>{naira(balance)}</dd></div>
            </dl>
            {can >= 1
              ? <button className="btn ok wide" disabled={busy} onClick={() => payMissed(e, can)}>{busy ? 'Paying…' : `Pay ${can} month${can === 1 ? '' : 's'}: ${naira(total)}`}</button>
              : <><div className="notice"><AlertCircle size={22} /><div><p>Your wallet needs {naira(e.monthly_amount_kobo)} for the oldest month. Fund it, then pay.</p></div></div>
                  <button className="btn ok wide" onClick={() => { setDialog(null); onFund(); }}>Fund wallet</button></>}
          </>;
        })()}
      </div>
    </div>}
  </div>;
}
