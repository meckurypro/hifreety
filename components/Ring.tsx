/** Weeks paid, as a ring that fills up. The words beside it say the same thing, so it is hidden from screen readers. */
export default function Ring({ paid, of, size = 68 }: { paid: number; of: number; size?: number }) {
  const r = 29; const c = 2 * Math.PI * r;
  return <svg className="ring-p" width={size} height={size} viewBox="0 0 68 68" aria-hidden="true">
    <circle cx="34" cy="34" r={r} className="ring-bg" /><circle cx="34" cy="34" r={r} className="ring-fg" strokeDasharray={`${c * Math.min(1, of ? paid / of : 0)} ${c}`} transform="rotate(-90 34 34)" />
    <text x="34" y="40.5" textAnchor="middle">{paid}</text>
  </svg>;
}
