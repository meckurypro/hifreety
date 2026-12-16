// components/SetupList.tsx
// Everything a new member must finish before their first contribution, as a short tappable list.
// The first unfinished item is highlighted, so there is always one obvious next thing to do.
'use client';
import { Check, ChevronRight } from 'lucide-react';

export type SetupItem = { label: string; why: string; done: boolean; go: () => void };

export default function SetupList({ items, title, intro }: { items: SetupItem[]; title: string; intro: string }) {
  const done = items.filter(i => i.done).length; const now = items.findIndex(i => !i.done);
  return <div className="card setup">
    <h2>{title}</h2><p>{intro}</p>
    <div className="progress" role="progressbar" aria-label="Account set-up" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}><i style={{ width: `${done / items.length * 100}%` }} /></div>
    <small>{done} of {items.length} done</small>
    <div style={{ marginTop: 10 }}>{items.map((t, i) => <button key={t.label} className={`todo${t.done ? ' done' : i === now ? ' now' : ''}`} onClick={t.go}>
      <span className="tick">{t.done ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : i + 1}</span>
      <span className="grow"><b>{t.label}{t.done && <span className="sr"> (done)</span>}</b>{!t.done && <small>{t.why}</small>}</span>
      <ChevronRight size={20} aria-hidden="true" /></button>)}</div>
  </div>;
}
