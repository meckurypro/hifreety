// lib/publicPlans.ts
// Published plan and Foodie prices for the public pages, read through get_public_plans() (SQL 44). Figures are never
// written in code. If they cannot be read, `null` is returned and the pages leave the price sections out.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlanFigures } from './terms';

export type PublicPlan = PlanFigures & { id: string; name: string; description: string; default_clearance_multiplier: number; incentive_details: string | null };
export type PublicFoodie = { id: string; name: string; description: string; foodstuff_details: string; monthly_amount_kobo: number; months: number; start_month: string; delivery_month: string; debit_day: number; allow_late_join: boolean };
export type PublicPlans = { plans: PublicPlan[]; foodie: PublicFoodie[]; foodie_slot_fee_kobo: number };

export async function getPublicPlans(supa: SupabaseClient): Promise<PublicPlans | null> {
  const { data, error } = await supa.rpc('get_public_plans');
  if (error || !data || !Array.isArray(data.plans) || !Array.isArray(data.foodie)) return null;
  return data as PublicPlans;
}

/** What a member pays, in order, on their first plan: the Activation Fee, then the first weeks together. The advance is capped the same way as create_savings_slot(). */
export function startCost(p: PublicPlan, advanceWeeks: number) {
  const advance = Math.max(0, Math.min(advanceWeeks, p.duration_weeks));
  const dayOne = p.registration_fee_kobo;
  const next = advance * p.weekly_amount_kobo;
  return { advance, dayOne, next, total: dayOne + next, weeksLeft: p.duration_weeks - advance, saved: p.weekly_amount_kobo * p.duration_weeks };
}
