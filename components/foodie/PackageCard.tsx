// components/foodie/PackageCard.tsx
// Shows one live Foodie package. Packages are chosen for a paid slot (see FoodiePage), so there is no "join" button here.
'use client';
import { CalendarDays, Landmark, Truck, Wallet } from 'lucide-react';
import { FOOD_ICONS } from './FoodIcons';
import { type FoodiePackage, naira, monthLong, monthYearShort, lastSavingMonth, joinsLate, enrolmentOpen, enrolmentCloses, lagosDay } from './foodie-utils';

export default function PackageCard({ pkg, index, slotFeeKobo }: { pkg: FoodiePackage; index: number; slotFeeKobo: number | null }) {
  const Icon = FOOD_ICONS[index % FOOD_ICONS.length];
  const total = pkg.monthly_amount_kobo * pkg.months;
  const open = enrolmentOpen(pkg); const late = joinsLate(pkg);
  return <article className="card fd-pkg" key={pkg.id}>
    <div className="fd-pkg-head">
      <span className="fd-badge"><Icon size={26} aria-hidden="true" /></span>
      <div className="grow"><h3>{pkg.name}</h3>{pkg.description && <small>{pkg.description}</small>}</div>
    </div>
    <div className="fd-price"><b>{naira(pkg.monthly_amount_kobo)}</b><span>a month for {pkg.months} month{pkg.months === 1 ? '' : 's'}</span></div>
    <p className="fd-total">You save <b>{naira(total)}</b> in total</p>
    <dl className="fd-facts">
      <div><dt><CalendarDays size={18} aria-hidden="true" /> Saving period</dt><dd>{monthYearShort(pkg.start_month)} to {monthYearShort(lastSavingMonth(pkg))}</dd></div>
      <div><dt><Truck size={18} aria-hidden="true" /> Foodstuff distributed</dt><dd>{monthLong(pkg.delivery_month)}</dd></div>
      <div><dt><Wallet size={18} aria-hidden="true" /> Slot registration</dt><dd>{slotFeeKobo === null ? '' : slotFeeKobo > 0 ? `${naira(slotFeeKobo)} once per slot` : 'None'}</dd></div>
      <div><dt><Landmark size={18} aria-hidden="true" /> How you pay</dt><dd>Bank transfer, then upload your receipt</dd></div>
    </dl>
    {pkg.foodstuff_details && <p className="fd-items">{pkg.foodstuff_details}</p>}
    {open
      ? late && <small className="fd-hint">Saving started in {monthLong(pkg.start_month)}. You can still join until {lagosDay(enrolmentCloses(pkg))} and pay the earlier months.</small>
      : <small className="fd-hint">Enrolment for this package has closed.</small>}
  </article>;
}
