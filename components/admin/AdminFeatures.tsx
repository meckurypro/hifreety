// components/admin/AdminFeatures.tsx
// Admin -> Features: switch parts of the platform on or off. The database enforces every switch;
// this screen only reads and changes them through get_feature_flags / admin_set_feature.
'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AlertCircle, ArrowRight, X } from 'lucide-react';
import { ALL_ON, FEATURES, normalizeFlags, type FeatureFlags, type FeatureKey } from '@/lib/features';

export default function AdminFeatures({ supabase, say }: { supabase: SupabaseClient; say: (m: string) => void }) {
  const [flags, setFlags] = useState<FeatureFlags>(ALL_ON);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<FeatureKey | null>(null);
  const [confirm, setConfirm] = useState<FeatureKey | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_feature_flags');
    if (error) { setErr('Could not load the feature switches. Check your connection and try again.'); return; }
    setErr(''); setFlags(normalizeFlags(data)); setLoaded(true);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function set(key: FeatureKey, enabled: boolean) {
    if (busy) return; setBusy(key);
    try {
      const { data, error } = await supabase.rpc('admin_set_feature', { p_key: key, p_enabled: enabled });
      if (error) { say(error.message || 'Could not save. Please try again.'); return; }
      setFlags(normalizeFlags(data));
      const title = FEATURES.find(f => f.key === key)!.title;
      say(`${title} turned ${enabled ? 'on' : 'off'}.`);
      setConfirm(null);
    } catch { say('Network problem. Please try again.'); }
    finally { setBusy(null); }
  }

  if (err) return <div className="banner" role="alert"><AlertCircle size={20} />{err}<button className="btn light" onClick={load}>Retry</button></div>;
  if (!loaded) return <div className="skel" style={{ height: 220 }} />;

  const target = confirm ? FEATURES.find(f => f.key === confirm)! : null;
  return <>
    <div className="card">
      <div className="info"><b>Features</b><p>Switch parts of the platform on or off. A switch takes effect immediately and is recorded in the audit log. Everything you switch off is blocked by the database itself, not just hidden on screen.</p></div>
    </div>
    {FEATURES.map(f => { const on = flags[f.key]; return <div className="card ft" key={f.key}>
      <div className="row">
        <div className="grow"><b id={`ft-${f.key}`}>{f.title}</b><small>{f.blurb}</small></div>
        <span className={`status ${on ? 'published' : 'draft'}`}>{on ? 'On' : 'Off'}</span>
        <button type="button" role="switch" aria-checked={on} aria-labelledby={`ft-${f.key}`} className="sw" disabled={busy !== null} onClick={() => on ? setConfirm(f.key) : set(f.key, true)} />
      </div>
      {!on && <small className="neg">{f.offNote}</small>}
    </div>; })}

    {target && <div className="backdrop" onClick={() => !busy && setConfirm(null)}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
      <button className="x show" aria-label="Close" onClick={() => setConfirm(null)}><X size={24} /></button>
      <h2>Turn off {target.title.toLowerCase()}?</h2>
      <p>{target.offNote}</p>
      <button className="btn warn wide" disabled={busy !== null} onClick={() => set(target.key, false)}>{busy ? 'Saving…' : 'Turn off'} <ArrowRight size={18} /></button>
      <button className="btn ghost wide" disabled={busy !== null} onClick={() => setConfirm(null)}>Keep it on</button>
    </div></div>}
  </>;
}
