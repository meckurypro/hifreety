'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutDashboard, PiggyBank, Wallet, ArrowLeftRight, Bell, Menu, X, Plus, ArrowRight, ArrowDownLeft, ArrowUpRight, CheckCircle2, ShieldCheck, Package, Banknote, UserRound, LifeBuoy, Settings, LogOut, ChevronRight, AlertCircle, Copy } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

type Profile = { id: string; full_name: string; phone: string | null; role: 'member' | 'admin' | 'super_admin' };
type Pkg = { id: string; name: string; description: string; weekly_amount_kobo: number; duration_weeks: number; fixed_maturity_amount_kobo: number; maturity_terms: string; default_clearance_multiplier: number; maturity_fee_kobo: number };
type SlotRow = { id: string; name: string; weekly_amount_kobo: number; duration_weeks: number; fixed_maturity_amount_kobo: number; default_clearance_multiplier: number; maturity_fee_kobo: number; weeks_paid: number; status: 'active' | 'defaulted' | 'matured' | 'cleared' | 'cancelled'; next_due_at: string | null; created_at: string };
type LedgerRow = { id: string; kind: string; direction: 'credit' | 'debit'; amount_kobo: number; description: string; created_at: string };
type WdRow = { id: string; slot_id: string; amount_kobo: number; status: 'pending' | 'approved' | 'processing' | 'paid' | 'rejected' | 'cancelled'; review_note: string | null; created_at: string };
type Dva = { status: 'pending' | 'active' | 'failed' | 'disabled'; account_name: string | null; account_number: string | null; bank_name: string | null };
type Note = { id: string; title: string; body: string; when: string };
type View = 'home' | 'savings' | 'wallet' | 'activity' | 'notifications' | 'packages' | 'withdrawals' | 'profile' | 'support';
type Confirm = { title: string; body: string; label: string; run: () => Promise<void> };

