// Renders the Terms & Conditions. Used by the public /terms page and the in-app screen.
// No hooks and no data fetching: pass `plans` to also show every published plan's live figures.
import { SECTIONS, SUMMARY, TERMS_EFFECTIVE, TERMS_VERSION, LEGAL } from '@/lib/legal';
import { TERMS, planRows, type PlanFigures } from '@/lib/terms';

type Plan = PlanFigures & { id: string; name: string; default_clearance_multiplier: number };

export default function TermsDocument({ plans, naira }: { plans?: Plan[]; naira?: (kobo: number) => string }) {
  const showPlans = !!plans?.length && !!naira;
  return <article className="legal">
    <h1 className="legal-title">Terms &amp; Conditions</h1>
    <p className="fine legal-meta">{LEGAL.entity || LEGAL.brand} · Effective {TERMS_EFFECTIVE} · Version {TERMS_VERSION}</p>

    <div className="card legal-short">
      <b>The short version</b>
      <ul>{SUMMARY.map((s, i) => <li key={i}>{s}</li>)}</ul>
      <small className="fine">This summary helps you understand the rules. The full Terms below are what apply.</small>
    </div>

    {showPlans && <div className="card legal-plans">
      <b>Current plans</b>
      <small className="fine">These figures are read live from our system. A plan you have already started keeps the figures it started with.</small>
      {plans!.map(p => <div className="legal-plan" key={p.id}>
        <b>{p.name}</b>
        {planRows(p, naira!).map(([a, c]) => <div className="meta" key={a}><span>{a}</span><b>{c}</b></div>)}
        <div className="meta"><span>Default clearance</span><b>{p.default_clearance_multiplier}× {TERMS.thrift}</b></div>
      </div>)}
    </div>}

    <nav className="legal-toc" aria-label="Sections">
      {SECTIONS.map(s => <a key={s.id} href={`#${s.id}`}>{s.title}</a>)}
    </nav>

    {SECTIONS.map((s, si) => <section key={s.id} id={s.id} className="legal-sec">
      <h2>{s.title}</h2>
      {s.clauses.map((c, ci) => <p key={ci} className="legal-clause"><span className="legal-n">{si + 1}.{ci + 1}</span><span>{c.h && <b>{c.h} </b>}{c.t}</span></p>)}
    </section>)}

    {(LEGAL.address || LEGAL.supportEmail || LEGAL.supportPhone || LEGAL.rcNumber) && <section className="legal-sec">
      <h2>Contact</h2>
      {LEGAL.entity && <p className="legal-clause"><span>{LEGAL.entity}{LEGAL.rcNumber ? ` · RC ${LEGAL.rcNumber}` : ''}</span></p>}
      {LEGAL.address && <p className="legal-clause"><span>{LEGAL.address}</span></p>}
      {LEGAL.supportEmail && <p className="legal-clause"><span>{LEGAL.supportEmail}</span></p>}
      {LEGAL.supportPhone && <p className="legal-clause"><span>{LEGAL.supportPhone}</span></p>}
    </section>}

    <p className="fine legal-end">By creating an account or starting an investment, you confirm that you have read, understood and accepted these Terms.</p>
  </article>;
}
