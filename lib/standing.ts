// Contribution standing, chain and referral types. The database decides everything (slot_standing, get_my_chain);
// this file only describes the shape and the words shown to members.
import { TERMS } from '@/lib/terms';

export type Standing = 'good' | 'building' | 'defaulted' | 'inactive';
export type SlotStatus = 'active' | 'defaulted' | 'matured' | 'cleared' | 'cancelled';

export type ChainChild = {
  id: string; name: string; status: SlotStatus; weeks_paid: number; duration_weeks: number; standing: Standing;
  is_self: boolean; owner_id: string; owner_name: string | null; owner_avatar_path: string | null;
};
export type ChainInv = {
  id: string; name: string; chain_index: number; status: SlotStatus; weeks_paid: number; duration_weeks: number;
  standing: Standing; has_good_child: boolean; children: ChainChild[];
};
export type ChainReferral = {
  id: string; name: string | null; avatar_path: string | null; joined_at: string;
  investment: { name: string; status: SlotStatus; weeks_paid: number; duration_weeks: number; standing: Standing } | null;
};
export type Chain = { referral_code: string; investments: ChainInv[]; referrals: ChainReferral[] };

export const STANDING_TEXT: Record<Standing, string> = { good: 'Good standing', building: 'Building', defaulted: 'In default', inactive: 'Inactive' };
export const STATUS_TEXT: Record<SlotStatus, string> = { active: 'Active', defaulted: 'Defaulted', matured: TERMS.maturity, cleared: 'Cleared', cancelled: 'Cancelled' };
export const MAX_CHAIN = 50; // the master contribution plus 49 child contributions

// Good standing needs MORE than half of the weeks paid (and no default).
export const weeksToGood = (paid: number, duration: number) => Math.max(0, Math.floor(duration / 2) + 1 - paid);

export type Overall = { tone: 'good' | 'building' | 'defaulted' | 'none'; title: string; body: string };
export function overall(chain: Chain | null): Overall {
  if (!chain) return { tone: 'none', title: 'Standing unavailable', body: 'We could not load your chain just now. It will refresh shortly.' };
  const inv = chain.investments;
  if (!inv.length) return { tone: 'none', title: 'No contributions yet', body: 'Start a contribution to begin your chain.' };
  const bad = inv.filter(i => i.standing === 'defaulted');
  if (bad.length) return { tone: 'defaulted', title: bad.length > 1 ? `${bad.length} contributions are in default` : 'A contribution is in default', body: `Clear the default on ${bad.map(b => b.name).join(', ')} to return to good standing.` };
  const last = inv[inv.length - 1];
  if (last.standing === 'good') return { tone: 'good', title: 'You are in good standing', body: last.has_good_child ? `${last.name} is past half-way and has a child contribution in good standing, so your ${TERMS.bonus.toLowerCase()} is secured.` : `${last.name} is past half-way. Your ${TERMS.bonus.toLowerCase()} is secured once a child contribution is in good standing.` };
  const n = weeksToGood(last.weeks_paid, last.duration_weeks);
  return { tone: 'building', title: 'Building towards good standing', body: `${last.name} needs ${n} more paid ${n === 1 ? 'week' : 'weeks'} to pass half-way.` };
}
