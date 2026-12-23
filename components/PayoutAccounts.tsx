// components/PayoutAccounts.tsx
'use client';
import { useState } from 'react';
import { ShieldCheck, Plus, UserRound, ChevronRight } from 'lucide-react';
import BankMark from '@/components/money/BankMark';
import { fmtAcct } from '@/lib/money';
import AddAccountForm, { type PayoutAcct, type Say } from './AddAccountForm';

/** Manage saved payout accounts (More → Payout accounts). */
export function PayoutAccountsView({ accounts, banks, busy, onAdded, onDefault, onRemove, say, onProfile, beforeSave }: {
  accounts: PayoutAcct[]; banks: [string, string][]; busy: boolean; onAdded: (a: PayoutAcct) => void;
  onDefault: (a: PayoutAcct) => void; onRemove: (a: PayoutAcct) => void; say: Say; onProfile?: () => void; beforeSave?: () => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  return <>
    <div className="card notice-card"><div className="notice"><ShieldCheck size={24} /><div><p>This is where we send your money when you withdraw. Use an account in your own name.</p></div></div></div>
    {accounts.length === 0 && !adding && <p className="empty">You have not added a bank account yet.</p>}
    {accounts.map(a => <div className="card pkg payacct" key={a.id}>
      <div className="row"><BankMark name={a.bank_name} /><div className="grow"><b>{a.account_name}</b><small>{a.bank_name} • {fmtAcct(a.account_number)}</small></div>{a.is_default && <span className="status verified">Main</span>}</div>
      {a.ownership_check === 'bvn_matched' && <small className="fine"><ShieldCheck size={14} /> Confirmed as linked to your BVN.</small>}
      {a.ownership_check === 'name_only' && <small className="fine">Account name matches your profile.</small>}
      {!a.name_matches_profile && <small className="neg">The account name differs from your profile name. An admin will review payouts to this account.</small>}
      <div className="ad-actions">
        {!a.is_default && <button className="btn soft" disabled={busy} onClick={() => onDefault(a)}>Make main</button>}
        <button className="btn plain" disabled={busy} onClick={() => onRemove(a)}>Remove</button>
      </div>
    </div>)}
    {adding
      ? <AddAccountForm beforeSave={beforeSave} banks={banks} say={say} onSaved={a => { setAdding(false); onAdded(a); }} onCancel={() => setAdding(false)} />
      : accounts.length < 5 && <button className="btn ok wide gap" onClick={() => setAdding(true)}><Plus size={20} /> Add a bank account</button>}
    {onProfile && <button className="link-row" onClick={onProfile}><UserRound size={20} aria-hidden="true" /><span><b>Your profile</b><small>Payouts should go to an account in your own name</small></span><ChevronRight size={18} aria-hidden="true" /></button>}
  </>;
}
