// Forecast of the next weekly collection (system maintenance). Mirrors run_weekly_savings_deductions() (SQL 21):
// contributions due in the same run are charged oldest first, each in full or not at all. As soon as one
// cannot be covered in full, it and every newer contribution are left uncollected and go into default.
export interface ForecastSlot { name: string; status: string; next_due_at: string | null; weekly_amount_kobo: number; created_at: string }
export interface Forecast { dueAt: string; total: number; shortfall: number; count: number; willDefault: string[] }

export function forecastNextDeduction(slots: ForecastSlot[], balance: number): Forecast | null {
  const active = slots.filter(s => s.status === 'active' && s.next_due_at);
  if (!active.length) return null;
  const first = Math.min(...active.map(s => new Date(s.next_due_at!).getTime()));
  const group = active
    .filter(s => new Date(s.next_due_at!).getTime() <= first + 36 * 3600_000) // same weekly run (tolerates drift)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const total = group.reduce((a, s) => a + s.weekly_amount_kobo, 0);
  let left = balance; let stopped = false; const willDefault: string[] = [];
  for (const s of group) {
    if (!stopped && left >= s.weekly_amount_kobo) left -= s.weekly_amount_kobo;
    else { stopped = true; willDefault.push(s.name); }
  }
  return { dueAt: new Date(first).toISOString(), total, shortfall: Math.max(0, total - balance), count: group.length, willDefault };
}
