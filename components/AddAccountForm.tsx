// components/AddAccountForm.tsx
'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronRight, Landmark, Search, X } from 'lucide-react';
import { useBackLayer } from '@/lib/backStack';
import BankMark from '@/components/money/BankMark';
import { fmtAcct, suggestBanks } from '@/lib/money';

export type PayoutAcct = {
  id: string; bank_code: string; bank_name: string; account_number: string; account_name: string;
  name_matches_profile: boolean; is_default: boolean; created_at: string;
  ownership_check?: 'bvn_matched' | 'name_only' | 'unchecked';
};
export type Say = (message: string, isError?: boolean) => void;

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/**
 * Add a payout account the way bank apps do it: type the 10-digit number, tap one of the suggested banks (or search),
 * then confirm the name the bank gives back. Nothing is saved before that.
 */
export default function AddAccountForm({ banks, onSaved, onCancel, say, beforeSave }: {
  banks: [string, string][]; onSaved: (a: PayoutAcct) => void; onCancel?: () => void; say: Say; beforeSave?: () => Promise<boolean>;
}) {
  const [num, setNum] = useState('');
  const [bank, setBank] = useState<[string, string] | null>(null); // chosen bank: opens the confirm sheet
  const [searching, setSearching] = useState(false); const [q, setQ] = useState('');
  const [found, setFound] = useState<{ name: string; matches: boolean } | null>(null);
  const [err, setErr] = useState(''); const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ready = num.length === 10;
  const suggested = useMemo(() => suggestBanks(num, banks), [num, banks]);
  const results = useMemo(() => { const s = q.trim().toLowerCase(); return s ? banks.filter(([, n]) => n.toLowerCase().includes(s)) : banks; }, [q, banks]);

  useEffect(() => {
    setFound(null); setErr('');
    if (!bank || num.length !== 10) return;
    let live = true;
    post('/api/payout/resolve', { bank_code: bank[0], account_number: num })
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) { setErr(j.error || 'We could not verify this account.'); return; }
        setFound({ name: j.account_name, matches: !!j.matches_profile });
      })
      .catch(() => { if (live) setErr('Network problem. Please try again.'); });
    return () => { live = false; };
  }, [bank, num]);

  const choose = (b: [string, string]) => { input.current?.blur(); setSearching(false); setQ(''); setBank(b); };
  const change = () => { if (!saving) setBank(null); };
  useBackLayer(searching, () => setSearching(false)); useBackLayer(!!bank, change);

  async function save() {
    if (saving || !found || !bank) return;
    setSaving(true);
    try {
      if (beforeSave && !(await beforeSave())) return;
      const r = await post('/api/payout/accounts', { bank_code: bank[0], account_number: num });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(j.error || 'We could not save this account.', true); return; }
      onSaved(j.account as PayoutAcct);
    } catch { say('Network problem. Please try again.', true); }
    finally { setSaving(false); }
  }

  const Bank = (b: [string, string]) => <button type="button" className="pick" key={b[0]} onClick={() => choose(b)}><BankMark name={b[1]} /><span className="grow"><b>{b[1]}</b></span><ChevronRight size={18} aria-hidden="true" /></button>;

  return <div className="addacct">
    <label className="lbl first" htmlFor="pa-num">Enter your account number</label>
    <div className="card acct-in"><div className="acct-box">
      <input id="pa-num" ref={input} inputMode="numeric" autoComplete="off" placeholder="000 000 0000" value={fmtAcct(num)} onChange={e => setNum(e.target.value.replace(/\D/g, '').slice(0, 10))} />
      {num && <button type="button" aria-label="Clear account number" onClick={() => { setNum(''); input.current?.focus(); }}><X size={16} strokeWidth={3} /></button>}
    </div>{num.length > 0 && !ready && <small className="fine">{10 - num.length} more {num.length === 9 ? 'digit' : 'digits'}</small>}</div>

    {ready && <><h3 className="lbl">{suggested.length ? 'Bank suggestion, please confirm' : 'Choose your bank'}</h3>
      <div className="card list">{suggested.map(Bank)}
        <button type="button" className="pick" onClick={() => setSearching(true)}><span className="mark"><Landmark size={20} aria-hidden="true" /></span><span className="grow"><b>{suggested.length ? 'Search other banks' : 'Search banks'}</b></span><ChevronRight size={18} aria-hidden="true" /></button></div></>}
    {!ready && <p className="fine">Use an account in your own name. We check it against the BVN on your profile.</p>}
    {onCancel && <button type="button" className="link addacct-cancel" onClick={onCancel}>Cancel</button>}

    {searching && <div className="backdrop" onClick={() => setSearching(false)}><div className="modal tall" role="dialog" aria-modal="true" aria-label="Choose a bank" onClick={e => e.stopPropagation()}>
      <button type="button" className="x show" aria-label="Close" onClick={() => setSearching(false)}><X size={22} /></button><h2>Choose a bank</h2>
      <div className="search"><Search size={18} aria-hidden="true" /><input className="field" aria-label="Search banks" placeholder="Search banks" autoFocus value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="list bank-list">{results.length ? results.map(Bank) : <p className="empty">{banks.length ? 'No bank matches that name.' : 'Loading banks…'}</p>}</div></div></div>}

    {bank && <div className="backdrop" onClick={change}><div className="modal" role="dialog" aria-modal="true" aria-label="Confirm this is your account" onClick={e => e.stopPropagation()}>
      <h2 className="mid">Confirm it’s your account</h2>
      <div className="who"><BankMark name={bank[1]} size={48} />
        {found ? <b className="who-name">{found.name}</b> : err ? <p className="neg" role="alert"><AlertCircle size={18} aria-hidden="true" /> {err}</p> : <p className="resolving" role="status"><span className="spin" aria-hidden="true" /> Checking the name…</p>}
        <span>{bank[1]}</span><span className="num">{fmtAcct(num)}</span></div>
      {found && !found.matches && <p className="bonus no"><AlertCircle size={18} aria-hidden="true" /><span>This name does not match the name on your profile. Payouts should go to an account in your own name.</span></p>}
      <div className="two"><button type="button" className="btn soft" disabled={saving} onClick={change}>Change</button><button type="button" className="btn ok" disabled={saving || !found} onClick={save}>{saving ? 'Saving…' : 'Confirm'}</button></div>
    </div></div>}
  </div>;
}
