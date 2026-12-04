// lib/payout-banks.ts
// Bank list for payout accounts: Paystack's live list (cached), with a static fallback.
import { paystack } from '@/lib/paystack';
import { BANKS } from '@/lib/banks';

type Bank = { code: string; name: string };
let cache: { at: number; banks: Bank[] } | null = null;
const TTL = 6 * 60 * 60 * 1000;

export async function getBanks(): Promise<Bank[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.banks;
  const r = await paystack<{ name: string; code: string; active?: boolean; is_deleted?: boolean; currency?: string }[]>(
    '/bank?country=nigeria&currency=NGN&perPage=200&use_cursor=false',
  );
  if (r.ok && Array.isArray(r.data) && r.data.length) {
    const seen = new Set<string>();
    const banks = r.data
      .filter(b => b.code && b.name && b.active !== false && !b.is_deleted)
      .filter(b => (seen.has(b.code) ? false : (seen.add(b.code), true)))
      .map(b => ({ code: String(b.code), name: b.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (banks.length) { cache = { at: Date.now(), banks }; return banks; }
  }
  return BANKS.map(([code, name]) => ({ code, name })); // fallback; not cached so we retry Paystack next time
}
