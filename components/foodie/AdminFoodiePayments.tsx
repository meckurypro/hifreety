// components/foodie/AdminFoodiePayments.tsx
// Admin dashboard for Foodie bank-transfer payments: review receipts (approve / reject), and edit the two payment accounts,
// the slot fee and the referral bonus. Everything here is dynamic: nothing about the accounts is hard-coded.
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useBackLayer } from '@/lib/backStack';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CheckCircle2, FileText, X, XCircle } from 'lucide-react';
import { type PayAccount, type PaymentInfo, naira, lagosDay, bankLogo } from './foodie-utils';

type Claim = {
  id: string; member_id: string; kind: 'slot_registration' | 'savings'; quantity: number; amount_kobo: number; enrollment_id: string | null;
  receipt_path: string; transfer_reference: string | null; payer_name: string | null; paid_to: Partial<PayAccount> | null;
  status: 'pending' | 'approved' | 'rejected'; review_note: string | null; reviewed_at: string | null; created_at: string;
  profiles: { full_name: string; phone: string | null } | null; foodie_enrollments: { package_name: string } | null;
};
type Act = { c: Claim; approve: boolean } | null;
type AcctForm = { bank_name: string; account_name: string; account_number: string; note: string };

const FILTERS = [['pending', 'To review'], ['approved', 'Confirmed'], ['rejected', 'Rejected'], ['all', 'All']] as const;
type F = typeof FILTERS[number][0];
const COLS = 'id,member_id,kind,quantity,amount_kobo,enrollment_id,receipt_path,transfer_reference,payer_name,paid_to,status,review_note,reviewed_at,created_at,profiles!member_id(full_name,phone),foodie_enrollments(package_name)';
const toForm = (a?: PayAccount): AcctForm => ({ bank_name: a?.bank_name ?? '', account_name: a?.account_name ?? '', account_number: a?.account_number ?? '', note: a?.note ?? '' });
const what = (c: Claim) => c.kind === 'slot_registration' ? `Slot registration · ${c.quantity} slot${c.quantity === 1 ? '' : 's'}` : `Savings · ${c.quantity} month${c.quantity === 1 ? '' : 's'} · ${c.foodie_enrollments?.package_name ?? 'package'}`;

