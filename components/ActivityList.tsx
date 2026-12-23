'use client';
import { useState } from 'react';
import { Download } from 'lucide-react';

type Row = { id: string; reference: string; kind: string; direction: 'credit' | 'debit'; amount_kobo: number; description: string; created_at: string };
const FILTERS = [['all', 'All'], ['in', 'Money in'], ['out', 'Money out'], ['thrift', 'Weekly Thrift'], ['foodie', 'Foodie'], ['fees', 'Fees and missed weeks']] as const;
type F = typeof FILTERS[number][0];
const THRIFT = new Set(['slot_opening_contribution', 'weekly_contribution']);
const FOODIE = new Set(['foodie_registration_fee', 'foodie_contribution', 'foodie_referral_bonus']);
const FEES = new Set(['slot_registration_fee', 'default_clearance', 'maturity_fee', 'foodie_registration_fee']);

const apply = (rows: Row[], f: F) =>
  f === 'in' ? rows.filter(r => r.direction === 'credit') : f === 'out' ? rows.filter(r => r.direction === 'debit')
  : f === 'thrift' ? rows.filter(r => THRIFT.has(r.kind)) : f === 'foodie' ? rows.filter(r => FOODIE.has(r.kind)) : f === 'fees' ? rows.filter(r => FEES.has(r.kind)) : rows;

/** CSV with spreadsheet-formula protection: cells starting with = + - @ are prefixed with an apostrophe. */
function toCsv(rows: Row[], kindLabel: (k: string) => string, when: (iso: string) => string) {
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const head = ['Date (Lagos)', 'Type', 'Direction', 'Amount (NGN)', 'Reference'];
  const body = rows.map(r => [when(r.created_at), kindLabel(r.kind), r.direction, (r.amount_kobo / 100).toFixed(2), r.reference].map(String).map(cell).join(','));
  return '\uFEFF' + [head.map(cell).join(','), ...body].join('\r\n');
}

const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
function dayTitle(key: string) {
  if (key === dayKey(new Date().toISOString())) return 'Today';
  if (key === dayKey(new Date(Date.now() - 86_400_000).toISOString())) return 'Yesterday';
  return new Date(`${key}T12:00:00Z`).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Transactions grouped by day, like a bank statement. */
export default function ActivityList({ rows, row, kindLabel, when, limit }: {
  rows: Row[]; row: (t: Row) => React.ReactNode; kindLabel: (k: string) => string; when: (iso: string) => string; limit: number;
}) {
  const [f, setF] = useState<F>('all');
  const shown = apply(rows, f);
  const days: [string, Row[]][] = [];
  shown.forEach(r => { const k = dayKey(r.created_at); const last = days[days.length - 1]; if (last?.[0] === k) last[1].push(r); else days.push([k, [r]]); });
  function download() {
    const blob = new Blob([toCsv(shown, kindLabel, when)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `hifreety-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return <>
    <div className="chips" role="group" aria-label="Filter transactions">
      {FILTERS.map(([k, l]) => <button key={k} className={f === k ? 'on' : ''} aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}</div>
    <div className="sec tools"><small>{shown.length} {shown.length === 1 ? 'transaction' : 'transactions'}</small>
      <button className="link" disabled={!shown.length} onClick={download}><Download size={16} aria-hidden="true" /> Export CSV</button></div>
    {days.length ? days.map(([k, list]) => <div key={k}><h3 className="lbl">{dayTitle(k)}</h3><div className="card">{list.map(row)}</div></div>)
      : <div className="card"><p className="empty">{rows.length ? 'No transactions match this filter.' : 'No transactions yet.'}</p></div>}
    {rows.length >= limit && <p className="fine">Showing your latest {limit} transactions.</p>}
  </>;
}
