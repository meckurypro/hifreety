// Renders the Terms & Conditions. Used by the public /terms page and the in-app screen.
// No hooks and no data fetching: pass `plans` to also show every published plan's live figures.
import { buildSections, buildSummary, TERMS_EFFECTIVE, TERMS_VERSION, BRAND, EMPTY_LEGAL, type LegalInfo } from '@/lib/legal';
import { DEFAULT_RULES, type PublicRules } from '@/lib/rules';
import { TERMS, planRows, type PlanFigures } from '@/lib/terms';

type Plan = PlanFigures & { id: string; name: string; default_clearance_multiplier: number };

export default function TermsDocument({ plans, naira, info = EMPTY_LEGAL, rules = DEFAULT_RULES }: { plans?: Plan[]; naira?: (kobo: number) => string; info?: LegalInfo; rules?: PublicRules }) {
  const SECTIONS = buildSections(info, rules);
  const SUMMARY = buildSummary(rules);
  const showPlans = !!plans?.length && !!naira;
  return <article className="legal">
    <h1 className="legal-title">Terms &amp; Conditions</h1>
    <p className="fine legal-meta">{BRAND} · Effective {TERMS_EFFECTIVE} · Version {TERMS_VERSION}</p>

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

    {(info.address || info.supportEmail || info.supportPhone || info.rcNumber) && <section className="legal-sec">
      <h2>Contact</h2>
      {info.entity && <p className="legal-clause"><span>{info.entity}{info.rcNumber ? ` · RC ${info.rcNumber}` : ''}</span></p>}
      {info.address && <p className="legal-clause"><span>{info.address}</span></p>}
      {info.supportEmail && <p className="legal-clause"><span>{info.supportEmail}</span></p>}
      {info.supportPhone && <p className="legal-clause"><span>{info.supportPhone}{info.supportHours ? ` · ${info.supportHours}` : ''}</span></p>}
    </section>}

    <p className="fine legal-end">By creating an account or starting a contribution, you confirm that you have read, understood and accepted these Terms.</p>
  </article>;
}
