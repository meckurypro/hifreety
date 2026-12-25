// lib/rules.ts
// Numbers the owners can change without a code change. They live in the database (system_settings) and are
// read through get_public_rules(). The Terms, About and member screens show these values, never typed-in copies.
// Defaults below only appear if the lookup fails.
export type MerchItem = { id: string; name: string; kind: 'tshirt' | 'cap'; price_kobo: number };
/** What a T-shirt or cap costs: one price, or "from" the lowest when they differ. Empty when nothing is on sale. */
export function merchPrice(merch: MerchItem[], naira: (kobo: number) => string): string {
  if (!merch.length) return '';
  const p = merch.map(m => m.price_kobo); const low = Math.min(...p);
  return `${p.every(x => x === low) ? '' : 'from '}${naira(low)}`;
}
export type PublicRules = {
  termination_min_days: number;
  termination_max_days: number;
  activation_window_hours: number;
  activation_advance_weeks: number;
  suspension_weeks: number;
  foodie_referral_bonus_kobo: number;
  merch: MerchItem[];
};
export const DEFAULT_RULES: PublicRules = { termination_min_days: 7, termination_max_days: 30, activation_window_hours: 48, activation_advance_weeks: 2, suspension_weeks: 4, foodie_referral_bonus_kobo: 150000, merch: [] };
export function normalizeRules(raw: unknown): PublicRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (k: keyof PublicRules, d: number) => (typeof r[k] === 'number' && Number.isFinite(r[k] as number) && (r[k] as number) > 0 ? (r[k] as number) : d);
  return {
    termination_min_days: n('termination_min_days', DEFAULT_RULES.termination_min_days),
    termination_max_days: n('termination_max_days', DEFAULT_RULES.termination_max_days),
    activation_window_hours: n('activation_window_hours', DEFAULT_RULES.activation_window_hours),
    activation_advance_weeks: n('activation_advance_weeks', DEFAULT_RULES.activation_advance_weeks),
    suspension_weeks: n('suspension_weeks', DEFAULT_RULES.suspension_weeks),
    foodie_referral_bonus_kobo: n('foodie_referral_bonus_kobo', DEFAULT_RULES.foodie_referral_bonus_kobo),
    merch: Array.isArray(r.merch) ? (r.merch as MerchItem[]).filter(m => m && typeof m.id === 'string') : [],
  };
}
