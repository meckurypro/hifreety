// components/foodie/foodie-utils.ts
// Shared types and helpers for the Foodie module. Money is integer kobo; months are 'YYYY-MM-DD' (always the 1st).

export type FoodiePackage = {
  id: string; name: string; description: string; foodstuff_details: string;
  monthly_amount_kobo: number; months: number; registration_fee_kobo: number;
  start_month: string; delivery_month: string; debit_day: number; is_published: boolean; display_order: number;
  allow_late_join?: boolean; // packages that can still be joined after saving started (earlier months are paid in arrears)
};

export type FoodieEnrollment = {
  id: string; package_id: string; package_name: string; monthly_amount_kobo: number; months: number; registration_fee_kobo: number;
  start_month: string; debit_day: number; months_paid: number; cycles_due: number;
  status: 'active' | 'completed' | 'delivered' | 'cancelled';
  next_due_at: string | null; completed_at: string | null; delivered_at: string | null; delivery_note: string | null; created_at: string;
  slot_id?: string | null; payment_mode?: 'wallet' | 'transfer';
};

/** A paid Foodie slot. open = fee confirmed, no package chosen yet; active = package chosen; closed = foodstuff delivered. */
export type FoodieSlot = { id: string; status: 'open' | 'active' | 'closed'; registration_fee_kobo: number; created_at: string; closed_at: string | null };
/** A bank-transfer payment the member says they made, waiting for (or past) admin review. */
export type FoodieClaim = {
  id: string; kind: 'slot_registration' | 'savings'; quantity: number; amount_kobo: number; enrollment_id: string | null;
  status: 'pending' | 'approved' | 'rejected'; review_note: string | null; created_at: string; reviewed_at: string | null;
};
export type PayAccount = { bank_name: string; account_name: string; account_number: string; note?: string; configured: boolean };
export type PaymentInfo = { slot_fee_kobo: number; referral_bonus_kobo: number; registration: PayAccount; savings: PayAccount };

export type FoodieLedger = { id: string; kind: string; direction: 'credit' | 'debit'; amount_kobo: number; description: string; created_at: string };
export type Say = (message: string, isError?: boolean) => void;

export const FOODIE_KINDS = ['foodie_registration_fee', 'foodie_contribution', 'foodie_referral_bonus'] as const;
export const FOODIE_KIND_LABEL: Record<string, string> = { foodie_registration_fee: 'Foodie registration fee', foodie_contribution: 'Foodie monthly contribution', foodie_referral_bonus: 'Foodie referral bonus' };

export const naira = (kobo: number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(kobo / 100);

const parts = (d: string) => { const [y, m, day] = d.split('-').map(Number); return { y, m, day: day || 1 }; };

export const monthLong = (d: string) => new Date(Date.UTC(parts(d).y, parts(d).m - 1, 1, 12)).toLocaleDateString('en-NG', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const monthShort = (d: string) => new Date(Date.UTC(parts(d).y, parts(d).m - 1, 1, 12)).toLocaleDateString('en-NG', { month: 'short', timeZone: 'UTC' });
export const monthYearShort = (d: string) => new Date(Date.UTC(parts(d).y, parts(d).m - 1, 1, 12)).toLocaleDateString('en-NG', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The nth month after `start` (n = 0 is the start month itself). */
export const addMonths = (start: string, n: number) => {
  const { y, m } = parts(start);
  return new Date(Date.UTC(y, m - 1 + n, 1, 12)).toISOString().slice(0, 10);
};

/** Debit moment for cycle k: 00:00 Lagos (UTC+1, no daylight saving) on the debit day. Mirrors foodie_due_at() in SQL. */
export const dueAt = (start: string, day: number, k: number) => {
  const { y, m } = parts(start);
  return new Date(Date.UTC(y, m - 1 + k, day) - 3600 * 1000);
};

export const lagosDay = (d: Date | string) =>
  new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric' }).format(typeof d === 'string' ? new Date(d) : d);

export const lagosDayLong = (d: Date | string) =>
  new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', weekday: 'long', day: 'numeric', month: 'long' }).format(typeof d === 'string' ? new Date(d) : d);

export const ordinal = (n: number) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

/** Enrolment is open until the first debit date (everyone starts together). */
type Timing = Pick<FoodiePackage, 'start_month' | 'debit_day'> & Partial<Pick<FoodiePackage, 'allow_late_join' | 'delivery_month' | 'months'>>;
export const enrolmentCloses = (p: Timing) => p.allow_late_join && p.delivery_month ? new Date(`${p.delivery_month.slice(0, 7)}-01T00:00:00+01:00`) : dueAt(p.start_month, p.debit_day, 0);
export const enrolmentOpen = (p: Timing, now = Date.now()) => now < enrolmentCloses(p).getTime();
/** True once saving has started but the package can still be joined. */
export const joinsLate = (p: Timing, now = Date.now()) => !!p.allow_late_join && now >= dueAt(p.start_month, p.debit_day, 0).getTime();
/** Saving months whose debit date has already passed. Mirrors the count in foodie_enroll() in SQL. */
export const elapsedMonths = (p: Timing & { months: number }, now = Date.now()) => { let n = 0; for (let k = 0; k < p.months; k++) if (dueAt(p.start_month, p.debit_day, k).getTime() <= now) n++; return n; };

/** "Saving starts in 3 months" style hint (date-based, rounded). */
export function startsIn(p: Pick<FoodiePackage, 'start_month' | 'debit_day'>, now = Date.now()): string {
  const ms = dueAt(p.start_month, p.debit_day, 0).getTime() - now;
  if (ms <= 0) return '';
  const days = Math.ceil(ms / 86400000);
  if (days <= 31) return `Saving starts in ${days} day${days === 1 ? '' : 's'}`;
  const months = Math.round(days / 30.4);
  return `Saving starts in ${months} month${months === 1 ? '' : 's'}`;
}

export const lastSavingMonth = (p: Pick<FoodiePackage, 'start_month' | 'months'>) => addMonths(p.start_month, p.months - 1);

export const owingMonths = (e: Pick<FoodieEnrollment, 'cycles_due' | 'months_paid'>) => Math.max(0, e.cycles_due - e.months_paid);

/** Logo for a bank name typed by an admin (matched loosely, so "Providus Bank" and "providus" both work). Unknown banks have none. */
export const bankLogo = (name: string | undefined | null): string | null => {
  const n = (name ?? '').toLowerCase();
  if (n.includes('moniepoint')) return '/banks/moniepoint.png';
  if (n.includes('providus')) return '/banks/providus.png';
  return null;
};
