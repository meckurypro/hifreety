// components/AddAccountForm.tsx
'use client';
import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, AlertCircle } from 'lucide-react';

export type PayoutAcct = {
  id: string; bank_code: string; bank_name: string; account_number: string; account_name: string;
  name_matches_profile: boolean; is_default: boolean; created_at: string;
  ownership_check?: 'bvn_matched' | 'name_only' | 'unchecked';
};
export type Say = (message: string, isError?: boolean) => void;

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/**
 * Add a payout account: pick a bank, type the 10-digit number, Paystack tells us the account name,
 * and the member confirms it is theirs before anything is saved.
 */
export default function AddAccountForm({ banks, onSaved, onCancel, say, beforeSave }: {
  banks: [string, string][]; onSaved: (a: PayoutAcct) => void; onCancel?: () => void; say: Say; beforeSave?: () => Promise<boolean>;
}) {
  const [bank, setBank] = useState('');
  const [num, setNum] = useState('');
  const [state, setState] = useState<'idle' | 'checking' | 'found' | 'error'>('idle');
  const [found, setFound] = useState<{ name: string; matches: boolean } | null>(null);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFound(null); setErr('');
    if (!bank || num.length !== 10) { setState('idle'); return; }
    let live = true;
    setState('checking');
    post('/api/payout/resolve', { bank_code: bank, account_number: num })
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) { setState('error'); setErr(j.error || 'We could not verify this account.'); return; }
        setFound({ name: j.account_name, matches: !!j.matches_profile }); setState('found');
      })
      .catch(() => { if (live) { setState('error'); setErr('Network problem. Please try again.'); } });
    return () => { live = false; };
  }, [bank, num]);

  async function save() {
    if (saving || state !== 'found') return;
    setSaving(true);
    try {
      if (beforeSave && !(await beforeSave())) return;
      const r = await post('/api/payout/accounts', { bank_code: bank, account_number: num });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(j.error || 'We could not save this account.', true); return; }
      onSaved(j.account as PayoutAcct);
    } catch { say('Network problem. Please try again.', true); }
    finally { setSaving(false); }
  }

  return <div className="addacct">
    <label htmlFor="pa-bank">Bank</label>
    <select id="pa-bank" className="field" value={bank} onChange={e => setBank(e.target.value)}>
      <option value="">{banks.length ? 'Select bank' : 'Loading banks…'}</option>
      {banks.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
    </select>
    <label htmlFor="pa-num">Account number (10 digits)</label>
    <input id="pa-num" className="field" inputMode="numeric" autoComplete="off" maxLength={10} value={num} onChange={e => setNum(e.target.value.replace(/\D/g, ''))} />
    {state === 'checking' && <p className="fine resolving"><span className="spin" aria-hidden="true" /> Checking account…</p>}
    {state === 'error' && <p className="neg resolved-msg"><AlertCircle size={18} /> {err}</p>}
    {state === 'found' && found && <div className="resolved">
      <div className="resolved-name"><CheckCircle2 size={22} /><div><small>Account name</small><b>{found.name}</b></div></div>
      {!found.matches && <p className="neg">This name does not match the name on your profile. Payouts should go to an account in your own name, so an admin will review it before paying.</p>}
      <p className="fine">When you save, we also check that this account is linked to the BVN on your profile.</p>
      <button className="btn ok wide" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Yes, this is my account'} <ArrowRight size={18} /></button>
    </div>}
    {onCancel && <button className="link addacct-cancel" onClick={onCancel}>Cancel</button>}
  </div>;
}
