import type { PublicRules } from './rules';
// Hifreety vocabulary. One place, so every screen uses the same words.
//
//   Activation Fee  one-time registration fee that opens a contribution
//   Weekly Thrift   the weekly contribution, paid from the wallet; members add money any day, collected at system maintenance
//   Cash Bonus      fixed cash bonus added to the payout
//   Maturity        the plan has run its full term
//   Clearance Fee   paid once the contribution has reached maturity, to unlock the payout
//   Incentives      non-cash extras (never name the item: it is not fixed), only on plans that offer them
//   Total Payout    Weekly Thrift x weeks + Cash Bonus (always derived by the database)
//
// Labels live here. Figures never do: they always come from the database.
export const TERMS = {
  activation: 'Activation Fee',
  thrift: 'Weekly Thrift',
  bonus: 'Cash Bonus',
  maturity: 'Maturity',
  clearance: 'Clearance Fee',
  incentives: 'Incentives',
  total: 'Total Payout',
} as const;

// How collection is described everywhere. Members are never told to "pay every Saturday": they add money on any day, and
// the week's thrift is collected at system maintenance (run_weekly_savings_deductions, Saturday 12:00 am Lagos time).
export const MAINTENANCE = 'system maintenance (Saturday, 12:00 am)';
export const FUND_ANYTIME = `Add money to your wallet on any day of the week. At ${MAINTENANCE}, your ${TERMS.thrift} for that week is collected from your wallet.`;

// The condition on the Cash Bonus in everyday words. Shown wherever a plan's bonus or Total Payout is shown before a
// member commits. Same rule as slot_standing() / clear_savings_maturity(); update both together.
export const BONUS_RULE = 'The bonus depends on another contribution linked to yours: either your own next contribution, or that of a friend you invited. On the day you clear, that contribution must have paid more than half of its weeks and have no missed week outstanding.';

// Payout timing shown wherever a member clears a contribution or requests a withdrawal.
// Paystack moves money automatically, but the member's bank can take up to this long to show it.
export const PAYOUT_DAYS = 7;

export const PAYOUT_NOTICE = `After you clear your contribution, your money is expected to reach your bank account within ${PAYOUT_DAYS} working days. Payments are processed automatically through Paystack, but your bank may still take up to ${PAYOUT_DAYS} working days to show it.`;

export function buildSteps(r: PublicRules): [string, string][] {
  return [
    ['Activate', `Complete your profile, bank and next of kin, then open your first contribution by paying the ${TERMS.activation}. Pay your first ${r.activation_advance_weeks} weeks of ${TERMS.thrift} together within ${r.activation_window_hours} hours.`],
    ['Thrift', FUND_ANYTIME],
    ['Maturity', 'After the last week, your contribution reaches maturity.'],
    ['Clear', 'Pay the Clearance Fee to unlock your Total Payout. Before your first clearance, buy a Hifreety T-shirt or cap, once.'],
    ['Withdraw', `Request your Total Payout to your bank account. It is expected within ${PAYOUT_DAYS} working days.`],
  ];
}

export type PlanFigures = {
  weekly_amount_kobo: number;
  duration_weeks: number;
  fixed_maturity_amount_kobo: number;
  registration_fee_kobo: number;
  bonus_kobo: number;
  maturity_fee_kobo: number;
  incentive_title: string | null;
};

// Every figure of a plan as label/value rows, built from the stored values.
export function planRows(p: PlanFigures, naira: (kobo: number) => string): [string, string][] {
  const rows: [string, string][] = [
    [TERMS.activation, naira(p.registration_fee_kobo)],
    [TERMS.thrift, `${naira(p.weekly_amount_kobo)} × ${p.duration_weeks} weeks`],
    ['You save in total', naira(p.weekly_amount_kobo * p.duration_weeks)],
  ];
  if (p.bonus_kobo > 0) rows.push([TERMS.bonus, naira(p.bonus_kobo)]);
  rows.push([TERMS.clearance, naira(p.maturity_fee_kobo)]);
  if (p.incentive_title) rows.push([TERMS.incentives, p.incentive_title]);
  rows.push([TERMS.total, naira(p.fixed_maturity_amount_kobo)]);
  return rows;
}
