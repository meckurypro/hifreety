'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AlertCircle, ArrowLeft, ArrowRight, CalendarDays, Check, CircleDot, Clock3, Lock } from 'lucide-react';
import { TERMS, planRows } from '@/lib/terms';
import { BonusLine, StandingBadge } from '@/components/ChainView';
import type { ChainInv } from '@/lib/standing';

type Full = {
  id: string; name: string; weekly_amount_kobo: number; duration_weeks: number; fixed_maturity_amount_kobo: number;
  registration_fee_kobo: number; bonus_kobo: number; maturity_fee_kobo: number; default_clearance_multiplier: number;
  incentive_title: string | null; incentive_details: string | null; maturity_terms: string; payout_kobo: number | null; bonus_awarded: boolean | null; foodie_ref_bonus_kobo?: number | null;
  weeks_paid: number; missed_cycles: number; status: string; next_due_at: string | null; created_at: string;
};
type L = { id: string; kind: string; amount_kobo: number; created_at: string };
type Week = { week: number; state: 'paid' | 'cleared' | 'missed' | 'due' | 'upcoming'; date?: string; amount?: number };
const STATE_TEXT = { paid: 'Paid', cleared: 'Paid after default (double)', missed: 'Missed', due: 'Next deduction', upcoming: 'Upcoming' } as const;

function timeline(s: Full, ledger: L[]): Week[] {
  // Each week paid is either a Weekly Thrift contribution or a default clearance, in order. Fees are not weeks.
  const paid = ledger.filter(l => l.kind === 'contribution' || l.kind === 'default_clearance').sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out: Week[] = [];
  for (let w = 1; w <= s.duration_weeks; w++) {
    if (w <= s.weeks_paid) { const e = paid[w - 1]; out.push({ week: w, state: e?.kind === 'default_clearance' ? 'cleared' : 'paid', date: e?.created_at, amount: e?.amount_kobo }); }
    else if (w === s.weeks_paid + 1 && s.status === 'defaulted') out.push({ week: w, state: 'missed', date: s.next_due_at ?? undefined });
    else if (w === s.weeks_paid + 1 && s.status === 'active' && s.next_due_at) out.push({ week: w, state: 'due', date: s.next_due_at });
    else if (s.status === 'active' && s.next_due_at) out.push({ week: w, state: 'upcoming', date: new Date(new Date(s.next_due_at).getTime() + (w - s.weeks_paid - 1) * 7 * 86400_000).toISOString() });
    else out.push({ week: w, state: 'upcoming' });
  }
  return out;
}

const d = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', ...o });

