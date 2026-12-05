// components/foodie/EnrollmentCard.tsx
'use client';
import { AlertCircle, CheckCircle2, Clock, PackageCheck, Truck } from 'lucide-react';
import { FOOD_ICONS } from './FoodIcons';
import {
  type FoodieEnrollment, naira, monthLong, monthShort, addMonths, dueAt, lagosDay, lagosDayLong, owingMonths,
} from './foodie-utils';

const STATUS: Record<FoodieEnrollment['status'], [string, string]> = {
  active: ['Saving', 'active'], completed: ['All paid', 'cleared'], delivered: ['Delivered', 'paid'], cancelled: ['Cancelled', 'cancelled'],
};

/** One enrolment: progress, a month-by-month timeline, what is next, and what is owing. */
export default function EnrollmentCard({ e, index, deliveryMonth, balance, onPayMissed, onFund }: {
  e: FoodieEnrollment; index: number; deliveryMonth: string | null; balance: number; onPayMissed: (e: FoodieEnrollment) => void; onFund: () => void;
}) {
  const Icon = FOOD_ICONS[index % FOOD_ICONS.length];
  const owing = owingMonths(e);
  const saved = e.months_paid * e.monthly_amount_kobo;
  const left = (e.months - e.months_paid) * e.monthly_amount_kobo;
  const pct = Math.round((e.months_paid / e.months) * 100);
  const [label, cls] = STATUS[e.status];
  const next = e.next_due_at ? new Date(e.next_due_at) : null;
  const soon = next && next.getTime() - Date.now() < 14 * 86400000;
  const needs = (owing + (next ? 1 : 0)) * e.monthly_amount_kobo;
  const short = e.status === 'active' && soon && balance < e.monthly_amount_kobo;
  const started = Date.now() >= dueAt(e.start_month, e.debit_day, 0).getTime();

  return <article className={`card fd-mine ${cls}`} key={e.id}>
    <div className="fd-pkg-head">
      <span className="fd-badge"><Icon size={26} aria-hidden="true" /></span>
      <div className="grow"><h3>{e.package_name}</h3><small>{naira(e.monthly_amount_kobo)} a month · {e.months} months</small></div>
      <span className={`status ${cls}`}>{label}</span>
    </div>

    <div className="fd-progress" role="progressbar" aria-valuemin={0} aria-valuemax={e.months} aria-valuenow={e.months_paid} aria-label={`${e.months_paid} of ${e.months} months paid`}>
      <div className="progress"><i style={{ width: `${pct}%` }} /></div>
      <div className="fd-prog-row"><b>{e.months_paid} of {e.months} months paid</b><span>{naira(saved)} saved</span></div>
    </div>

    <ol className="fd-timeline" aria-label="Months">
      {Array.from({ length: e.months }, (_, k) => {
        const paid = k < e.months_paid;
        const missed = !paid && k < e.months_paid + owing;
        return <li key={k} className={paid ? 'paid' : missed ? 'owing' : ''} title={paid ? 'Paid' : missed ? 'Missed: not yet paid' : 'Coming up'}>
          <span aria-hidden="true">{paid ? <CheckCircle2 size={16} /> : missed ? <AlertCircle size={16} /> : <Clock size={14} />}</span>
          <small>{monthShort(addMonths(e.start_month, k))}</small>
        </li>;
      })}
    </ol>

    {owing > 0 && e.status === 'active' && <div className="fd-owing" role="alert">
      <AlertCircle size={22} aria-hidden="true" />
      <div className="grow"><b>{owing} missed month{owing === 1 ? '' : 's'}</b><small>Your wallet was short on the debit date. Pay {naira(owing * e.monthly_amount_kobo)} to catch up. No penalty. Foodstuff is only released once every month is paid.</small></div>
      <button className="btn ok" onClick={() => onPayMissed(e)}>Pay now</button>
    </div>}

    {short && <div className="fd-owing soft" role="status">
      <Clock size={22} aria-hidden="true" />
      <div className="grow"><b>Fund your wallet</b><small>{naira(e.monthly_amount_kobo)} is taken on {next && lagosDayLong(next)}. Your wallet has {naira(balance)}{needs > balance ? `, and you will need ${naira(needs)} to cover everything due` : ''}.</small></div>
      <button className="btn ghost" onClick={onFund}>Fund</button>
    </div>}

    <dl className="fd-facts">
      {e.status === 'active' && <div><dt><Clock size={18} aria-hidden="true" /> {started ? 'Next debit' : 'First debit'}</dt><dd>{next ? `${naira(e.monthly_amount_kobo)} on ${lagosDay(next)}` : 'All debit dates have passed'}</dd></div>}
      <div><dt>Still to pay</dt><dd>{naira(left)}</dd></div>
      <div><dt><Truck size={18} aria-hidden="true" /> Foodstuff distributed</dt><dd>{deliveryMonth ? monthLong(deliveryMonth) : 'To be announced'}</dd></div>
    </dl>

    {e.status === 'completed' && <div className="fd-state ok"><PackageCheck size={20} aria-hidden="true" /> Every month is paid. Your foodstuff will be distributed in {deliveryMonth ? monthLong(deliveryMonth) : 'the delivery month'}.</div>}
    {e.status === 'delivered' && <div className="fd-state ok"><PackageCheck size={20} aria-hidden="true" /> Delivered{e.delivered_at ? ` on ${lagosDay(e.delivered_at)}` : ''}.{e.delivery_note ? ` ${e.delivery_note}` : ''}</div>}
  </article>;
}
