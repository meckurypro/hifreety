import { AlertCircle } from 'lucide-react';
import type { Forecast } from '@/lib/forecast';
import { TERMS } from '@/lib/terms';

/** Warns before Saturday when the wallet cannot cover the next deduction. Renders nothing when covered. */
export default function ShortfallBanner({ f, balance, naira, weekday, onFund }: {
  f: Forecast | null; balance: number; naira: (kobo: number) => string; weekday: (iso: string) => string; onFund: () => void;
}) {
  if (!f || f.shortfall <= 0) return null;
  const day = weekday(f.dueAt);
  return <div className="shortfall" role="alert">
    <AlertCircle size={26} aria-hidden="true" />
    <div className="grow"><b>You’re {naira(f.shortfall)} short for {day}</b>
      <p>On {day} we take {naira(f.total)} ({TERMS.thrift}, {f.count === 1 ? '1 contribution' : `${f.count} contributions`}). Your wallet has {naira(balance)}.
        {f.willDefault.length > 0 && <> Without funding, {f.willDefault.join(', ')} would go into default.</>}</p></div>
    <button className="btn ok" onClick={onFund}>Fund now</button>
  </div>;
}
