// components/MerchShop.tsx
// The Hifreety shop: the branded T-shirt and cap, shown as a simple product listing. Members buy one item, once,
// from their wallet. Prices, photos and what is published come from the database (merch_items); buying goes through
// the buy_merch() database function, which enforces one purchase per member.
'use client';
import { useState } from 'react';
import { CheckCircle2, Shirt } from 'lucide-react';

export type ShopItem = { id: string; name: string; kind: 'tshirt' | 'cap'; price_kobo: number; image_url: string | null; description: string | null };
export const SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;

export default function MerchShop({ items, bought, naira, busy, onBuy }: {
  items: ShopItem[]; bought: { item_name: string } | null; naira: (kobo: number) => string; busy: boolean; onBuy: (item: ShopItem, size: string | null) => void;
}) {
  const [size, setSize] = useState<Record<string, string>>({});
  return <>
    <div className="card"><div className="info"><b>Hifreety shop</b><p>Buy one T-shirt or cap before your first clearance. You pay for it once, from your wallet, and collect it at the Hifreety office.</p></div></div>
    {bought && <div className="card"><div className="row"><div className="ico"><CheckCircle2 size={20} /></div><div className="grow"><b>You bought the {bought.item_name}</b><small>Collect it at the Hifreety office. You do not need to buy one again for later clearances. To buy another one, visit the Hifreety office.</small></div></div></div>}
    {items.length ? <div className="shop-grid">{items.map(m => {
      const tee = m.kind === 'tshirt'; const chosen = size[m.id] ?? ''; const priced = m.price_kobo > 0;
      const can = !bought && priced && (!tee || !!chosen);
      return <article className="card shop-card" key={m.id}>
        <div className="shop-img">{m.image_url ? <img src={m.image_url} alt={m.name} loading="lazy" /> : <Shirt size={48} />}</div>
        <h3>{m.name}</h3>
        {m.description && <p className="fine">{m.description}</p>}
        <div className="shop-price">{priced ? naira(m.price_kobo) : 'Price coming soon'}</div>
        {tee && !bought && <div className="shop-sizes" role="group" aria-label="Size">{SIZES.map(s => <button key={s} type="button" className={`chip${chosen === s ? ' on' : ''}`} aria-pressed={chosen === s} onClick={() => setSize({ ...size, [m.id]: s })}>{s}</button>)}</div>}
        <button className="btn ok wide" disabled={busy || !can} onClick={() => onBuy(m, tee ? chosen : null)}>{bought ? 'Already bought' : !priced ? 'Not available yet' : tee && !chosen ? 'Choose a size' : `Buy · ${naira(m.price_kobo)}`}</button>
      </article>;
    })}</div> : <div className="card"><p className="fine">Nothing is on sale yet. We will tell you when it is.</p></div>}
  </>;
}
