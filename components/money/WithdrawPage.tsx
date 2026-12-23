// components/money/WithdrawPage.tsx
// Withdraw: choose the finished contribution, choose the bank account, continue to the confirm screen.
// Money comes from a cleared contribution, never from the wallet, and the page says so when nothing is ready.
'use client';
import { useState } from 'react';
import { CalendarCheck, Check, ChevronRight, Landmark, Plus } from 'lucide-react';
import AddAccountForm, { type PayoutAcct, type Say } from '@/components/AddAccountForm';
import { fmtAcct } from '@/lib/money';
import BankMark from './BankMark';

type Item = { id: string; name: string; amount: number };
export default function WithdrawPage({ ready, toClear, building, accounts, banks, slotId, onSlot, acctId, onAcct, onAdded, say, beforeSave, onContinue, naira, busy, onOpen }: {
  ready: Item[]; toClear: { id: string; name: string; text: string; run: () => void }[]; building: { id: string; name: string; left: number }[];
  accounts: PayoutAcct[]; banks: [string, string][]; slotId: string; onSlot: (id: string) => void; acctId: string; onAcct: (id: string) => void;
  onAdded: (a: PayoutAcct) => void; say: Say; beforeSave: () => Promise<boolean>; onContinue: () => void; naira: (k: number) => string; busy: boolean; onOpen: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const cur = ready.find(r => r.id === slotId) ?? ready[0];
  return <>
    {cur ? <>
      <h3 className="lbl first">Withdraw from</h3>
      <div className="card list" role="radiogroup" aria-label="Contribution">{ready.map(r => <button key={r.id} role="radio" aria-checked={r.id === cur.id} className="pick" onClick={() => onSlot(r.id)}>
        <span className="mark"><CalendarCheck size={20} aria-hidden="true" /></span><span className="grow"><small>{r.name}</small><b className="pick-amt">{naira(r.amount)}</b></span>{ready.length > 1 && <span className="radio">{r.id === cur.id && <Check size={14} strokeWidth={3} aria-hidden="true" />}</span>}</button>)}</div>
      <h3 className="lbl">Send to</h3>
      {accounts.length > 0 && !adding && <div className="card list" role="radiogroup" aria-label="Bank account">
        {accounts.map(a => <button key={a.id} role="radio" aria-checked={a.id === acctId} className="pick" onClick={() => onAcct(a.id)}><BankMark name={a.bank_name} />
          <span className="grow"><b>{a.account_name}</b><small>{a.bank_name} • {fmtAcct(a.account_number)}</small></span><span className="radio">{a.id === acctId && <Check size={14} strokeWidth={3} aria-hidden="true" />}</span></button>)}
        {accounts.length < 5 && <button className="pick" onClick={() => setAdding(true)}><span className="mark"><Plus size={20} aria-hidden="true" /></span><span className="grow"><b>Use a different account</b></span><ChevronRight size={18} aria-hidden="true" /></button>}</div>}
      {(adding || accounts.length === 0) && <AddAccountForm banks={banks} say={say} beforeSave={beforeSave} onSaved={a => { setAdding(false); onAdded(a); }} onCancel={accounts.length ? () => setAdding(false) : undefined} />}
      {!adding && accounts.length > 0 && <button className="btn ok wide gap" disabled={busy || !acctId} onClick={onContinue}>Continue</button>}
    </> : <div className="card blank"><span className="mark big"><Landmark size={26} aria-hidden="true" /></span><b>Nothing to withdraw yet</b><p>You withdraw when a contribution has finished and is cleared. The money goes straight to your bank account. Your wallet balance is only for paying your contributions.</p></div>}
    {toClear.length > 0 && <><h3 className="lbl">Finished, clear to withdraw</h3><div className="card list">{toClear.map(c => <button key={c.id} className="pick" disabled={busy} onClick={c.run}><span className="mark warm"><CalendarCheck size={20} aria-hidden="true" /></span><span className="grow"><b>{c.name}</b><small>{c.text}</small></span><ChevronRight size={18} aria-hidden="true" /></button>)}</div></>}
    {!cur && building.length > 0 && <><h3 className="lbl">Still running</h3><div className="card list">{building.map(c => <button key={c.id} className="pick" onClick={() => onOpen(c.id)}><span className="mark"><CalendarCheck size={20} aria-hidden="true" /></span><span className="grow"><b>{c.name}</b><small>{c.left} {c.left === 1 ? 'week' : 'weeks'} left to pay</small></span><ChevronRight size={18} aria-hidden="true" /></button>)}</div></>}
  </>;
}
