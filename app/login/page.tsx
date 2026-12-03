'use client';
import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, Mail } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export default function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [name, setName] = useState(''); const [phone, setPhone] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [sentTo, setSentTo] = useState('');      // when set, show the "check your email" page
  const [wait, setWait] = useState(0);           // resend cooldown (seconds)
  const [resent, setResent] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('error');
    if (q) setErr('That confirmation link has expired or was already used. Sign in, or request a new email.');
  }, []);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const redirectTo = () => `${window.location.origin}/auth/callback`;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (busy) return;
    setErr('');
    const mail = email.trim();
    if (mode === 'up') {
      if (name.trim().length < 2) return setErr('Please enter your full name.');
      if (!/^\+?[0-9]{7,15}$/.test(phone.replace(/[\s\-()]/g, ''))) return setErr('Please enter a valid phone number, for example 08012345678.');
      if (password.length < 8) return setErr('Your password must be at least 8 characters.');
    }
    setBusy(true);
    const supabase = createClient();
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (error) {
          if (error.code === 'email_not_confirmed') { setSentTo(mail); setResent(false); return; }
          return setErr('The email or password is not correct. Please check and try again.');
        }
        window.location.assign('/');
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: mail, password,
          options: { emailRedirectTo: redirectTo(), data: { full_name: name.trim(), phone: phone.replace(/[\s\-()]/g, '') } },
        });
        if (error) return setErr('We could not create your account. Please check your details and try again.');
        if (data.session) { window.location.assign('/'); return; }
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
      const { error } = await createClient().auth.resend({ type: 'signup', email: sentTo, options: { emailRedirectTo: redirectTo() } });
      if (error) setErr('We could not send the email just now. Please wait a minute and try again.');
      else { setResent(true); setWait(60); }
    } catch { setErr('Network problem. Please try again.'); }
    finally { setBusy(false); }
  }

  if (sentTo) return <div className="auth">
    <div className="card auth-card verify" role="status" aria-live="polite">
      <div className="verify-icon"><Mail size={44} /></div>
      <h1 className="verify-title">Check your email</h1>
      <p className="verify-lead">We sent a message to</p>
      <p className="verify-email">{sentTo}</p>
      <ol className="verify-steps">
        <li><b>1</b><span>Open your email app (Gmail, Yahoo, Outlook…)</span></li>
        <li><b>2</b><span>Open the message from <strong>Hifreety</strong></span></li>
        <li><b>3</b><span>Tap the <strong>confirm</strong> button or link inside</span></li>
      </ol>
      <p className="verify-tip"><strong>Can’t find it?</strong> Look in your <strong>Spam</strong> or <strong>Junk</strong> folder. It can take a few minutes to arrive.</p>
      {resent && <p className="auth-ok">We sent it again. Please check your email.</p>}
      {err && <p className="auth-err" role="alert"><AlertCircle size={18} /> {err}</p>}
      <button className="btn ghost wide" onClick={resend} disabled={wait > 0 || busy}>{wait > 0 ? `Send the email again (${wait}s)` : 'Send the email again'}</button>
      <button className="btn ok wide" onClick={() => { setSentTo(''); setMode('in'); setPassword(''); setErr(''); }}><ArrowLeft size={18} /> I have confirmed, go to sign in</button>
    </div>
  </div>;

  return <div className="auth">
    <form className="card auth-card" onSubmit={submit} noValidate>
      <img src="/logo.png" alt="Hifreety Savings" className="auth-logo" />
      <h2>{mode === 'in' ? 'Welcome back' : 'Create your account'}</h2>
      {mode === 'up' && <><label htmlFor="n">Full name</label><input id="n" className="field" autoComplete="name" value={name} maxLength={120} onChange={e => setName(e.target.value)} />
        <label htmlFor="p">Phone number</label><input id="p" className="field" autoComplete="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} /></>}
      <label htmlFor="e">Email</label><input id="e" className="field" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
      <label htmlFor="w">Password</label><div className="pw"><input id="w" className="field" type={show ? 'text' : 'password'} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /><button type="button" className="pw-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(v => !v)}>{show ? <EyeOff size={22} /> : <Eye size={22} />}</button></div>
      {mode === 'up' && <small className="fine">At least 8 characters. We will email you a link to confirm your account.</small>}
      {err && <p className="auth-err" role="alert"><AlertCircle size={20} /> {err}</p>}
      <button className="btn ok wide" disabled={busy || !email || !password}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'} <ArrowRight size={18} /></button>
      <button type="button" className="link auth-switch" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(''); }}>{mode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}</button>
    </form>
  </div>;
}
