import { AlertCircle } from 'lucide-react';
import type { Forecast } from '@/lib/forecast';
import { TERMS } from '@/lib/terms';

/** Warns when the wallet cannot yet cover this week's collection. Renders nothing when covered. */
export default function ShortfallBanner({ f, balance, naira, weekday, onFund }: {
  f: Forecast | null; balance: number; naira: (kobo: number) => string; weekday: (iso: string) => string; onFund: () => void;
}) {
  if (!f || f.shortfall <= 0) return null;
  const day = weekday(f.dueAt);
  return <div className="shortfall" role="alert">
    <AlertCircle size={26} aria-hidden="true" />
    <div className="grow"><b>Add {naira(f.shortfall)} before {day}</b>
      <p>You can add it on any day. System maintenance is {day}, 12:00 am, when {naira(f.total)} is collected for {f.count === 1 ? '1 contribution' : `${f.count} contributions`}. Your wallet has {naira(balance)}.
        {f.willDefault.length > 0 && <> If it is not enough by then, {f.willDefault.join(', ')} will go into default, and you pay double to continue.</>}</p></div>
    <button className="btn ok" onClick={onFund}>Add money</button>
  </div>;
}