const BANKS: [string, string][] = [['044', 'Access Bank'], ['011', 'First Bank'], ['058', 'GTBank'], ['057', 'Zenith Bank'], ['033', 'UBA'], ['070', 'Fidelity Bank'], ['221', 'Stanbic IBTC'], ['232', 'Sterling Bank'], ['032', 'Union Bank'], ['035', 'Wema Bank'], ['076', 'Polaris Bank'], ['50211', 'Kuda'], ['999992', 'OPay'], ['999991', 'PalmPay'], ['50515', 'Moniepoint']];
const naira = (kobo: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(kobo / 100);
const lagos = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', ...o });
const shortDate = (iso: string) => lagos(iso, { day: 'numeric', month: 'short', year: 'numeric' });
const KIND: Record<string, string> = { top_up: 'Wallet funding', slot_opening_contribution: 'First weekly contribution', weekly_contribution: 'Weekly contribution', default_clearance: 'Default cleared', maturity_fee: 'Maturity clearance fee', withdrawal_reservation: 'Withdrawal reserved', withdrawal_reversal: 'Withdrawal reversed', admin_adjustment: 'Adjustment', reversal: 'Reversal' };

const TABS = [['home', 'Home', LayoutDashboard], ['savings', 'Savings', PiggyBank], ['wallet', 'Wallet', Wallet], ['activity', 'Activity', ArrowLeftRight]] as const;
const MORE = [['notifications', 'Notifications', Bell], ['packages', 'Packages & rules', Package], ['withdrawals', 'Withdrawals', Banknote], ['profile', 'Profile', UserRound], ['support', 'Help & support', LifeBuoy]] as const;
const TITLES: Record<View, string> = { home: 'Home', savings: 'My savings', wallet: 'Wallet', activity: 'Activity', notifications: 'Notifications', packages: 'Packages & rules', withdrawals: 'Withdrawals', profile: 'Profile', support: 'Help & support' };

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
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [modal, setModal] = useState<'' | 'fund' | 'create' | 'admin' | 'confirm' | 'withdraw'>('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [pick, setPick] = useState('');
  const [slotName, setSlotName] = useState('');
  const [wdSlot, setWdSlot] = useState<SlotRow | null>(null);
  const [bank, setBank] = useState(''); const [acct, setAcct] = useState(''); const [acctName, setAcctName] = useState('');
  const [pName, setPName] = useState(''); const [pPhone, setPPhone] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [readIds, setReadIds] = useState<string[]>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = (m: string) => { setToast(m); if (toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 4500); };
  const go = (v: View) => { setView(v); setDrawer(false); window.scrollTo(0, 0); };

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { window.location.assign('/login'); return; }
    const [p, w, s, k, l, wd, d] = await Promise.all([
      supabase.from('profiles').select('id,full_name,phone,role').eq('id', user.id).single(),
      supabase.from('wallets').select('balance_kobo').eq('member_id', user.id).single(),
      supabase.from('savings_slots').select('id,name,weekly_amount_kobo,duration_weeks,fixed_maturity_amount_kobo,default_clearance_multiplier,maturity_fee_kobo,weeks_paid,status,next_due_at,created_at').eq('member_id', user.id).order('created_at'),
      supabase.from('savings_packages').select('id,name,description,weekly_amount_kobo,duration_weeks,fixed_maturity_amount_kobo,maturity_terms,default_clearance_multiplier,maturity_fee_kobo').eq('is_published', true).order('display_order').order('weekly_amount_kobo'),
      supabase.from('wallet_ledger').select('id,kind,direction,amount_kobo,description,created_at').eq('member_id', user.id).order('created_at', { ascending: false }).limit(100),
      supabase.from('withdrawal_requests').select('id,slot_id,amount_kobo,status,review_note,created_at').eq('member_id', user.id).order('created_at', { ascending: false }),
      supabase.from('paystack_customers').select('status,account_name,account_number,bank_name').eq('member_id', user.id).maybeSingle(),
    ]);
    const failed = [p, w, s, k, l, wd, d].find(r => r.error);
    if (failed) { setLoadErr('We could not load your account. Check your connection and try again.'); return; }
    setLoadErr(''); setEmail(user.email ?? '');
    setProfile(p.data as Profile); setBalance(w.data!.balance_kobo); setSlots((s.data ?? []) as SlotRow[]);
    setPkgs((k.data ?? []) as Pkg[]); setLedger((l.data ?? []) as LedgerRow[]); setWds((wd.data ?? []) as WdRow[]); setDva((d.data ?? null) as Dva | null);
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

  // Run a server-side operation once, with double-tap protection and friendly errors.
  async function act(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    if (busy) return false; setBusy(true);
    try {
      const { error } = await fn();
      if (error) { say(error.message || 'Something went wrong. Please try again.'); return false; }
      say(ok); await load(); return true;
    } catch { say('Network problem. Please try again.'); return false; }
    finally { setBusy(false); }
  }
  const needFunds = (kobo: number) => { if (balance < kobo) { say(`Your wallet needs ${naira(kobo)}. Please fund it first.`); setModal('fund'); return true; } return false; };

  const wdOf = (id: string) => wds.find(w => w.slot_id === id && w.status !== 'rejected' && w.status !== 'cancelled');
  const label = (s: SlotRow) => { const w = wdOf(s.id); if (w) return w.status === 'paid' ? 'Paid' : 'Requested'; return ({ active: 'Active', defaulted: 'Defaulted', matured: 'Matured', cleared: 'Cleared', cancelled: 'Cancelled' } as const)[s.status]; };
  const next = useMemo(() => slots.filter(s => s.status === 'active' && s.next_due_at).map(s => s.next_due_at!).sort()[0], [slots]);
  const dueTotal = useMemo(() => next ? slots.filter(s => s.status === 'active' && s.next_due_at && s.next_due_at <= new Date(new Date(next).getTime() + 3600000).toISOString()).reduce((a, s) => a + s.weekly_amount_kobo, 0) : 0, [slots, next]);
  const saved = slots.reduce((a, s) => a + s.weeks_paid * s.weekly_amount_kobo, 0);

  function openCreate() { setPick(pkgs[0]?.id ?? ''); setSlotName(''); setModal('create'); }
  function createSlot() {
    const p = pkgs.find(x => x.id === pick); if (!p || needFunds(p.weekly_amount_kobo)) return;
    act(() => supabase.rpc('create_savings_slot', { p_package_id: p.id, p_slot_name: slotName.trim() || null }), 'Savings slot created. First week paid from your wallet.').then(ok => { if (ok) { setModal(''); go('savings'); } });
  }
  function askDefault(s: SlotRow) {
    const fee = Math.round(s.weekly_amount_kobo * s.default_clearance_multiplier);
    if (needFunds(fee)) return;
    setConfirm({ title: 'Clear default', body: `${naira(fee)} will be taken from your wallet (${s.default_clearance_multiplier}× your weekly amount) and your slot becomes active again.`, label: `Pay ${naira(fee)}`, run: async () => { await act(() => supabase.rpc('clear_savings_default', { p_slot_id: s.id }), 'Default cleared. Your slot is active again.'); } });
    setModal('confirm');
  }
  function askMaturity(s: SlotRow) {
    if (needFunds(s.maturity_fee_kobo)) return;
    setConfirm({ title: 'Clear maturity', body: s.maturity_fee_kobo > 0 ? `A clearance fee of ${naira(s.maturity_fee_kobo)} will be taken from your wallet. Then you can request your withdrawal.` : 'There is no fee. Then you can request your withdrawal.', label: s.maturity_fee_kobo > 0 ? `Pay ${naira(s.maturity_fee_kobo)}` : 'Clear maturity', run: async () => { await act(() => supabase.rpc('clear_savings_maturity', { p_slot_id: s.id }), 'Maturity cleared. You can now request withdrawal.'); } });
    setModal('confirm');
  }
  function openWithdraw(s: SlotRow) { setWdSlot(s); setBank(''); setAcct(''); setAcctName(profile?.full_name ?? ''); setModal('withdraw'); }
  function submitWithdraw() {
    if (!wdSlot) return;
    act(() => supabase.rpc('request_savings_withdrawal', { p_slot_id: wdSlot.id, p_account_number: acct.trim(), p_account_name: acctName.trim(), p_bank_code: bank }), 'Withdrawal requested. Admin approval will follow.').then(ok => { if (ok) setModal(''); });
  }
  async function setupFunding() {
    if (busy) return; setBusy(true);
    try {
      const r = await fetch('/api/paystack/dva', { method: 'POST' }); const j = await r.json().catch(() => ({}));
      if (!r.ok) say(j.error || 'Could not set up funding. Please try again.'); else say('Funding account requested. Details appear here shortly.');
      await load();
    } catch { say('Network problem. Please try again.'); } finally { setBusy(false); }
  }
  async function saveProfile() {
    if (!profile) return;
    const phone = pPhone.replace(/[\s\-()]/g, '');
    if (pName.trim().length < 2) return say('Enter your full name.');
    if (phone && !/^\+?[0-9]{7,15}$/.test(phone)) return say('Enter a valid phone number.');
    await act(() => supabase.from('profiles').update({ full_name: pName.trim(), phone: phone || null }).eq('id', profile.id), 'Profile saved.');
  }
  async function signOut() { await supabase.auth.signOut(); window.location.assign('/login'); }
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => say('Copied.'), () => say('Could not copy.'));

  const notes: Note[] = useMemo(() => {
    const n: Note[] = [];
    slots.forEach(s => {
      if (s.status === 'defaulted') n.push({ id: `d-${s.id}`, title: `Default on ${s.name}`, body: 'Your Saturday contribution could not be taken. Clear the default to continue.', when: 'Action needed' });
      if (s.status === 'matured') n.push({ id: `m-${s.id}`, title: `${s.name} has matured`, body: 'Clear maturity to unlock your withdrawal.', when: 'Action needed' });
    });
    if (next && balance < dueTotal) n.push({ id: `low-${next}`, title: 'Wallet may be too low', body: `${naira(dueTotal)} is due on ${lagos(next, { weekday: 'long' })}. Your wallet has ${naira(balance)}.`, when: 'Before deduction' });
    wds.forEach(w => n.push({ id: `w-${w.id}-${w.status}`, title: `Withdrawal ${w.status}`, body: `${naira(w.amount_kobo)} withdrawal request is ${w.status}.${w.review_note ? ' ' + w.review_note : ''}`, when: shortDate(w.created_at) }));
    ledger.filter(t => t.kind === 'top_up').slice(0, 3).forEach(t => n.push({ id: `t-${t.id}`, title: 'Wallet funded', body: `${naira(t.amount_kobo)} was added to your wallet.`, when: shortDate(t.created_at) }));
    return n;
  }, [slots, wds, ledger, next, balance, dueTotal]);
  const unread = notes.filter(n => !readIds.includes(n.id)).length;
  const markRead = () => { const ids = notes.map(n => n.id); setReadIds(ids); try { localStorage.setItem('hf-read', JSON.stringify(ids)); } catch { /* ignore */ } };

  const step = (s: SlotRow) => {
    const st = label(s);
    if (st === 'Defaulted') return { text: `Clear default · ${naira(Math.round(s.weekly_amount_kobo * s.default_clearance_multiplier))}`, tone: 'warn', run: () => askDefault(s), hint: 'Your slot is paused until the default is cleared.' };
    if (st === 'Matured') return { text: s.maturity_fee_kobo > 0 ? `Clear maturity · fee ${naira(s.maturity_fee_kobo)}` : 'Clear maturity', tone: 'ok', run: () => askMaturity(s), hint: 'Savings complete. Clear maturity to unlock withdrawal.' };
    if (st === 'Cleared') return { text: `Withdraw ${naira(s.fixed_maturity_amount_kobo)}`, tone: 'ok', run: () => openWithdraw(s), hint: 'Maturity cleared. Request your withdrawal.' };
    if (st === 'Requested') return { text: '', tone: '', run: () => {}, hint: 'Withdrawal requested. Waiting for admin approval.' };
    if (st === 'Paid') return { text: '', tone: '', run: () => {}, hint: 'Withdrawal paid.' };
    return { text: '', tone: '', run: () => {}, hint: s.next_due_at && st === 'Active' ? `Next deduction: ${lagos(s.next_due_at, { weekday: 'long', day: 'numeric', month: 'short' })}, 12:00 am.` : '' };
  };
  const SlotCard = ({ s }: { s: SlotRow }) => { const st = step(s); return <div className="slot">
    <div className="slot-head"><div className="slot-symbol"><PiggyBank size={22} /></div><div className="grow"><b>{s.name}</b><small>{naira(s.weekly_amount_kobo)} weekly · {s.duration_weeks} weeks</small></div><span className={`status ${label(s).toLowerCase()}`}>{label(s)}</span></div>
    <div className="meta"><span>Progress</span><b>{s.weeks_paid} of {s.duration_weeks} weeks</b></div>
    <div className="progress"><i style={{ width: `${Math.min(100, s.weeks_paid / s.duration_weeks * 100)}%` }} /></div>
    <div className="meta"><span>Saved {naira(s.weeks_paid * s.weekly_amount_kobo)}</span><span>Maturity {naira(s.fixed_maturity_amount_kobo)}</span></div>
    {st.hint && <p className="hint">{st.hint}</p>}
    {st.text && <button className={`btn ${st.tone}`} disabled={busy} onClick={st.run}>{st.text} <ArrowRight size={18} /></button>}
  </div>; };
  const TxRow = ({ t }: { t: LedgerRow }) => { const cr = t.direction === 'credit'; return <div className="row"><div className={`ico ${cr ? 'in' : ''}`}>{cr ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</div><div className="grow"><b>{KIND[t.kind] ?? t.kind}</b><small>{shortDate(t.created_at)}</small></div><strong className={cr ? 'pos' : ''}>{cr ? '+' : '−'}{naira(t.amount_kobo)}</strong></div>; };
  const attention = slots.filter(s => ['Defaulted', 'Matured', 'Cleared'].includes(label(s)));
  const Info = ({ rows }: { rows: [string, string][] }) => <div className="card">{rows.map(([a, b]) => <div className="info" key={a}><b>{a}</b><p>{b}</p></div>)}</div>;
  const isAdmin = profile?.role === 'admin' || profile?.role === 'super_admin';
  const hour = Number(lagos(new Date().toISOString(), { hour: 'numeric', hour12: false }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const initials = (profile?.full_name || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  const chosen = pkgs.find(p => p.id === pick);
  const FundingBox = () => dva?.status === 'active' && dva.account_number ? <div className="dva"><small>Transfer any amount to</small><span className="num">{dva.account_number}</span><b>{dva.account_name}</b><small>{dva.bank_name}</small><button className="btn ghost" onClick={() => copy(dva.account_number!)}><Copy size={18} /> Copy account number</button></div>
    : dva?.status === 'pending' ? <p className="fine">Your funding account is being created. This usually takes a few moments.</p>
    : <><p className="fine">{dva?.status === 'failed' ? 'We could not create your funding account last time. You can try again.' : 'Get your personal bank account number to fund your wallet.'}</p><button className="btn ok wide" disabled={busy} onClick={setupFunding}>Get my funding account <ArrowRight size={18} /></button></>;

  if (!loaded) return <div className="auth"><div className="card auth-card">{loadErr ? <><div className="banner"><AlertCircle size={20} />{loadErr}</div><button className="btn ok wide" onClick={load}>Try again</button></> : <p className="empty">Loading your account…</p>}</div></div>;

  return <div className="shell">
    <aside className={`side ${drawer ? 'open' : ''}`}>
      <div className="brand"><img src="/logo-mark.png" alt="Hifreety" className="logo" /><div className="brand-text"><b>Hifreety</b><small>SAVINGS</small></div><button className="x" aria-label="Close menu" onClick={() => setDrawer(false)}><X size={24} /></button></div>
      <nav>
        <div className="group desk">MAIN</div>
        {TABS.map(([k, l, I]) => <button key={k} className={`nav ${view === k ? 'on' : ''} desk`} onClick={() => go(k)}><I size={22} />{l}</button>)}
        <div className="group">MORE</div>
        {MORE.map(([k, l, I]) => <button key={k} className={`nav ${view === k ? 'on' : ''}`} onClick={() => go(k)}><I size={22} /><span className="grow">{l}</span>{k === 'notifications' && unread > 0 && <em className="badge">{unread}</em>}<ChevronRight size={18} className="chev" /></button>)}
      </nav>
      <div className="side-foot">{isAdmin && <button className="nav" onClick={() => { setDrawer(false); setModal('admin'); }}><Settings size={22} />Admin preview</button>}<button className="nav" onClick={signOut}><LogOut size={22} />Sign out</button></div>
    </aside>
    {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
    <main className="main">
      <header className="top"><button className="icon menu" aria-label="Open menu" onClick={() => setDrawer(true)}><Menu size={26} /></button><img src="/logo-mark.png" alt="" className="top-logo" /><h1>{TITLES[view]}</h1>
        <button className="icon bell" aria-label="Notifications" onClick={() => go('notifications')}><Bell size={26} />{unread > 0 && <em className="badge pin">{unread}</em>}</button><button className="avatar" aria-label="Profile" onClick={() => { setPName(profile?.full_name ?? ''); setPPhone(profile?.phone ?? ''); go('profile'); }}>{initials}</button></header>
      <div className="content">
        {loadErr && <div className="banner" role="alert"><AlertCircle size={20} />{loadErr}<button className="btn light" onClick={load}>Retry</button></div>}
        {view === 'home' && <>
          <p className="hello">{greet}, {(profile?.full_name || '').split(/\s+/)[0] || 'there'}</p>
          <div className="balance"><span>Wallet balance</span><b>{naira(balance)}</b><div className="bal-row"><button className="btn light" onClick={() => setModal('fund')}><Plus size={18} /> Fund wallet</button><button className="btn ghost" onClick={openCreate}>New savings slot</button></div></div>
          <div className="stats"><div className="card"><span>Total saved</span><b>{naira(saved)}</b></div><div className="card"><span>Next deduction</span><b>{next ? lagos(next, { weekday: 'long' }) : 'None'}</b><small>{next ? `${naira(dueTotal)} · 12:00 am` : 'No active slots'}</small></div></div>
          {attention.length > 0 && <section><h2>Needs your attention</h2>{attention.map(s => <SlotCard key={s.id} s={s} />)}</section>}
          <section><div className="sec"><h2>Recent activity</h2><button className="link" onClick={() => go('activity')}>See all</button></div><div className="card">{ledger.length ? ledger.slice(0, 3).map(t => <TxRow key={t.id} t={t} />) : <p className="empty">No activity yet. Fund your wallet to get started.</p>}</div></section>
        </>}
        {view === 'savings' && <><button className="btn ok wide" onClick={openCreate}><Plus size={20} /> New savings slot</button>{slots.length ? slots.map(s => <SlotCard key={s.id} s={s} />) : <p className="empty">You have no savings slots yet.</p>}</>}
        {view === 'wallet' && <><div className="balance"><span>Available balance</span><b>{naira(balance)}</b></div>
          <div className="card"><div className="info"><b>Bank transfer funding</b></div><FundingBox /><div className="notice"><ShieldCheck size={24} /><div><p>Your wallet is credited only after Paystack confirms the payment. It is a savings ledger, not a bank account.</p></div></div></div>
          <section><div className="sec"><h2>Latest wallet activity</h2><button className="link" onClick={() => go('activity')}>See all</button></div><div className="card">{ledger.length ? ledger.slice(0, 4).map(t => <TxRow key={t.id} t={t} />) : <p className="empty">No activity yet.</p>}</div></section></>}
        {view === 'activity' && <div className="card">{ledger.length ? ledger.map(t => <TxRow key={t.id} t={t} />) : <p className="empty">No transactions yet.</p>}</div>}
        {view === 'notifications' && (notes.length ? <>{unread > 0 && <button className="link end" onClick={markRead}>Mark all as read</button>}<div className="card">{notes.map(n => <div className={`note ${readIds.includes(n.id) ? '' : 'new'}`} key={n.id}><div className="grow"><b>{n.title}</b><p>{n.body}</p></div><small>{n.when}</small></div>)}</div></> : <p className="empty">You’re all caught up.</p>)}
        {view === 'packages' && <>{pkgs.length ? pkgs.map(p => <div className="card pkg" key={p.id}><b>{p.name}</b>{p.description && <p>{p.description}</p>}<p>{naira(p.weekly_amount_kobo)} a week for {p.duration_weeks} weeks</p><p>Fixed maturity amount: <b>{naira(p.fixed_maturity_amount_kobo)}</b></p><small>Default clearance: {p.default_clearance_multiplier}× weekly amount · Maturity clearance fee: {naira(p.maturity_fee_kobo)}</small>{p.maturity_terms && <small>{p.maturity_terms}</small>}</div>) : <p className="empty">No packages are available right now.</p>}<Info rows={[['When we deduct', 'Every Saturday at 12:00 am (Lagos time) from your wallet.'], ['If your wallet is short', 'That slot is marked as defaulted until you clear it.'], ['At maturity', 'Clear the maturity fee, then request your withdrawal.']]} /></>}
        {view === 'withdrawals' && (wds.length || slots.some(s => label(s) === 'Cleared') ? <>{slots.filter(s => ['Cleared', 'Requested', 'Paid'].includes(label(s))).map(s => <SlotCard key={s.id} s={s} />)}{wds.length > 0 && <div className="card">{wds.map(w => <div className="row" key={w.id}><div className="grow"><b>{naira(w.amount_kobo)}</b><small>{shortDate(w.created_at)}{w.review_note ? ` · ${w.review_note}` : ''}</small></div><span className={`status ${w.status}`}>{w.status}</span></div>)}</div>}</> : <Info rows={[['Nothing to withdraw yet', 'When a slot matures and you clear it, you can request withdrawal here.']]} />)}
        {view === 'profile' && <div className="card"><div className="info"><b>Email</b><p>{email}</p></div><label htmlFor="pn">Full name</label><input id="pn" className="field" value={pName} maxLength={120} onChange={e => setPName(e.target.value)} /><label htmlFor="pp">Phone</label><input id="pp" className="field" inputMode="tel" value={pPhone} onChange={e => setPPhone(e.target.value)} /><button className="btn ok wide" disabled={busy} onClick={saveProfile}>Save profile</button><p className="fine">Bank details are entered when you request a withdrawal and are reviewed before any payout.</p></div>}
        {view === 'support' && <><div className="hero"><img src="/logo.png" alt="Hifreety Resources Ltd." /></div><Info rows={[['Contact support', 'Contact details will be set by the administrator.'], ['Common questions', 'Funding, defaults, maturity and withdrawals are explained under Packages & rules.']]} /></>}
      </div>
    </main>
    <nav className="bottom">{TABS.map(([k, l, I]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => go(k)}><I size={26} />{l}</button>)}<button onClick={() => setDrawer(true)}><Menu size={26} />More</button></nav>
    {toast && <div className="toast" role="status"><CheckCircle2 size={20} />{toast}</div>}
    {modal && <div className="backdrop" onClick={() => !busy && setModal('')}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}><button className="x show" aria-label="Close" onClick={() => setModal('')}><X size={24} /></button>
      {modal === 'fund' && <><h2>Fund your wallet</h2><p>Transfer any amount from your bank app. Your wallet updates after payment is verified.</p><FundingBox /></>}
      {modal === 'create' && <><h2>New savings slot</h2><p>Choose a package. Its terms are locked once you start.</p>{pkgs.length ? pkgs.map(p => <button key={p.id} className={`choice ${pick === p.id ? 'on' : ''}`} onClick={() => setPick(p.id)}><b>{p.name}</b><span>{naira(p.weekly_amount_kobo)} × {p.duration_weeks} weeks</span><span>Maturity {naira(p.fixed_maturity_amount_kobo)}</span></button>) : <p className="empty">No packages are available right now.</p>}
        {chosen && <><label htmlFor="sn">Slot name (optional)</label><input id="sn" className="field" maxLength={80} value={slotName} placeholder={chosen.name} onChange={e => setSlotName(e.target.value)} /><small className="fine">Default clearance: {chosen.default_clearance_multiplier}× weekly · Maturity fee: {naira(chosen.maturity_fee_kobo)}. {chosen.maturity_terms}</small><small className="fine">Your first week ({naira(chosen.weekly_amount_kobo)}) is paid from your wallet now. Wallet: {naira(balance)}.</small><button className="btn ok wide" disabled={busy} onClick={createSlot}>Start saving <ArrowRight size={18} /></button></>}</>}
      {modal === 'confirm' && confirm && <><h2>{confirm.title}</h2><p>{confirm.body}</p><button className="btn ok wide" disabled={busy} onClick={async () => { await confirm.run(); setModal(''); }}>{confirm.label} <ArrowRight size={18} /></button></>}
      {modal === 'withdraw' && wdSlot && <><h2>Request withdrawal</h2><p>{naira(wdSlot.fixed_maturity_amount_kobo)} from {wdSlot.name}. Use an account in your own name; details are reviewed before payout.</p>
        <label htmlFor="bk">Bank</label><select id="bk" className="field" value={bank} onChange={e => setBank(e.target.value)}><option value="">Select bank</option>{BANKS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
        <label htmlFor="an">Account number (10 digits)</label><input id="an" className="field" inputMode="numeric" maxLength={10} value={acct} onChange={e => setAcct(e.target.value.replace(/\D/g, ''))} />
        <label htmlFor="ac">Account name</label><input id="ac" className="field" maxLength={120} value={acctName} onChange={e => setAcctName(e.target.value)} />
        <button className="btn ok wide" disabled={busy || !bank || acct.length !== 10 || acctName.trim().length < 2} onClick={submitWithdraw}>Submit request <ArrowRight size={18} /></button></>}
      {modal === 'admin' && isAdmin && <><h2>Admin preview</h2><p>The admin console will manage packages, members, defaults, maturity and withdrawals. It is planned for a later pass. Until then, admins manage these in the Supabase dashboard.</p><button className="btn ok wide" onClick={() => setModal('')}>Close</button></>}
    </div></div>}
  </div>;
}
