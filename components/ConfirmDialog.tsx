// components/ConfirmDialog.tsx
// The shared "are you sure?" step for admin actions that move money, change what members see, or reveal private data.
// The member app has its own confirm modal (it also shows the wallet before/after); this one keeps the admin screens consistent.
'use client';
import { useState } from 'react';
import { X } from 'lucide-react';
import { useBackLayer } from '@/lib/backStack';

export type ConfirmSpec = {
  title: string;
  body: React.ReactNode;
  label: string;
  tone?: 'ok' | 'danger';
  /** Return false to keep the dialog open (for example when the action failed). */
  run: () => Promise<unknown> | unknown;
};

export default function ConfirmDialog({ spec, onClose }: { spec: ConfirmSpec | null; onClose: () => void }) {
  const [working, setWorking] = useState(false);
  useBackLayer(!!spec, () => { if (!working) onClose(); });
  if (!spec) return null;
  const close = () => { if (!working) onClose(); };
  async function go() {
    if (working || !spec) return; setWorking(true);
    try { const r = await spec.run(); if (r !== false) onClose(); }
    finally { setWorking(false); }
  }
  return <div className="backdrop" onClick={close}><div className="modal" role="alertdialog" aria-modal="true" aria-label={spec.title} onClick={e => e.stopPropagation()}>
    <button className="x show" aria-label="Close" onClick={close}><X size={24} /></button>
    <h2>{spec.title}</h2>
    <p>{spec.body}</p>
    <button className={`btn wide ${spec.tone === 'danger' ? 'warn' : 'ok'}`} disabled={working} onClick={go}>{working ? 'Please wait…' : spec.label}</button>
    <button className="btn ghost wide" disabled={working} onClick={close}>Cancel</button>
  </div></div>;
}
