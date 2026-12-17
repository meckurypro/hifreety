// components/admin/AdminWebsite.tsx
// Admin -> Website: products and service prices on the Hifreety Resources marketing site (repo hifreetie, same database).
// The site refreshes itself within about a minute of a save.
'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ChevronRight, ImagePlus, Plus } from 'lucide-react';
import ProductEditor, { type Product } from '@/components/admin/ProductEditor';
import ServicePhotos from '@/components/admin/ServicePhotos';
import { cleanMoney, shopImage, showMoney } from '@/lib/shop';

type Service = { id: string; name: string; price_kobo: number | null; is_active: boolean; division: string; price_unit: string };
type Edit = { price: string; active: boolean };
const toEdit = (r: Service): Edit => ({ price: r.price_kobo ? String(r.price_kobo / 100) : '', active: r.is_active });

export default function AdminWebsite({ supabase, say }: { supabase: SupabaseClient; say: (m: string) => void }) {
  const [kind, setKind] = useState<'products' | 'services' | 'photos'>('products');
  const [data, setData] = useState<{ products: Product[]; services: Service[] } | null>(null);
  const [edit, setEdit] = useState<Record<string, Edit>>({});
  const [open, setOpen] = useState<Product | 'new' | null>(null);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    const { data: d, error } = await supabase.rpc('admin_site_catalogue');
    if (error) return setErr(error.message);
    const next = d as { products: Product[]; services: Service[] };
    setData(next); setEdit(m => ({ ...Object.fromEntries(next.services.map(r => [r.id, toEdit(r)])), ...m }));
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function saveService(r: Service) {
    if (busy) return;
    const e = edit[r.id]; const kobo = e.price ? Math.round(Number(e.price) * 100) : null;
    if (kobo !== null && (!Number.isFinite(kobo) || kobo <= 0)) return say('Enter a price above zero.');
    setBusy(r.id);
    try {
      const { error } = await supabase.rpc('admin_save_site_service', { p_id: r.id, p_price_kobo: kobo, p_active: e.active });
      if (error) return say(error.message || 'Could not save.');
      // update this row only, so unsaved prices typed into other rows are kept
      const saved = { ...r, price_kobo: kobo, is_active: e.active };
      setData(d => d && { ...d, services: d.services.map(x => x.id === r.id ? saved : x) });
      setEdit(m => ({ ...m, [r.id]: toEdit(saved) }));
      say(`${r.name} saved. The website updates within a minute or two.`);
    } catch { say('Network problem. Please try again.'); } finally { setBusy(''); }
  }

  if (open) return <ProductEditor key={open === 'new' ? 'new' : open.id} product={open === 'new' ? null : open} supabase={supabase} say={say} onClose={() => setOpen(null)} onSaved={load} />;
  if (err) return <div className="banner" role="alert">{err}<button className="btn light" onClick={load}>Retry</button></div>;
  if (!data) return <div className="skel" style={{ height: 220 }} />;
  return <>
    <div className="chips" role="group" aria-label="What to edit">{(['products', 'services', 'photos'] as const).map(k => <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{{ products: 'Products', services: 'Services', photos: 'Photos' }[k]}</button>)}</div>
    {kind === 'photos' ? <ServicePhotos supabase={supabase} say={say} /> : kind === 'products' ? <>
      <button className="btn ok wide" onClick={() => setOpen('new')}><Plus size={20} /> Add product</button>
      {data.products.length === 0 && <p className="empty">No products yet. Add your first one.</p>}
      {data.products.map(p => <button className="link-row" key={p.id} onClick={() => setOpen(p)}>
        {p.image_url ? <img className="pe-thumb" src={shopImage(p.image_url)!} alt="" loading="lazy" /> : <i className="pe-thumb"><ImagePlus size={22} /></i>}
        <span><b>{p.name}</b><small>{p.price_kobo ? `₦${showMoney(String(p.price_kobo / 100))}` : 'No price yet'}{p.stock === 0 ? ', sold out' : ''}</small></span>
        {!p.is_active && <em className="status draft">Hidden</em>}<ChevronRight size={22} />
      </button>)}
    </> : <>
      <p className="hint" style={{ margin: '0 0 12px' }}>Leave a price empty to show “Price on request” with a quote form.</p>
      {data.services.map(r => { const e = edit[r.id]; const before = toEdit(r); const changed = e.price !== before.price || e.active !== before.active;
        const set = (p: Partial<Edit>) => setEdit({ ...edit, [r.id]: { ...e, ...p } });
        return <div className="card" key={r.id}>
          <div className="slot-head"><div className="grow"><b>{r.name}</b><small>{r.division}</small></div><span className={`status ${r.is_active ? 'active' : 'draft'}`}>{r.is_active ? 'Live' : 'Hidden'}</span></div>
          <label htmlFor={`wp-${r.id}`}>Price (₦){r.price_unit !== 'quote' ? ` ${r.price_unit}` : ''}</label>
          <input id={`wp-${r.id}`} className="field" inputMode="decimal" value={showMoney(e.price)} onChange={x => set({ price: cleanMoney(x.target.value) })} />
          <label className="agree"><input type="checkbox" checked={e.active} onChange={x => set({ active: x.target.checked })} /><span>Show on the website</span></label>
          <button className="btn ok wide" style={{ marginTop: 18 }} disabled={!changed || !!busy} onClick={() => saveService(r)}>{busy === r.id ? 'Saving…' : changed ? 'Save changes' : 'Saved'}</button>
        </div>; })}
    </>}
  </>;
}
