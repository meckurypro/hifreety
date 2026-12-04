'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { House, TrendingUp, History, PiggyBank, Wallet, Bell, Menu, X, Plus, ArrowRight, ArrowDownLeft, ArrowUpRight, CheckCircle2, ShieldCheck, Package, LifeBuoy, Settings, LogOut, ChevronRight, AlertCircle, Copy, Clock } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import Loader from './loader';
import { BANKS } from '@/lib/banks';
import { normalizePhone } from '@/lib/phone';
import { toAvatarJpeg } from '@/lib/image';
import { TERMS, STEPS, PAYOUT_NOTICE, planRows } from '@/lib/terms';
import { forecastNextDeduction } from '@/lib/forecast';
import { useTransferWatch } from '@/lib/useTransferWatch';
import ShortfallBanner from '@/components/ShortfallBanner';
import TransferWatch from '@/components/TransferWatch';
import ConfirmSummary from '@/components/ConfirmSummary';
import ActivityList from '@/components/ActivityList';
import SlotDetail from '@/components/SlotDetail';

type Profile = { id: string; full_name: string; phone: string | null; avatar_path: string | null; role: 'member' | 'admin' | 'super_admin' };
type Kyc = { bvn_last4: string; status: 'submitted' | 'verified' | 'rejected'; review_note: string | null };
type Pkg = { id: string; name: string; description: string; weekly_amount_kobo: number; duration_weeks: number; fixed_maturity_amount_kobo: number; maturity_terms: string; default_clearance_multiplier: number; maturity_fee_kobo: number; registration_fee_kobo: number; bonus_kobo: number; incentive_title: string | null; incentive_details: string | null };
type SlotRow = { id: string; name: string; weekly_amount_kobo: number; duration_weeks: number; fixed_maturity_amount_kobo: number; default_clearance_multiplier: number; maturity_fee_kobo: number; incentive_title: string | null; weeks_paid: number; status: 'active' | 'defaulted' | 'matured' | 'cleared' | 'cancelled'; next_due_at: string | null; created_at: string };
type LedgerRow = { id: string; reference: string; kind: string; direction: 'credit' | 'debit'; amount_kobo: number; description: string; created_at: string };
type WdRow = { id: string; slot_id: string; amount_kobo: number; status: 'pending' | 'approved' | 'processing' | 'paid' | 'rejected' | 'cancelled'; review_note: string | null; created_at: string };
type Dva = { status: 'pending' | 'active' | 'failed' | 'disabled'; account_name: string | null; account_number: string | null; bank_name: string | null };
type Note = { id: string; title: string; body: string; when: string };
type View = 'home' | 'savings' | 'wallet' | 'activity' | 'notifications' | 'packages' | 'profile' | 'support' | 'slot';
type Confirm = { title: string; body: string; label: string; notice?: string; amount?: number; next?: string; run: () => Promise<unknown> };

