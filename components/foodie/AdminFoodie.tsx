// components/foodie/AdminFoodie.tsx
// Admin side of Foodie: edit packages (all dates and amounts are dynamic), watch enrolments, mark foodstuff delivered.
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useBackLayer } from '@/lib/backStack';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Download, Plus, X } from 'lucide-react';
import { type FoodiePackage, naira, monthLong, monthYearShort, lastSavingMonth, lagosDay, owingMonths } from './foodie-utils';

type Row = {
  id: string; member_id: string; package_id: string; package_name: string; monthly_amount_kobo: number; months: number; months_paid: number;
  cycles_due: number; status: 'active' | 'completed' | 'delivered' | 'cancelled'; next_due_at: string | null; delivered_at: string | null;
  delivery_note: string | null; created_at: string; profiles: { full_name: string; phone: string | null } | null;
};
type Form = {
  id?: string; name: string; description: string; foodstuff_details: string; monthly: string; months: string; registration: string;
  start: string; delivery: string; debit_day: string; is_published: boolean; display_order: string; allow_late_join: boolean;
};
const blank = (): Form => ({ name: '', description: '', foodstuff_details: '', monthly: '', months: '', registration: '0', start: '', delivery: '', debit_day: '1', is_published: false, display_order: '0', allow_late_join: false });
const toForm = (p: FoodiePackage): Form => ({
  id: p.id, name: p.name, description: p.description, foodstuff_details: p.foodstuff_details, monthly: String(p.monthly_amount_kobo / 100), months: String(p.months),
  registration: String(p.registration_fee_kobo / 100), start: p.start_month.slice(0, 7), delivery: p.delivery_month.slice(0, 7), debit_day: String(p.debit_day),
  is_published: p.is_published, display_order: String(p.display_order), allow_late_join: !!p.allow_late_join,
});
const FILTERS = [['all', 'All'], ['active', 'Saving'], ['owing', 'Owing'], ['completed', 'All paid'], ['delivered', 'Delivered']] as const;
type F = typeof FILTERS[number][0];

const csvCell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

