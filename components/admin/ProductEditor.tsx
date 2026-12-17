// components/admin/ProductEditor.tsx
// Add or edit one product on the Hifreety Resources shop. Opened from Admin -> Website. SQL: 38_admin_website_products.sql
'use client';
import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowLeft, ImagePlus } from 'lucide-react';
import ConfirmDialog, { type ConfirmSpec } from '@/components/ConfirmDialog';
import { toProductJpeg } from '@/lib/image';
import { cleanMoney, showMoney, SHOP_URL, shopImage } from '@/lib/shop';

export type Product = {
  id: string; slug: string; name: string; tagline: string; description: string; image_url: string | null; size_label: string | null; brand: string | null;
  ingredients: string | null; usage_notes: string | null; cautions: string | null; nafdac_number: string | null; highlights: string[];
  price_kobo: number | null; stock: number | null; is_active: boolean;
};
const BUCKET = 'site-media';
const storedPath = (url: string | null) => url?.split(`/object/public/${BUCKET}/`)[1] ?? null;

const start = (p: Product | null) => ({
  name: p?.name ?? '', price: p?.price_kobo ? String(p.price_kobo / 100) : '', size: p?.size_label ?? '', brand: p?.brand ?? '', tagline: p?.tagline ?? '',
  description: p?.description ?? '', highlights: (p?.highlights ?? []).join('\n'), ingredients: p?.ingredients ?? '', usage: p?.usage_notes ?? '',
  cautions: p?.cautions ?? '', nafdac: p?.nafdac_number ?? '', stock: p?.stock == null ? '' : String(p.stock), active: p?.is_active ?? true, image: p?.image_url ?? null as string | null,
});
type Form = ReturnType<typeof start>;

