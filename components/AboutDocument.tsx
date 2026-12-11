// components/AboutDocument.tsx
// Renders the About page. Used by the public /about page and the in-app screen. No hooks, no fetching.
import { buildAbout } from '@/lib/about';
import { EMPTY_LEGAL, type LegalInfo } from '@/lib/legal';

export default function AboutDocument({ info = EMPTY_LEGAL }: { info?: LegalInfo }) {
  const a = buildAbout(info);
  return <article className="legal">
    <h1 className="legal-title">{a.title}</h1>
    <p className="legal-lead">{a.lead}</p>
    {a.blocks.map(b => <section key={b.h} className="legal-sec">
      <h2>{b.h}</h2>
      {b.p.map((t, i) => <p key={i} className="legal-clause"><span>{t}</span></p>)}
    </section>)}
    {(info.address || info.supportEmail || info.supportPhone || info.rcNumber) && <section className="legal-sec">
      <h2>Contact</h2>
      {info.entity && <p className="legal-clause"><span>{info.entity}{info.rcNumber ? ` · RC ${info.rcNumber}` : ''}</span></p>}
      {info.address && <p className="legal-clause"><span>{info.address}</span></p>}
      {info.supportEmail && <p className="legal-clause"><span>{info.supportEmail}</span></p>}
      {info.supportPhone && <p className="legal-clause"><span>{info.supportPhone}{info.supportHours ? ` · ${info.supportHours}` : ''}</span></p>}
    </section>}
    <p className="fine legal-end"><a href="/terms">Terms &amp; Conditions</a> · <a href="/privacy">Privacy</a></p>
  </article>;
}
