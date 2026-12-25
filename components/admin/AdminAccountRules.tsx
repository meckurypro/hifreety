// components/admin/AdminAccountRules.tsx
// Admin -> Settings: (1) how long account termination takes, (2) Hifreety T-shirt / cap prices,
// (3) account controls: look up a member, see next of kin and merch, suspend or reinstate.
// Every number here is stored in the database and shown to members from there.
'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_RULES, normalizeRules, type PublicRules } from '@/lib/rules';

type Item = { id: string; name: string; kind: string; price_kobo: number; is_published: boolean };
type Hit = { id: string; full_name: string; phone: string | null; email: string | null };
type Detail = { suspended_at: string | null; suspension_note: string | null; activation_status: string; consecutive_default_weeks: number; kin: { full_name: string; relationship: string; phone: string; address: string } | null; merch: string | null };
type Bought = { member_id: string; full_name: string; phone: string | null; item_name: string; size: string | null; price_kobo: number; created_at: string };

const naira = (kobo: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(kobo / 100);

export default function AdminAccountRules({ supabase, say }: { supabase: SupabaseClient; say: (m: string) => void }) {
  const [rules, setRules] = useState<PublicRules>(DEFAULT_RULES);
  const [min, setMin] = useState('7'); const [max, setMax] = useState('30'); const [fb, setFb] = useState('1500');
  const [items, setItems] = useState<Item[]>([]); const [edit, setEdit] = useState<Record<string, { name: string; price: string; pub: boolean }>>({});
  const [bought, setBought] = useState<Bought[]>([]);
  const [q, setQ] = useState(''); const [hits, setHits] = useState<Hit[]>([]); const [who, setWho] = useState<Hit | null>(null); const [d, setD] = useState<Detail | null>(null); const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [r, m, b] = await Promise.all([supabase.rpc('get_public_rules'), supabase.from('merch_items').select('id,name,kind,price_kobo,is_published').order('display_order'), supabase.rpc('admin_merch_purchases')]);
    if (!r.error) { const n = normalizeRules(r.data); setRules(n); setMin(String(n.termination_min_days)); setMax(String(n.termination_max_days)); setFb(String(n.foodie_referral_bonus_kobo / 100)); }
    if (!m.error) { const list = (m.data ?? []) as Item[]; setItems(list); setEdit(Object.fromEntries(list.map(i => [i.id, { name: i.name, price: i.price_kobo ? String(i.price_kobo / 100) : '', pub: i.is_published }]))); }
    if (!b.error) setBought((b.data ?? []) as Bought[]);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function go(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    if (busy) return false; setBusy(true);
    try { const { error } = await fn(); if (error) { say(error.message || 'Could not save.'); return false; } say(ok); await load(); return true; }
    catch { say('Network problem. Please try again.'); return false; } finally { setBusy(false); }
  }
  const saveDays = () => { const a = Number(min), b = Number(max); if (!Number.isInteger(a) || !Number.isInteger(b)) return say('Enter whole numbers of working days.'); return go(() => supabase.rpc('admin_set_termination_days', { p_min: a, p_max: b }), `Saved. Members will see ${a} to ${b} working days.`); };
  const saveFb = () => { const k = Math.round(Number(fb) * 100); if (!Number.isFinite(k) || k < 0) return say('Enter a valid amount.'); return go(() => supabase.rpc('admin_set_foodie_referral_bonus', { p_kobo: k }), `Saved. New Foodie referrals earn ₦${(k / 100).toLocaleString('en-NG')}.`); };
  const saveItem = (i: Item) => { const e = edit[i.id]; const price = Math.round(Number(e.price || 0) * 100); if (!Number.isFinite(price) || price < 0) return say('Enter a valid price.'); return go(() => supabase.rpc('admin_save_merch_item', { p_id: i.id, p_name: e.name, p_price_kobo: price, p_published: e.pub }), `${e.name} saved.`); };

  async function search() {
    if (q.trim().length < 2) return say('Type at least 2 letters of a name, phone or email.');
    const { data, error } = await supabase.rpc('admin_search_members', { p_q: q.trim(), p_limit: 10 });
    if (error) return say(error.message); setHits((data ?? []) as Hit[]); setWho(null); setD(null);
  }
  async function pick(h: Hit) {
    setWho(h); setWhy('');
    const [st, kn, mp] = await Promise.all([
      supabase.from('member_account_state').select('suspended_at,suspension_note,activation_status,consecutive_default_weeks').eq('member_id', h.id).maybeSingle(),
      supabase.from('next_of_kin').select('full_name,relationship,phone,address').eq('member_id', h.id).maybeSingle(),
      supabase.from('merch_purchases').select('item_name').eq('member_id', h.id).maybeSingle(),
    ]);
    setD({ suspended_at: st.data?.suspended_at ?? null, suspension_note: st.data?.suspension_note ?? null, activation_status: st.data?.activation_status ?? 'inactive', consecutive_default_weeks: st.data?.consecutive_default_weeks ?? 0, kin: (kn.data ?? null) as Detail['kin'], merch: mp.data?.item_name ?? null });
  }
  async function suspend(on: boolean) {
    if (!who) return;
    if (on && !window.confirm(`Suspend ${who.full_name || 'this member'}? They will not be able to open or clear contributions or withdraw.`)) return;
    if (!on && !window.confirm(`Reinstate ${who.full_name || 'this member'}?`)) return;
    if (await go(() => supabase.rpc('admin_set_account_suspension', { p_member: who.id, p_suspended: on, p_note: why }), on ? 'Account suspended.' : 'Account reinstated.')) pick(who);
  }

  return <>
    <div className="card"><div className="info"><b>Ending an account: processing time</b><p>Shown to members in the Terms &amp; Conditions and Help screen when they ask to end an account that has active savings. Working days.</p></div>
      <label htmlFor="tmin">Shortest (days)</label><input id="tmin" className="field" inputMode="numeric" value={min} onChange={e => setMin(e.target.value.replace(/\D/g, ''))} />
      <label htmlFor="tmax">Longest (days)</label><input id="tmax" className="field" inputMode="numeric" value={max} onChange={e => setMax(e.target.value.replace(/\D/g, ''))} />
      <small className="fine">Now showing members: {rules.termination_min_days} to {rules.termination_max_days} working days.</small>
      <button className="btn ok wide" disabled={busy} onClick={saveDays}>Save processing time</button></div>

    <div className="card"><div className="info"><b>Foodie referral bonus</b><p>Per person an active Foodie member refers who joins Foodie. New referrals only.</p></div>
      <label htmlFor="fbk">Bonus per referral (₦)</label><input id="fbk" className="field" inputMode="decimal" value={fb} onChange={e => setFb(e.target.value.replace(/[^0-9.]/g, ''))} />
      <button className="btn ok wide" disabled={busy} onClick={saveFb}>Save referral bonus</button></div>

    <div className="card"><div className="info"><b>Hifreety T-shirt and cap</b><p>Members must buy one (once) before their first clearance, and collect it at the office. If neither is published, clearing is not blocked. Set the price, then publish. Members see it in the Hifreety shop, and can buy it once the price is above zero.</p></div>
      {items.map(i => { const e = edit[i.id]; if (!e) return null; return <div key={i.id}>
        <label htmlFor={`mn-${i.id}`}>{i.kind === 'cap' ? 'Cap' : 'T-shirt'} name</label><input id={`mn-${i.id}`} className="field" value={e.name} maxLength={80} onChange={ev => setEdit({ ...edit, [i.id]: { ...e, name: ev.target.value } })} />
        <label htmlFor={`mp-${i.id}`}>Price (₦)</label><input id={`mp-${i.id}`} className="field" inputMode="decimal" value={e.price} onChange={ev => setEdit({ ...edit, [i.id]: { ...e, price: ev.target.value.replace(/[^0-9.]/g, '') } })} />
        <label className="agree"><input type="checkbox" checked={e.pub} onChange={ev => setEdit({ ...edit, [i.id]: { ...e, pub: ev.target.checked } })} /><span>Published (members can buy it)</span></label>
        <button className="btn ok wide" disabled={busy} onClick={() => saveItem(i)}>Save {e.name}</button>
      </div>; })}
      <small className="fine">{bought.length} bought so far.</small>
      {bought.slice(0, 20).map(b => <div className="row" key={b.member_id}><div className="grow"><b>{b.full_name || 'Member'}</b><small>{b.item_name}{b.size ? ` (${b.size})` : ''} · {naira(b.price_kobo)} · {new Date(b.created_at).toLocaleDateString('en-NG')}{b.phone ? ` · ${b.phone}` : ''}</small></div></div>)}</div>

    <div className="card"><div className="info"><b>Account controls</b><p>Look up a member to see their next of kin and merch, and to suspend or reinstate their account. Accounts are suspended automatically after {rules.suspension_weeks} weeks in default.</p></div>
      <input className="field" placeholder="Name, phone or email" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') search(); }} />
      <button className="btn ghost wide" onClick={search}>Search</button>
      {hits.map(h => <button className="link-row" key={h.id} onClick={() => pick(h)}><span><b>{h.full_name || 'No name'}</b><small>{[h.phone, h.email].filter(Boolean).join(' · ')}</small></span></button>)}
      {who && d && <div className="info"><b>{who.full_name}</b>
        <p>Activation: {d.activation_status.replace('_', ' ')} · Default weeks in a row: {d.consecutive_default_weeks} · T-shirt or cap: {d.merch ?? 'not bought'}</p>
        <p>Next of kin: {d.kin ? `${d.kin.full_name} (${d.kin.relationship}) · ${d.kin.phone} · ${d.kin.address}` : 'not added'}</p>
        {d.suspended_at ? <><p className="neg">Suspended {new Date(d.suspended_at).toLocaleDateString('en-NG')}{d.suspension_note ? `: ${d.suspension_note}` : ''}</p><button className="btn ok wide" disabled={busy} onClick={() => suspend(false)}>Reinstate account</button></>
          : <><input className="field" placeholder="Reason (optional)" value={why} maxLength={200} onChange={e => setWhy(e.target.value)} /><button className="btn warn wide" disabled={busy} onClick={() => suspend(true)}>Suspend account</button></>}
      </div>}</div>
  </>;
}