export default function ProductEditor({ product, supabase, say, onClose, onSaved }: {
  product: Product | null; supabase: SupabaseClient; say: (m: string) => void; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [first] = useState(() => start(product));
  const [f, setF] = useState<Form>(first);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ask, setAsk] = useState<ConfirmSpec | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const dirty = !!photo || JSON.stringify(f) !== JSON.stringify(first);
  const set = (p: Partial<Form>) => { setErr(''); setF(x => ({ ...x, ...p })); };

  useEffect(() => { window.scrollTo(0, 0); }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const back = () => dirty ? setAsk({ title: 'Leave without saving?', body: 'What you changed here will be lost.', label: 'Leave without saving', tone: 'danger', run: onClose }) : onClose();

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return say('Choose a JPG, PNG or WebP photo.');
    if (file.size > 20 * 1024 * 1024) return say('That photo is too large. Choose one under 20 MB.');
    try { const blob = await toProductJpeg(file); setPhoto({ blob, url: URL.createObjectURL(blob) }); } catch { say('We could not read that photo. Try another one.'); }
  }
  const dropFile = async (path: string | null) => { if (path) await supabase.storage.from(BUCKET).remove([path]).catch(() => {}); };

  async function save() {
    if (busy) return; setErr('');
    const kobo = Math.round(Number(f.price) * 100);
    if (f.name.trim().length < 2) return setErr('Enter the product name.');
    if (!f.price || !Number.isFinite(kobo) || kobo <= 0) return setErr('Enter a price above zero.');
    setBusy(true);
    let uploaded: string | null = null;
    try {
      let image = f.image;
      if (photo) {
        const path = `products/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from(BUCKET).upload(path, photo.blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (up.error) return setErr('The photo did not upload. Please try again.');
        uploaded = path; image = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
      }
      const { error } = await supabase.rpc('admin_upsert_site_product', { p_id: product?.id ?? null, p: {
        name: f.name, price_kobo: kobo, size_label: f.size, brand: f.brand, tagline: f.tagline, description: f.description, highlights: f.highlights.split('\n'),
        ingredients: f.ingredients, usage_notes: f.usage, cautions: f.cautions, nafdac_number: f.nafdac, is_active: f.active, image_url: image,
        ...(f.stock !== first.stock ? { stock: f.stock } : {}),
      } });
      if (error) { await dropFile(uploaded); return setErr(error.message || 'Could not save. Please try again.'); }
      if (image !== first.image) await dropFile(storedPath(first.image));
      say(`${f.name.trim()} ${product ? 'saved' : 'added'}. The website updates within a minute or two.`);
      await onSaved(); onClose();
    } catch { setErr('Network problem. Please try again.'); } finally { setBusy(false); }
  }
  const askDelete = () => product && setAsk({ title: `Delete ${product.name}?`, body: 'Its page will be removed from the website. This cannot be undone. Past orders keep their records. To take it off the shop for a while, hide it instead.', label: 'Yes, delete it', tone: 'danger', run: async () => {
    const { error } = await supabase.rpc('admin_delete_site_product', { p_id: product.id });
    if (error) { say(error.message || 'Could not delete.'); return false; }
    await dropFile(storedPath(first.image)); say(`${product.name} deleted.`); await onSaved(); onClose();
  } });

  const text = (k: keyof Form, label: string, hint = '', max = 120) => <><label htmlFor={`pe-${k}`}>{label}</label>
    {hint && <small className="pe-hint" id={`peh-${k}`}>{hint}</small>}
    <input id={`pe-${k}`} className="field" maxLength={max} aria-describedby={hint ? `peh-${k}` : undefined} value={f[k] as string} onChange={e => set({ [k]: e.target.value })} /></>;
  const area = (k: keyof Form, label: string, hint = '', rows = 3) => <><label htmlFor={`pe-${k}`}>{label}</label>
    {hint && <small className="pe-hint" id={`peh-${k}`}>{hint}</small>}
    <textarea id={`pe-${k}`} className="field" style={{ height: 'auto' }} rows={rows} maxLength={4000} aria-describedby={hint ? `peh-${k}` : undefined} value={f[k] as string} onChange={e => set({ [k]: e.target.value })} /></>;
  const shown = photo?.url ?? shopImage(f.image);

  return <>
    <button className="btn ghost" disabled={busy} onClick={back}><ArrowLeft size={20} /> All products</button>
    <form className="pe" onSubmit={e => { e.preventDefault(); save(); }} noValidate>
      <div className="card">
        <h2>{product ? product.name : 'New product'}</h2>
        {text('name', 'Product name')}
        <label htmlFor="pe-price">Price (₦)</label>
        <input id="pe-price" className="field" inputMode="decimal" value={showMoney(f.price)} onChange={e => set({ price: cleanMoney(e.target.value) })} />
        {text('size', 'Size', 'For example: 750 ml bottle, or 60 capsules', 60)}
        <label>Photo</label>
        <small className="pe-hint">A tall photo works best. The preview shows how it will look on the shop.</small>
        <div className="pe-photo">
          {shown ? <img src={shown} alt="Product photo preview" /> : <span><ImagePlus size={30} /></span>}
          <div><button type="button" className="btn ghost" onClick={() => pick.current?.click()}>{shown ? 'Change photo' : 'Choose photo'}</button>
            {shown && <button type="button" className="btn ghost" onClick={() => { setPhoto(null); set({ image: null }); }}>Remove photo</button>}</div>
        </div>
        <input ref={pick} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={onPick} aria-label="Product photo" />
      </div>
      <div className="card">
        <h2>What customers read</h2>
        <p className="hint" style={{ margin: 0 }}>Do not say a product treats, prevents or cures an illness. NAFDAC rules restrict these claims.</p>
        {text('tagline', 'Short line', 'One sentence shown under the name', 200)}
        {area('description', 'Description', 'Leave an empty line to start a new paragraph', 6)}
        {area('highlights', 'Key points', 'One on each line. They show as a tick list.', 4)}
        {area('ingredients', 'Ingredients')}
        {area('usage', 'How to use')}
        {area('cautions', 'Who should not take it', 'Shown in the “Before you take it” box', 4)}
      </div>
      <div className="card">
        <h2>Other details</h2>
        {text('brand', 'Made by', 'The company name on the label')}
        {text('nafdac', 'NAFDAC number', '', 40)}
        <label htmlFor="pe-stock">How many you have</label>
        <small className="pe-hint" id="peh-stock">Goes down with each paid order. Leave empty if you do not want to count.</small>
        <input id="pe-stock" className="field" inputMode="numeric" maxLength={6} aria-describedby="peh-stock" value={f.stock} onChange={e => set({ stock: e.target.value.replace(/\D/g, '') })} />
        <label className="agree"><input type="checkbox" checked={f.active} onChange={e => set({ active: e.target.checked })} /><span>Show on the website</span></label>
      </div>
      {err && <div className="banner" role="alert" style={{ marginTop: 14 }}>{err}</div>}
      <div className="pe-end">
        <button className="btn ok wide" disabled={busy || !dirty}>{busy ? 'Saving…' : product ? 'Save changes' : 'Add product'}</button>
        {product?.is_active && <a className="btn ghost wide" href={`${SHOP_URL}/shop/${product.slug}`} target="_blank" rel="noopener noreferrer">See it on the website</a>}
        {product && <button type="button" className="btn ghost wide pe-del" disabled={busy} onClick={askDelete}>Delete product</button>}
      </div>
    </form>
    <ConfirmDialog spec={ask} onClose={() => setAsk(null)} />
  </>;
}
