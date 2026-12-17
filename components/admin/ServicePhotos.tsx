// components/admin/ServicePhotos.tsx
// One photo per line of work on the Hifreety Resources site. Without a photo the site shows its own artwork. SQL: 39_service_photos.sql
'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ImagePlus } from 'lucide-react';
import ConfirmDialog, { type ConfirmSpec } from '@/components/ConfirmDialog';
import { toProductJpeg } from '@/lib/image';

const BUCKET = 'site-media';
// slugs match lib/divisions.ts in the hifreetie repo
const SLOTS = [['travel', 'Travel and tours'], ['event-planning', 'Event planning'], ['catering', 'Food and catering'], ['education', 'Education and training'], ['counselling', 'Guidance and counselling'], ['business-advice', 'Business advice'], ['herbal', 'Herbal wellness']] as const;

export default function ServicePhotos({ supabase, say }: { supabase: SupabaseClient; say: (m: string) => void }) {
  const [photos, setPhotos] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [ask, setAsk] = useState<ConfirmSpec | null>(null);
  const pick = useRef<HTMLInputElement>(null); const target = useRef('');

  const load = useCallback(async () => {
    setErr('');
    const { data, error } = await supabase.from('site_settings').select('value').eq('key', 'service_photos').maybeSingle();
    if (error) return setErr(error.message);
    setPhotos((data?.value as Record<string, string>) ?? {});
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const dropFile = async (url?: string) => { const path = url?.split(`/object/public/${BUCKET}/`)[1]; if (path) await supabase.storage.from(BUCKET).remove([path]).catch(() => {}); };

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = ''; const slug = target.current; if (!file || busy) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return say('Choose a JPG, PNG or WebP photo.');
    if (file.size > 20 * 1024 * 1024) return say('That photo is too large. Choose one under 20 MB.');
    setBusy(slug);
    try {
      let blob: Blob; try { blob = await toProductJpeg(file); } catch { return say('We could not read that photo. Try another one.'); }
      const path = `services/${crypto.randomUUID()}.jpg`;
      const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (up.error) return say('The photo did not upload. Please try again.');
      const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl; const old = photos?.[slug];
      const { data, error } = await supabase.rpc('admin_set_service_photo', { p_slug: slug, p_url: url });
      if (error) { await dropFile(url); return say(error.message || 'Could not save the photo.'); }
      await dropFile(old); setPhotos((data as Record<string, string>) ?? { ...photos, [slug]: url });
      say('Photo saved. The website updates within a minute or two.');
    } catch { say('Network problem. Please try again.'); } finally { setBusy(''); }
  }
  const askRemove = (slug: string, name: string) => setAsk({ title: 'Remove this photo?', body: `${name} will show its artwork again until you add another photo.`, label: 'Remove photo', tone: 'danger', run: async () => {
    const { error } = await supabase.rpc('admin_set_service_photo', { p_slug: slug, p_url: null });
    if (error) { say(error.message || 'Could not remove the photo.'); return false; }
    await dropFile(photos?.[slug]); setPhotos(p => { const n = { ...p }; delete n[slug]; return n; }); say('Photo removed.');
  } });

  if (err) return <div className="banner" role="alert">{err}<button className="btn light" onClick={load}>Retry</button></div>;
  if (!photos) return <div className="skel" style={{ height: 220 }} />;
  return <>
    <p className="hint" style={{ margin: '0 0 12px' }}>Shown on the home page and at the top of each service page. Wide photos work best. Use photos you own or have permission to use.</p>
    {SLOTS.map(([slug, name]) => <div className="card sp" key={slug}>
      {photos[slug] ? <img src={photos[slug]} alt={`Current photo for ${name}`} loading="lazy" /> : <span className="sp-empty"><ImagePlus size={26} /></span>}
      <div><b>{name}</b><small>{photos[slug] ? 'Photo is live' : 'No photo yet'}</small>
        <div className="sp-act"><button className="btn ghost" aria-label={`${photos[slug] ? 'Change' : 'Add'} photo for ${name}`} disabled={!!busy} onClick={() => { target.current = slug; pick.current?.click(); }}>{busy === slug ? 'Saving…' : photos[slug] ? 'Change' : 'Add photo'}</button>
          {photos[slug] && <button className="btn ghost" aria-label={`Remove photo for ${name}`} disabled={!!busy} onClick={() => askRemove(slug, name)}>Remove</button>}</div></div>
    </div>)}
    <input ref={pick} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={onPick} aria-label="Service photo" />
    <ConfirmDialog spec={ask} onClose={() => setAsk(null)} />
  </>;
}
