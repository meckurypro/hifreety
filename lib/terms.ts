// Hifreety vocabulary. One place, so every screen uses the same words.
//
//   Activation Fee  one-time registration fee that opens an investment
//   Weekly Thrift   the weekly contribution, debited every Saturday
//   Cash Bonus      fixed cash bonus added to the payout
//   Due             the plan has run its full term (maturity)
//   Clearance Fee   paid once the investment is due, to unlock the payout
//   Incentives      non-cash extras (foodstuff/produce), only on plans that offer them
//   Total Payout    Weekly Thrift x weeks + Cash Bonus (always derived by the database)
//
// Labels live here. Figures never do: they always come from the database.
export const TERMS = {
  activation: 'Activation Fee',
  thrift: 'Weekly Thrift',
  bonus: 'Cash Bonus',
  due: 'Due',
  clearance: 'Clearance Fee',
  incentives: 'Incentives',
  total: 'Total Payout',
} as const;

// Payout timing shown wherever a member clears an investment or requests a withdrawal.
// Paystack moves money automatically, but the member's bank can take up to this long to show it.
export const PAYOUT_DAYS = 7;

// Wallet inactivity: a wallet with no funding and no payment (manual or automatic) for this many days
// has its balance cleared. The database job reads `system_settings.wallet_inactivity_days` (default 90);
// this constant is the wording the app and the Terms show. Keep both the same.
export const WALLET_INACTIVITY_DAYS = 90;
export const PAYOUT_NOTICE = `After you clear your investment, your money is expected to reach your bank account within ${PAYOUT_DAYS} working days. Payments are processed automatically through Paystack, but your bank may still take up to ${PAYOUT_DAYS} working days to show it.`;

export const STEPS: [string, string][] = [
  ['Activate', 'Pay the one-time Activation Fee to open your investment.'],
  ['Thrift', 'Your Weekly Thrift is debited from your wallet every Saturday.'],
  ['Due', 'After the last week, your investment is due.'],
  ['Clear', 'Pay the Clearance Fee to unlock your Total Payout.'],
  ['Withdraw', `Request your Total Payout to your bank account. It is expected within ${PAYOUT_DAYS} working days.`],
];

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
  ];
  if (p.bonus_kobo > 0) rows.push([TERMS.bonus, naira(p.bonus_kobo)]);
  rows.push([TERMS.clearance, naira(p.maturity_fee_kobo)]);
  if (p.incentive_title) rows.push([TERMS.incentives, p.incentive_title]);
  rows.push([TERMS.total, naira(p.fixed_maturity_amount_kobo)]);
  return rows;
}
