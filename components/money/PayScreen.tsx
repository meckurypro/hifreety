// components/money/PayScreen.tsx
// "Confirm payment": the last look before money moves. Full screen on phones. Shows the amount in figures and in words,
// who gets it, what it is made of, where it comes from, and one button that repeats the amount.
'use client';
import { useEffect, useRef } from 'react';
import { ArrowLeft, Clock, Wallet, CalendarCheck, Info } from 'lucide-react';
import { amountInWords, fmtAcct } from '@/lib/money';
import BankMark from './BankMark';

export type PayInfo = {
  to?: { bank: string; name: string; number: string }; // a bank account; without it the money goes to Hifreety from the wallet
  from?: { title: string; sub: string };               // defaults to the wallet
  what?: string;                                       // what a wallet payment is for, when the title is a question
  rows?: [string, string][];                           // what the amount is made of
};

export default function PayScreen({ title, body, amount, balance, pay, label, notice, next, busy, naira, onPay, onClose }: {
  title: string; body: string; amount: number; balance: number; pay?: PayInfo; label: string; notice?: string; next?: string;
  busy: boolean; naira: (kobo: number) => string; onPay: () => void; onClose: () => void;
}) {
  const top = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => { // take focus once on opening; Escape goes back
    top.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.pin-modal')) close.current(); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);
  const fromWallet = !pay?.from;
  return <div className="pay-wrap"><div className="pay" role="dialog" aria-modal="true" aria-label={title} ref={top} tabIndex={-1}>
    <header className="pay-top"><button className="icon" aria-label="Go back" disabled={busy} onClick={onClose}><ArrowLeft size={22} /></button><b>{pay?.to ? 'Confirm withdrawal' : 'Confirm payment'}</b><button className="link" disabled={busy} onClick={onClose}>Cancel</button></header>
    <div className="pay-body">
      <div className="pay-amt"><b>{naira(amount)}</b><span>{amountInWords(amount)}</span></div>
      <div className="card">
        <div className="pay-to">{pay?.to
          ? <><BankMark name={pay.to.bank} size={40} /><span><b>To {pay.to.name}</b><small>{pay.to.bank} • {fmtAcct(pay.to.number)}</small></span></>
          : <><span className="mark"><CalendarCheck size={20} aria-hidden="true" /></span><span><b>{pay?.what ?? title}</b><small>Paid to Hifreety</small></span></>}</div>
        <div className="kvs plain">
          {(pay?.rows ?? [['Amount', naira(amount)]] as [string, string][]).map(([a, b]) => <div className="kv" key={a}><span>{a}</span><b>{b}</b></div>)}
          <div className="kv strong"><span>{pay?.to ? 'You receive' : 'Total from wallet'}</span><b>{naira(amount)}</b></div>
        </div>
      </div>
      <h3 className="lbl">{pay?.to ? 'Paid out from' : 'Paying from'}</h3>
      <div className="card pay-from"><span className="mark">{fromWallet ? <Wallet size={20} aria-hidden="true" /> : <CalendarCheck size={20} aria-hidden="true" />}</span>
        <span className="grow"><b>{pay?.from?.title ?? 'Hifreety wallet'}</b><small>{pay?.from?.sub ?? `${naira(balance)} now, ${naira(Math.max(0, balance - amount))} after`}</small></span></div>
      <h3 className="lbl">Before you confirm</h3>
      <div className="card pay-read"><p><Info size={18} aria-hidden="true" /><span>{body}</span></p>{next && <p><CalendarCheck size={18} aria-hidden="true" /><span>{next}</span></p>}{notice && <p><Clock size={18} aria-hidden="true" /><span>{notice}</span></p>}</div>
    </div>
    <footer className="pay-foot"><button className="btn ok wide" disabled={busy} onClick={onPay}>{busy ? 'Please wait…' : label}</button></footer>
  </div></div>;
}
