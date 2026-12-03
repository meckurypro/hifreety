'use client';
import { useState } from 'react';
import { LayoutDashboard, PiggyBank, Wallet, ArrowLeftRight, Bell, Menu, X, Plus, ArrowRight, ArrowDownLeft, ArrowUpRight, AlertCircle, CheckCircle2, ShieldCheck, Package, Banknote, UserRound, LifeBuoy, Settings, LogOut, ChevronRight } from 'lucide-react';

type State = 'Active' | 'Defaulted' | 'Matured' | 'Cleared' | 'Requested';
type Slot = { id: number; name: string; weekly: number; weeks: number; paid: number; maturity: number; fee: number; state: State };
type Tx = { id: number; title: string; sub: string; amt: number };
type Note = { id: number; title: string; body: string; when: string; unread: boolean };
type View = 'home' | 'savings' | 'wallet' | 'activity' | 'notifications' | 'packages' | 'withdrawals' | 'profile' | 'support';

const naira = (n: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(n);
// Demo data only. Production packages come from admin-published terms in the database.
const PACKAGES = [
  { name: 'Starter', weekly: 2000, weeks: 10, maturity: 25000, fee: 1500 },
  { name: 'Steady Growth', weekly: 5000, weeks: 20, maturity: 100000, fee: 1500 },
  { name: 'Family Plan', weekly: 2500, weeks: 30, maturity: 90000, fee: 1500 },
];
const SLOTS0: Slot[] = [
  { id: 1, name: 'Steady Growth', weekly: 5000, weeks: 20, paid: 8, maturity: 100000, fee: 1500, state: 'Active' },
  { id: 2, name: 'Family Plan', weekly: 2500, weeks: 30, paid: 11, maturity: 90000, fee: 1500, state: 'Defaulted' },
  { id: 3, name: 'Starter', weekly: 2000, weeks: 10, paid: 10, maturity: 25000, fee: 1500, state: 'Matured' },
];
const TX0: Tx[] = [
  { id: 1, title: 'Wallet funding', sub: 'Bank transfer · 2 Dec 2026', amt: 25000 },
  { id: 2, title: 'Weekly contribution', sub: 'Steady Growth · 28 Nov 2026', amt: -5000 },
  { id: 3, title: 'Weekly contribution', sub: 'Starter · 28 Nov 2026', amt: -2000 },
  { id: 4, title: 'Wallet funding', sub: 'Bank transfer · 24 Nov 2026', amt: 30000 },
];
const NOTES0: Note[] = [
  { id: 1, title: 'Default on Family Plan', body: 'Your Saturday contribution could not be taken. Clear the default to continue.', when: 'Today', unread: true },
  { id: 2, title: 'Starter has matured', body: 'Clear maturity to unlock your withdrawal.', when: 'Yesterday', unread: true },
  { id: 3, title: 'Wallet funded', body: '₦25,000 was added to your wallet.', when: '2 Dec', unread: false },
];
const TABS = [['home', 'Home', LayoutDashboard], ['savings', 'Savings', PiggyBank], ['wallet', 'Wallet', Wallet], ['activity', 'Activity', ArrowLeftRight]] as const;
const MORE = [['notifications', 'Notifications', Bell], ['packages', 'Packages & rules', Package], ['withdrawals', 'Withdrawals', Banknote], ['profile', 'Profile & bank', UserRound], ['support', 'Help & support', LifeBuoy]] as const;
const TITLES: Record<View, string> = { home: 'Home', savings: 'My savings', wallet: 'Wallet', activity: 'Activity', notifications: 'Notifications', packages: 'Packages & rules', withdrawals: 'Withdrawals', profile: 'Profile & bank', support: 'Help & support' };

export default function App() {
  const [view, setView] = useState<View>('home');
  const [slots, setSlots] = useState(SLOTS0);
  const [txs, setTxs] = useState(TX0);
  const [notes, setNotes] = useState(NOTES0);
  const [wallet, setWallet] = useState(42500);
  const [drawer, setDrawer] = useState(false);
  const [modal, setModal] = useState<'' | 'fund' | 'create' | 'admin'>('');
  const [amount, setAmount] = useState('25000');
  const [pick, setPick] = useState(1);
  const [toast, setToast] = useState('');
  const unread = notes.filter(n => n.unread).length;
  const saved = slots.reduce((a, s) => a + s.paid * s.weekly, 0);

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3500); };
  const go = (v: View) => { setView(v); setDrawer(false); window.scrollTo(0, 0); };
  const addTx = (title: string, sub: string, amt: number) => setTxs(t => [{ id: Date.now(), title, sub, amt }, ...t]);
  const charge = (n: number) => { if (wallet < n) { say(`Your wallet needs ${naira(n)}. Please fund it first.`); setModal('fund'); return false; } setWallet(w => w - n); return true; };
  const patch = (id: number, p: Partial<Slot>) => setSlots(v => v.map(s => s.id === id ? { ...s, ...p } : s));

  function fund() { const n = Number(amount); if (n <= 0) return; setWallet(w => w + n); addTx('Wallet funding', 'Demo top-up · today', n); setModal(''); say('Wallet funded (demo). Live funding is verified by Paystack.'); }
  function create() { const p = PACKAGES[pick]; if (!charge(p.weekly)) return; setSlots(v => [...v, { id: Date.now(), ...p, paid: 1, state: 'Active' }]); addTx('Weekly contribution', `${p.name} · first week`, -p.weekly); setModal(''); go('savings'); say('Savings slot created. First week paid from your wallet.'); }
  function clearDefault(s: Slot) { if (!charge(s.weekly * 2)) return; patch(s.id, { state: 'Active', paid: s.paid + 1 }); addTx('Default cleared', s.name, -s.weekly * 2); say('Default cleared. Your slot is active again.'); }
  function clearMaturity(s: Slot) { if (!charge(s.fee)) return; patch(s.id, { state: 'Cleared' }); addTx('Maturity clearance fee', s.name, -s.fee); say('Maturity cleared. You can now request withdrawal.'); }
  function withdraw(s: Slot) { patch(s.id, { state: 'Requested' }); say('Withdrawal requested (demo). Admin approval will follow.'); }

  const step = (s: Slot) => {
    if (s.state === 'Defaulted') return { text: `Clear default · ${naira(s.weekly * 2)}`, tone: 'warn', run: () => clearDefault(s), hint: 'Your slot is paused until the default is cleared.' };
    if (s.state === 'Matured') return { text: `Clear maturity · fee ${naira(s.fee)}`, tone: 'ok', run: () => clearMaturity(s), hint: 'Savings complete. Clear maturity to unlock withdrawal.' };
    if (s.state === 'Cleared') return { text: `Withdraw ${naira(s.maturity)}`, tone: 'ok', run: () => withdraw(s), hint: 'Maturity cleared. Request your withdrawal.' };
    if (s.state === 'Requested') return { text: '', tone: '', run: () => {}, hint: 'Withdrawal requested. Waiting for admin approval.' };
    return { text: '', tone: '', run: () => {}, hint: 'Next deduction: Saturday, 12:00 am.' };
  };
  const SlotCard = ({ s }: { s: Slot }) => { const st = step(s); return <div className="slot">
    <div className="slot-head"><div className="slot-symbol"><PiggyBank size={22} /></div><div className="grow"><b>{s.name}</b><small>{naira(s.weekly)} weekly · {s.weeks} weeks</small></div><span className={`status ${s.state.toLowerCase()}`}>{s.state}</span></div>
    <div className="meta"><span>Progress</span><b>{s.paid} of {s.weeks} weeks</b></div>
    <div className="progress"><i style={{ width: `${Math.min(100, s.paid / s.weeks * 100)}%` }} /></div>
    <div className="meta"><span>Saved {naira(s.paid * s.weekly)}</span><span>Maturity {naira(s.maturity)}</span></div>
    <p className="hint">{st.hint}</p>
    {st.text && <button className={`btn ${st.tone}`} onClick={st.run}>{st.text} <ArrowRight size={18} /></button>}
  </div>; };
  const TxRow = ({ t }: { t: Tx }) => <div className="row"><div className={`ico ${t.amt > 0 ? 'in' : ''}`}>{t.amt > 0 ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</div><div className="grow"><b>{t.title}</b><small>{t.sub}</small></div><strong className={t.amt > 0 ? 'pos' : ''}>{t.amt > 0 ? '+' : '−'}{naira(Math.abs(t.amt))}</strong></div>;
  const attention = slots.filter(s => ['Defaulted', 'Matured', 'Cleared'].includes(s.state));
  const Info = ({ rows }: { rows: [string, string][] }) => <div className="card">{rows.map(([a, b]) => <div className="info" key={a}><b>{a}</b><p>{b}</p></div>)}</div>;

  return <div className="shell">
    <aside className={`side ${drawer ? 'open' : ''}`}>
      <div className="brand"><img src="/logo-mark.png" alt="Hifreety" className="logo" /><div className="brand-text"><b>Hifreety</b><small>SAVINGS</small></div><button className="x" aria-label="Close menu" onClick={() => setDrawer(false)}><X size={24} /></button></div>
      <nav>
        <div className="group desk">MAIN</div>
        {TABS.map(([k, l, I]) => <button key={k} className={`nav ${view === k ? 'on' : ''} desk`} onClick={() => go(k)}><I size={22} />{l}</button>)}
        <div className="group">MORE</div>
        {MORE.map(([k, l, I]) => <button key={k} className={`nav ${view === k ? 'on' : ''}`} onClick={() => go(k)}><I size={22} /><span className="grow">{l}</span>{k === 'notifications' && unread > 0 && <em className="badge">{unread}</em>}<ChevronRight size={18} className="chev" /></button>)}
      </nav>
      <div className="side-foot"><button className="nav" onClick={() => { setDrawer(false); setModal('admin'); }}><Settings size={22} />Admin preview</button><button className="nav" onClick={() => say('Sign out will work once login is connected.')}><LogOut size={22} />Sign out</button></div>
    </aside>
    {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
    <main className="main">
      <header className="top"><button className="icon menu" aria-label="Open menu" onClick={() => setDrawer(true)}><Menu size={26} /></button><img src="/logo-mark.png" alt="" className="top-logo" /><h1>{TITLES[view]}</h1>
        <button className="icon bell" aria-label="Notifications" onClick={() => go('notifications')}><Bell size={26} />{unread > 0 && <em className="badge pin">{unread}</em>}</button><button className="avatar" aria-label="Profile" onClick={() => go('profile')}>MK</button></header>
      <div className="content">
        {view === 'home' && <>
          <p className="hello">Good afternoon, Kingsley</p>
          <div className="balance"><span>Wallet balance</span><b>{naira(wallet)}</b><div className="bal-row"><button className="btn light" onClick={() => setModal('fund')}><Plus size={18} /> Fund wallet</button><button className="btn ghost" onClick={() => setModal('create')}>New savings slot</button></div></div>
          <div className="stats"><div className="card"><span>Total saved</span><b>{naira(saved)}</b></div><div className="card"><span>Next deduction</span><b>Saturday</b><small>12:00 am</small></div></div>
          {attention.length > 0 && <section><h2>Needs your attention</h2>{attention.map(s => <SlotCard key={s.id} s={s} />)}</section>}
          <section><div className="sec"><h2>Recent activity</h2><button className="link" onClick={() => go('activity')}>See all</button></div><div className="card">{txs.slice(0, 3).map(t => <TxRow key={t.id} t={t} />)}</div></section>
        </>}
        {view === 'savings' && <><button className="btn ok wide" onClick={() => setModal('create')}><Plus size={20} /> New savings slot</button>{slots.map(s => <SlotCard key={s.id} s={s} />)}</>}
        {view === 'wallet' && <><div className="balance"><span>Available balance</span><b>{naira(wallet)}</b><div className="bal-row"><button className="btn light" onClick={() => setModal('fund')}><Plus size={18} /> Fund wallet</button></div></div>
          <div className="notice"><ShieldCheck size={24} /><div><b>Bank transfer funding</b><p>Your personal Paystack account number will appear here once payment is connected. Your wallet is credited only after payment is verified.</p></div></div>
          <section><div className="sec"><h2>Latest wallet activity</h2><button className="link" onClick={() => go('activity')}>See all</button></div><div className="card">{txs.slice(0, 4).map(t => <TxRow key={t.id} t={t} />)}</div></section></>}
        {view === 'activity' && <div className="card">{txs.map(t => <TxRow key={t.id} t={t} />)}</div>}
        {view === 'notifications' && (notes.length ? <>{unread > 0 && <button className="link end" onClick={() => setNotes(n => n.map(x => ({ ...x, unread: false })))}>Mark all as read</button>}<div className="card">{notes.map(n => <div className={`note ${n.unread ? 'new' : ''}`} key={n.id}><div className="grow"><b>{n.title}</b><p>{n.body}</p></div><small>{n.when}</small></div>)}</div></> : <p className="empty">You’re all caught up.</p>)}
        {view === 'packages' && <>{PACKAGES.map(p => <div className="card pkg" key={p.name}><b>{p.name}</b><p>{naira(p.weekly)} a week for {p.weeks} weeks</p><p>Fixed maturity amount: <b>{naira(p.maturity)}</b></p><small>Maturity clearance fee: {naira(p.fee)} (demo)</small></div>)}<Info rows={[['When we deduct', 'Every Saturday at 12:00 am (Lagos time) from your wallet.'], ['If your wallet is short', 'That slot is marked as defaulted. Clear it with 2× your weekly amount.'], ['At maturity', 'Clear the maturity fee, then request your withdrawal.']]} /></>}
        {view === 'withdrawals' && (slots.some(s => ['Cleared', 'Requested'].includes(s.state)) ? slots.filter(s => ['Cleared', 'Requested'].includes(s.state)).map(s => <SlotCard key={s.id} s={s} />) : <Info rows={[['Nothing to withdraw yet', 'When a slot matures and you clear it, you can request withdrawal here.']]} />)}
        {view === 'profile' && <Info rows={[['Name', 'Member Kingsley'], ['Bank account for withdrawals', 'Not added yet. Bank details will be verified before any payout.'], ['Security', 'Password and sign-in options will be managed here.']]} />}
        {view === 'support' && <div className="hero"><img src="/logo.png" alt="Hifreety Resources Ltd." /></div>}
        {view === 'support' && <Info rows={[['Contact support', 'Contact details will be set by the administrator.'], ['Common questions', 'Funding, defaults, maturity and withdrawals will be explained here.']]} />}
      </div>
    </main>
    <nav className="bottom">{TABS.map(([k, l, I]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => go(k)}><I size={26} />{l}</button>)}<button onClick={() => setDrawer(true)}><Menu size={26} />More</button></nav>
    {toast && <div className="toast"><CheckCircle2 size={20} />{toast}</div>}
    {modal && <div className="backdrop" onClick={() => setModal('')}><div className="modal" onClick={e => e.stopPropagation()}><button className="x show" aria-label="Close" onClick={() => setModal('')}><X size={24} /></button>
      {modal === 'fund' && <><h2>Fund your wallet</h2><p>Choose any amount to add.</p><label>Amount (₦)</label><input className="field" value={amount} inputMode="numeric" onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} /><div className="quick">{['5000', '10000', '25000', '50000'].map(x => <button key={x} className={amount === x ? 'on' : ''} onClick={() => setAmount(x)}>₦{Number(x).toLocaleString('en-NG')}</button>)}</div><button className="btn ok wide" disabled={!Number(amount)} onClick={fund}>Continue <ArrowRight size={18} /></button></>}
      {modal === 'create' && <><h2>New savings slot</h2><p>Choose a package. Its terms are locked once you start.</p>{PACKAGES.map((p, i) => <button key={p.name} className={`choice ${pick === i ? 'on' : ''}`} onClick={() => setPick(i)}><b>{p.name}</b><span>{naira(p.weekly)} × {p.weeks} weeks</span><span>Maturity {naira(p.maturity)}</span></button>)}<small className="fine">Your first week ({naira(PACKAGES[pick].weekly)}) is paid from your wallet now. Wallet: {naira(wallet)}.</small><button className="btn ok wide" onClick={create}>Start saving <ArrowRight size={18} /></button></>}
      {modal === 'admin' && <><h2>Admin preview</h2><p>The admin console will manage packages, members, defaults, maturity and withdrawals. It is planned for a later pass.</p><button className="btn ok wide" onClick={() => setModal('')}>Close</button></>}
    </div></div>}
  </div>;
}
