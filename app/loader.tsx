// Branded loading state: the Hifreety app icon (same artwork as the favicon) with a soft pulse
// and a lime/gold ring turning around it. Used for first load and route changes.
export default function Loader({ label = 'Loading' }: { label?: string }) {
  return <div className="loader" role="status" aria-live="polite" aria-label={label}>
    <div className="loader-mark">
      <span className="loader-ring" aria-hidden="true" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.png" alt="" width={96} height={96} />
    </div>
    <p>{label}…</p>
  </div>;
}