export default function SlotDetail({ supabase, slotId, memberId, status, cta, hint, naira, version, onBack, chainInv }: {
  supabase: SupabaseClient; slotId: string; memberId: string; status: string;
  cta: { text: string; tone: string; run: () => void } | null; hint: string; naira: (kobo: number) => string;
  version: string; onBack: () => void; chainInv?: ChainInv | null;
}) {
  const [slot, setSlot] = useState<Full | null>(null); const [ledger, setLedger] = useState<L[]>([]); const [err, setErr] = useState(''); const [ready, setReady] = useState(false);

  useEffect(() => { // reload whenever the slot changes (version) so the timeline follows deductions and clearances
    let live = true;
    (async () => {
      const [s, l] = await Promise.all([
        supabase.from('savings_slots').select('id,name,weekly_amount_kobo,duration_weeks,fixed_maturity_amount_kobo,registration_fee_kobo,bonus_kobo,maturity_fee_kobo,default_clearance_multiplier,incentive_title,incentive_details,maturity_terms,payout_kobo,bonus_awarded,foodie_ref_bonus_kobo,weeks_paid,missed_cycles,status,next_due_at,created_at').eq('id', slotId).eq('member_id', memberId).maybeSingle(),
        supabase.from('slot_ledger').select('id,kind,amount_kobo,created_at').eq('slot_id', slotId).eq('member_id', memberId).order('created_at'),
      ]);
      if (!live) return;
      if (s.error || l.error) { setErr('We could not load this contribution. Check your connection and try again.'); return; }
      setErr(''); setSlot(s.data as Full | null); setLedger((l.data ?? []) as L[]); setReady(true);
    })();
    return () => { live = false; };
  }, [supabase, slotId, memberId, version]);

  const back = <button className="link back" onClick={onBack}><ArrowLeft size={20} aria-hidden="true" /> My contributions</button>;
  if (err) return <>{back}<div className="banner" role="alert"><AlertCircle size={20} />{err}</div></>;
  if (!ready) return <>{back}<div className="skel" style={{ height: 150 }} aria-hidden="true" /><div className="skel" style={{ height: 220 }} aria-hidden="true" /><span className="sr" role="status">Loading…</span></>;
  if (!slot) return <>{back}<p className="empty">We couldn’t find that contribution.</p></>;

  const weeks = timeline(slot, ledger);
  const defaults = ledger.filter(l => l.kind === 'default_clearance');
  const activation = ledger.find(l => l.kind === 'registration_fee');
  const shown = status === 'Matured' ? TERMS.maturity : status;

  return <>
    {back}
    <div className="slot detail">
      <div className="slot-head"><div className="grow"><b>{slot.name}</b><small>Started {d(slot.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}</small></div><span className={`status ${status.toLowerCase()}`}>{shown}</span></div>
      <div className="meta"><span>Progress</span><b>{slot.weeks_paid} of {slot.duration_weeks} weeks</b></div>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={slot.duration_weeks} aria-valuenow={slot.weeks_paid}><i style={{ width: `${Math.min(100, slot.weeks_paid / slot.duration_weeks * 100)}%` }} /></div>
      <div className="meta"><span>Contributed {naira(slot.weeks_paid * slot.weekly_amount_kobo)}</span><span>{TERMS.total} {naira(slot.payout_kobo ?? slot.fixed_maturity_amount_kobo)}</span>{!!slot.foodie_ref_bonus_kobo && <span>Includes Foodie referral bonus {naira(slot.foodie_ref_bonus_kobo)}</span>}</div>
      {chainInv && <div className="meta"><span>Standing</span><StandingBadge s={chainInv.standing} /></div>}
      {chainInv && <BonusLine inv={chainInv} bonus={slot.fixed_maturity_amount_kobo > slot.weekly_amount_kobo * slot.duration_weeks} />}
      {slot.status === 'cleared' && slot.bonus_awarded === false && slot.fixed_maturity_amount_kobo > slot.weekly_amount_kobo * slot.duration_weeks && <p className="bonus no"><span><b>Cleared without the {TERMS.bonus.toLowerCase()}.</b> No child contribution was in good standing at clearance, so only your total thrift is paid.</span></p>}
      {slot.status === 'active' && slot.next_due_at && <p className="hint inline-hint"><CalendarDays size={16} aria-hidden="true" /> Next deduction {d(slot.next_due_at, { weekday: 'long', day: 'numeric', month: 'long' })}, 12:00 am</p>}
      {hint && slot.status !== 'active' && <p className="hint">{hint}</p>}
      {cta?.text && <button className={`btn ${cta.tone} wide`} onClick={cta.run}>{cta.text} <ArrowRight size={18} aria-hidden="true" /></button>}
    </div>

    <section><h2><Lock size={18} aria-hidden="true" /> Your locked terms</h2>
      <div className="card">{planRows(slot, naira).map(([a, c]) => <div className="meta" key={a}><span>{a}</span><b>{c}</b></div>)}
        <div className="meta"><span>Default clearance</span><b>{slot.default_clearance_multiplier}× {TERMS.thrift.toLowerCase()} = {naira(Math.round(slot.weekly_amount_kobo * slot.default_clearance_multiplier))}</b></div>
        {slot.incentive_details && <small className="fine">{slot.incentive_details}</small>}
        {slot.maturity_terms && <small className="fine">{slot.maturity_terms}</small>}
        <small className="fine">These terms were saved when you started and don’t change if the plan is edited later.</small></div></section>

    {(slot.missed_cycles > 0 || defaults.length > 0) && <section><h2>Defaults</h2><div className="card">
      <div className="info"><b>{slot.missed_cycles} missed {slot.missed_cycles === 1 ? 'deduction' : 'deductions'}</b><p>{defaults.length} cleared{slot.status === 'defaulted' ? ', 1 outstanding' : ''}.</p></div>
      {defaults.map(x => <div className="info" key={x.id}><b>Cleared {d(x.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}</b><p>{naira(x.amount_kobo)} paid</p></div>)}</div></section>}

    <section><h2>Week by week</h2>
      <ol className="tl card">
        {activation && <li className="paid"><span className="dot"><Check size={16} aria-hidden="true" /></span><div className="grow"><b>{TERMS.activation}</b><small>Paid · {d(activation.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}</small></div><strong>{naira(activation.amount_kobo)}</strong></li>}
        {weeks.map(w => <li key={w.week} className={w.state}>
          <span className="dot" aria-hidden="true">{w.state === 'paid' || w.state === 'cleared' ? <Check size={16} /> : w.state === 'missed' ? <AlertCircle size={16} /> : w.state === 'due' ? <Clock3 size={16} /> : <CircleDot size={14} />}</span>
          <div className="grow"><b>Week {w.week}</b><small>{STATE_TEXT[w.state]}{w.date ? ` · ${d(w.date, { day: 'numeric', month: 'short', ...(w.state === 'paid' || w.state === 'cleared' ? { year: 'numeric' } : {}) })}` : ''}</small></div>
          {w.amount != null && <strong>{naira(w.amount)}</strong>}</li>)}
      </ol></section>
  </>;
}
