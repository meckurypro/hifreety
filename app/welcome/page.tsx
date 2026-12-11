// Public landing page. Visitors without a session see this at "/" (middleware rewrites "/" here);
// signed-in members still get the app at "/". No figures are written here: plan amounts live in the
// database and are shown inside the app, after sign-in.
import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import LandingFx from '@/components/landing/LandingFx';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal } from '@/lib/legal';
import { normalizeFlags } from '@/lib/features';
import '../landing.css';

export const metadata: Metadata = {
  title: 'Hifreety Empowerment · Weekly thrift, a payout fixed in advance',
  description: 'Choose a plan, fund your wallet by bank transfer, and your Weekly Thrift runs every Saturday. Hifreety Empowerment Foundation is an NGO.',
};
export const dynamic = 'force-dynamic';

const BARS = [22, 30, 38, 46, 55, 63, 72, 80, 88, 100];

const STEPS_SHORT: [string, string][] = [
  ['Activate', 'Complete your profile, then open your first contribution and pay your first weeks together.'],
  ['Thrift', 'Your Weekly Thrift is taken from your wallet every Saturday.'],
  ['Maturity', 'After the last week, your plan reaches maturity.'],
  ['Clear', 'Pay the Clearance Fee to unlock your Total Payout.'],
  ['Withdraw', 'Send your Total Payout to your bank account.'],
];

export default async function Welcome() {
  // Business details are filled in by admins. If they cannot be read, the page simply leaves them out.
  const supa = await userClient();
  const [{ data }, fl] = await Promise.all([supa.rpc('get_legal_info'), supa.rpc('get_feature_flags')]);
  const info = normalizeLegal(data);
  const open = normalizeFlags(fl.data).new_signups; // admins can close new sign-ups (Admin -> Features)
  const year = new Date().getFullYear();

  return <div className="lp">
    <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('lp-js')" }} />
    <LandingFx />

    <header className="lp-nav">
      <div className="lp-wrap">
        <a href="/" aria-label="Hifreety Empowerment"><img src="/logo.png" alt="Hifreety Empowerment" /></a>
        <nav className="lp-nav-r" aria-label="Account">
          <a className="in" href="/login">Sign in</a>
          {open && <a className="lp-btn dark sm" href="/login?mode=signup">Create account</a>}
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
              {open ? <a className="lp-btn dark" href="/login?mode=signup">Create account <ArrowRight size={18} /></a> : <span className="lp-closed">New sign-ups are closed right now.</span>}
              <a className="lp-link" href="/login">{open ? 'I already have an account' : 'Sign in'}</a>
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

      <section className="lp-how">
        <div className="lp-wrap">
          <div className="lp-how-l">
            <span className="lp-kick">How it works</span>
            <h2>Five steps. Nothing hidden.</h2>
            <p>Every plan’s amounts are fixed before you begin. <a href="/about">About us</a></p>
          </div>
          <ol className="lp-steps">
            {STEPS_SHORT.map(([t, d], i) => <li className="lp-step" key={t}>
              <span className="n">{String(i + 1).padStart(2, '0')}</span>
              <div><h3>{t}</h3><p>{d}</p></div>
            </li>)}
          </ol>
        </div>
      </section>

      <section className="lp-end">
        <div className="lp-wrap">
          <div className="lp-end-box" data-r>
            <h2>Ready when <em>you are.</em></h2>
            <div className="row">
              {open ? <a className="lp-btn dark" href="/login?mode=signup">Create account <ArrowRight size={18} /></a> : <span className="lp-closed">New sign-ups are closed right now.</span>}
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
            {(info.supportEmail || info.supportPhone) && <span>{[info.supportEmail, info.supportPhone, info.supportHours].filter(Boolean).join(' · ')}</span>}
          </div>
        </div>
        <nav className="lp-foot-l" aria-label="Legal">
          <a href="/about">About</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
        </nav>
      </div>
    </footer>
  </div>;
}