const naira = (kobo: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(kobo / 100);
const lagos = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', ...o });
const shortDate = (iso: string) => lagos(iso, { day: 'numeric', month: 'short', year: 'numeric' });
const KIND: Record<string, string> = { top_up: 'Wallet funding', slot_registration_fee: TERMS.activation, slot_opening_contribution: `First ${TERMS.thrift}`, weekly_contribution: TERMS.thrift, default_clearance: 'Default cleared (double paid)', maturity_fee: TERMS.clearance, withdrawal_reservation: 'Withdrawal reserved', withdrawal_reversal: 'Withdrawal reversed', admin_adjustment: 'Adjustment', reversal: 'Reversal' };

const TABS = [['home', 'Home', House], ['savings', 'Invest', TrendingUp], ['wallet', 'Wallet', Wallet], ['activity', 'Activity', History]] as const;
const MORE = [['packages', 'Plans & rules', Package], ['support', 'Help & support', LifeBuoy]] as const;
const TITLES: Record<View, string> = { home: 'Home', savings: 'My investments', wallet: 'Wallet', activity: 'Activity', notifications: 'Notifications', packages: 'Plans & rules', profile: 'Profile', support: 'Help & support', slot: 'Investment' };

export default function App() {
  const supabase = useMemo(() => createClient(), []);
  const [view, setView] = useState<View>('home');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState('');
  const [balance, setBalance] = useState(0);
  const [slots, setSlots] = useState<SlotRow[]>([]);
  const [pkgs, setPkgs] = useState<Pkg[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [wds, setWds] = useState<WdRow[]>([]);
  const [dva, setDva] = useState<Dva | null>(null);
  const [kyc, setKyc] = useState<Kyc | null>(null);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bvn, setBvn] = useState('');
  const photoInput = useRef<HTMLInputElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [modal, setModal] = useState<'' | 'fund' | 'create' | 'confirm' | 'withdraw'>('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [pick, setPick] = useState('');
  const [slotName, setSlotName] = useState('');
  const [wdSlot, setWdSlot] = useState<SlotRow | null>(null);
  const [bank, setBank] = useState(''); const [acct, setAcct] = useState(''); const [acctName, setAcctName] = useState('');
  const [pName, setPName] = useState(''); const [pPhone, setPPhone] = useState('');
  const [toast, setToast] = useState(''); const [toastErr, setToastErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slotId, setSlotId] = useState('');
  const [readIds, setReadIds] = useState<string[]>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = (m: string, err = false) => { setToast(m); setToastErr(err); if (toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 4500); };
  const go = (v: View) => { setView(v); setDrawer(false); window.scrollTo(0, 0); };

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { window.location.assign('/login'); return; }
    const [p, w, s, k, l, wd, d, kc] = await Promise.all([
      supabase.from('profiles').select('id,full_name,phone,avatar_path,role').eq('id', user.id).single(),
      supabase.from('wallets').select('balance_kobo').eq('member_id', user.id).single(),
      supabase.from('savings_slots').select('id,name,weekly_amount_kobo,duration_weeks,fixed_maturity_amount_kobo,default_clearance_multiplier,maturity_fee_kobo,incentive_title,weeks_paid,status,next_due_at,created_at').eq('member_id', user.id).order('created_at'),
      supabase.from('savings_packages').select('id,name,description,weekly_amount_kobo,duration_weeks,fixed_maturity_amount_kobo,maturity_terms,default_clearance_multiplier,maturity_fee_kobo,registration_fee_kobo,bonus_kobo,incentive_title,incentive_details').eq('is_published', true).order('display_order').order('weekly_amount_kobo'),
      supabase.from('wallet_ledger').select('id,reference,kind,direction,amount_kobo,description,created_at').eq('member_id', user.id).order('created_at', { ascending: false }).limit(100),
      supabase.from('withdrawal_requests').select('id,slot_id,amount_kobo,status,review_note,created_at').eq('member_id', user.id).order('created_at', { ascending: false }),
      supabase.from('paystack_customers').select('status,account_name,account_number,bank_name').eq('member_id', user.id).maybeSingle(),
      supabase.from('member_kyc').select('bvn_last4,status,review_note').eq('member_id', user.id).maybeSingle(),
    ]);
    const failed = [p, w, s, k, l, wd, d, kc].find(r => r.error);
    if (failed) { setLoadErr('We could not load your account. Check your connection and try again.'); return; }
    setLoadErr(''); setEmail(user.email ?? '');
    setProfile(p.data as Profile); setBalance(w.data!.balance_kobo); setSlots((s.data ?? []) as SlotRow[]);
    setPkgs((k.data ?? []) as Pkg[]); setLedger((l.data ?? []) as LedgerRow[]); setWds((wd.data ?? []) as WdRow[]); setDva((d.data ?? null) as Dva | null); setKyc((kc.data ?? null) as Kyc | null);
    setLoaded(true);
  }, [supabase]);

  useEffect(() => {
    load();
    try { setReadIds(JSON.parse(localStorage.getItem('hf-read') || '[]')); } catch { /* storage unavailable */ }
    const refresh = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', refresh);
    const t = setInterval(refresh, 30000);
    return () => { document.removeEventListener('visibilitychange', refresh); clearInterval(t); };
  }, [load]);

  useEffect(() => {
    const path = profile?.avatar_path;
    if (!path) { setAvatarUrl(''); return; }
    let live = true;
    const sign = () => supabase.storage.from('avatars').createSignedUrl(path, 3600).then(({ data }) => { if (live) setAvatarUrl(data?.signedUrl ?? ''); });
    sign(); const t = setInterval(sign, 50 * 60_000);
    return () => { live = false; clearInterval(t); };
  }, [supabase, profile?.avatar_path]);

  // Run a server-side operation once, with double-tap protection and friendly errors.
  async function act(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    if (busy) return false; setBusy(true);
    try {
      const { error } = await fn();
      if (error) { say(error.message || 'Something went wrong. Please try again.', true); return false; }
      say(ok); await load(); return true;
    } catch { say('Network problem. Please try again.', true); return false; }
    finally { setBusy(false); }
  }
  const needFunds = (kobo: number) => { if (balance < kobo) { say(`Your wallet needs ${naira(kobo)}. Please fund it first.`, true); setModal('fund'); return true; } return false; };

  const wdOf = (id: string) => wds.find(w => w.slot_id === id && w.status !== 'rejected' && w.status !== 'cancelled');
  const label = (s: SlotRow) => { const w = wdOf(s.id); if (w) return w.status === 'paid' ? 'Paid' : 'Requested'; return ({ active: 'Active', defaulted: 'Defaulted', matured: 'Matured', cleared: 'Cleared', cancelled: 'Cancelled' } as const)[s.status]; };
  const next = useMemo(() => slots.filter(s => s.status === 'active' && s.next_due_at).map(s => s.next_due_at!).sort()[0], [slots]);
  const dueTotal = useMemo(() => next ? slots.filter(s => s.status === 'active' && s.next_due_at && s.next_due_at <= new Date(new Date(next).getTime() + 3600000).toISOString()).reduce((a, s) => a + s.weekly_amount_kobo, 0) : 0, [slots, next]);
  const saved = slots.reduce((a, s) => a + s.weeks_paid * s.weekly_amount_kobo, 0);
  const forecast = useMemo(() => forecastNextDeduction(slots, balance), [slots, balance]);
  const watch = useTransferWatch(balance, load, n => say(`${naira(n)} received. Your wallet has been credited.`));
  const openSlot = (id: string) => { setSlotId(id); go('slot'); };
  const tabOn = (k: View) => view === k || (view === 'slot' && k === 'savings');
  const fundNow = () => { go('wallet'); };

  function openCreate() { setPick(pkgs[0]?.id ?? ''); setSlotName(''); setModal('create'); }
  function createSlot() {
    const p = pkgs.find(x => x.id === pick); if (!p || needFunds(p.registration_fee_kobo + p.weekly_amount_kobo)) return;
    act(() => supabase.rpc('create_savings_slot', { p_package_id: p.id, p_slot_name: slotName.trim() || null }), `Investment started. ${TERMS.activation} and first ${TERMS.thrift} paid from your wallet.`).then(ok => { if (ok) { setModal(''); go('savings'); } });
  }
  const defaulted = slots.filter(s => s.status === 'defaulted');
  const defaultFee = (s: SlotRow) => Math.round(s.weekly_amount_kobo * s.default_clearance_multiplier);
  const allDefaultsFee = defaulted.reduce((a, s) => a + defaultFee(s), 0);
  function askDefault(s: SlotRow) {
    const fee = defaultFee(s);
    if (needFunds(fee)) return;
    setConfirm({ title: 'Clear default', body: `You missed ${naira(s.weekly_amount_kobo)}. A default is cleared by paying double: ${naira(fee)} will be taken from your wallet and your investment becomes active again.`, label: `Pay ${naira(fee)}`, amount: fee, next: s.weeks_paid + 1 >= s.duration_weeks ? `This payment counts as your final week, so your investment becomes ${TERMS.due.toLowerCase()}. You can then pay the ${TERMS.clearance} and request your withdrawal.` : `This payment counts as one week paid. Your investment becomes active again and ${TERMS.thrift} continues from the next Saturday.`, run: () => act(() => supabase.rpc('clear_savings_default', { p_slot_id: s.id }), 'Default cleared. Your investment is active again.') });
    setModal('confirm');
  }
  function askAllDefaults() {
    if (!defaulted.length || needFunds(allDefaultsFee)) return;
    setConfirm({ title: `Clear all defaults (${defaulted.length})`, body: `Each default is cleared by paying double the missed ${TERMS.thrift}. ${defaulted.map(s => `${s.name}: ${naira(defaultFee(s))}`).join(' · ')}. Total ${naira(allDefaultsFee)} will be taken from your wallet.`, label: `Pay ${naira(allDefaultsFee)}`, amount: allDefaultsFee, next: `Each cleared default counts as one week paid. Those investments become active again and ${TERMS.thrift} continues from the next Saturday.`, run: () => act(() => supabase.rpc('clear_all_savings_defaults'), `All ${defaulted.length} default${defaulted.length > 1 ? 's' : ''} cleared. Your investments are active again.`) });
    setModal('confirm');
  }
  function askMaturity(s: SlotRow) {
    if (needFunds(s.maturity_fee_kobo)) return;
    setConfirm({ title: 'Clear investment', body: s.maturity_fee_kobo > 0 ? `The ${TERMS.clearance} of ${naira(s.maturity_fee_kobo)} will be taken from your wallet. Then you can request your ${TERMS.total} of ${naira(s.fixed_maturity_amount_kobo)}.` : `There is no ${TERMS.clearance}. Then you can request your ${TERMS.total}.`, label: s.maturity_fee_kobo > 0 ? `Pay ${naira(s.maturity_fee_kobo)}` : 'Clear investment', notice: PAYOUT_NOTICE, amount: s.maturity_fee_kobo, next: `Your investment is marked cleared and you can request your ${TERMS.total} of ${naira(s.fixed_maturity_amount_kobo)}.`, run: () => act(() => supabase.rpc('clear_savings_maturity', { p_slot_id: s.id }), 'Investment cleared. You can now request withdrawal.') });
    setModal('confirm');
  }
  function askCancel(w: WdRow) {
    setConfirm({ title: 'Cancel request', body: `Your ${naira(w.amount_kobo)} withdrawal request will be cancelled. You can submit a new one afterwards.`, label: 'Cancel request', run: () => act(() => supabase.rpc('cancel_withdrawal_request', { p_withdrawal_id: w.id }), 'Withdrawal request cancelled.') });
    setModal('confirm');
  }
  function openWithdraw(s: SlotRow) { setWdSlot(s); setBank(''); setAcct(''); setAcctName(profile?.full_name ?? ''); setModal('withdraw'); }
  function submitWithdraw() {
    if (!wdSlot) return;
    act(() => supabase.rpc('request_savings_withdrawal', { p_slot_id: wdSlot.id, p_account_number: acct.trim(), p_account_name: acctName.trim(), p_bank_code: bank }), 'Withdrawal requested. Expect your money within 7 working days of approval.').then(ok => { if (ok) setModal(''); });
  }
  async function setupFunding() {
    if (busy) return; setBusy(true);
    try {
      const r = await fetch('/api/paystack/dva', { method: 'POST' }); const j = await r.json().catch(() => ({}));
      if (!r.ok) say(j.error || 'Could not set up funding. Please try again.', true); else say('Funding account requested. Details appear here shortly.');
      await load();
    } catch { say('Network problem. Please try again.', true); } finally { setBusy(false); }
  }
  function openProfile() { setPName(profile?.full_name ?? ''); setPPhone(profile?.phone ?? ''); go('profile'); }
  async function saveProfile() {
    if (!profile) return;
    if (pName.trim().length < 2) return say('Enter your full name.', true);
    const phone = pPhone.trim() ? normalizePhone(pPhone) : null;
    if (pPhone.trim() && !phone) return say('Enter a valid phone number, for example 08012345678.', true);
    await act(async () => {
      const r = await supabase.from('profiles').update({ full_name: pName.trim(), phone }).eq('id', profile.id);
      if (r.error?.code === '23505') return { error: { message: 'That phone number is already registered to another account. Use a different number.' } };
      return r;
    }, 'Profile saved.');
  }
  async function submitBvn() {
    if (!/^[0-9]{11}$/.test(bvn)) return say('A BVN is exactly 11 digits.', true);
    const ok = await act(() => supabase.rpc('submit_bvn', { p_bvn: bvn }), 'BVN submitted.');
    if (ok) setBvn('');
  }
  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f || !profile) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return say('Choose a JPG, PNG or WebP photo.', true);
    if (f.size > 15 * 1024 * 1024) return say('That photo is too large. Choose one under 15 MB.', true);
    const old = profile.avatar_path;
    await act(async () => {
      let blob: Blob;
      try { blob = await toAvatarJpeg(f); } catch { return { error: { message: 'We could not read that image. Try another photo.' } }; }
      const path = `${profile.id}/${Date.now()}.jpg`;
      const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (up.error) return { error: { message: 'Upload failed. Please try again.' } };
      const r = await supabase.from('profiles').update({ avatar_path: path }).eq('id', profile.id);
      if (r.error) { await supabase.storage.from('avatars').remove([path]); return { error: { message: 'Could not save your photo. Please try again.' } }; }
      if (old) await supabase.storage.from('avatars').remove([old]);
      return { error: null };
    }, 'Profile photo updated.');
  }
  async function removePhoto() {
    if (!profile?.avatar_path) return;
    const old = profile.avatar_path;
    await act(async () => {
      const r = await supabase.from('profiles').update({ avatar_path: null }).eq('id', profile.id);
      if (!r.error) await supabase.storage.from('avatars').remove([old]);
      return r;
    }, 'Profile photo removed.');
  }
  async function signOut() { await supabase.auth.signOut(); window.location.assign('/login'); }
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => say('Copied.'), () => say('Could not copy.'));

  const notes: Note[] = useMemo(() => {
    const n: Note[] = [];
    slots.forEach(s => {
      if (s.status === 'defaulted') n.push({ id: `d-${s.id}`, title: `Default on ${s.name}`, body: `Your Saturday ${TERMS.thrift} could not be taken. Clear the default (double the missed amount) to continue.`, when: 'Action needed' });
      if (s.status === 'matured') n.push({ id: `m-${s.id}`, title: `${s.name} is now due`, body: `Pay the ${TERMS.clearance} to unlock your withdrawal.`, when: 'Action needed' });
    });
    if (next && balance < dueTotal) n.push({ id: `low-${next}`, title: 'Wallet may be too low', body: `${naira(dueTotal)} is due on ${lagos(next, { weekday: 'long' })}. Your wallet has ${naira(balance)}.`, when: 'Before deduction' });
    wds.forEach(w => n.push({ id: `w-${w.id}-${w.status}`, title: `Withdrawal ${w.status}`, body: `${naira(w.amount_kobo)} withdrawal request is ${w.status}.${w.review_note ? ' ' + w.review_note : ''}`, when: shortDate(w.created_at) }));
    return n;
  }, [slots, wds, next, balance, dueTotal]);
  const unread = notes.filter(n => !readIds.includes(n.id)).length;
  const markRead = () => { const ids = notes.map(n => n.id); setReadIds(ids); try { localStorage.setItem('hf-read', JSON.stringify(ids)); } catch { /* ignore */ } };

  const step = (s: SlotRow) => {
    const st = label(s);
    if (st === 'Defaulted') return { text: `Clear default · ${naira(Math.round(s.weekly_amount_kobo * s.default_clearance_multiplier))}`, tone: 'warn', run: () => askDefault(s), hint: `You missed ${naira(s.weekly_amount_kobo)}. Clearing the default costs double (${naira(Math.round(s.weekly_amount_kobo * s.default_clearance_multiplier))}). Your investment is paused until then.` };
    if (st === 'Matured') return { text: s.maturity_fee_kobo > 0 ? `Clear investment · ${TERMS.clearance} ${naira(s.maturity_fee_kobo)}` : 'Clear investment', tone: 'ok', run: () => askMaturity(s), hint: `Your investment is due. Pay the ${TERMS.clearance} to unlock your withdrawal.` };
    if (st === 'Cleared') return { text: `Withdraw ${naira(s.fixed_maturity_amount_kobo)}`, tone: 'ok', run: () => openWithdraw(s), hint: 'Investment cleared. Request your withdrawal. Money is expected in your bank within 7 working days.' };
    if (st === 'Requested') return { text: '', tone: '', run: () => {}, hint: 'Withdrawal requested. Waiting for admin approval.' };
    if (st === 'Paid') return { text: '', tone: '', run: () => {}, hint: 'Withdrawal paid.' };
    return { text: '', tone: '', run: () => {}, hint: s.next_due_at && st === 'Active' ? `Next deduction: ${lagos(s.next_due_at, { weekday: 'long', day: 'numeric', month: 'short' })}, 12:00 am.` : '' };
  };
  const SlotCard = ({ s }: { s: SlotRow }) => { const st = step(s); return <div className="slot">
    <div className="slot-head"><div className="slot-symbol"><PiggyBank size={22} /></div><div className="grow"><b>{s.name}</b><small>{naira(s.weekly_amount_kobo)} {TERMS.thrift.toLowerCase()} · {s.duration_weeks} weeks</small></div><span className={`status ${label(s).toLowerCase()}`}>{label(s) === 'Matured' ? TERMS.due : label(s)}</span></div>
    <div className="meta"><span>Progress</span><b>{s.weeks_paid} of {s.duration_weeks} weeks</b></div>
    <div className="progress"><i style={{ width: `${Math.min(100, s.weeks_paid / s.duration_weeks * 100)}%` }} /></div>
    <div className="meta"><span>Invested {naira(s.weeks_paid * s.weekly_amount_kobo)}</span><span>{TERMS.total} {naira(s.fixed_maturity_amount_kobo)}</span></div>
    {s.incentive_title && <div className="meta"><span>{TERMS.incentives}</span><b>{s.incentive_title}</b></div>}
    {st.hint && <p className="hint">{st.hint}</p>}
    {st.text && <button className={`btn ${st.tone}`} disabled={busy} onClick={st.run}>{st.text} <ArrowRight size={18} /></button>}
    <button className="link detail-link" onClick={() => openSlot(s.id)} aria-label={`View details for ${s.name}`}>View details <ChevronRight size={16} aria-hidden="true" /></button>
  </div>; };
  const TxRow = ({ t }: { t: LedgerRow }) => { const cr = t.direction === 'credit'; return <div className="row"><div className={`ico ${cr ? 'in' : ''}`}>{cr ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</div><div className="grow"><b>{KIND[t.kind] ?? t.kind}</b><small>{shortDate(t.created_at)}{t.kind === 'top_up' ? ` · Ref ${t.reference.replace(/^paystack:/, '')}` : ''}</small></div><strong className={cr ? 'pos' : 'neg'}>{cr ? '+' : '−'}{naira(t.amount_kobo)}</strong></div>; };
  const ClearAll = () => defaulted.length > 0 ? <button className="btn warn wide" disabled={busy} onClick={askAllDefaults}>Clear all defaults · {naira(allDefaultsFee)} ({defaulted.length}) <ArrowRight size={18} /></button> : null;
  const attention = slots.filter(s => ['Defaulted', 'Matured', 'Cleared'].includes(label(s)));
  const Info = ({ rows }: { rows: [string, string][] }) => <div className="card">{rows.map(([a, b]) => <div className="info" key={a}><b>{a}</b><p>{b}</p></div>)}</div>;
  const isAdmin = profile?.role === 'admin' || profile?.role === 'super_admin';
  const hour = Number(lagos(new Date().toISOString(), { hour: 'numeric', hour12: false }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const initials = (profile?.full_name || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  const chosen = pkgs.find(p => p.id === pick);
  const FundingBox = () => dva?.status === 'active' && dva.account_number ? <div className="dva"><small>Transfer any amount to</small><span className="num">{dva.account_number}</span><b>{dva.account_name}</b><small>{dva.bank_name}</small><button className="btn ghost" onClick={() => copy(dva.account_number!)}><Copy size={18} /> Copy account number</button><TransferWatch waiting={watch.waiting} timedOut={watch.timedOut} onStart={watch.start} onStop={watch.stop} suggested={forecast && forecast.shortfall > 0 ? naira(forecast.shortfall) : undefined} /></div>
    : dva?.status === 'pending' ? <p className="fine">Your funding account is being created. This usually takes a few moments.</p>
    : <><p className="fine">{dva?.status === 'failed' ? 'We could not create your funding account last time. You can try again.' : 'Get your personal bank account number to fund your wallet.'}</p><button className="btn ok wide" disabled={busy} onClick={setupFunding}>Get my funding account <ArrowRight size={18} /></button></>;

  if (!loaded && !loadErr) return <Loader label="Loading your account" />;
  if (!loaded) return <div className="auth"><div className="card auth-card">{loadErr ? <><div className="banner"><AlertCircle size={20} />{loadErr}</div><button className="btn ok wide" onClick={load}>Try again</button></> : <p className="empty">Loading your account…</p>}</div></div>;

  return <div className="shell">
    <aside className={`side ${drawer ? 'open' : ''}`}>
      <div className="brand"><img src="/logo-mark.png" alt="Hifreety" className="logo" /><div className="brand-text"><b>Hifreety</b><small>INVESTMENTS</small></div><button className="x" aria-label="Close menu" onClick={() => setDrawer(false)}><X size={24} /></button></div>
      <nav>
        <div className="group desk">MAIN</div>
        {TABS.map(([k, l, I]) => <button key={k} className={`nav ${tabOn(k) ? 'on' : ''} desk`} onClick={() => go(k)}><I size={22} />{l}</button>)}
        <div className="group">MORE</div>
        {MORE.map(([k, l, I]) => <button key={k} className={`nav ${view === k ? 'on' : ''}`} onClick={() => go(k)}><I size={22} /><span className="grow">{l}</span><ChevronRight size={18} className="chev" /></button>)}
      </nav>
      <div className="side-foot">{isAdmin && <a className="nav" href="/admin"><Settings size={22} />Admin console</a>}<button className="nav" onClick={signOut}><LogOut size={22} />Sign out</button></div>
    </aside>
    {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
    <main className="main">
      <header className="top"><img src="/logo-mark.png" alt="" className="top-logo" /><h1>{TITLES[view]}</h1>
        <button className="icon bell" aria-label="Notifications" onClick={() => go('notifications')}><Bell size={26} />{unread > 0 && <em className="badge pin">{unread}</em>}</button><button className="avatar" aria-label="Profile" onClick={openProfile}>{avatarUrl ? <img src={avatarUrl} alt="" /> : initials}</button></header>
      <div className="content">
        {loadErr && <div className="banner" role="alert"><AlertCircle size={20} />{loadErr}<button className="btn light" onClick={load}>Retry</button></div>}
        {view === 'home' && <>
          <p className="hello">{greet}, {(profile?.full_name || '').split(/\s+/)[0] || 'there'}</p>
          <div className="balance"><span>Wallet balance</span><b>{naira(balance)}</b><div className="bal-row"><button className="btn light" onClick={() => setModal('fund')}><Plus size={18} /> Fund wallet</button></div></div>
          <ShortfallBanner f={forecast} balance={balance} naira={naira} weekday={iso => lagos(iso, { weekday: 'long' })} onFund={fundNow} />
          {(!profile?.phone || !kyc || kyc.status === 'rejected') && <div className="card prompt"><div className="grow"><b>Complete your profile</b><small>{!profile?.phone ? 'Add your phone number' : ''}{!profile?.phone && (!kyc || kyc.status === 'rejected') ? ' and ' : ''}{!kyc || kyc.status === 'rejected' ? (!profile?.phone ? 'your BVN' : 'Add your BVN') : ''} to finish setting up.</small></div><button className="btn ok" onClick={openProfile}>Continue <ArrowRight size={18} /></button></div>}
          <div className="stats"><div className="card"><span>Total invested</span><b>{naira(saved)}</b></div><div className="card"><span>Next deduction</span><b>{next ? lagos(next, { weekday: 'long' }) : 'None'}</b><small>{next ? `${naira(dueTotal)} · 12:00 am` : 'No active slots'}</small></div></div>
          {attention.length > 0 && <section><h2>Needs your attention</h2>{defaulted.length > 1 && <ClearAll />}{attention.map(s => <SlotCard key={s.id} s={s} />)}</section>}
          <section><div className="sec"><h2>Recent activity</h2><button className="link" onClick={() => go('activity')}>See all</button></div><div className="card">{ledger.length ? ledger.slice(0, 3).map(t => <TxRow key={t.id} t={t} />) : <p className="empty">No activity yet. Fund your wallet to get started.</p>}</div></section>
        </>}
        {view === 'savings' && <><button className="btn ok wide" onClick={openCreate}><Plus size={20} /> New investment</button><ClearAll />{slots.length ? slots.map(s => <SlotCard key={s.id} s={s} />) : <p className="empty">You have no investments yet.</p>}{wds.length > 0 && <section><h2>Withdrawal requests</h2><div className="card">{wds.map(w => <div className="row" key={w.id}><div className="grow"><b>{naira(w.amount_kobo)}</b><small>{shortDate(w.created_at)}{w.review_note ? ` · ${w.review_note}` : ''}</small></div><span className={`status ${w.status}`}>{w.status}</span>{w.status === 'pending' && <button className="link" disabled={busy} onClick={() => askCancel(w)}>Cancel</button>}</div>)}</div></section>}</>}
        {view === 'wallet' && <><div className="balance"><span>Available balance</span><b>{naira(balance)}</b></div>
          <ShortfallBanner f={forecast} balance={balance} naira={naira} weekday={iso => lagos(iso, { weekday: 'long' })} onFund={() => document.getElementById('funding')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
          <div className="card" id="funding"><div className="info"><b>Bank transfer funding</b></div><FundingBox /><div className="notice"><ShieldCheck size={24} /><div><p>Your wallet is credited only after Paystack confirms the payment. It is an investment ledger, not a bank account. Every payment is logged with a reference you can see under Activity. If your bank debited you but your wallet was not credited, contact support with your transfer details and we will trace it.</p></div></div></div></>}
        {view === 'activity' && <ActivityList rows={ledger} Item={TxRow} kindLabel={k => KIND[k] ?? k} when={iso => lagos(iso, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })} limit={100} />}
        {view === 'notifications' && (notes.length ? <>{unread > 0 && <button className="link end" onClick={markRead}>Mark all as read</button>}<div className="card">{notes.map(n => <div className={`note ${readIds.includes(n.id) ? '' : 'new'}`} key={n.id}><div className="grow"><b>{n.title}</b><p>{n.body}</p></div><small className={n.when === 'Action needed' ? 'neg' : ''}>{n.when}</small></div>)}</div></> : <p className="empty">You’re all caught up.</p>)}
        {view === 'packages' && <>{pkgs.length ? pkgs.map(p => <div className="card pkg" key={p.id}><b>{p.name}</b>{p.description && <p>{p.description}</p>}{planRows(p, naira).map(([a, c]) => <div className="meta" key={a}><span>{a}</span><b>{c}</b></div>)}{p.incentive_details && <small>{p.incentive_details}</small>}<small>Default clearance: {p.default_clearance_multiplier}× {TERMS.thrift.toLowerCase()}</small>{p.maturity_terms && <small>{p.maturity_terms}</small>}</div>) : <p className="empty">No plans are available right now.</p>}<div className="card"><div className="info"><b>How it works</b></div>{STEPS.map(([a, c], i) => <div className="info" key={a}><b>{i + 1}. {a}</b><p>{c}</p></div>)}</div><Info rows={[['When we deduct', `Your ${TERMS.thrift} is debited every Saturday at 12:00 am (Lagos time) from your wallet.`], ['If your wallet is short', `That investment is marked as defaulted. You clear a default by paying double the missed ${TERMS.thrift}, one at a time or all at once.`], ['When your money arrives', PAYOUT_NOTICE]]} /></>}
        {view === 'profile' && <>
          <div className="card photo"><button className="avatar big" aria-label="Change photo" disabled={busy} onClick={() => photoInput.current?.click()}>{avatarUrl ? <img src={avatarUrl} alt="Your profile photo" /> : initials}</button>
            <div className="grow"><b>Profile photo</b><small>JPG, PNG or WebP</small><div className="photo-actions"><button className="link" disabled={busy} onClick={() => photoInput.current?.click()}>{profile?.avatar_path ? 'Change photo' : 'Add photo'}</button>{profile?.avatar_path && <button className="link neg" disabled={busy} onClick={removePhoto}>Remove</button>}</div></div>
            <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onPhoto} /></div>
          <div className="card"><div className="info"><b>Email</b><p>{email}</p></div><label htmlFor="pn">Full name</label><input id="pn" className="field" value={pName} maxLength={120} onChange={e => setPName(e.target.value)} /><label htmlFor="pp">Phone number</label><input id="pp" className="field" inputMode="tel" autoComplete="tel" value={pPhone} onChange={e => setPPhone(e.target.value)} /><small className="fine">Each phone number can belong to one account. You can use it to sign in.</small><button className="btn ok wide" disabled={busy} onClick={saveProfile}>Save profile</button></div>
          <div className="card"><div className="row"><div className="grow"><b>Bank Verification Number (BVN)</b>{kyc && <small>Ending {kyc.bvn_last4}</small>}</div>{kyc && <span className={`status ${kyc.status}`}>{kyc.status}</span>}</div>
            {kyc && kyc.status !== 'rejected' ? <p className="fine">{kyc.status === 'verified' ? 'Your BVN has been verified.' : 'Your BVN has been received and is awaiting review.'}</p> : <>
              {kyc?.status === 'rejected' && <p className="neg">{kyc.review_note || 'Your BVN could not be verified.'} Please enter it again.</p>}
              <label htmlFor="bv">Enter your 11-digit BVN</label><input id="bv" className="field" inputMode="numeric" autoComplete="off" maxLength={11} value={bvn} onChange={e => setBvn(e.target.value.replace(/\D/g, ''))} />
              <small className="fine">Encrypted when stored. Dial *565*0# on your registered phone to see your BVN.</small>
              <button className="btn ok wide" disabled={busy || bvn.length !== 11} onClick={submitBvn}>Submit BVN</button></>}</div>
          <p className="fine">Bank account details are entered when you request a withdrawal.</p></>}
        {view === 'slot' && (() => {
          const cur = slots.find(x => x.id === slotId);
          if (!cur) return <><button className="link back" onClick={() => go('savings')}>← My investments</button><p className="empty">We couldn’t find that investment.</p></>;
          const st = step(cur);
          return <SlotDetail supabase={supabase} slotId={cur.id} memberId={profile!.id} status={label(cur)} cta={st.text ? { text: st.text, tone: st.tone, run: st.run } : null} hint={st.hint} naira={naira} version={`${cur.weeks_paid}:${cur.status}:${wds.length}`} onBack={() => go('savings')} />;
        })()}
        {view === 'support' && <><Info rows={[['Contact support', 'Contact details will be set by the administrator.'], ['Common questions', 'Funding, defaults, due dates and withdrawals are explained under Plans & rules.']]} /></>}
      </div>
    </main>
    <nav className="bottom">{TABS.map(([k, l, I]) => <button key={k} className={tabOn(k) ? 'on' : ''} aria-current={tabOn(k) ? 'page' : undefined} onClick={() => go(k)}><span className="pill"><I size={24} /></span><span>{l}</span></button>)}<button onClick={() => setDrawer(true)}><span className="pill"><Menu size={24} /></span><span>More</span></button></nav>
    {toast && <div className={`toast${toastErr ? ' err' : ''}`} role={toastErr ? 'alert' : 'status'}>{toastErr ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}{toast}</div>}
    {modal && <div className="backdrop" onClick={() => !busy && setModal('')}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}><button className="x show" aria-label="Close" onClick={() => setModal('')}><X size={24} /></button>
      {modal === 'fund' && <><h2>Fund your wallet</h2><p>Transfer any amount from your bank app. Your wallet updates after payment is verified.</p><FundingBox /></>}
      {modal === 'create' && <><h2>New investment</h2><p>Choose a plan. Its terms are locked once you start.</p>{pkgs.length ? pkgs.map(p => <button key={p.id} className={`choice ${pick === p.id ? 'on' : ''}`} onClick={() => setPick(p.id)}><b>{p.name}</b><span>{naira(p.weekly_amount_kobo)} × {p.duration_weeks} weeks</span><span>{TERMS.total} {naira(p.fixed_maturity_amount_kobo)}</span></button>) : <p className="empty">No plans are available right now.</p>}
        {chosen && <>{planRows(chosen, naira).map(([a, c]) => <div className="meta" key={a}><span>{a}</span><b>{c}</b></div>)}{chosen.maturity_terms && <small className="fine">{chosen.maturity_terms}</small>}<label htmlFor="sn">Investment name (optional)</label><input id="sn" className="field" maxLength={60} value={slotName} placeholder={chosen.name} onChange={e => setSlotName(e.target.value)} /><small className="fine">Paid from your wallet now: {TERMS.activation} {naira(chosen.registration_fee_kobo)} + first {TERMS.thrift} {naira(chosen.weekly_amount_kobo)} = <b>{naira(chosen.registration_fee_kobo + chosen.weekly_amount_kobo)}</b>. Wallet: {naira(balance)}.</small><button className="btn ok wide" disabled={busy} onClick={createSlot}>Start investing <ArrowRight size={18} /></button></>}</>}
      {modal === 'confirm' && confirm && <><h2>{confirm.title}</h2><p>{confirm.body}</p>{confirm.amount != null && confirm.amount > 0 && <ConfirmSummary amount={confirm.amount} balance={balance} next={confirm.next} naira={naira} />}{(confirm.amount == null || confirm.amount === 0) && confirm.next && <p className="next"><b>What happens next</b><br />{confirm.next}</p>}{confirm.notice && <div className="notice"><Clock size={24} /><div><p>{confirm.notice}</p></div></div>}<button className="btn ok wide" disabled={busy} onClick={async () => { const ok = await confirm.run(); if (ok !== false) setModal(''); }}>{confirm.label} <ArrowRight size={18} /></button></>}
      {modal === 'withdraw' && wdSlot && <><h2>Request withdrawal</h2><p>{naira(wdSlot.fixed_maturity_amount_kobo)} from {wdSlot.name}. Use an account in your own name; details are reviewed before payout.</p><div className="notice"><Clock size={24} /><div><p>{PAYOUT_NOTICE}</p></div></div>
        <label htmlFor="bk">Bank</label><select id="bk" className="field" value={bank} onChange={e => setBank(e.target.value)}><option value="">Select bank</option>{BANKS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
        <label htmlFor="an">Account number (10 digits)</label><input id="an" className="field" inputMode="numeric" maxLength={10} value={acct} onChange={e => setAcct(e.target.value.replace(/\D/g, ''))} />
        <label htmlFor="ac">Account name</label><input id="ac" className="field" maxLength={120} value={acctName} onChange={e => setAcctName(e.target.value)} />
        <button className="btn ok wide" disabled={busy || !bank || acct.length !== 10 || acctName.trim().length < 2} onClick={submitWithdraw}>Submit request <ArrowRight size={18} /></button></>}
    </div></div>}
  </div>;
}
