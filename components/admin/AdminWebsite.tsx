// components/admin/AdminWebsite.tsx
// Admin -> Website: prices and visibility for the products and services on the Hifreety Resources marketing site
// (repo hifreetie, same database). The site refreshes itself within about a minute of a save.
'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = { id: string; name: string; price_kobo: number | null; is_active: boolean; nafdac_number?: string | null; division?: string; price_unit?: string };
type Edit = { price: string; nafdac: string; active: boolean };

const toEdit = (r: Row): Edit => ({ price: r.price_kobo ? String(r.price_kobo / 100) : '', nafdac: r.nafdac_number ?? '', active: r.is_active });
const show = (v: string) => { const [a, b] = v.split('.'); return a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b === undefined ? '' : `.${b}`); };

export default function AdminWebsite({ supabase, say }: { supabase: SupabaseClient; say: (m: string) => void }) {
  const [kind, setKind] = useState<'products' | 'services'>('products');
  const [data, setData] = useState<{ products: Row[]; services: Row[] } | null>(null);
  const [edit, setEdit] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    const { data: d, error } = await supabase.rpc('admin_site_catalogue');
    if (error) return setErr(error.message);
    const next = d as { products: Row[]; services: Row[] };
    setData(next); setEdit(Object.fromEntries([...next.products, ...next.services].map(r => [r.id, toEdit(r)])));
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function save(r: Row) {
    if (busy) return;
    const e = edit[r.id]; const kobo = e.price ? Math.round(Number(e.price) * 100) : null;
    if (kobo !== null && (!Number.isFinite(kobo) || kobo <= 0)) return say('Enter a price above zero.');
    if (kind === 'products' && kobo === null) return say('Enter a price first.');
    setBusy(r.id);
    try {
      const { error } = kind === 'products'
        ? await supabase.rpc('admin_save_site_product', { p_id: r.id, p_price_kobo: kobo, p_nafdac: e.nafdac, p_active: e.active })
        : await supabase.rpc('admin_save_site_service', { p_id: r.id, p_price_kobo: kobo, p_active: e.active });
      if (error) return say(error.message || 'Could not save.');
      // update this row only, so unsaved prices typed into other rows are kept
      const saved: Row = { ...r, price_kobo: kobo, is_active: e.active, ...(kind === 'products' ? { nafdac_number: e.nafdac.trim() || null } : {}) };
      setData(d => d && { ...d, [kind]: d[kind].map(x => x.id === r.id ? saved : x) });
      setEdit(m => ({ ...m, [r.id]: toEdit(saved) }));
      say(`${r.name} saved. The website updates within a minute or two.`);
    } catch { say('Network problem. Please try again.'); } finally { setBusy(''); }
  }

  if (err) return <div className="banner" role="alert">{err}<button className="btn light" onClick={load}>Retry</button></div>;
  if (!data) return <div className="skel" style={{ height: 220 }} />;
  return <>
    <div className="chips" role="group" aria-label="What to edit">{(['products', 'services'] as const).map(k => <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === 'products' ? 'Products' : 'Services'}</button>)}</div>
    <p className="hint" style={{ margin: '0 0 12px' }}>{kind === 'products' ? 'Prices on the Hifreety Resources shop.' : 'Prices for bookings. Leave a price empty to show “Price on request” with a quote form.'}</p>
    {data[kind].map(r => { const e = edit[r.id]; const before = toEdit(r); const changed = e.price !== before.price || e.nafdac !== before.nafdac || e.active !== before.active;
      const set = (p: Partial<Edit>) => setEdit({ ...edit, [r.id]: { ...e, ...p } });
      return <div className="card" key={r.id}>
        <div className="slot-head"><div className="grow"><b>{r.name}</b>{r.division && <small>{r.division}</small>}</div><span className={`status ${r.is_active ? 'active' : ''}`}>{r.is_active ? 'Live' : 'Hidden'}</span></div>
        <label htmlFor={`wp-${r.id}`}>Price (₦){r.price_unit && r.price_unit !== 'quote' ? ` ${r.price_unit}` : ''}</label>
        <input id={`wp-${r.id}`} className="field" inputMode="decimal" value={show(e.price)} onChange={x => set({ price: x.target.value.replace(/[^0-9.]/g, '') })} />
        {kind === 'products' && <><label htmlFor={`wn-${r.id}`}>NAFDAC number</label><input id={`wn-${r.id}`} className="field" maxLength={40} value={e.nafdac} onChange={x => set({ nafdac: x.target.value })} /></>}
        <label className="agree"><input type="checkbox" checked={e.active} onChange={x => set({ active: x.target.checked })} /><span>Show on the website</span></label>
        <button className="btn ok wide" disabled={!changed || !!busy} onClick={() => save(r)}>{busy === r.id ? 'Saving…' : changed ? 'Save changes' : 'Saved'}</button>
      </div>; })}
  </>;
}
