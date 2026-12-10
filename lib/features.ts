// lib/features.ts
// Feature toggles an admin can switch on or off (Admin -> Features). The live values are stored in the database
// (system_settings key 'feature_flags') and enforced there; this file only describes them for the screens.
// A missing value always means ON, so a failed lookup can never lock members out.

export type FeatureKey = 'new_signups' | 'new_investments' | 'foodie' | 'withdrawals';
export type FeatureFlags = Record<FeatureKey, boolean>;

export const ALL_ON: FeatureFlags = { new_signups: true, new_investments: true, foodie: true, withdrawals: true };

export const FEATURES: { key: FeatureKey; title: string; blurb: string; offNote: string }[] = [
  { key: 'new_signups', title: 'New sign-ups', blurb: 'People can create a new account.', offNote: 'Nobody can create a new account. Existing members can still sign in, and people who already signed up can still confirm their email.' },
  { key: 'new_investments', title: 'New contributions', blurb: 'Members can start a new contribution.', offNote: 'Members cannot start a new contribution. Contributions already running keep being collected every Saturday.' },
  { key: 'foodie', title: 'Foodie enrolment', blurb: 'Members can join a Foodie package.', offNote: 'Members cannot join a Foodie package. Members already enrolled keep saving, paying and being collected as normal.' },
  { key: 'withdrawals', title: 'New withdrawal requests', blurb: 'Members can request a withdrawal.', offNote: 'Members cannot submit a new withdrawal request. Requests already made are still processed, and members can still cancel them.' },
];

export const PAUSED_MESSAGE: Record<Exclude<FeatureKey, 'new_signups'>, string> = {
  new_investments: 'New contributions are paused right now. Please try again later.',
  foodie: 'Joining Foodie is paused right now. Please try again later.',
  withdrawals: 'New withdrawal requests are paused right now. Please try again later.',
};

export function normalizeFlags(raw: unknown): FeatureFlags {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const f = { ...ALL_ON };
  (Object.keys(f) as FeatureKey[]).forEach(k => { if (o[k] === false) f[k] = false; });
  return f;
}
