// components/foodie/PackageCard.tsx
'use client';
import { CalendarDays, CheckCircle2, Lock, ShoppingBasket, Truck, Wallet, ArrowRight } from 'lucide-react';
import { FOOD_ICONS } from './FoodIcons';
import {
  type FoodiePackage, naira, monthLong, monthYearShort, lastSavingMonth, enrolmentOpen, enrolmentCloses, joinsLate, dueAt, startsIn, lagosDay, ordinal,
} from './foodie-utils';

export default function PackageCard({ pkg, index, joined, onJoin }: {
  pkg: FoodiePackage; index: number; joined: boolean; onJoin: (p: FoodiePackage) => void;
}) {
  const Icon = FOOD_ICONS[index % FOOD_ICONS.length];
  const open = enrolmentOpen(pkg);
  const total = pkg.monthly_amount_kobo * pkg.months;
  const hint = startsIn(pkg); const late = joinsLate(pkg);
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
      <div><dt><Wallet size={18} aria-hidden="true" /> Registration fee</dt><dd>{pkg.registration_fee_kobo > 0 ? `${naira(pkg.registration_fee_kobo)} once` : 'None'}</dd></div>
      <div><dt><ShoppingBasket size={18} aria-hidden="true" /> Monthly debit</dt><dd>{ordinal(pkg.debit_day)} of each month, from your wallet</dd></div>
    </dl>
    {pkg.foodstuff_details && <p className="fd-items">{pkg.foodstuff_details}</p>}
    {joined
      ? <div className="fd-state ok"><CheckCircle2 size={20} aria-hidden="true" /> You are in this package</div>
      : open
        ? <>{late ? <small className="fd-hint">Saving started in {monthLong(pkg.start_month)}. You can still join.</small> : hint && <small className="fd-hint">{hint}. Join before {lagosDay(enrolmentCloses(pkg))}.</small>}
            <button className="btn ok wide" onClick={() => onJoin(pkg)}>Join this package <ArrowRight size={18} /></button></>
        : <div className="fd-state"><Lock size={18} aria-hidden="true" /> Enrolment closed. Saving began on {lagosDay(dueAt(pkg.start_month, pkg.debit_day, 0))}</div>}
  </article>;
}
