// components/PayoutAccounts.tsx
'use client';
import { useState } from 'react';
import { Landmark, ShieldCheck, Plus, UserRound, ChevronRight } from 'lucide-react';
import AddAccountForm, { type PayoutAcct, type Say } from './AddAccountForm';

const last4 = (n: string) => `•••• ${n.slice(-4)}`;

/** Choose where a withdrawal is paid: a saved account, or add a different one on the spot. */
export function PayoutPicker({ accounts, selected, onSelect, banks, onAdded, say, beforeSave }: {
  accounts: PayoutAcct[]; selected: string; onSelect: (id: string) => void;
  banks: [string, string][]; onAdded: (a: PayoutAcct) => void; say: Say; beforeSave?: () => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(accounts.length === 0);
  return <div className="picker">
    {accounts.map(a => <button key={a.id} type="button" className={`choice ${selected === a.id ? 'on' : ''}`} onClick={() => onSelect(a.id)}>
      <b>{a.bank_name}{a.is_default ? ' · Default' : ''}</b><span>{last4(a.account_number)} · {a.account_name}</span>
    </button>)}
    {adding
      ? <AddAccountForm beforeSave={beforeSave} banks={banks} say={say} onSaved={a => { setAdding(false); onAdded(a); }} onCancel={accounts.length ? () => setAdding(false) : undefined} />
      : <button type="button" className="link" onClick={() => setAdding(true)}><Plus size={16} /> Use a different account</button>}
  </div>;
}

/** Manage saved payout accounts (More → Payout accounts). */
export function PayoutAccountsView({ accounts, banks, busy, onAdded, onDefault, onRemove, say, onProfile, beforeSave }: {
  accounts: PayoutAcct[]; banks: [string, string][]; busy: boolean; onAdded: (a: PayoutAcct) => void;
  onDefault: (a: PayoutAcct) => void; onRemove: (a: PayoutAcct) => void; say: Say; onProfile?: () => void; beforeSave?: () => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  return <>
    <div className="card notice-card"><div className="notice"><ShieldCheck size={24} /><div><p>Your payouts are paid straight to your bank account. They never go into your wallet. Set where you want to be paid here, and you can pick a different account whenever you request a withdrawal.</p></div></div></div>
    {accounts.length === 0 && !adding && <p className="empty">You have not added a payout account yet.</p>}
    {accounts.map(a => <div className="card pkg payacct" key={a.id}>
      <div className="row"><div className="slot-symbol"><Landmark size={22} /></div><div className="grow"><b>{a.bank_name}</b><small>{last4(a.account_number)} · {a.account_name}</small></div>{a.is_default && <span className="status verified">Default</span>}</div>
      {a.ownership_check === 'bvn_matched' && <small className="fine"><ShieldCheck size={14} /> Confirmed as linked to your BVN.</small>}
      {a.ownership_check === 'name_only' && <small className="fine">Account name matches your profile.</small>}
      {!a.name_matches_profile && <small className="neg">The account name differs from your profile name. An admin will review payouts to this account.</small>}
      <div className="ad-actions">
        {!a.is_default && <button className="btn ghost" disabled={busy} onClick={() => onDefault(a)}>Make default</button>}
        <button className="btn ghost" disabled={busy} onClick={() => onRemove(a)}>Remove</button>
      </div>
    </div>)}
    {adding
      ? <div className="card"><AddAccountForm beforeSave={beforeSave} banks={banks} say={say} onSaved={a => { setAdding(false); onAdded(a); }} onCancel={() => setAdding(false)} /></div>
      : accounts.length < 5 && <button className="btn ok wide" onClick={() => setAdding(true)}><Plus size={20} /> Add payout account</button>}
    {onProfile && <button className="link-row" onClick={onProfile}><UserRound size={20} aria-hidden="true" /><span><b>Your profile</b><small>Payouts should go to an account in your own name</small></span><ChevronRight size={18} aria-hidden="true" /></button>}
  </>;
}
