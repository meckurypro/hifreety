'use client';
import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Mail } from 'lucide-react';
import { markSigninVisited } from '@/lib/backStack';
import { createClient } from '@/lib/supabase/client';
import { normalizePhone } from '@/lib/phone';
import { markFullLogin } from '@/lib/security';
import { TERMS_VERSION } from '@/lib/legal';
import { normalizeFlags } from '@/lib/features';
import { startGoogle } from '@/lib/google';
import GoogleButton from '@/components/GoogleButton';

const LINK_ERRORS: Record<string, string> = {
  cancelled: 'Google sign-in was cancelled. You can try again.',
  google: 'We could not sign you in with Google. Please try again, or use your email.',
  signup: 'We could not create an account. New sign-ups may be closed right now. If you already have an account, sign in the way you did before.',
};

/** Google is the main way in. Email (or phone) and password sit behind one tap, for members who prefer them. */
export default function LoginForm({ google }: { google: boolean }) {
  const [byEmail, setByEmail] = useState(!google); // is the email and password form open?
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [ref, setRef] = useState('');
  const [hasCode, setHasCode] = useState(false); const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false); const [show2, setShow2] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [sentTo, setSentTo] = useState('');      // when set, show the "check your email" page
  const [wait, setWait] = useState(0);           // resend cooldown (seconds)
  const [resent, setResent] = useState(false);
  const [resetSent, setResetSent] = useState(false); // "check your email" for password reset
  const [signupsOpen, setSignupsOpen] = useState(true); // admins can close new sign-ups (Admin -> Features)

  useEffect(() => {
    markSigninVisited();
    const sp = new URLSearchParams(window.location.search);
    const e = sp.get('error'); if (e) setErr(LINK_ERRORS[e] ?? 'That link has expired or was already used. Please request a new one.');
    const r = (sp.get('ref') || '').trim().toUpperCase();
    if (/^[A-Z0-9]{4,12}$/.test(r)) { setRef(r); setHasCode(true); setMode('up'); } // opened from a referral link
    else if (sp.get('mode') === 'signup') setMode('up'); // opened from the landing page's Create account button
  }, []);
  useEffect(() => { createClient().rpc('get_feature_flags').then(({ data, error }) => { if (!error) setSignupsOpen(normalizeFlags(data).new_signups); }); }, []);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const redirectTo = () => `${window.location.origin}/auth/callback`;

  async function withGoogle() {
    if (busy) return; setErr(''); setBusy(true);
    try {
      const { error } = await startGoogle(createClient(), { ref: ref.trim() || undefined });
      if (error) { setErr(LINK_ERRORS.google); setBusy(false); } // otherwise the browser is already on its way to Google
    } catch { setErr('Network problem. Please check your connection and try again.'); setBusy(false); }
  }
  // Coming back from Google with the Back button restores this page as it was left: make the buttons work again.
  useEffect(() => { const back = (ev: PageTransitionEvent) => { if (ev.persisted) setBusy(false); }; window.addEventListener('pageshow', back); return () => window.removeEventListener('pageshow', back); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (busy) return;
    setErr('');
    const mail = email.trim();
    if (mode === 'in' && (!mail || !password)) return setErr('Please enter your email or phone number, and your password.');
    if (mode === 'reset') {
      if (!/^\S+@\S+\.\S+$/.test(mail)) return setErr('Please enter the email address you used to sign up.');
      setBusy(true);
      try {
        const { error } = await createClient().auth.resetPasswordForEmail(mail, { redirectTo: `${window.location.origin}/auth/callback?next=/reset-password` });
        if (error && error.code === 'over_email_send_rate_limit') return setErr('Too many requests. Please wait a few minutes and try again.');
        // Same screen whether or not the email has an account (does not reveal who is registered).
        setSentTo(mail); setResetSent(true); setWait(60);
      } catch { setErr('Network problem. Please check your connection and try again.'); }
      finally { setBusy(false); }
      return;
    }
    if (mode === 'up') {
      if (!signupsOpen) return;
      if (name.trim().length < 2) return setErr('Please enter your full name.');
      if (!normalizePhone(phone)) return setErr('Please enter a valid phone number, for example 08012345678.');
      if (!/^\S+@\S+\.\S+$/.test(mail)) return setErr('Please enter your email address, for example name@gmail.com.');
      if (password.length < 8) return setErr('Your password must be at least 8 characters.');
      if (confirm !== password) return setErr('The two passwords do not match. Please type them again.');
      if (!agree) return setErr('Please tick the box to agree to the Terms and Conditions and the Privacy Policy.');
    }
    setBusy(true);
    const supabase = createClient();
    try {
      if (mode === 'in' && !mail.includes('@')) {
        // Phone number sign-in is resolved on the server.
        const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: mail, password }) });
        if (r.ok) { markFullLogin(); window.location.replace('/'); return; }
        if (r.status === 429) return setErr('Too many attempts. Please wait a few minutes and try again.');
        if (r.status === 403) return setErr('Please confirm your email first. We sent a link to the address you signed up with.');
        return setErr('The phone number or password is not correct. Please check and try again.');
      }
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (error) {
          if (error.code === 'email_not_confirmed') { setSentTo(mail); setResent(false); return; }
          return setErr('The email or password is not correct. Please check and try again.');
        }
        markFullLogin();
        window.location.replace('/');
      } else {
        const taken = await supabase.rpc('phone_in_use', { p_phone: phone });
        if (taken.data === true) return setErr('We could not use that phone number. If you already have an account, please sign in.');
        const code = ref.trim().toUpperCase();
        if (code) {
          const v = await supabase.rpc('referral_code_valid', { p_code: code });
          if (v.data !== true) return setErr('That invite code is not valid. Check it, or clear the field to continue without one.');
        }
        const { data, error } = await supabase.auth.signUp({
          email: mail, password,
          options: { emailRedirectTo: redirectTo(), data: { full_name: name.trim(), phone: normalizePhone(phone), terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString(), ...(code ? { referral_code: code } : {}) } },
        });
        if (error) {
          if (/database error/i.test(error.message)) {
            // The database refuses sign-ups while an admin has them closed; tell that apart from a phone number already in use.
            const fl = await supabase.rpc('get_feature_flags');
            if (!fl.error && !normalizeFlags(fl.data).new_signups) { setSignupsOpen(false); return; }
            return setErr('We could not use that phone number. If you already have an account, please sign in.');
          }
          return setErr('We could not create your account. Please check your details and try again.');
        }
        if (data.session) { markFullLogin(); window.location.replace('/'); return; }
        // Same screen whether or not the email already exists (does not reveal who has an account).
        setSentTo(mail); setResent(false); setWait(60);
      }
    } catch { setErr('Network problem. Please check your connection and try again.'); }
    finally { setBusy(false); }
  }

  async function resend() {
    if (wait > 0 || busy) return;
    setBusy(true); setErr('');
    try {
      const sb = createClient();
      const { error } = resetSent
        ? await sb.auth.resetPasswordForEmail(sentTo, { redirectTo: `${window.location.origin}/auth/callback?next=/reset-password` })
        : await sb.auth.resend({ type: 'signup', email: sentTo, options: { emailRedirectTo: redirectTo() } });
      if (error) setErr('We could not send the email just now. Please wait a minute and try again.');
      else { setResent(true); setWait(60); }
    } catch { setErr('Network problem. Please try again.'); }
    finally { setBusy(false); }
  }

  if (sentTo) return <div className="auth">
    <div className="card auth-card verify" role="status" aria-live="polite">
      <div className="verify-icon"><Mail size={44} /></div>
      <h1 className="verify-title">Check your email</h1>
      <p className="verify-lead">{resetSent ? 'If this email has an account, we sent a password reset link to' : 'We sent a message to'}</p>
      <p className="verify-email">{sentTo}</p>
      <ol className="verify-steps">
        <li><b>1</b><span>Open your email app (Gmail, Yahoo, Outlook…)</span></li>
        <li><b>2</b><span>Open the message from <strong>Hifreety</strong></span></li>
        <li><b>3</b><span>{resetSent ? <>Tap the <strong>reset password</strong> link, then choose a new password</> : <>Tap the <strong>confirm</strong> button or link inside</>}</span></li>
      </ol>
      <p className="verify-tip"><strong>Can’t find it?</strong> Look in your <strong>Spam</strong> or <strong>Junk</strong> folder. It can take a few minutes to arrive.</p>
      {resent && <p className="auth-ok">We sent it again. Please check your email.</p>}
      {err && <p className="auth-err" role="alert"><AlertCircle size={18} /> {err}</p>}
      <button className="btn ghost wide" onClick={resend} disabled={wait > 0 || busy}>{wait > 0 ? `Send the email again (${wait}s)` : 'Send the email again'}</button>
      <button className="btn ok wide" onClick={() => { setSentTo(''); setResetSent(false); setMode('in'); setPassword(''); setErr(''); }}><ArrowLeft size={18} /> {resetSent ? 'Back to sign in' : 'I have confirmed, go to sign in'}</button>
    </div>
  </div>;

  if (mode === 'up' && !signupsOpen) return <div className="auth">
    <div className="card auth-card" role="status" aria-live="polite">
      <a href="/" className="auth-logo-link" aria-label="Hifreety Empowerment, go to the home page"><img src="/logo.png" alt="" className="auth-logo" /></a>
      <h2>Sign-ups are closed right now</h2>
      <p className="fine reset-lead">We are not opening new accounts at the moment. Please check back soon. If you already have an account, you can sign in.</p>
      <button className="btn ok wide" onClick={() => { setMode('in'); setErr(''); }}>Sign in</button>
    </div>
  </div>;

  return <div className="auth">
    <form className="card auth-card" onSubmit={submit} noValidate>
      <a href="/" className="auth-logo-link" aria-label="Hifreety Empowerment, go to the home page"><img src="/logo.png" alt="" className="auth-logo" /></a>
      <h2>{mode === 'in' ? 'Welcome back' : mode === 'up' ? 'Create your account' : 'Reset your password'}</h2>
      {mode !== 'reset' && !byEmail && <p className="fine reset-lead">{mode === 'in' ? 'Sign in to your Hifreety account.' : ref ? 'You were invited by a friend. Their code is added for you.' : 'It takes less than a minute.'}</p>}
      {mode !== 'reset' && google && <div className="auth-google">
        <GoogleButton onClick={withGoogle} disabled={busy} />
        <p className="auth-consent">By continuing with Google you agree to our <a href="/terms" target="_blank" rel="noopener">Terms and Conditions</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>
        <div className="auth-or"><span>or</span></div>
        {!byEmail && <button type="button" className="btn soft wide" onClick={() => { setByEmail(true); setErr(''); }}><Mail size={20} aria-hidden="true" /> {mode === 'in' ? 'Use email or phone number' : 'Sign up with email'}</button>}
      </div>}
      {(byEmail || mode === 'reset') && <>
      {mode === 'up' && <p className="fine reset-lead">We will email you a link to confirm your account.</p>}
      {mode === 'reset' && <p className="fine reset-lead">Enter the email you signed up with. We will send you a link to choose a new password.</p>}
      {mode === 'up' && <><label htmlFor="n">Full name</label><input id="n" className="field" autoComplete="name" value={name} maxLength={120} onChange={e => setName(e.target.value)} />
        <label htmlFor="p">Phone number</label><input id="p" className="field" autoComplete="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} />
</>}
      <label htmlFor="e">{mode === 'in' ? 'Email or phone number' : 'Email'}</label><input id="e" className="field" type={mode === 'in' ? 'text' : 'email'} autoComplete={mode === 'in' ? 'username' : 'email'} value={email} onChange={e => setEmail(e.target.value)} />
      {mode !== 'reset' && <>      <label htmlFor="w">{mode === 'up' ? 'Choose a password (at least 8 characters)' : 'Password'}</label><div className="pw"><input id="w" className="field" type={show ? 'text' : 'password'} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /><button type="button" className="pw-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(v => !v)}>{show ? <EyeOff size={22} /> : <Eye size={22} />}</button></div></>}
      {mode === 'in' && <button type="button" className="link forgot" onClick={() => { setMode('reset'); setErr(''); }}>Forgot your password?</button>}
      {mode === 'up' && <><label htmlFor="w2">Type the password again</label><div className="pw"><input id="w2" className="field" type={show2 ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /><button type="button" className="pw-eye" aria-label={show2 ? 'Hide password' : 'Show password'} aria-pressed={show2} onClick={() => setShow2(v => !v)}>{show2 ? <EyeOff size={22} /> : <Eye size={22} />}</button></div></>}
      {mode === 'up' && (hasCode ? <><label htmlFor="rc">Invite code</label><input id="rc" className="field" autoComplete="off" autoCapitalize="characters" maxLength={12} value={ref} onChange={e => setRef(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())} /></> : <button type="button" className="link" onClick={() => setHasCode(true)}>I have an invite code</button>)}
      {mode === 'up' && <label className="agree" htmlFor="ag"><input id="ag" type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>I have read and agree to the <a href="/terms" target="_blank" rel="noopener">Terms and Conditions</a> and the <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>}
      </>}
      {err && <p className="auth-err" role="alert"><AlertCircle size={20} /> {err}</p>}
      {(byEmail || mode === 'reset') && <button className="btn ok wide" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Send reset link'}</button>}
      {(mode !== 'in' || signupsOpen) && <button type="button" className="link auth-switch" onClick={() => { setMode(mode === 'up' ? 'in' : mode === 'in' ? 'up' : 'in'); setErr(''); if (mode === 'reset') setByEmail(true); }}>{mode === 'in' ? 'New here? Create an account' : mode === 'up' ? 'Already have an account? Sign in' : 'Back to sign in'}</button>}
    </form>
  </div>;
}