export default function AdminFoodie({ supabase, say }: { supabase: SupabaseClient; say: (m: string) => void }) {
  const [pkgs, setPkgs] = useState<FoodiePackage[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  useBackLayer(!!form, () => { if (!busy) setForm(null); });
  const [loaded, setLoaded] = useState(false);
  const [pkgFilter, setPkgFilter] = useState('all');
  const [f, setF] = useState<F>('all');
  const [deliver, setDeliver] = useState<{ id: string; note: string } | null>(null);
  const [toggle, setToggle] = useState<string | null>(null); // package id awaiting the enable/disable confirmation

  const load = useCallback(async () => {
    const [p, e] = await Promise.all([
      supabase.from('foodie_packages').select('*').order('display_order').order('start_month'),
      supabase.from('foodie_enrollments')
        .select('id,member_id,package_id,package_name,monthly_amount_kobo,months,months_paid,cycles_due,status,next_due_at,delivered_at,delivery_note,created_at,profiles(full_name,phone)')
        .order('created_at', { ascending: false }).limit(1000),
    ]);
    if (p.error || e.error) { say('Could not load Foodie data.'); setLoaded(true); return; }
    setPkgs((p.data ?? []) as FoodiePackage[]); setRows((e.data ?? []) as unknown as Row[]); setLoaded(true);
  }, [supabase, say]);
  useEffect(() => { load(); }, [load]);

  const members = useMemo(() => { const m: Record<string, number> = {}; rows.forEach(r => { m[r.package_id] = (m[r.package_id] ?? 0) + 1; }); return m; }, [rows]);
  const shown = useMemo(() => rows.filter(r =>
    (pkgFilter === 'all' || r.package_id === pkgFilter) &&
    (f === 'all' || (f === 'owing' ? r.status === 'active' && owingMonths(r) > 0 : r.status === f))), [rows, pkgFilter, f]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => prev && { ...prev, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });

  async function save() {
    if (!form || busy) return;
    const monthly = Math.round(Number(form.monthly) * 100), reg = Math.round(Number(form.registration || '0') * 100);
    const months = Number(form.months), day = Number(form.debit_day), order = Number(form.display_order || '0');
    if (form.name.trim().length < 2) return say('Enter a package name.');
    if (!(monthly > 0)) return say('Enter the monthly amount.');
    if (!Number.isInteger(months) || months < 1 || months > 36) return say('Months must be a whole number from 1 to 36.');
    if (!(reg >= 0)) return say('Registration fee cannot be negative.');
    if (!/^\d{4}-\d{2}$/.test(form.start) || !/^\d{4}-\d{2}$/.test(form.delivery)) return say('Choose the start month and the delivery month.');
    if (!Number.isInteger(day) || day < 1 || day > 28) return say('Debit day must be from 1 to 28.');
    const payload = {
      name: form.name.trim(), description: form.description.trim(), foodstuff_details: form.foodstuff_details.trim(), monthly_amount_kobo: monthly, months,
      registration_fee_kobo: reg, start_month: `${form.start}-01`, delivery_month: `${form.delivery}-01`, debit_day: day, is_published: form.is_published, allow_late_join: form.allow_late_join,
      display_order: Number.isInteger(order) ? order : 0,
    };
    setBusy(true);
    try {
      const { error } = form.id ? await supabase.from('foodie_packages').update(payload).eq('id', form.id) : await supabase.from('foodie_packages').insert(payload);
      if (error) { say(error.message); return; }
      say(form.id ? 'Package saved.' : 'Package created.'); setForm(null); await load();
    } finally { setBusy(false); }
  }

  async function setPublished(p: FoodiePackage, on: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('foodie_packages').update({ is_published: on }).eq('id', p.id);
      if (error) { say(error.message); return; }
      say(on ? `${p.name} is live again.` : `${p.name} is disabled.`); setToggle(null); await load();
    } finally { setBusy(false); }
  }

  async function markDelivered() {
    if (!deliver || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_foodie_mark_delivered', { p_enrollment_id: deliver.id, p_note: deliver.note || null });
      if (error) { say(error.message); return; }
      say('Marked as delivered.'); setDeliver(null); await load();
    } finally { setBusy(false); }
  }

  function exportCsv() {
    const head = ['Name', 'Phone', 'Package', 'Months paid', 'Months', 'Months owing', 'Status', 'Delivered on'];
    const body = shown.map(r => [r.profiles?.full_name ?? '', r.profiles?.phone ?? '', r.package_name, r.months_paid, r.months, owingMonths(r), r.status, r.delivered_at ? lagosDay(r.delivered_at) : ''].map(String).map(csvCell).join(','));
    const blob = new Blob(['\uFEFF' + [head.map(csvCell).join(','), ...body].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `hifreety-foodie-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  if (!loaded) return <p className="empty">Loading Foodie…</p>;
  const locked = !!form?.id && (members[form.id] ?? 0) > 0;

  return <>
    <button className="btn ok wide" onClick={() => setForm(blank())}><Plus size={20} /> New Foodie package</button>
    {pkgs.length === 0 && <p className="empty">No Foodie packages yet.</p>}
    {pkgs.length > 0 && <p className="fine">{pkgs.filter(p => p.is_published).length} of {pkgs.length} packages are live. Disabled packages disappear for members. Packages already chosen keep running.</p>}
    {pkgs.map(p => {
      const n = members[p.id] ?? 0;
      const paid = rows.filter(r => r.package_id === p.id).reduce((s, r) => s + r.months_paid * r.monthly_amount_kobo, 0);
      return <div className="card pkg" key={p.id}>
        <div className="row"><div className="grow"><b>{p.name}</b><small>{naira(p.monthly_amount_kobo)} a month for {p.months} months</small></div><span className={`status ${p.is_published ? 'published' : 'draft'}`}>{p.is_published ? 'Live' : 'Disabled'}</span></div>
        <div className="meta"><span>Saving</span><b>{monthYearShort(p.start_month)} to {monthYearShort(lastSavingMonth(p))}</b></div>
        <div className="meta"><span>Foodstuff distributed</span><b>{monthLong(p.delivery_month)}</b></div>
        <div className="meta"><span>Registration fee</span><b>{p.registration_fee_kobo > 0 ? naira(p.registration_fee_kobo) : 'Paid per slot'}</b></div>
        <div className="meta"><span>Members</span><b>{n}</b></div>
        {n > 0 && <div className="meta"><span>Collected so far</span><b>{naira(paid)}</b></div>}
        {toggle === p.id
          ? <div className="fd-owing soft" role="alert"><div className="grow"><b>{p.is_published ? 'Disable this package?' : 'Make this package live?'}</b><small>{p.is_published ? 'Members will no longer see it or be able to choose it. Slots already on it keep running.' : 'Members will see it and can choose it for their open slots.'}</small></div>
              <div className="ad-actions"><button className={`btn ${p.is_published ? 'warn' : 'ok'}`} disabled={busy} onClick={() => setPublished(p, !p.is_published)}>{p.is_published ? 'Disable' : 'Enable'}</button><button className="btn ghost" onClick={() => setToggle(null)}>Cancel</button></div></div>
          : <div className="ad-actions"><button className="btn ghost" onClick={() => setForm(toForm(p))}>Edit</button><button className={`btn ${p.is_published ? 'warn' : 'ok'}`} onClick={() => setToggle(p.id)}>{p.is_published ? 'Disable' : 'Enable'}</button></div>}
      </div>;
    })}

    <div className="sec"><h2>Members</h2></div>
    <label htmlFor="fd-pkg-f">Package</label>
    <select id="fd-pkg-f" className="field" value={pkgFilter} onChange={e => setPkgFilter(e.target.value)}>
      <option value="all">All packages</option>{pkgs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
    <div className="chips" role="group" aria-label="Filter members">{FILTERS.map(([k, l]) => <button key={k} className={f === k ? 'on' : ''} aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}</div>
    <div className="sec tools"><small>{shown.length} {shown.length === 1 ? 'member' : 'members'}</small><button className="link" disabled={!shown.length} onClick={exportCsv}><Download size={16} /> Export CSV</button></div>
    {shown.length === 0 && <p className="empty">No one matches this filter.</p>}
    {shown.map(r => {
      const owe = owingMonths(r);
      return <div className="card pkg" key={r.id}>
        <div className="row"><div className="grow"><b>{r.profiles?.full_name || 'Member'}</b><small>{r.profiles?.phone ?? 'No phone'} · {r.package_name}</small></div>
          <span className={`status ${r.status === 'active' ? (owe ? 'rejected' : 'approved') : 'paid'}`}>{r.status === 'active' ? (owe ? 'Owing' : 'Saving') : r.status === 'completed' ? 'All paid' : r.status}</span></div>
        <div className="meta"><span>Months paid</span><b>{r.months_paid} of {r.months}{owe ? ` · ${owe} owing (${naira(owe * r.monthly_amount_kobo)})` : ''}</b></div>
        {r.status === 'active' && r.next_due_at && <div className="meta"><span>Next debit</span><b>{lagosDay(r.next_due_at)}</b></div>}
        {r.status === 'delivered' && <div className="meta"><span>Delivered</span><b>{r.delivered_at ? lagosDay(r.delivered_at) : ''}{r.delivery_note ? ` · ${r.delivery_note}` : ''}</b></div>}
        {r.status === 'completed' && (deliver?.id === r.id
          ? <>
              <label htmlFor={`dn-${r.id}`}>Note (optional)</label>
              <input id={`dn-${r.id}`} className="field" maxLength={300} placeholder="e.g. Collected at depot" value={deliver.note} onChange={e => setDeliver({ id: r.id, note: e.target.value })} />
              <div className="ad-actions"><button className="btn ok" disabled={busy} onClick={markDelivered}>Confirm delivered</button><button className="btn ghost" onClick={() => setDeliver(null)}>Cancel</button></div>
            </>
          : <div className="ad-actions"><button className="btn ok" onClick={() => setDeliver({ id: r.id, note: '' })}>Mark delivered</button></div>)}
      </div>;
    })}

    {form && <div className="backdrop" onClick={() => !busy && setForm(null)}><div className="modal" role="dialog" aria-modal="true" aria-label="Foodie package" onClick={e => e.stopPropagation()}>
      <button className="x show" aria-label="Close" onClick={() => setForm(null)}><X size={24} /></button>
      <h2>{form.id ? 'Edit Foodie package' : 'New Foodie package'}</h2>
      {locked && <p className="fine">This package already has {members[form.id!]} member{members[form.id!] === 1 ? '' : 's'}, so its monthly amount, months, start month and debit day are locked. You can still move the delivery month, change the registration fee for new members, edit the text, or unpublish it.</p>}
      <label htmlFor="fp1">Name</label><input id="fp1" className="field" maxLength={80} value={form.name} onChange={set('name')} />
      <label htmlFor="fp2">Short description</label><textarea id="fp2" className="field ad-area" maxLength={600} value={form.description} onChange={set('description')} />
      <label htmlFor="fp3">What is in the foodstuff package (optional)</label><textarea id="fp3" className="field ad-area" maxLength={1200} placeholder="e.g. Rice, beans, garri, vegetable oil…" value={form.foodstuff_details} onChange={set('foodstuff_details')} />
      <label htmlFor="fp4">Monthly amount (₦)</label><input id="fp4" className="field" inputMode="decimal" disabled={locked} value={form.monthly} onChange={set('monthly')} />
      <label htmlFor="fp5">Number of months</label><input id="fp5" className="field" inputMode="numeric" disabled={locked} value={form.months} onChange={set('months')} />
      <label htmlFor="fp6">Registration fee (₦). Leave 0: slots now pay one slot fee, set under Foodie payments</label><input id="fp6" className="field" inputMode="decimal" value={form.registration} onChange={set('registration')} />
      <label htmlFor="fp7">Saving starts (month)</label><input id="fp7" className="field" type="month" disabled={locked} value={form.start} onChange={set('start')} />
      <label htmlFor="fp8">Foodstuff distributed (month)</label><input id="fp8" className="field" type="month" value={form.delivery} onChange={set('delivery')} />
      <label htmlFor="fp9">Debit day of the month (1 to 28)</label><input id="fp9" className="field" inputMode="numeric" maxLength={2} disabled={locked} value={form.debit_day} onChange={set('debit_day')} />
      <label htmlFor="fp10">Display order</label><input id="fp10" className="field" inputMode="numeric" value={form.display_order} onChange={set('display_order')} />
      <label className="ad-check"><input type="checkbox" checked={form.is_published} onChange={set('is_published')} /> Published (members can see and join it)</label>
      <label className="ad-check"><input type="checkbox" checked={form.allow_late_join} onChange={set('allow_late_join')} /> Members can join after saving starts and pay earlier months (until the delivery month)</label>
      <button className="btn ok wide" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save package'}</button>
    </div></div>}
  </>;
}

/** Foodie limits (Admin > Settings). */
export function FoodieLimits({ supabase, say }: { supabase: SupabaseClient; say: (m: string) => void }) {
  const [phone, setPhone] = useState('1');
  const [bvn, setBvn] = useState('2');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase.rpc('get_foodie_rules').then(({ data }) => { if (data) { setPhone(String(data.max_per_phone)); setBvn(String(data.max_per_bvn)); } });
  }, [supabase]);
  async function save() {
    const a = Number(phone), b = Number(bvn);
    if (![a, b].every(n => Number.isInteger(n) && n >= 1 && n <= 20)) return say('Enter whole numbers from 1 to 20.');
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_foodie_limits', { p_per_phone: a, p_per_bvn: b });
      say(error ? error.message : `Saved. Foodie allows ${a} ongoing package${a > 1 ? 's' : ''} per phone number and ${b} per BVN.`);
    } finally { setBusy(false); }
  }
  return <div className="card"><div className="info"><b>Foodie limits</b></div>
    <p>How many ongoing Foodie packages one phone number, and one BVN, can have at the same time. A package is ongoing until all its saving months are paid. Changing these does not affect existing members.</p>
    <label htmlFor="fl1">Ongoing packages per phone number</label><input id="fl1" className="field" inputMode="numeric" maxLength={2} value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, ''))} />
    <label htmlFor="fl2">Ongoing packages per BVN</label><input id="fl2" className="field" inputMode="numeric" maxLength={2} value={bvn} onChange={e => setBvn(e.target.value.replace(/\D/g, ''))} />
    <button className="btn ok wide" disabled={busy} onClick={save}>Save limits</button>
  </div>;
}