export default function AdminFoodiePayments({ supabase, say, onChanged }: { supabase: SupabaseClient; say: (m: string) => void; onChanged: () => void }) {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [info, setInfo] = useState<PaymentInfo | null>(null);
  const [reg, setReg] = useState<AcctForm>(toForm());
  const [sav, setSav] = useState<AcctForm>(toForm());
  const [fee, setFee] = useState('');
  const [bonus, setBonus] = useState('');
  const [f, setF] = useState<F>('pending');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [act, setAct] = useState<Act>(null);
  const [note, setNote] = useState('');
  const [view, setView] = useState<{ c: Claim; url: string } | null>(null);
  useBackLayer(!!act, () => { if (!busy) setAct(null); }); useBackLayer(!!view, () => setView(null));

  const load = useCallback(async () => {
    const [c, pi] = await Promise.all([
      supabase.from('foodie_payment_claims').select(COLS).order('created_at', { ascending: false }).limit(300),
      supabase.rpc('get_foodie_payment_info'),
    ]);
    if (c.error || pi.error) { say('Could not load Foodie payments.'); setLoaded(true); return; }
    const p = pi.data as PaymentInfo;
    setClaims((c.data ?? []) as unknown as Claim[]); setInfo(p);
    setReg(toForm(p.registration)); setSav(toForm(p.savings)); setFee(String(p.slot_fee_kobo / 100)); setBonus(String(p.referral_bonus_kobo / 100)); setLoaded(true);
  }, [supabase, say]);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => claims.filter(c => f === 'all' || c.status === f), [claims, f]);
  const pending = claims.filter(c => c.status === 'pending').length;

  async function openReceipt(c: Claim) {
    const { data, error } = await supabase.storage.from('foodie-receipts').createSignedUrl(c.receipt_path, 300);
    if (error || !data) return say('Could not open the receipt.');
    setView({ c, url: data.signedUrl });
  }

  async function review() {
    if (!act || busy) return;
    if (!act.approve && !note.trim()) return say('Give a reason for rejecting.');
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_foodie_review_claim', { p_claim_id: act.c.id, p_approve: act.approve, p_note: note.trim() || null });
      if (error) { say(error.message); return; }
      say(act.approve ? 'Payment confirmed.' : 'Payment rejected. The member has been told why.');
      setAct(null); setNote(''); await load(); onChanged();
    } catch { say('Network problem. Please try again.'); } finally { setBusy(false); }
  }

  async function saveAcct(kind: 'registration' | 'savings') {
    const a = kind === 'registration' ? reg : sav;
    if (a.bank_name.trim().length < 2) return say('Enter the bank name.');
    if (a.account_name.trim().length < 2) return say('Enter the account name.');
    if (!/^\d{10}$/.test(a.account_number)) return say('The account number must be 10 digits.');
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_foodie_payment_account', { p_kind: kind, p_bank_name: a.bank_name, p_account_name: a.account_name, p_account_number: a.account_number, p_note: a.note });
      if (error) { say(error.message); return; }
      say(kind === 'registration' ? 'Slot registration account saved.' : 'Monthly savings account saved.'); await load();
    } catch { say('Network problem. Please try again.'); } finally { setBusy(false); }
  }

  async function saveMoney() {
    const feeK = Math.round(Number(fee.replace(/,/g, '')) * 100), bonusK = Math.round(Number(bonus.replace(/,/g, '')) * 100);
    if (!Number.isFinite(feeK) || feeK < 0 || !Number.isFinite(bonusK) || bonusK < 0) return say('Enter valid amounts.');
    setBusy(true);
    try {
      const a = await supabase.rpc('admin_set_foodie_slot_fee', { p_kobo: feeK });
      if (a.error) { say(a.error.message); return; }
      const b = await supabase.rpc('admin_set_foodie_referral_bonus', { p_kobo: bonusK });
      if (b.error) { say(b.error.message); return; }
      say('Saved. New slot payments and referrals use these amounts.'); await load();
    } catch { say('Network problem. Please try again.'); } finally { setBusy(false); }
  }

  if (!loaded) return <p className="empty">Loading Foodie payments…</p>;
  const setA = (which: 'reg' | 'sav', k: keyof AcctForm) => (e: React.ChangeEvent<HTMLInputElement>) =>
    (which === 'reg' ? setReg : setSav)(p => ({ ...p, [k]: k === 'account_number' ? e.target.value.replace(/\D/g, '').slice(0, 10) : e.target.value }));

  const acctCard = (title: string, blurb: string, kind: 'registration' | 'savings', a: AcctForm, which: 'reg' | 'sav') => <div className="card">
    <div className="info"><b className="fd-bank">{bankLogo(a.bank_name) && <img src={bankLogo(a.bank_name) as string} alt="" width={28} height={28} />}{title}</b></div>
    <p>{blurb}</p>
    {info && !info[kind].configured && <small className="neg">Not set yet. Members are told payment is not open until a real account number is saved.</small>}
    <label htmlFor={`fa-${which}1`}>Bank name</label><input id={`fa-${which}1`} className="field" maxLength={80} value={a.bank_name} onChange={setA(which, 'bank_name')} />
    <label htmlFor={`fa-${which}2`}>Account name</label><input id={`fa-${which}2`} className="field" maxLength={120} value={a.account_name} onChange={setA(which, 'account_name')} />
    <label htmlFor={`fa-${which}3`}>Account number (10 digits)</label><input id={`fa-${which}3`} className="field" inputMode="numeric" maxLength={10} value={a.account_number} onChange={setA(which, 'account_number')} />
    <label htmlFor={`fa-${which}4`}>Note shown to members (optional)</label><input id={`fa-${which}4`} className="field" maxLength={300} value={a.note} onChange={setA(which, 'note')} />
    <button className="btn ok wide" disabled={busy} onClick={() => saveAcct(kind)}>Save account</button>
  </div>;

  return <>
    <div className="chips" role="group" aria-label="Filter payments">{FILTERS.map(([k, l]) => <button key={k} className={f === k ? 'on' : ''} aria-pressed={f === k} onClick={() => setF(k)}>{l}{k === 'pending' && pending > 0 ? ` (${pending})` : ''}</button>)}</div>
    {shown.length === 0 && <p className="empty">{f === 'pending' ? 'No payments are waiting for review.' : 'Nothing here yet.'}</p>}
    {shown.map(c => <div className="card pkg" key={c.id}>
      <div className="row"><div className="grow"><b>{c.profiles?.full_name || 'Member'}</b><small>{c.profiles?.phone ?? 'No phone'} · {lagosDay(c.created_at)}</small></div>
        <span className={`status ${c.status === 'pending' ? 'draft' : c.status === 'approved' ? 'paid' : 'rejected'}`}>{c.status === 'pending' ? 'To review' : c.status === 'approved' ? 'Confirmed' : 'Rejected'}</span></div>
      <div className="meta"><span>For</span><b>{what(c)}</b></div>
      <div className="meta"><span>Amount to find in the bank</span><b>{naira(c.amount_kobo)}</b></div>
      <div className="meta"><span>Paid into</span><b className="fd-bank">{bankLogo(c.paid_to?.bank_name) && <img src={bankLogo(c.paid_to?.bank_name) as string} alt="" width={22} height={22} />}{c.paid_to?.bank_name ?? ''} {c.paid_to?.account_number ?? ''}</b></div>
      {c.transfer_reference && <div className="meta"><span>Reference</span><b>{c.transfer_reference}</b></div>}
      {c.payer_name && <div className="meta"><span>Sender name</span><b>{c.payer_name}</b></div>}
      {c.review_note && <small>Note: {c.review_note}</small>}
      <div className="ad-actions">
        <button className="btn ghost" onClick={() => openReceipt(c)}><FileText size={18} /> View receipt</button>
        {c.status === 'pending' && <>
          <button className="btn ok" disabled={busy} onClick={() => { setAct({ c, approve: true }); setNote(''); }}>Confirm</button>
          <button className="btn warn" disabled={busy} onClick={() => { setAct({ c, approve: false }); setNote(''); }}>Reject</button></>}
      </div>
    </div>)}

    <div className="sec"><h2>Accounts and amounts</h2></div>
    {acctCard('Slot registration account', 'Members pay the slot fee into this account.', 'registration', reg, 'reg')}
    {acctCard('Monthly savings account', 'Members pay their monthly Foodie savings into this account.', 'savings', sav, 'sav')}
    <div className="card"><div className="info"><b>Slot fee and referral bonus</b></div>
      <p>The slot fee is charged once per slot. The referral bonus goes to a member’s wallet when someone they referred has their first slot confirmed.</p>
      <label htmlFor="fm1">Slot fee (₦)</label><input id="fm1" className="field" inputMode="decimal" value={fee} onChange={e => setFee(e.target.value)} />
      <label htmlFor="fm2">Referral bonus (₦)</label><input id="fm2" className="field" inputMode="decimal" value={bonus} onChange={e => setBonus(e.target.value)} />
      <button className="btn ok wide" disabled={busy} onClick={saveMoney}>Save amounts</button></div>

    {act && <div className="backdrop" onClick={() => !busy && setAct(null)}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
      <button className="x show" aria-label="Close" onClick={() => setAct(null)}><X size={24} /></button>
      <h2>{act.approve ? 'Confirm this payment?' : 'Reject this payment'}</h2>
      <p>{act.c.profiles?.full_name || 'Member'} · {what(act.c)} · <b>{naira(act.c.amount_kobo)}</b></p>
      {act.approve
        ? <p className="fine">Only confirm after you have seen {naira(act.c.amount_kobo)} in {act.c.paid_to?.bank_name ?? 'the bank'} ({act.c.paid_to?.account_number ?? ''}). {act.c.kind === 'slot_registration' ? 'This opens the slot(s) for the member.' : 'This marks the months as paid.'}</p>
        : null}
      <label htmlFor="rv1">{act.approve ? 'Note (optional)' : 'Reason (shown to the member)'}</label>
      <input id="rv1" className="field" maxLength={300} value={note} onChange={e => setNote(e.target.value)} />
      <button className={`btn wide ${act.approve ? 'ok' : 'warn'}`} disabled={busy} onClick={review}>{act.approve ? <><CheckCircle2 size={18} /> Yes, payment received</> : <><XCircle size={18} /> Reject payment</>}</button>
    </div></div>}

    {view && <div className="backdrop" onClick={() => setView(null)}><div className="modal" role="dialog" aria-modal="true" aria-label="Receipt" onClick={e => e.stopPropagation()}>
      <button className="x show" aria-label="Close" onClick={() => setView(null)}><X size={24} /></button>
      <h2>Receipt</h2><p>{view.c.profiles?.full_name || 'Member'} · {naira(view.c.amount_kobo)}</p>
      {view.c.receipt_path.endsWith('.pdf')
        ? <a className="btn ok wide" href={view.url} target="_blank" rel="noopener noreferrer">Open PDF</a>
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={view.url} alt="Payment receipt" style={{ width: '100%', borderRadius: 12 }} />}
    </div></div>}
  </>;
}
