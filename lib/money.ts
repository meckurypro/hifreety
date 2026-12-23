// lib/money.ts: small helpers shared by the money screens.

/** 8162465247 -> "816 246 5247", the way bank apps show it. */
export const fmtAcct = (n: string) => [n.slice(0, 3), n.slice(3, 6), n.slice(6)].filter(Boolean).join('\u00a0');

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function under1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const tail = r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? `-${ONES[r % 10]}` : '');
  return h ? `${ONES[h]} hundred${r ? ` and ${tail}` : ''}` : tail;
}
function whole(n: number): string {
  if (n < 1000) return under1000(n);
  const parts: string[] = []; let rest = n;
  for (const [size, word] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']] as const) {
    if (rest >= size) { parts.push(`${under1000(Math.floor(rest / size))} ${word}`); rest %= size; }
  }
  if (!rest) return parts.join(', ');
  return parts.join(', ') + (rest < 100 ? ' and ' : ', ') + under1000(rest);
}
/** 11075 kobo -> "One hundred and ten naira, seventy-five kobo". A second way to catch a wrong amount before paying. */
export function amountInWords(kobo: number): string {
  const k = Math.max(0, Math.round(kobo)); const n = Math.floor(k / 100), c = k % 100;
  if (n >= 1e12) return '';
  const s = `${whole(n)} naira${c ? `, ${under1000(c)} kobo` : ''}`;
  return s[0].toUpperCase() + s.slice(1);
}

// ---- Which banks could this account number belong to? ----
// Nigerian account numbers (NUBAN) end in a check digit worked out from the bank code and the other nine digits, so for
// any number only a few banks fit. Phone-number wallets (OPay, PalmPay, Moniepoint) use the member's phone number instead.
// This only orders the list: the bank itself confirms the name before anything is saved.
const WEIGHTS = [3, 7, 3, 3, 7, 3, 3, 7, 3, 3, 7, 3, 3, 7, 3];
const PHONE_WALLETS = ['999992', '999991', '50515'];
const POPULAR = ['058', '044', '057', '011', '033', '070', '232', '035', '221', '032', '214', '076'];
function nubanFits(code: string, acct: string) {
  if (!/^\d{3}$/.test(code)) return false;
  const d = `000${code}${acct.slice(0, 9)}`;
  const sum = WEIGHTS.reduce((a, w, i) => a + w * Number(d[i]), 0);
  return (10 - (sum % 10)) % 10 === Number(acct[9]);
}
export function suggestBanks(acct: string, banks: [string, string][], max = 4): [string, string][] {
  if (!/^\d{10}$/.test(acct)) return [];
  const rank = (c: string) => { const i = POPULAR.indexOf(c); return i < 0 ? 99 : i; };
  const wallets = /^[789][01]/.test(acct) ? PHONE_WALLETS.map(c => banks.find(b => b[0] === c)).filter((b): b is [string, string] => !!b) : [];
  const fits = banks.filter(([c]) => nubanFits(c, acct)).sort((a, b) => rank(a[0]) - rank(b[0]));
  return [...wallets, ...fits].slice(0, max);
}
