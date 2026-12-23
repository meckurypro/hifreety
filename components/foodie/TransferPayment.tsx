// components/foodie/TransferPayment.tsx
// Shared "pay by bank transfer, then upload your receipt" block used for slot registration and monthly savings.
// The account details come from the database (Admin > Foodie payments), never from this file.
'use client';
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AlertCircle, Copy } from 'lucide-react';
import { type PayAccount, naira } from './foodie-utils';
import BankMark from '@/components/money/BankMark';
import { amountInWords, fmtAcct } from '@/lib/money';
import { toReceiptJpeg } from '@/lib/image';

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** Uploads a receipt to the private bucket under the member's own folder and returns its storage path. Images are shrunk first. */
export async function uploadReceipt(supabase: SupabaseClient, userId: string, file: File): Promise<string> {
  if (!TYPES.includes(file.type)) throw new Error('Choose a photo (JPG, PNG, WebP) or a PDF.');
  let body: Blob = file; let ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'; let type = file.type;
  if (file.type.startsWith('image/')) {
    try { body = await toReceiptJpeg(file); ext = 'jpg'; type = 'image/jpeg'; } catch { /* keep the original if the browser cannot re-encode it */ }
  }
  if (body.size > MAX_BYTES) throw new Error('That file is too big. Please use one under 5 MB.');
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('foodie-receipts').upload(path, body, { contentType: type, upsert: false });
  if (error) throw new Error('We could not upload your receipt. Check your connection and try again.');
  return path;
}

export type TransferInput = { file: File; reference: string; payerName: string };

export default function TransferPayment({ account, amountKobo, busy, label, onSubmit, say }: {
  account: PayAccount | undefined; amountKobo: number; busy: boolean; label: string;
  onSubmit: (v: TransferInput) => void; say: (m: string, isError?: boolean) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState('');
  const [payerName, setPayerName] = useState('');

  if (!account || !account.configured) {
    return <div className="notice"><AlertCircle size={22} /><div><p>Payment is not open yet. The account details have not been published. Please check back soon.</p></div></div>;
  }
  const copy = async () => { try { await navigator.clipboard.writeText(account.account_number); say('Account number copied.'); } catch { say('Could not copy. Please type the number.', true); } };
  function submit() {
    if (!file) return say('Choose your payment receipt first.', true);
    if (!TYPES.includes(file.type)) return say('Choose a photo (JPG, PNG, WebP) or a PDF.', true);
    if (file.size > MAX_BYTES * 3) return say('That file is too big. Please use one under 5 MB.', true);
    const r = reference.trim(), n = payerName.trim();
    if (r && (r.length < 3 || r.length > 100)) return say('The transfer reference must be 3 to 100 characters, or leave it empty.', true);
    if (n && (n.length < 2 || n.length > 120)) return say('Enter the full name on the sending account, or leave it empty.', true);
    onSubmit({ file, reference: r, payerName: n });
  }
  return <>
    <div className="fd-acct" aria-label="Account to pay into">
      <div className="pay-amt"><small>Transfer exactly</small><b>{naira(amountKobo)}</b><span>{amountInWords(amountKobo)}</span></div>
      <div className="pay-to"><BankMark name={account.bank_name} /><span><b>{account.account_name}</b><small>{account.bank_name}</small></span></div>
      <button type="button" className="acct-copy" onClick={copy} aria-label={`Copy account number ${account.account_number}`}><span className="num">{fmtAcct(account.account_number)}</span><span className="tag"><Copy size={16} aria-hidden="true" /> Copy</span></button>
      {account.note && <p className="fine">{account.note}</p>}
    </div>
    <label htmlFor="fd-r1">Payment receipt (photo or PDF)</label>
    <input id="fd-r1" className="field" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />
    <label htmlFor="fd-r2">Transfer reference (optional)</label>
    <input id="fd-r2" className="field" maxLength={100} placeholder="From your bank app or SMS" value={reference} onChange={e => setReference(e.target.value)} />
    <label htmlFor="fd-r3">Name on the account you paid from (optional)</label>
    <input id="fd-r3" className="field" maxLength={120} value={payerName} onChange={e => setPayerName(e.target.value)} />
    <button className="btn ok wide" disabled={busy || !file} onClick={submit}>{busy ? 'Sending…' : label}</button>
    <p className="fine">An admin checks your payment against the bank statement. You will get a notification as soon as it is confirmed.</p>
  </>;
}
