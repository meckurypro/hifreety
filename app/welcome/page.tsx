// Public landing page. Visitors without a session see this at "/" (middleware rewrites "/" here);
// signed-in members still get the app at "/". No figures are written here: plan amounts live in the
// database and are shown inside the app, after sign-in.
import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import LandingFx from '@/components/landing/LandingFx';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal } from '@/lib/legal';
import { STEPS } from '@/lib/terms';
import '../landing.css';

export const metadata: Metadata = {
  title: 'Hifreety Empowerment · Weekly thrift, a payout fixed in advance',
  description: 'Choose a plan, fund your wallet by bank transfer, and your Weekly Thrift runs every Saturday. Hifreety invests in agriculture.',
};
export const dynamic = 'force-dynamic';

const STATEMENT = ['Hifreety', 'invests', 'in', 'agriculture.', 'Every', 'plan’s', 'amounts', 'are', 'fixed', 'before', 'you', 'begin,', 'so', 'you', 'always', 'know', 'what', 'you', 'are', 'working', 'towards.'];
const BARS = [22, 30, 38, 46, 55, 63, 72, 80, 88, 100];

export default async function Welcome() {
  // Business details are filled in by admins. If they cannot be read, the page simply leaves them out.
  const { data } = await (await userClient()).rpc('get_legal_info');
  const info = normalizeLegal(data);
  const year = new Date().getFullYear();

  return <div className="lp">
    <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('lp-js')" }} />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&display=swap" />
    <LandingFx />

    <header className="lp-nav">
      <div className="lp-wrap">
        <a href="/" aria-label="Hifreety Empowerment"><img src="/logo.png" alt="Hifreety Empowerment" /></a>
        <nav className="lp-nav-r" aria-label="Account">
          <a className="in" href="/login">Sign in</a>
          <a className="lp-btn dark sm" href="/login?mode=signup">Create account</a>
        </nav>
      </div>
    </header>

    <main>
      <section className="lp-hero">
        <svg className="lp-swoosh" viewBox="0 0 1000 520" aria-hidden="true">
          <defs><linearGradient id="lpg" x1="0" x2="1"><stop offset="0" stopColor="#d4a017" stopOpacity="0" /><stop offset=".45" stopColor="#d4a017" /><stop offset="1" stopColor="#ecc650" /></linearGradient></defs>
          <path d="M10 470 C 230 250, 560 130, 960 70" strokeWidth="3" />
          <path d="M60 500 C 300 320, 620 200, 990 150" strokeWidth="1.5" />
        </svg>
        <div className="lp-wrap">
          <div>
            <h1 data-r>Weekly thrift.<br />A payout <em>fixed in advance.</em></h1>
            <p className="lp-sub" data-r style={{ ['--d' as string]: '120ms' }}>Choose a plan, fund your wallet by bank transfer, and your Weekly Thrift is taken every Saturday.</p>
            <div className="lp-cta" data-r style={{ ['--d' as string]: '240ms' }}>
              <a className="lp-btn dark" href="/login?mode=signup">Create account <ArrowRight size={18} /></a>
              <a className="lp-link" href="/login">I already have an account</a>
            </div>
          </div>
          <div className="lp-card" aria-hidden="true" data-r style={{ ['--d' as string]: '200ms' }}>
            <div className="lp-card-top">
              <div><small>Weekly Thrift</small><b>Every Saturday</b></div>
              <span className="dot" />
            </div>
            <div className="lp-bars">
              {BARS.map((h, i) => <i key={i} className={`lp-bar${i === BARS.length - 1 ? ' last' : ''}`} style={{ ['--h' as string]: `${h}%`, ['--i' as string]: i }} />)}
            </div>
            <div className="lp-card-bot">
              <div><small>Plan</small><b>Fixed from day one</b></div>
              <p className="gold">Total Payout</p>
            </div>
          </div>
        </div>
        <span className="lp-cue" aria-hidden="true" />
      </section>

      <section className="lp-state">
        <div className="lp-wrap">
          <p className="lp-words" aria-label="Hifreety invests in agriculture. Every plan’s amounts are fixed before you begin, so you always know what you are working towards.">
            {STATEMENT.map((w, i) => <span key={i} className={`w${w === 'fixed' ? ' gl' : ''}`} aria-hidden="true">{w}{' '}</span>)}
          </p>
        </div>
      </section>

      <section className="lp-how">
        <div className="lp-wrap">
          <div className="lp-how-l">
            <span className="lp-kick">How it works</span>
            <h2>Five steps. Nothing hidden.</h2>
            <p>From opening a plan to the money in your bank.</p>
          </div>
          <ol className="lp-steps" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {STEPS.map(([t, d], i) => <li className="lp-step" key={t}>
              <span className="n">{String(i + 1).padStart(2, '0')}</span>
              <div><h3>{t}</h3><p>{d}</p></div>
            </li>)}
          </ol>
        </div>
      </section>

      <section className="lp-prod">
        <div className="lp-wrap">
          <div className="lp-head" data-r><span className="lp-kick" style={{ color: 'var(--gold-d)' }}>What you can join</span><h2>Two ways to put money to work.</h2></div>
          <div className="lp-prod-grid">
            <a className="lp-pc a" href="/login?mode=signup" data-r>
              <span className="arc" />
              <div><h3>Investment plans</h3><p>Pay a Weekly Thrift into a plan with a fixed Total Payout. You see every figure before you open one.</p></div>
              <span className="go">Get started <ArrowRight size={18} /></span>
            </a>
            <a className="lp-pc b" href="/login?mode=signup" data-r style={{ ['--d' as string]: '140ms' }}>
              <span className="arc" />
              <div><h3>Foodie</h3><p>Save monthly toward a foodstuff package, delivered in the month it is set for.</p></div>
              <span className="go">Get started <ArrowRight size={18} /></span>
            </a>
          </div>
        </div>
      </section>

      <section className="lp-sure">
        <div className="lp-wrap">
          <div className="lp-head" data-r><h2>Built so you can check it.</h2></div>
          <div className="lp-sure-grid">
            <div className="lp-sure-i" data-r><h3>Fixed before you start</h3><p>The figures on your plan are recorded when you open it. Later changes to a plan do not reach yours.</p></div>
            <div className="lp-sure-i" data-r style={{ ['--d' as string]: '100ms' }}><h3>Every naira has a reference</h3><p>Funding, Saturday deductions and payouts all appear in your Activity, each with a reference you can quote.</p></div>
            <div className="lp-sure-i" data-r><h3>Your own account number</h3><p>Fund your wallet by transfer to an account number made for you.</p><small>Your wallet is a record kept by Hifreety. It is not a bank account.</small></div>
            <div className="lp-sure-i" data-r style={{ ['--d' as string]: '100ms' }}><h3>Paid to your bank</h3><p>Payouts go to a bank account in your name, checked against your profile before it is saved.</p></div>
          </div>
        </div>
      </section>

      <section className="lp-end">
        <div className="lp-wrap">
          <div className="lp-end-box" data-r>
            <svg className="sw" viewBox="0 0 1000 300" aria-hidden="true"><path d="M0 260 C 260 90, 620 30, 1000 40" fill="none" stroke="#ecc650" strokeOpacity=".55" strokeWidth="2" /><path d="M0 290 C 300 150, 660 90, 1000 110" fill="none" stroke="#ecc650" strokeOpacity=".3" strokeWidth="1.2" /></svg>
            <h2>Ready when <em>you are.</em></h2>
            <div className="row">
              <a className="lp-btn gold" href="/login?mode=signup">Create account <ArrowRight size={18} /></a>
              <a className="lp-link" href="/login">Sign in</a>
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer className="lp-foot">
      <div className="lp-wrap">
        <div>
          <img src="/logo.png" alt="Hifreety Empowerment" />
          <div className="lp-foot-m">
            <span>© {year} {info.entity || 'Hifreety'}{info.rcNumber ? ` · RC ${info.rcNumber}` : ''}</span>
            {info.address && <span>{info.address}</span>}
            {(info.supportEmail || info.supportPhone) && <span>{[info.supportEmail, info.supportPhone].filter(Boolean).join(' · ')}</span>}
          </div>
        </div>
        <nav className="lp-foot-l" aria-label="Legal">
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
        </nav>
      </div>
    </footer>
  </div>;
}
